// Local UI server. Real credentials stay in memory and are never logged/exported.
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {validateHost,requestHost,validateSnapshot,ConnectionError} from './real-source.mjs';
import {listUsbPorts,UsbSource} from './usb-source.mjs';
import {OtaUploads} from './ota-source.mjs';
import {FleetUpdater} from './fleet-updater.mjs';
import {UsbRecords} from './usb-records.mjs';
import {discoverGuns} from './discover.mjs';
import {setTimeout as pause} from 'node:timers/promises';
import {CONTROL_MIME,decodeCommand} from '../web/control-wire.mjs';
export async function waitForUsbMain(usb,initial,{active=()=>true,timeoutMs=15000,wait=pause,now=()=>performance.now()}={}) {
  let data=initial;
  const deadline=now()+timeoutMs;
  const check=()=>{if(!active())throw new ConnectionError('CONNECTION_CANCELLED','Connection replaced or cancelled');};
  const expired=()=>new ConnectionError('MAIN_DISCOVERY_TIMEOUT','Gun channel/Main discovery did not finish within 15 seconds. No Main-selection command was sent.');
  check();
  while(data.mainReady===false){
    const remaining=deadline-now();if(remaining<=0)throw expired();
    await wait(Math.min(250,remaining));check();
    const budget=deadline-now();if(budget<=0)throw expired();
    let timer;
    let result;
    try {
      result=await Promise.race([usb.request('/api/devices',{method:'GET'}),new Promise((resolve,reject)=>{timer=setTimeout(()=>reject(expired()),budget);})]);
    }finally{clearTimeout(timer);}
    check();
    data=validateSnapshot(result.status,result.text);
    if(data.hostPlayer!==initial.hostPlayer)throw new ConnectionError('SOURCE_CHANGED','Gun identity changed during Main discovery; no selection command was sent');
  }
  check();return data;
}
export function createPreviewServer({allowLoopback=false,hostPlayer=1,listPorts=listUsbPorts,openUsb=(port,password)=>new UsbSource(port,password),ota=new OtaUploads(),makeUpdater=options=>new FleetUpdater(options),now=()=>performance.now(),usbRecords=new UsbRecords({listPorts})}={}) {
  let real=null;
  let updateSource=null;
  const updater=makeUpdater({binary:()=>updateSource?.transport==='wifi',request:async(config,path,options={})=>{
    if(!updateSource||real!==updateSource)throw new ConnectionError('SOURCE_CHANGED','The update source changed; remaining devices were not updated');
    return updateSource.usb?updateSource.usb.request(path,options):requestHost({...updateSource,password:config.password??updateSource.password},path,options);
  }});
  let connectionGeneration=0;
  let pollCache=null,pollFailure=null,pollInFlight=null,pollGeneration=0;
  const clearPoll=()=>{pollCache=null;pollFailure=null;pollGeneration++;};
  const disconnect=()=>{real?.usb?.close();real=null;connectionGeneration++;clearPoll();};
  const monitorPause=()=>{
    if(!updater.active())return null;
    if(updater.starting)return new ConnectionError('UPDATE_PREPARING','Checking firmware eligibility; monitoring resumes after the update');
    const job=updater.status(),device=job.devices?.[job.index];
    if(job.state==='caching')return new ConnectionError('CACHE_RECEIVING','Main is receiving firmware images; monitoring resumes after the cache is verified');
    if(job.state==='preparing')return new ConnectionError('UPDATE_PREPARING','Preparing firmware dispatch; monitoring resumes after the update');
    if(device?.kind==='gun'&&device.id===job.hostPlayer&&['uploading','verifying','restarting'].includes(device.state))return new ConnectionError('MAIN_UPDATING','Main is committing its firmware; monitoring will resume after its verified reboot');
    if(device&&['uploading','verifying','restarting'].includes(device.state))return new ConnectionError('RECEIVER_UPDATING','Main is streaming receiver firmware; monitoring resumes after the receiver is verified');
    return null;
  };
  const cachedPoll=()=>{
    const elapsed=Math.max(0,now()-pollCache.at)/1000;
    const data=JSON.parse(pollCache.result.text);
    data.devices=data.devices.map(d=>{
      if(!Number.isFinite(d.age)||d.age<0)return d;
      const age=Math.round((d.age+elapsed)*1000)/1000;
      return {...d,age,...(age>=4?{online:false,statusFresh:false,scoreFresh:false}:{})};
    });
    return {...pollCache.result,text:JSON.stringify(data)};
  };
  const readPoll=async()=>{
    const source=real,epoch=connectionGeneration;
    for(;;){
      if(real!==source||connectionGeneration!==epoch)throw new ConnectionError('SOURCE_CHANGED','Connection changed while reading reports');
      if(source.usb?.closed){clearPoll();throw new ConnectionError('USB_DISCONNECTED','USB connection closed; reconnect the gun');}
      if(pollCache?.source===source&&pollCache.epoch===epoch&&now()<pollCache.until)return cachedPoll();
      if(pollFailure?.source===source&&pollFailure.epoch===epoch&&now()<pollFailure.until)throw pollFailure.error;
      if(pollInFlight?.source===source&&pollInFlight.epoch===epoch){
        if(pollInFlight.revision===pollGeneration)return pollInFlight.promise;
        // Invalidating a read does not release its ESP response buffer. Drain
        // the old body before starting a fresh post-control snapshot.
        await pollInFlight.promise.catch(()=>{});continue;
      }
      const job={source,epoch,revision:pollGeneration,promise:null};
      job.promise=(source.usb?source.usb.request('/api/devices'):requestHost(source,'/api/devices')).then(result=>{
        if(real!==source||connectionGeneration!==epoch)throw new ConnectionError('SOURCE_CHANGED','Connection changed while reading reports');
        if(source.usb?.closed)throw new ConnectionError('USB_DISCONNECTED','USB connection closed; reconnect the gun');
        source.controlVersion=JSON.parse(result.text).controlVersion===1?1:0;
        const paused=monitorPause();
        if(job.revision!==pollGeneration&&!paused)throw new ConnectionError('SOURCE_CHANGED','Game state changed while reading reports; wait for a fresh snapshot');
        if(job.revision===pollGeneration&&!paused){const at=now();pollCache={source,epoch,result,at,until:at+750};}
        return result;
      }).catch(error=>{
        if(real===source&&connectionGeneration===epoch&&job.revision===pollGeneration&&!monitorPause())pollFailure={source,epoch,error,until:now()+750};
        throw error;
      }).finally(()=>{if(pollInFlight===job)pollInFlight=null;});
      pollInFlight=job;return job.promise;
    }
  };
  const assets={'/':['index.html','text/html'],'/style.css':['style.css','text/css'],'/app.js':['app.js','text/javascript'],'/transport.mjs':['transport.mjs','text/javascript'],'/updates.mjs':['updates.mjs','text/javascript'],'/model.mjs':['model.mjs','text/javascript'],'/demo.mjs':['demo.mjs','text/javascript'],'/control-wire.mjs':['control-wire.mjs','text/javascript'],'/arena.mjs':['arena.mjs','text/javascript']};
  const server=createServer(async(request,response)=>{
    response.setHeader('Cache-Control','no-store');
    const path=new URL(request.url,'http://localhost').pathname;
    const reply=(status,body,type='text/plain')=>{response.writeHead(status,{'Content-Type':type});response.end(body);};
    const failure=(status,error)=>reply(status,JSON.stringify({error:{code:error.code??'CONNECTION_ERROR',message:error instanceof ConnectionError?error.message:'Unexpected connection failure. Check the gun network and retry.'}}),'application/json');
    if(request.method==='GET'&&assets[path]){const [name,type]=assets[path];reply(200,readFileSync(new URL('../web/'+name,import.meta.url)),type);return;}
    if(path==='/api/source'&&request.method==='GET'){const player=real?.player??hostPlayer;reply(200,JSON.stringify({preview:true,connected:!!real&&!real.usb?.closed,transport:real?.transport??null,origin:real?.origin??null,port:real?.usb?.port??null,hostPlayer:player,ssid:'LaserGame-'+player}),'application/json');return;}
    if(path==='/api/ports'&&request.method==='GET'){
      try{reply(200,JSON.stringify({ports:await usbRecords.ports()}),'application/json');}catch(error){failure(503,error);}return;
    }
    if(path==='/api/discover'&&request.method==='GET') {
      try{reply(200,JSON.stringify({guns:await discoverGuns()}),'application/json');}catch(error){failure(503,new ConnectionError('DISCOVERY_FAILED','LAN discovery failed; use the main gun private address'));}return;
    }
    if(path==='/api/ota/status'&&request.method==='GET'){reply(200,JSON.stringify(updater.status()),'application/json');return;}
    const modifying=request.method==='POST';
    if(modifying&&request.headers['x-lasergame-control']!=='1'){reply(403,'Missing control header');return;}
    if(path==='/api/command'&&modifying){
      try{
        if(!real)throw new ConnectionError('NOT_CONNECTED','Connect to a gun first');
        if(updater.active())throw new ConnectionError('UPDATE_IN_PROGRESS','Finish firmware updates before sending controls');
        if(real.controlVersion!==1)throw new ConnectionError('UPGRADE_REQUIRED','Install firmware 4.1 for packed game controls');
        if((request.headers['content-type']??'').split(';')[0].trim().toLowerCase()!==CONTROL_MIME)throw new ConnectionError('INVALID_REQUEST','Packed control content type required');
        const chunks=[];let length=0;for await(const chunk of request){length+=chunk.length;if(length>148){reply(413,'Control frame too large');return;}chunks.push(chunk);}
        const bytes=Buffer.concat(chunks,length);try{decodeCommand(bytes);}catch(error){throw new ConnectionError('INVALID_REQUEST',error.message);}
        const source=real,epoch=connectionGeneration;clearPoll();
        const result=source.usb?await source.usb.request(path,{method:'POST',body:bytes}):await requestHost(source,path,{method:'POST',body:bytes});
        if(real!==source||connectionGeneration!==epoch)throw new ConnectionError('SOURCE_CHANGED','Source changed while sending the command; it was not repeated');
        clearPoll();reply(result.status,result.text,'application/json');
      }catch(error){failure(['INVALID_REQUEST','UPGRADE_REQUIRED'].includes(error.code)?400:502,error);}
      return;
    }
    let body='';
    if(modifying){for await(const chunk of request){body+=chunk;if(body.length>(path==='/api/ota/fleet'?2048:512)){reply(413,'Request too large');return;}}}
    if(path==='/api/usb/record'&&modifying){
      try{reply(200,JSON.stringify(await usbRecords.record(JSON.parse(body))),'application/json');}
      catch(error){failure(['USB_PORT_MISSING','USB_CHANGED'].includes(error.code)?409:400,error);}return;
    }
    if(path==='/api/ota/fleet'&&modifying){try{if(!real)throw new ConnectionError('NOT_CONNECTED','Connect to the main gun first');if(!updater.active()){updateSource=real;clearPoll();}reply(202,JSON.stringify(await updater.start(JSON.parse(body))),'application/json');}catch(error){failure(502,error);}return;}
    if(modifying&&updater.active()){failure(409,new ConnectionError('UPDATE_IN_PROGRESS','Finish the firmware update before changing connections or sending controls'));return;}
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
          if(epoch!==connectionGeneration)throw new ConnectionError('CONNECTION_CANCELLED','Connection replaced or cancelled');
          candidate={transport,usb:openUsb(input.port,password)};
        }else candidate={transport,origin:validateHost(input.url,{allowLoopback}),password};
        const result=candidate.usb?await candidate.usb.request('/api/devices',{connect:true}):await requestHost(candidate,'/api/devices');
        validateSnapshot(result.status,result.text);
        if(epoch!==connectionGeneration)throw new ConnectionError('CONNECTION_CANCELLED','Connection replaced or cancelled');
        let discovered=JSON.parse(result.text);
        if (candidate.usb) {
          discovered=await waitForUsbMain(candidate.usb,discovered,{active:()=>epoch===connectionGeneration});
          const claimed=await candidate.usb.request('/api/session',{method:'POST',body:'action=main'});
          if(claimed.status!==202)throw new ConnectionError('MAIN_CLAIM_FAILED','USB monitoring could not select this gun as main.');
        }
        candidate.player=discovered.hostPlayer??hostPlayer;
        candidate.controlVersion=discovered.controlVersion===1?1:0;
        if(epoch!==connectionGeneration)throw new ConnectionError('CONNECTION_CANCELLED','Connection replaced or cancelled.');
        real=candidate;reply(200,JSON.stringify({connected:true,transport,origin:real.origin??null,port:real.usb?.port??null}),'application/json');
      }catch(error){candidate?.usb?.close();failure(502,error);}
      return;
    }
    if(path==='/api/disconnect'&&modifying){disconnect();reply(200,'Disconnected');return;}
    const allowed=(path==='/api/devices'&&request.method==='GET')||(['/api/control','/api/match','/api/maintenance','/api/config'].includes(path)&&modifying);
    if(!allowed){reply(404,'Not found');return;}
    if(!real){failure(503,new ConnectionError('NOT_CONNECTED','Choose Wi-Fi or USB and connect to the host gun.'));return;}
    if(path==='/api/devices'){
      const paused=monitorPause();if(paused){clearPoll();failure(503,paused);return;}
    }
    try{
      if(modifying)clearPoll();
      const options={method:request.method,body:modifying?body:undefined};
      const result=path==='/api/devices'?await readPoll():real.usb?await real.usb.request(path,options):await requestHost(real,path,options);
      if(path==='/api/devices'){
        const paused=monitorPause();if(paused){clearPoll();failure(503,paused);return;}
      }else clearPoll();
      reply(result.status,result.text,'application/json');
    }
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
