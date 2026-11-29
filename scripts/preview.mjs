// Local UI server. Real credentials stay in memory and are never logged/exported.
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {validateHost,requestHost,validateSnapshot,ConnectionError} from './real-source.mjs';
import {listUsbPorts,UsbSource} from './usb-source.mjs';
import {OtaUploads} from './ota-source.mjs';
import {FleetUpdater} from './fleet-updater.mjs';
export function createPreviewServer({allowLoopback=false,hostPlayer=1,listPorts=listUsbPorts,openUsb=(port,password)=>new UsbSource(port,password),ota=new OtaUploads()}={}) {
  let real=null;
  const updater=new FleetUpdater({ota});
  let connectionGeneration=0;
  const disconnect=()=>{real?.usb?.close();real=null;connectionGeneration++;};
  const assets={'/':['index.html','text/html'],'/style.css':['style.css','text/css'],'/app.js':['app.js','text/javascript'],'/transport.mjs':['transport.mjs','text/javascript'],'/updates.mjs':['updates.mjs','text/javascript'],'/model.mjs':['model.mjs','text/javascript'],'/demo.mjs':['demo.mjs','text/javascript']};
  const server=createServer(async(request,response)=>{
    response.setHeader('Cache-Control','no-store');
    const path=new URL(request.url,'http://localhost').pathname;
    const reply=(status,body,type='text/plain')=>{response.writeHead(status,{'Content-Type':type});response.end(body);};
    const failure=(status,error)=>reply(status,JSON.stringify({error:{code:error.code??'CONNECTION_ERROR',message:error instanceof ConnectionError?error.message:'Unexpected connection failure. Check the gun network and retry.'}}),'application/json');
    if(request.method==='GET'&&assets[path]){const [name,type]=assets[path];reply(200,readFileSync(new URL('../web/'+name,import.meta.url)),type);return;}
    if(path==='/api/source'&&request.method==='GET'){reply(200,JSON.stringify({preview:true,connected:!!real&&!real.usb?.closed,transport:real?.transport??null,origin:real?.origin??null,port:real?.usb?.port??null,hostPlayer,ssid:'LaserGame-'+hostPlayer}),'application/json');return;}
    if(path==='/api/ports'&&request.method==='GET'){
      try{reply(200,JSON.stringify({ports:await listPorts()}),'application/json');}catch(error){failure(503,error);}return;
    }
    if(path==='/api/ota/status'&&request.method==='GET'){reply(200,JSON.stringify(updater.status()),'application/json');return;}
    const modifying=request.method==='POST';
    if(modifying&&request.headers['x-lasergame-control']!=='1'){reply(403,'Missing control header');return;}
    let body='';
    if(modifying){for await(const chunk of request){body+=chunk;if(body.length>(path==='/api/ota/fleet'?2048:512)){reply(413,'Request too large');return;}}}
    if(path==='/api/ota/fleet'&&modifying){try{reply(202,JSON.stringify(await updater.start(JSON.parse(body))),'application/json');}catch(error){failure(502,error);}return;}
    if(path==='/api/connect'&&modifying){
      disconnect();const epoch=connectionGeneration;let candidate;
      try {
        const input=JSON.parse(body);
        const transport=input.transport??'wifi';
        if(!['wifi','usb'].includes(transport))throw new ConnectionError('INVALID_TRANSPORT','Choose Wi-Fi or USB.');
        const password=input.password??'';
        if(typeof password!=='string'||password.length>63||(transport==='usb'&&!password.length))throw new ConnectionError('INVALID_PASSWORD','USB debug requires the configured private password.');
        if(transport==='usb'){
          if(input.confirmReset!==true)throw new ConnectionError('USB_RESET_CONFIRMATION','Opening USB may restart the gun. Confirm before connecting.');
          if(!(await listPorts()).some(p=>p.port===input.port))throw new ConnectionError('USB_PORT_MISSING','USB port not found. Refresh ports and check the cable.');
          candidate={transport,usb:openUsb(input.port,password)};
        }else candidate={transport,origin:validateHost(input.url,{allowLoopback}),password};
        const result=candidate.usb?await candidate.usb.request('/api/devices',{connect:true}):await requestHost(candidate,'/api/devices');
        validateSnapshot(result.status,result.text);
        if(epoch!==connectionGeneration){candidate.usb?.close();throw new ConnectionError('CONNECTION_CANCELLED','Connection replaced or cancelled.');}
        real=candidate;reply(200,JSON.stringify({connected:true,transport,origin:real.origin??null,port:real.usb?.port??null}),'application/json');
      }catch(error){candidate?.usb?.close();failure(502,error);}
      return;
    }
    if(path==='/api/disconnect'&&modifying){disconnect();reply(200,'Disconnected');return;}
    const allowed=(path==='/api/devices'&&request.method==='GET')||(['/api/control','/api/match','/api/maintenance'].includes(path)&&modifying);
    if(!allowed){reply(404,'Not found');return;}
    if(!real){failure(503,new ConnectionError('NOT_CONNECTED','Choose Wi-Fi or USB and connect to the host gun.'));return;}
    try{const options={method:request.method,body:modifying?body:undefined};const result=real.usb?await real.usb.request(path,options):await requestHost(real,path,options);reply(result.status,result.text,'application/json');}
    catch(error){failure(502,error);}
  });
  server.on('close',()=>{updater.close();disconnect();ota.close();});
  return server;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  let hostPlayer=1;
  try{const config=readFileSync(new URL('../config/secrets.h',import.meta.url),'utf8');const match=config.match(/^\s*#define\s+LASERGAME_HOST_PLAYER\s+([1-9])\s*$/m);if(match)hostPlayer=Number(match[1]);}catch{}
  createPreviewServer({hostPlayer}).listen(8766,'127.0.0.1',()=>console.log('LaserGame UI · http://127.0.0.1:8766 · configured API host Gun '+hostPlayer));
}
