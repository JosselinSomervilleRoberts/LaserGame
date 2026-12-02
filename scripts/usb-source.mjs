import {spawn,execFile} from 'node:child_process';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {ConnectionError,validateSnapshot,snapshotPages,mergeSnapshotPage} from './real-source.mjs';
import {decodeCommand,ACK_MESSAGES} from '../web/control-wire.mjs';
import {decodeMonitor,MONITOR_V4_MAX_BYTES} from './monitor-wire.mjs';
import {decodeBuilds} from './build-wire.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const bridge=fileURLToPath(new URL('./usb_bridge.py',import.meta.url));
export function listUsbPorts(){return new Promise((resolve,reject)=>{
  execFile('uv',['run','--locked','python',bridge,'--list'],{cwd:root,timeout:15000,maxBuffer:65536},(error,stdout)=>{
    if(error){reject(new ConnectionError('USB_TOOLS_MISSING','USB tools unavailable. Run uv sync --locked and check the data cable.'));return;}
    try{resolve(JSON.parse(stdout));}catch{reject(new ConnectionError('USB_INVALID_PORTS','Cannot list USB ports.'));}
  });
});}
export class UsbSource {
  constructor(port,password){
    this.port=port;this.password=password;this.nextId=0;this.pending=new Map();this.closed=false;
    this.process=spawn('uv',['run','--locked','python',bridge,'--port',port],{cwd:root,stdio:['pipe','pipe','ignore']});
    const fail=error=>{this.closed=true;this.password='';for(const job of this.pending.values()){clearTimeout(job.timer);job.reject(error);}this.pending.clear();};
    createInterface({input:this.process.stdout}).on('line',line=>{
      if(line.length>70000){this.close();fail(new ConnectionError('RESPONSE_TOO_LARGE','USB response too large.'));return;}
      let result;try{result=JSON.parse(line);}catch{return;}
      const error=result.error?new ConnectionError(result.error.code,result.error.message):null;
      if(error&&['USB_DISCONNECTED','USB_PORT_MISSING','USB_PORT_BUSY'].includes(error.code)){this.close();fail(error);return;}
      if(!result.id&&error){fail(error);return;}
      const job=this.pending.get(result.id);if(!job)return;
      clearTimeout(job.timer);this.pending.delete(result.id);error?job.reject(error):job.resolve(result);
    });
    this.process.on('error',()=>fail(new ConnectionError('USB_TOOLS_MISSING','Cannot start USB tools. Run uv sync --locked.')));
    this.process.on('exit',()=>fail(new ConnectionError('USB_DISCONNECTED','USB connection closed. Reconnect the gun.')));
    this.process.stdin.on('error',()=>fail(new ConnectionError('USB_DISCONNECTED','USB connection closed.')));
  }
  close(){this.closed=true;this.password='';this.process.kill();}
  async request(path,{method='GET',body='',connect=false}={}){
    if(this.closed)throw new ConnectionError('USB_DISCONNECTED','USB connection closed. Reconnect the gun.');
    if(path==='/api/devices'&&method==='GET'&&this.compactMonitor!==false){
      const result=await this.request('/api/monitor',{method,body,connect});
      if(result.status===404){this.compactMonitor=false;return this.request(path,{method,body,connect});}
      if(result.status!==200)validateSnapshot(result.status,result.text);
      let data;try{const value=JSON.parse(result.text).monitor;if(typeof value!=='string'||value.length%2||value.length>MONITOR_V4_MAX_BYTES*2||!/^[0-9a-f]+$/i.test(value))throw new Error('Invalid USB monitor hex');data=decodeMonitor(Buffer.from(value,'hex'));}catch(error){throw new ConnectionError('INVALID_RESPONSE',error.message);}
      if(this.player!==undefined&&this.player!==data.hostPlayer)throw new ConnectionError('SOURCE_CHANGED','USB monitor identity changed');
      this.player=data.hostPlayer;this.compactMonitor=true;this.controlVersion=data.controlVersion??0;result.text=JSON.stringify(data);return result;
    }
    if(this.pending.size>=4)throw new ConnectionError('USB_BUSY','USB requests are still pending.');
    const command=path==='/api/command'&&method==='POST'?decodeCommand(body):null;
    if(command)body=Buffer.from(body).toString('hex');
    const id=++this.nextId;
    const imageBegin=method==='POST'&&path==='/api/image'&&new URLSearchParams(body).has('kind');
    const result=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{this.pending.delete(id);reject(new ConnectionError('USB_API_TIMEOUT','No USB reply. Check the gun firmware and data cable.'));this.close();},command?7000:imageBegin?35000:connect?15000:6000);
      this.pending.set(id,{resolve,reject,timer});
      this.process.stdin.write(JSON.stringify({id,password:this.password,path,method,body:String(body),connect})+'\n');
    });
    if(path==='/api/result'&&method==='GET'&&result.status===200){
      let data;try{const hex=JSON.parse(result.text).monitor;if(typeof hex!=='string'||hex.length%2||hex.length>MONITOR_V4_MAX_BYTES*2||!/^[0-9a-f]+$/i.test(hex))throw new Error('Invalid result frame');data=decodeMonitor(Buffer.from(hex,'hex'));}
      catch(error){throw new ConnectionError('INVALID_RESPONSE',error.message);}
      if(![2,3,4].includes(data.controlVersion)||!data.meta?.gameEnded||!data.meta?.gameId)throw new ConnectionError('INVALID_RESPONSE','Stored result is not a terminal versioned game');
      result.text=JSON.stringify(data);return result;
    }
    if((path==='/api/builds'||path.startsWith('/api/builds?'))&&method==='GET'&&result.status===200){
      let data;try{const hex=JSON.parse(result.text).buildsWire;if(typeof hex!=='string'||hex.length<40||hex.length>520||hex.length%2||!/^[0-9a-f]+$/i.test(hex))throw new Error('Invalid USB build frame');data=decodeBuilds(Buffer.from(hex,'hex'));}
      catch(error){throw new ConnectionError('INVALID_BUILD_REPORT',error.message);}result.text=JSON.stringify(data);return result;
    }
    if(command){
      let ack;try{ack=JSON.parse(result.text);}catch{throw new ConnectionError('INVALID_RESPONSE','Malformed USB command acknowledgement');}
      if(ack.request!==command.requestId||ack.status!==result.status||!Number.isInteger(ack.code)||ack.code<0||ack.code>8||!Number.isInteger(ack.revision)||ack.revision<0||ack.revision>0xffffffff)throw new ConnectionError('INVALID_RESPONSE','USB command acknowledgement did not match');
      result.text=JSON.stringify({version:command.version,queued:ack.status===202&&ack.code===0,requestId:ack.request,status:ack.status,code:ack.code,revision:ack.revision,...(ack.code?{error:{code:'ACK_'+ack.code,message:ACK_MESSAGES[ack.code]}}:{})});
    }
    if(path==='/api/devices') {
      const data=validateSnapshot(result.status,result.text),pages=snapshotPages(data);
      for(let page=1;page<pages;page++) {
        const reply=await this.request('/api/devices/'+page);const next=validateSnapshot(reply.status,reply.text);
        mergeSnapshotPage(data,next,page);
      }
      result.text=JSON.stringify(data);
      if(Buffer.byteLength(result.text)>65536)throw new ConnectionError('RESPONSE_TOO_LARGE','Combined snapshot exceeded 64 KB');
    }
    return result;
  }
}
