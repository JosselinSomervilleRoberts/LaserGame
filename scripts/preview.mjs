// Local UI server. Real credentials stay in memory and are never logged/exported.
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {validateHost,requestHost,validateSnapshot,gameControlReady43,ConnectionError} from './real-source.mjs';
import {listUsbPorts,UsbSource} from './usb-source.mjs';
import {OtaUploads,configuredPassword} from './ota-source.mjs';
import {HomeFleetUpdater} from './home-fleet-updater.mjs';
import {UsbRecords} from './usb-records.mjs';
import {discoverGuns} from './discover.mjs';
import {setTimeout as pause} from 'node:timers/promises';
import {CONTROL_MIME,decodeCommand} from '../web/control-wire.mjs';
import {AutoConnection} from './auto-connection.mjs';
import {GameHistory} from './game-history.mjs';
import {RulePresets} from './rule-presets.mjs';
import {syncEquipment} from './sync-equipment.mjs';
import {syncLcdIcons} from './sync-lcd-icons.mjs';
await syncEquipment();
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
export function createPreviewServer({allowLoopback=false,hostPlayer=1,listPorts=listUsbPorts,openUsb=(port,password)=>new UsbSource(port,password),ota=new OtaUploads(),makeUpdater=options=>new HomeFleetUpdater(options),now=()=>performance.now(),usbRecords=new UsbRecords({listPorts}),history=new GameHistory(),presets=new RulePresets(),discover=discoverGuns,privatePassword=configuredPassword,gunJoined,initialUpdateJob=null}={}) {
  let real=null;
  let lastValidated=null,lastCapturedAt=null,commandBusy=false,commandSending=false;
  const debugEvents=[];
  let updateSource=null;
  const updater=makeUpdater({initialJob:initialUpdateJob,binary:()=>updateSource?.transport==='wifi',onVerifiedMain:async data=>{
    if(!updateSource||real!==updateSource||data.hostPlayer!==updateSource.player||data.mainPlayer!==data.hostPlayer)
      throw new ConnectionError('SOURCE_CHANGED','Verified Main does not match the selected connection');
    validateSnapshot(200,JSON.stringify(data));
    if(updateSource.expectedMainTerm!==undefined&&updateSource.expectedMainPlayer===data.mainPlayer)updateSource.expectedMainTerm=data.mainTerm;
    learn(data,updateSource);clearPoll();auto.noteVerifiedRoute({hostPlayer:data.hostPlayer,mainTerm:data.mainTerm});
  },request:async(config,path,options={})=>{
    if(!updateSource||real!==updateSource)throw new ConnectionError('SOURCE_CHANGED','The update source changed; remaining devices were not updated');
    return updateSource.usb?updateSource.usb.request(path,options):requestHost({...updateSource,password:config.password??updateSource.password},path,options);
  }});
  let connectionGeneration=0;
  let pollCache=null,pollFailure=null,pollInFlight=null,pollGeneration=0;
  const clearPoll=()=>{pollCache=null;pollFailure=null;pollGeneration++;};
  const disconnect=()=>{real?.usb?.close();real=null;connectionGeneration++;clearPoll();};
  const route=()=>real?{transport:real.transport,kind:real.kind??(real.usb?'usb':'home'),origin:real.origin??null,
    port:real.usb?.port??null,hostPlayer:real.player??null,ssid:real.ssid??null}:null;
  const healthy=()=>!!real&&!real.usb?.closed&&(updater.active()||commandBusy||now()-(real.lastSeenAt??-Infinity)<5000);
  const learn=(data,source)=>{
    source.controlVersion=[1,2,3,4].includes(data.controlVersion)?data.controlVersion:0;source.controlReady43=gameControlReady43(data);source.mainPlayer=data.mainPlayer;source.mainTerm=data.mainTerm;source.lastSeenAt=now();source.diagnosticOnly=false;source.monitoringError=null;
    source.ssid=source.kind==='home'&&data.home?.connected?data.home.ssid??null:source.kind==='gun'?data.ap?.ssid??null:null;
    lastValidated=structuredClone(data);lastCapturedAt=new Date().toISOString();
    for(const event of data.events??[]){const key=[event.from,event.id,event.match,event.at,event.term,event.value].join(':');
      if(!debugEvents.some(item=>item.key===key)){debugEvents.push({key,event:structuredClone(event)});if(debugEvents.length>256)debugEvents.shift();}}
  };
  const establish=async(input,active=()=>true,modern=true)=>{
    const check=()=>{if(!active())throw new ConnectionError('CONNECTION_CANCELLED','Connection selection changed; no automatic retry of a mutation');};
    check();const transport=input.mode==='usb'||input.transport==='usb'?'usb':'wifi';let candidate,reused=false;
    try{
      const password=transport==='usb'?(input.password||privatePassword()):modern?'':input.password??'';
      if(typeof password!=='string'||Buffer.byteLength(password)>63||password.includes('\0')||(transport==='usb'&&!password))throw new ConnectionError('INVALID_PASSWORD','Configure the private USB password in connection settings or config/secrets.h');
      if(transport==='usb'){
        if(input.confirmReset!==true)throw new ConnectionError('USB_RESET_CONFIRMATION','Opening USB may restart the board; allow one reset first');
        if(!(await listPorts()).some(port=>port.port===input.port))throw new ConnectionError('USB_PORT_MISSING','USB port is absent');check();
        if(real?.usb?.port===input.port&&!real.usb.closed){candidate=real;reused=true;}
        else candidate={transport,kind:'usb',usb:openUsb(input.port,password)};
      }else{
        const origin=validateHost(input.origin??input.url,{allowLoopback});
        const kind=origin==='http://192.168.4.1'?'gun':'home';
        if(modern&&input.mode==='home'&&kind==='gun')throw new ConnectionError('INVALID_ADDRESS','Home mode requires the private LAN address, not the gun AP address');
        candidate=real?.origin===origin&&!real.usb?real:{transport,kind,origin,password};reused=candidate===real;
      }
      let result,data;
      try{
        result=candidate.usb?await candidate.usb.request('/api/devices',{connect:true}):await requestHost(candidate,'/api/devices');
        data=validateSnapshot(result.status,result.text);
      }catch(error){
        if(candidate.usb||error.code!=='HOST_BUSY')throw error;
        // A discovered API can be alive while its large feed cannot allocate.
        // Keep only a restricted, identity-proved Main connection for repair.
        const expected=input.expectedHostPlayer??candidate.player??(await discover()).find(gun=>gun.origin===candidate.origin)?.player;check();
        if(!Number.isInteger(expected)||expected<1||expected>15)throw error;
        const reply=await requestHost(candidate,'/api/relay');check();
        let small;try{small=JSON.parse(reply.text);}catch{throw error;}
        const self=small.device,cache=small.cache,relay=small.relay;
        if(reply.status!==200||small.mainPlayer!==expected||!Number.isInteger(small.mainTerm)||small.mainTerm<1||small.mainTerm>0xffffffff||
          small.binaryCache!==true||self?.kind!=='gun'||self.id!==expected||self.online!==true||!Number.isInteger(self.firmwareCode)||self.firmwareCode<403||self.firmwareCode>65535||
          !Number.isInteger(small.lastFlashToken)||small.lastFlashToken<1||small.lastFlashToken>0xffffff||self.lastFlashToken!==small.lastFlashToken||
          cache?.receiving!==false||cache.initializing!==false||![0,4,5].includes(relay?.state))throw error;
        candidate.player=expected;candidate.mainPlayer=expected;candidate.mainTerm=small.mainTerm;candidate.controlVersion=0;candidate.controlReady43=false;
        candidate.diagnosticOnly=true;candidate.monitoringError={code:'HOST_MEMORY_LOW',message:'Main API is connected, but its monitoring feed has insufficient memory'};
        candidate.lastSeenAt=now();candidate.ssid=null;
        if(candidate!==real){real?.usb?.close();real=candidate;++connectionGeneration;clearPoll();}
        return route();
      }
      check();
      if(input.expectedHostPlayer!==undefined&&data.hostPlayer!==input.expectedHostPlayer)throw new ConnectionError('SOURCE_CHANGED','Discovered gun does not match the selected identity');
      if(input.expectedMainTerm!==undefined&&(data.mainPlayer!==input.expectedHostPlayer||data.mainTerm!==input.expectedMainTerm))throw new ConnectionError('MAIN_FOLLOW_PENDING','Waiting for the exact selected Main generation');
      if(modern&&(!Number.isInteger(data.hostPlayer)||data.hostPlayer<1||data.hostPlayer>15))throw new ConnectionError('INVALID_RESPONSE','Source did not report a valid gun identity');
      if(candidate.usb&&!candidate.claimedMain){
        data=await waitForUsbMain(candidate.usb,data,{active,timeoutMs:modern?8000:15000});check();
        if(!Number.isInteger(data.mainPlayer)||data.mainPlayer!==data.hostPlayer){const claimed=await candidate.usb.request('/api/session',{method:'POST',body:'action=main'});
          if(claimed.status!==202)throw new ConnectionError('MAIN_CLAIM_FAILED','USB monitoring could not select this gun as Main');}
        candidate.claimedMain=true;
      }
      candidate.player=data.hostPlayer??hostPlayer;check();
      candidate.expectedMainTerm=input.expectedMainTerm;candidate.expectedMainPlayer=input.expectedHostPlayer;
      if(candidate!==real){real?.usb?.close();real=candidate;++connectionGeneration;clearPoll();}
      candidate.diagnosticOnly=false;candidate.monitoringError=null;learn(data,candidate);return route();
    }catch(error){if(!reused)candidate?.usb?.close();throw error;}
  };
  const auto=new AutoConnection({ports:()=>usbRecords.ports(),connect:establish,discover,getRoute:route,healthy,disconnect,
    ...(gunJoined?{gunJoined}:{}),locked:()=>updater.active()||commandBusy});
  const sourceInfo=()=>{const state=auto.snapshot();return {...state,preview:true,connected:state.status==='connected',
    transport:state.route?.transport??null,origin:state.route?.origin??null,port:state.route?.port??null,
    hostPlayer:state.route?.hostPlayer??null,ssid:state.route?.ssid??null,diagnosticOnly:real?.diagnosticOnly===true,
    monitoringError:real?.monitoringError??null};};
  const debug=()=>({version:1,capturedAt:lastCapturedAt,source:sourceInfo().route,
    inventory:(lastValidated?.devices??[]).map(device=>{const allowed=['kind','id','mac','factoryMac','sibling','position','online','statusFresh','firmwareCode','gun','paired','linked','finalized','rx','drops','heap','gap','uptime'];const item=Object.fromEntries(allowed.filter(key=>device[key]!==undefined).map(key=>[key,device[key]]));if(!healthy()||lastCapturedAt&&Date.now()-Date.parse(lastCapturedAt)>=4000){item.online=false;item.statusFresh=false;}return item;}),
    log:debugEvents.map(item=>item.event)});
  const monitorPause=()=>{
    if(commandSending)return new ConnectionError('BUSY','Main is applying a command; monitoring resumes after its bounded reply');
    if(!updater.active())return null;
    if(updater.starting)return new ConnectionError('UPDATE_PREPARING','Checking firmware eligibility; monitoring resumes after the update');
    const job=updater.status(),device=job.devices?.[job.index];
    if(job.transport==='home')return new ConnectionError('RECEIVER_UPDATING','Direct home-Wi-Fi maintenance is active; reports resume after the batch settles');
    if(job.state==='caching')return new ConnectionError('CACHE_RECEIVING','Main is receiving firmware images; monitoring resumes after the cache is verified');
    if(job.state==='preparing')return new ConnectionError('UPDATE_PREPARING','Preparing firmware dispatch; monitoring resumes after the update');
    if(device?.kind==='gun'&&device.id===job.hostPlayer&&['uploading','verifying','restarting'].includes(device.state))return new ConnectionError('MAIN_UPDATING','Main is committing its firmware; monitoring will resume after its verified reboot');
    if(device&&['uploading','verifying','restarting'].includes(device.state))return new ConnectionError('RECEIVER_UPDATING','Main is streaming receiver firmware; monitoring resumes after the receiver is verified');
    return new ConnectionError('UPDATE_PREPARING','Update power checks and cleanup are still active; monitoring resumes after the whole batch settles');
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
        const data=JSON.parse(result.text);
        if(source.expectedMainTerm!==undefined&&(data.hostPlayer!==source.player||data.mainPlayer!==source.expectedMainPlayer||data.mainTerm!==source.expectedMainTerm)){
          source.controlReady43=false;throw new ConnectionError('MAIN_FOLLOW_PENDING','Waiting for the exact selected Main generation; controls remain unavailable');
        }
        learn(data,source);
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
  const assets={'/':['index.html','text/html'],'/style.css':['style.css','text/css'],'/app.js':['app.js','text/javascript'],'/transport.mjs':['transport.mjs','text/javascript'],'/updates.mjs':['updates.mjs','text/javascript'],'/model.mjs':['model.mjs','text/javascript'],'/demo.mjs':['demo.mjs','text/javascript'],'/control-wire.mjs':['control-wire.mjs','text/javascript'],'/arena.mjs':['arena.mjs','text/javascript'],'/history.mjs':['history.mjs','text/javascript'],'/timeline.mjs':['timeline.mjs','text/javascript'],'/equipment-config.mjs':['equipment-config.mjs','text/javascript'],'/lcd-icons.mjs':['lcd-icons.mjs','text/javascript'],'/lcd-icon-view.mjs':['lcd-icon-view.mjs','text/javascript']};
  const server=createServer(async(request,response)=>{
    response.setHeader('Cache-Control','no-store');
    const path=new URL(request.url,'http://localhost').pathname;
    const reply=(status,body,type='text/plain')=>{response.writeHead(status,{'Content-Type':type});response.end(body);};
    const failure=(status,error)=>reply(status,JSON.stringify({error:{code:error.code??'CONNECTION_ERROR',message:error instanceof ConnectionError||['INVALID_HISTORY','PRESETS_INVALID','PRESETS_STORAGE_FAILED','INVALID_EQUIPMENT_CONFIG'].includes(error.code)?error.message:'Unexpected connection failure. Check the selected source and retry.'}}),'application/json');
    if(request.method==='GET'&&assets[path]){
      try{
        // Roster edits take effect on refresh; this never contacts equipment.
        if(path==='/equipment-config.mjs')await syncEquipment();
        if(path==='/lcd-icons.mjs')syncLcdIcons();
        const [name,type]=assets[path];reply(200,readFileSync(new URL('../web/'+name,import.meta.url)),type);
      }catch(error){failure(503,error);}return;
    }
    if(path==='/api/source'&&request.method==='GET'){reply(200,JSON.stringify(sourceInfo()),'application/json');return;}
    if(path==='/api/history'&&request.method==='GET'){try{reply(200,JSON.stringify(await history.read()),'application/json');}catch(error){failure(503,error);}return;}
    if(path==='/api/presets'&&request.method==='GET'){try{reply(200,JSON.stringify(await presets.read()),'application/json');}catch(error){failure(503,error);}return;}
    if(['/api/debug/inventory','/api/debug/log','/api/debug/bundle'].includes(path)&&request.method==='GET'){
      const data=debug();const value=path.endsWith('/inventory')?{capturedAt:data.capturedAt,source:data.source,inventory:data.inventory}:path.endsWith('/log')?{capturedAt:data.capturedAt,source:data.source,log:data.log}:data;
      reply(200,JSON.stringify(value),'application/json');return;
    }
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
      let ownsCommand=false,bodyDeadline;
      try{
        if(!real)throw new ConnectionError('NOT_CONNECTED','Connect to a gun first');
        if(updater.active())throw new ConnectionError('UPDATE_IN_PROGRESS','Finish firmware updates before sending controls');
        if(real.controlVersion!==4||!real.controlReady43)throw new ConnectionError('UPGRADE_REQUIRED','Install firmware 4.8 with the fifteen-player policy for game controls');
        if((request.headers['content-type']??'').split(';')[0].trim().toLowerCase()!==CONTROL_MIME)throw new ConnectionError('INVALID_REQUEST','Packed control content type required');
        if(commandBusy)throw new ConnectionError('COMMAND_PENDING','A command is already pending');commandBusy=true;ownsCommand=true;
        const source=real,epoch=connectionGeneration,modeEpoch=auto.generation,mainPlayer=source.mainPlayer,mainTerm=source.mainTerm;
        bodyDeadline=setTimeout(()=>request.destroy(new ConnectionError('COMMAND_BODY_TIMEOUT','Incomplete command body expired; nothing was sent')),3000);
        const chunks=[];let length=0;for await(const chunk of request){length+=chunk.length;if(length>148){reply(413,'Control frame too large');return;}chunks.push(chunk);}
        clearTimeout(bodyDeadline);bodyDeadline=null;
        if(real!==source||connectionGeneration!==epoch||auto.generation!==modeEpoch||source.controlVersion!==4||!source.controlReady43||source.mainPlayer!==mainPlayer||source.mainTerm!==mainTerm||updater.active())throw new ConnectionError('SOURCE_CHANGED','Source or Main changed while receiving the command; nothing was sent');
        const bytes=Buffer.concat(chunks,length);let command;
        try{command=decodeCommand(bytes);if(command.version!==4)throw new Error('Use LGC4 controls');}catch(error){throw new ConnectionError('INVALID_REQUEST',error.message);}
        if(command.mainPlayer!==mainPlayer||command.mainTerm!==mainTerm)throw new ConnectionError('SOURCE_CHANGED','The command was prepared for a different Main; nothing was sent');
        commandSending=true;
        clearPoll();
        const result=source.usb?await source.usb.request(path,{method:'POST',body:bytes}):await requestHost(source,path,{method:'POST',body:bytes});
        if(real!==source||connectionGeneration!==epoch||source.mainPlayer!==mainPlayer||source.mainTerm!==mainTerm)throw new ConnectionError('SOURCE_CHANGED','Source or Main changed while sending the command; it was not repeated');
        clearPoll();reply(result.status,result.text,'application/json');
      }catch(error){failure(['INVALID_REQUEST','UPGRADE_REQUIRED'].includes(error.code)?400:502,error);}
      finally{clearTimeout(bodyDeadline);if(ownsCommand)commandBusy=commandSending=false;}
      return;
    }
    let body='';
    if(modifying){let bytes=0;for await(const chunk of request){bytes+=chunk.length;body+=chunk;if(bytes>(path==='/api/history'?65536:path==='/api/presets'?2048:path==='/api/ota/fleet'?2048:512)){reply(413,'Request too large');return;}}}
    if(path==='/api/history'&&modifying){try{reply(200,JSON.stringify(await history.append(JSON.parse(body))),'application/json');}catch(error){failure(400,error);}return;}
    if(path==='/api/presets'&&modifying){try{
      let input;try{input=JSON.parse(body);}catch{throw new ConnectionError('PRESETS_INVALID','Invalid preset JSON');}
      reply(200,JSON.stringify(await presets.change(input)),'application/json');
    }catch(error){failure(error.code==='PRESETS_STORAGE_FAILED'?503:400,error);}return;}
    if(path==='/api/usb/record'&&modifying){
      try{reply(200,JSON.stringify(await usbRecords.record(JSON.parse(body))),'application/json');}
      catch(error){failure(['USB_PORT_MISSING','USB_CHANGED'].includes(error.code)?409:400,error);}return;
    }
    if(path==='/api/ota/fleet'&&modifying){try{if(commandBusy)throw new ConnectionError('COMMAND_PENDING','Finish the pending command before updating firmware');if(!real)throw new ConnectionError('NOT_CONNECTED','Connect to the main gun first');const input=JSON.parse(body);
      if(real.diagnosticOnly&&(input.repairMain!==true||input.expectedHostPlayer!==real.player||input.keys?.length!==1||input.keys[0]!=='gun:'+real.player))throw new ConnectionError('MONITORING_UNAVAILABLE','Only the identified Main can be repaired while its feed is unavailable');
      if(!updater.active()){updateSource=real;clearPoll();}reply(202,JSON.stringify(await updater.start(input)),'application/json');}catch(error){failure(502,error);}return;}
    if(path==='/api/ota/stop'&&modifying){try{reply(200,JSON.stringify(await updater.stop(JSON.parse(body))),'application/json');}catch(error){failure(409,error);}return;}
    if(path==='/api/ota/clear'&&modifying){try{reply(200,JSON.stringify(updater.clearFailures()),'application/json');}catch(error){failure(409,error);}return;}
    if(modifying&&updater.active()){failure(409,new ConnectionError('UPDATE_IN_PROGRESS','Finish the firmware update before changing connections or sending controls'));return;}
    if(path==='/api/follow-main'&&modifying){
      try{
        if(commandBusy)throw new ConnectionError('COMMAND_PENDING','Finish the Main-selection request before rediscovery');
        const input=JSON.parse(body),validId=id=>Number.isInteger(id)&&id>=1&&id<=15,validTerm=term=>Number.isInteger(term)&&term>=1&&term<=0xffffffff;
        if(!validId(input.previousMain)||!validId(input.mainPlayer)||input.previousMain===input.mainPlayer||!validTerm(input.previousTerm)||input.previousTerm===0xffffffff||input.mainTerm!==input.previousTerm+1)throw new ConnectionError('INVALID_MAIN_SCOPE','Invalid selected Main generation');
        if(!real||!((real.mainPlayer===input.previousMain&&real.mainTerm===input.previousTerm)||(real.mainPlayer===input.mainPlayer&&real.mainTerm===input.mainTerm)))throw new ConnectionError('SOURCE_CHANGED','Main changed before rediscovery; selection was not repeated');
        const kind=real.kind;auto.stop();
        if(kind==='gun'||kind==='usb'){
          real.expectedMainPlayer=input.mainPlayer;real.expectedMainTerm=input.mainTerm;real.controlReady43=false;clearPoll();
          reply(200,JSON.stringify(sourceInfo()),'application/json');
        }else{disconnect();reply(200,JSON.stringify(auto.configure({mode:'home',origin:'',confirmReset:false,expectedHostPlayer:input.mainPlayer,expectedMainTerm:input.mainTerm,refresh:true})),'application/json');}
      }catch(error){failure(409,error);}return;
    }
    if(path==='/api/refresh'&&modifying){try{const input=body?JSON.parse(body):{};reply(200,JSON.stringify(auto.configure({...auto.options,confirmReset:input.confirmReset??auto.options.confirmReset,refresh:true})),'application/json');}catch(error){failure(409,error);}return;}
    if(commandBusy&&modifying&&['/api/connect','/api/refresh','/api/disconnect','/api/control','/api/match'].includes(path)){failure(409,new ConnectionError('COMMAND_PENDING','Finish the pending command before changing source'));return;}
    if(path==='/api/connect'&&modifying){
      try {
        const input=JSON.parse(body);
        if(input.mode!==undefined){reply(200,JSON.stringify(auto.configure(input)),'application/json');return;}
        if(!['wifi','usb'].includes(input.transport??'wifi'))throw new ConnectionError('INVALID_TRANSPORT','Choose Wi-Fi or USB');
        auto.stop();disconnect();const epoch=connectionGeneration;
        await establish(input,()=>epoch===connectionGeneration,false);
        reply(200,JSON.stringify({...sourceInfo(),connected:true}),'application/json');
      }catch(error){failure(502,error);}
      return;
    }
    if(path==='/api/disconnect'&&modifying){auto.stop();disconnect();reply(200,'Disconnected');return;}
    const allowed=((path==='/api/devices'||path==='/api/result')&&request.method==='GET')||(['/api/control','/api/match','/api/maintenance','/api/config'].includes(path)&&modifying);
    if(!allowed){reply(404,'Not found');return;}
    if(!real){const state=auto.snapshot();failure(503,new ConnectionError(state.status==='searching'?'CONNECTION_PENDING':'NOT_CONNECTED',
      state.status==='searching'?'Auto is checking available equipment':'No equipment connection'));return;}
    if(path==='/api/devices'){
      const paused=monitorPause();if(paused){clearPoll();failure(503,paused);return;}
    }
    try{
      if(modifying)clearPoll();
      const options={method:request.method,body:modifying?body:undefined};
      const result=path==='/api/devices'?await readPoll():real.usb?await real.usb.request(path,options):await requestHost(real,path,options);
      if(path==='/api/devices'){
        const paused=monitorPause();if(paused){clearPoll();failure(503,paused);return;}
      }else if(path!=='/api/result')clearPoll();
      reply(result.status,result.text,'application/json');
    }
    catch(error){failure(502,error);}
  });
  server.on('close',()=>{auto.stop();updater.close();disconnect();ota.close();});
  return server;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  let hostPlayer=1;
  try{const config=readFileSync(new URL('../config/secrets.h',import.meta.url),'utf8');const match=config.match(/^\s*#define\s+LASERGAME_HOST_PLAYER\s+([1-9]|1[0-5])\s*$/m);if(match)hostPlayer=Number(match[1]);}catch{}
  let initialUpdateJob=null;
  if(process.env.LASERGAME_RESTORE_OUTCOME){try{const text=readFileSync(process.env.LASERGAME_RESTORE_OUTCOME,'utf8');if(text.length<=65536)initialUpdateJob=JSON.parse(text);}catch{}}
  createPreviewServer({hostPlayer,initialUpdateJob}).listen(8766,'127.0.0.1',()=>console.log('LaserGame console · http://127.0.0.1:8766 · Auto selects available equipment'));
}
