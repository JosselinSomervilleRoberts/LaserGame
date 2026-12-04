import {createServer} from 'node:http';
import {networkInterfaces} from 'node:os';
import {createHash,timingSafeEqual} from 'node:crypto';
import {Readable,Writable} from 'node:stream';
import {ConnectionError,validateHost} from './real-source.mjs';

const ipv4=text=>text.split('.').reduce((n,b)=>(n*256+Number(b))>>>0,0);
export function homeInterface(home,interfaces=networkInterfaces()){
  validateHost('http://'+home);
  if(home.startsWith('192.168.4.'))throw new ConnectionError('HOME_OTA_NETWORK','Use home LAN, not the arena AP');
  for(const entries of Object.values(interfaces))for(const entry of entries??[]){
    if(entry.family!=='IPv4'||entry.internal)continue;
    const mask=ipv4(entry.netmask),address=ipv4(entry.address);
    if(mask&&(ipv4(home)&mask)===(address&mask)&&entry.address!==home)return {address:entry.address,netmask:entry.netmask};
  }
  throw new ConnectionError('HOME_OTA_NETWORK','The laptop must have an interface on Main’s home subnet');
}
export class HomeOtaServer {
  constructor({interfaces=networkInterfaces}={}){this.interfaces=interfaces;this.server=null;this.jobs=new Map();}
  async start(home,password){
    if(this.server)throw new ConnectionError('OTA_BUSY','Home image server is already active');
    const route=homeInterface(home,this.interfaces());this.address=route.address;this.netmask=route.netmask;
    this.authorization=Buffer.from('Basic '+Buffer.from('admin:'+password).toString('base64'));
    this.server=createServer((req,res)=>this.serve(req,res));
    this.server.requestTimeout=15000;this.server.headersTimeout=15000;
    try{await new Promise((resolve,reject)=>{this.server.once('error',reject);this.server.listen(0,this.address,resolve);});}
    catch(error){await this.close();throw new ConnectionError('HOME_OTA_SERVER','Cannot open the home image server');}
    return {address:this.address,port:this.server.address().port};
  }
  add(job,image){
    if(!this.server||this.jobs.has(job.token))throw new ConnectionError('HOME_OTA_JOB','Home job token reused');
    if(createHash('md5').update(image.bytes).digest('hex')!==image.md5)throw new ConnectionError('INVALID_FIRMWARE','Home image digest changed');
    const transfer={job,image,state:'waiting',sent:0,connections:0,error:null};this.jobs.set(job.token,transfer);return transfer;
  }
  serve(req,res){
    const fail=(status,message)=>{res.writeHead(status,{'Content-Type':'text/plain','Connection':'close'});res.end(message);};
    const auth=Buffer.from(req.headers.authorization??'');
    if(auth.length!==this.authorization.length||!timingSafeEqual(auth,this.authorization)){fail(401,'Private OTA password required');return;}
    const remote=req.socket.remoteAddress?.replace(/^::ffff:/,''),mask=ipv4(this.netmask);
    if(!remote||!/^\d+\.\d+\.\d+\.\d+$/.test(remote)||(ipv4(remote)&mask)!==(ipv4(this.address)&mask)){fail(403,'Wrong home subnet');return;}
    const url=new URL(req.url,'http://localhost'),match=/^\/ota\/([1-9]\d{0,7})\/(gun|target)\/([1-9]\d{0,2})$/.exec(url.pathname);
    if(req.method!=='GET'||!match){fail(404,'Unknown update image');return;}
    const transfer=this.jobs.get(Number(match[1])),job=transfer?.job;
    if(!job||job.kind!==match[2]||job.id!==Number(match[3])||url.searchParams.get('main')!==String(job.main)||url.searchParams.get('term')!==String(job.term)||
       [...url.searchParams.keys()].some(k=>!['main','term','manifest'].includes(k))||['failed','cancelled','complete'].includes(transfer.state)){
      fail(409,'Update job changed or expired');return;
    }
    const image=transfer.image;
    if(url.searchParams.has('manifest')){
      if(url.searchParams.get('manifest')!=='1'){fail(400,'Invalid manifest request');return;}
      res.writeHead(200,{'Content-Type':'text/plain','Content-Length':32,'Connection':'close'});res.end(image.md5);return;
    }
    if(transfer.connections){fail(409,'An image pull cannot be repeated automatically');return;}
    ++transfer.connections;transfer.state='uploading';
    res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':image.bytes.length,'x-MD5':image.md5,
      'X-LaserGame-Firmware':String(image.firmwareCode),'Cache-Control':'no-store','Connection':'close'});
    req.socket.setTimeout(15000,()=>req.socket.destroy());
    let offset=0;
    const stream=Readable.from((function*(){while(offset<image.bytes.length){const chunk=image.bytes.subarray(offset,offset+1024);offset+=chunk.length;yield chunk;}})(),{objectMode:false,highWaterMark:1024});
    // Count response-accepted body bytes, not generator read-ahead or headers.
    // This is laptop transfer progress; reboot/build proof still confirms flash.
    const output=new Writable({highWaterMark:1024,
      write(chunk,_encoding,done){res.write(chunk,error=>{if(!error)transfer.sent+=chunk.length;done(error);});},
      final(done){res.end(done);}
    });
    const failed=()=>{if(!res.writableFinished){transfer.state='failed';transfer.error='Image stream disconnected; flash outcome needs verification';stream.destroy();output.destroy();}};
    res.on('finish',()=>{transfer.sent=image.bytes.length;transfer.state='verifying';});
    res.on('close',failed);res.on('error',failed);stream.on('error',()=>res.destroy());output.on('error',()=>res.destroy());stream.pipe(output);
  }
  async close(){
    const server=this.server;this.server=null;
    // Call only after dispatched jobs settle. Do not cut a flash for Stop.
    if(server){server.closeIdleConnections();await new Promise(resolve=>server.close(resolve));}
    this.jobs.clear();this.authorization=null;
  }
}
