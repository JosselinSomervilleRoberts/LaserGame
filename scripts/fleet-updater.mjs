import {setTimeout as pause} from 'node:timers/promises';
import {readFileSync} from 'node:fs';
import {createHash,randomInt} from 'node:crypto';
import {planUpdates,canUpdate} from '../web/updates.mjs';
import {requestHost,ConnectionError} from './real-source.mjs';
import {firmwareImage,configuredPassword} from './ota-source.mjs';
import {namedCommand,decodeCommand,CONTROL_MIME} from '../web/control-wire.mjs';

function hostFirmware(data){
  const device=data.devices?.find(d=>d.kind==='gun'&&d.id===data.hostPlayer);
  if(Number.isInteger(device?.firmwareCode)&&device.firmwareCode>=100&&device.firmwareCode<=65535)return device.firmwareCode;
  const version=typeof data.firmware==='string'&&/^(\d+)\.(\d{1,2})$/.exec(data.firmware);
  const code=version?Number(version[1])*100+Number(version[2]):null;
  return Number.isInteger(code)&&code>=100&&code<=65535?code:null;
}
function validUpdateKeys(keys){
  return Array.isArray(keys)&&keys.length>0&&keys.length<=48&&new Set(keys).size===keys.length&&Array.from(keys).every(key=>{
    const match=typeof key==='string'&&/^(gun|target):([1-9]\d{0,2})$/.exec(key);
    return match&&match[0]===key&&Number(match[2])<=(match[1]==='gun'?15:254);
  });
}
function readyGameScope(data){
  if(data.meta?.descriptorKnown!==true)return null;
  if(typeof data.meta.gameId!=='string'||!/^[a-fA-F0-9]{16}$/.test(data.meta.gameId)||/^0{16}$/.test(data.meta.gameId)||typeof data.meta.gameEnded!=='boolean')
    throw new ConnectionError('INVALID_RESPONSE','Main returned invalid game identity during update readiness');
  return {id:data.meta.gameId,ended:data.meta.gameEnded};
}

// Only a verified self-image introducing AP43 may advance the pinned authority.
// Receiver jobs, arbitrary claims and a second advance remain source changes.
export function confirmedPolicyMigration(report,job,device){
  return job?.migrationPending===true&&Number.isInteger(job.sourceFirmware)&&job.sourceFirmware>=100&&job.sourceFirmware<403&&
    Number.isInteger(job.expectedMainFirmware)&&job.expectedMainFirmware>=403&&job.expectedMainFirmware<=65535&&Number.isInteger(job.term)&&job.term>=1&&job.term<0xffffffff&&
    device?.kind==='gun'&&device.id===job.hostPlayer&&Number.isInteger(device.token)&&device.token>0&&device.token<=0xffffff&&
    report?.mainPlayer===job.hostPlayer&&report.mainTerm===job.term+1&&
    report.relay?.state===5&&report.relay.token===device.token&&report.lastFlashToken===device.token&&
    report.device?.kind==='gun'&&report.device.id===job.hostPlayer&&report.device.online===true&&
    report.device.firmwareCode===job.expectedMainFirmware&&report.device.lastFlashToken===device.token;
}

// Laptop sends images to main once, never directly to receivers.
export class FleetUpdater {
  constructor({request=requestHost,image=firmwareImage,read=readFileSync,wait=pause,binary=()=>false,onVerifiedMain=()=>{},now=()=>performance.now(),initialJob=null}={}) {
    this.request=request;this.image=image;this.read=read;this.wait=wait;
    this.job=null;this.starting=false;this.closed=false;
    this.binary=binary;this.binaryChunks=false;this.cacheReports=false;this.cacheStarted=false;
    this.onVerifiedMain=onVerifiedMain;this.dispatchManifest=false;this.dispatchMemory49=false;
    this.now=now;
    this.lastBuildNonce=0;
    this.stopRequested=false;this.password='';this.lastOutcome=null;
    if(initialJob&&['failed','cancelled','complete'].includes(initialJob.state)&&Array.isArray(initialJob.devices)&&initialJob.devices.length<=48){
      this.job=structuredClone(initialJob);const device=this.job.devices[this.job.index];
      if(this.job.state==='failed'&&this.job.error==='Cannot journal update job'&&device?.state==='failed'&&!device.token){
        const error=this.storageError(device.kind,device.id);this.job.error=device.error=error.message;this.job.errorCode=error.code;
        delete this.job.waitReason;
      }
    }
  }
  active(){return this.starting||!!(this.job&&!['complete','failed','cancelled','cache-ready'].includes(this.job.state));}
  status(){return this.job??{state:'idle',...(this.lastOutcome?{lastOutcome:this.lastOutcome}:{})};}
  checkStop(){if(this.stopRequested)throw Object.assign(new Error('Stopped by operator'),{code:'OTA_STOPPED'});}
  async stop(scope={}){
    if(!this.active())return this.status();
    if(this.job&&(scope.expectedHostPlayer!==this.job.hostPlayer||scope.expectedMainTerm!==this.job.term))throw new ConnectionError('SOURCE_CHANGED','Update selection changed; nothing cancelled');
    if(this.job&&scope.expectedJobId!==this.job.jobId)throw new ConnectionError('SOURCE_CHANGED','A newer batch is running; nothing cancelled');
    this.stopRequested=true;if(this.job){this.job.stopRequested=true;this.job.stopDetail='Stopping after the current device; flashing is not interrupted';}
    const device=this.starting?null:this.job?.devices?.[this.job.index];
    if(device?.token){try{const report=await this.relayReport(device);
      if(report.relayCancel===true&&report.relay.state===1)await this.post('/api/relay',{token:device.token},this.password);
    }catch(error){if(this.job)this.job.stopDetail='Queue stopped; active receiver must settle: '+error.message;}}
    return this.status();
  }
  clearFailures(){
    if(this.active())throw new ConnectionError('OTA_BUSY','Stop or finish the active update first');
    if(this.job)this.lastOutcome={hostPlayer:this.job.hostPlayer,term:this.job.term,state:this.job.state,devices:structuredClone(this.job.devices??[]),error:this.job.error};
    this.job=null;return this.status();
  }
  async snapshot(deadline=Infinity,attempts=5){
    for(let attempt=0;attempt<attempts;++attempt){
      if(this.now()>=deadline)throw new ConnectionError('UPDATE_REPORTS_TIMEOUT','Main status did not settle before the readiness deadline');
      try{
        const r=await this.request({},'/api/devices');
        if(r.status===503)throw new ConnectionError('HOST_BUSY','Main full status is temporarily busy');
        if(r.status!==200)throw new ConnectionError('HTTP_ERROR','Main rejected full status (HTTP '+r.status+')');
        let data;try{data=JSON.parse(r.text);}catch{throw new ConnectionError('INVALID_RESPONSE','Main returned malformed full status');}
        if(!Array.isArray(data?.devices)||data.devices.length>48)throw new ConnectionError('INVALID_RESPONSE','Main returned invalid full status');
        return data;
      }
      catch(error){if(attempt===attempts-1||!['HOST_BUSY','TIMEOUT','NETWORK_UNREACHABLE'].includes(error.code))throw error;if(this.now()>=deadline)throw error;await this.wait(Math.min(200,deadline-this.now()));this.checkOpen();}
    }
  }
  reportsUnavailable(keys){
    const labels=keys.map(key=>{const [kind,id]=key.split(':');return (kind==='gun'?'Gun ':'Target ')+id;});
    return new ConnectionError('UPDATE_REPORTS_UNAVAILABLE','Fresh update reports are unavailable for '+labels.join(', ')+'. No firmware was dispatched to these devices. Wait for their reports, then retry explicitly.');
  }
  async readinessSnapshot(budget,keys){
    for(;;){
      if(this.stopRequested)throw new ConnectionError('OTA_STOPPED','Update stopped; no firmware was dispatched');
      if(this.closed)throw new ConnectionError('OTA_CLOSED','Updater closed; no firmware was dispatched');
      const remaining=budget.deadline-this.now();if(remaining<=0||budget.samples>=60)throw this.reportsUnavailable(keys);
      ++budget.samples;const timer=new AbortController();
      try{return await Promise.race([this.snapshot(budget.deadline,1),pause(remaining,undefined,{signal:timer.signal}).then(()=>{throw this.reportsUnavailable(keys);})]);}
      catch(error){if(this.closed)throw new ConnectionError('OTA_CLOSED','Updater closed; no firmware was dispatched');if(!['HOST_BUSY','TIMEOUT','NETWORK_UNREACHABLE','CONNECTION_REFUSED','UPDATE_REPORTS_TIMEOUT'].includes(error.code))throw error;}
      finally{timer.abort();}
      if(this.now()>=budget.deadline||budget.samples>=60)throw this.reportsUnavailable(keys);
      await this.wait(Math.min(500,budget.deadline-this.now()));
    }
  }
  async readyPlan(data,keys,options={},budget={deadline:this.now()+30000,samples:1}){
    if(!validUpdateKeys(keys))throw new ConnectionError('INVALID_SELECTION','Select valid, unique gun/target IDs');
    if(!Number.isInteger(data?.hostPlayer)||data.hostPlayer<1||data.hostPlayer>15||!Number.isInteger(data.mainPlayer)||data.mainPlayer<1||data.mainPlayer>15||!Number.isInteger(data.mainTerm)||data.mainTerm<1||data.mainTerm>0xffffffff)
      throw new ConnectionError('INVALID_HOST','No valid Main identity or generation report');
    const scope={host:data.hostPlayer,main:data.mainPlayer,term:data.mainTerm};let game=budget.game??readyGameScope(data),pending=keys;budget.game=game;
    for(;;){
      if(this.stopRequested)throw new ConnectionError('OTA_STOPPED','Update stopped; no firmware was dispatched');if(this.closed)throw new ConnectionError('OTA_CLOSED','Updater closed; no firmware was dispatched');
      if(data.hostPlayer!==scope.host||data.mainPlayer!==scope.main||data.mainTerm!==scope.term)
        throw new ConnectionError('SOURCE_CHANGED','Main or API host changed during update readiness; no firmware was dispatched');
      const currentGame=readyGameScope(data);
      if(game&&(!currentGame||currentGame.id!==game.id||currentGame.ended!==game.ended))
        throw new ConnectionError('SOURCE_CHANGED','Game changed during update readiness; no firmware was dispatched');
      if(!game&&currentGame)budget.game=game=currentGame;
      if(!Array.isArray(data.devices)||data.devices.length>48)throw new ConnectionError('INVALID_RESPONSE','Main returned invalid equipment reports');
      if(currentGame&&!currentGame.ended||data.devices.some(d=>d.kind==='gun'&&d.online&&d.playing))
        throw new ConnectionError('UPDATE_GAME_ACTIVE','Stop the match before preparing updates; no firmware was dispatched');
      pending=keys.filter(key=>{
        const [kind,text]=key.split(':'),id=Number(text),device=data.devices.find(d=>d.kind===kind&&d.id===id);
        return !device||!canUpdate(device)||!Number.isInteger(device.firmwareCode)||device.firmwareCode<100||device.firmwareCode>65535||
          !options.allowSynchronization&&device.controlReady===false&&!(options.allowLocalMain&&kind==='gun'&&id===scope.main);
      });
      if(this.now()>=budget.deadline)throw this.reportsUnavailable(pending.length?pending:keys);
      if(!pending.length)return {data,plan:planUpdates(data.devices,keys,scope.main,options)};
      if(budget.samples>=60)throw this.reportsUnavailable(pending);
      await this.wait(Math.min(500,budget.deadline-this.now()));
      try{data=await this.readinessSnapshot(budget,pending);}
      catch(error){if(!['HOST_BUSY','TIMEOUT','NETWORK_UNREACHABLE','CONNECTION_REFUSED','UPDATE_REPORTS_TIMEOUT'].includes(error.code))throw error;if(budget.samples>=60||this.now()>=budget.deadline)throw this.reportsUnavailable(pending);}
    }
  }
  async readRelay(scopeOnly=false){
    const compact=scopeOnly&&this.dispatchMemory49;
    const r=await this.request({},compact?'/api/relay?scope=1':'/api/relay');
    if(r.status===404)throw new ConnectionError('OTA_STATUS_REQUIRED','Update Main firmware first: this gun does not provide the small /api/relay update-status endpoint');
    if(r.status===503)throw new ConnectionError('HOST_BUSY','Main update status is temporarily busy');
    if(r.status!==200)throw new ConnectionError('HTTP_ERROR','Main rejected update status (HTTP '+r.status+')');
    let report;try{report=JSON.parse(r.text);}catch{throw new ConnectionError('INVALID_RELAY_RESPONSE','Main returned malformed update status');}
    if(compact&&report?.dispatchMemory49!==true)throw new ConnectionError('INVALID_RELAY_RESPONSE','Main did not confirm compact dispatch status');
    const uint=(value,max)=>Number.isInteger(value)&&value>=0&&value<=max;
    if(!report||!Number.isInteger(report.mainPlayer)||report.mainPlayer<1||report.mainPlayer>15||!Number.isInteger(report.mainTerm)||report.mainTerm<1||report.mainTerm>0xffffffff)throw new ConnectionError('SOURCE_CHANGED','Main changed during upload; outcome needs inspection');
    const relay=report.relay,d=report.device;
    if(!uint(report.lastFlashToken,0xffffff)||!relay||!uint(relay.token,0xffffff)||!uint(relay.state,5)||!uint(relay.sent,900000)||!uint(relay.bytes,900000)||relay.sent>relay.bytes||!(relay.error===null||typeof relay.error==='string'))throw new ConnectionError('INVALID_RELAY_RESPONSE','Main returned invalid relay progress');
    if(report.binaryCache===true){const c=report.cache;if(!c||typeof c.receiving!=='boolean'||typeof c.initializing!=='boolean'||!uint(c.total,900000)||!uint(c.received,c.total)||typeof c.error!=='string')throw new ConnectionError('INVALID_RELAY_RESPONSE','Main returned invalid cache status');}
    if(report.dispatchImageGuard!==undefined&&typeof report.dispatchImageGuard!=='boolean')throw new ConnectionError('INVALID_RELAY_RESPONSE','Main returned an invalid image-guard capability');
    if(report.cachedImages!==undefined){
      if(!report.cachedImages||typeof report.cachedImages!=='object')throw new ConnectionError('INVALID_RELAY_RESPONSE','Main returned invalid cached image identities');
      for(const kind of ['gun','target']){const image=report.cachedImages[kind];if(image!==null&&(!image||!uint(image.size,900000)||image.size<4096||typeof image.md5!=='string'||!/^[a-fA-F0-9]{32}$/.test(image.md5)))throw new ConnectionError('INVALID_RELAY_RESPONSE','Main returned an invalid cached role image');}
    }
    if(report.memory!==undefined){const m=report.memory;if(!m||!uint(m.heap,81920)||!uint(m.maxBlock,m.heap)||!uint(m.monitorBytes,5910))throw new ConnectionError('INVALID_RELAY_RESPONSE','Main returned invalid memory measurements');}
    if(report.buildIdentity!==undefined&&typeof report.buildIdentity!=='boolean'||report.runningImageRelay!==undefined&&typeof report.runningImageRelay!=='boolean')throw new ConnectionError('INVALID_RELAY_RESPONSE','Invalid build capabilities');
    if(report.buildNonce!==undefined&&!uint(report.buildNonce,65535))throw new ConnectionError('INVALID_RELAY_RESPONSE','Invalid build nonce');
    if(report.runningImage!==undefined&&report.runningImage!==null){const m=report.runningImage;if(!m||!uint(m.size,900000)||m.size<4096||typeof m.md5!=='string'||!/^[a-fA-F0-9]{32}$/.test(m.md5))throw new ConnectionError('INVALID_RELAY_RESPONSE','Invalid running image manifest');}
    if(d!==null&&(!d||!['gun','target'].includes(d.kind)||!Number.isInteger(d.id)||d.id<1||d.id>(d.kind==='gun'?15:254)||typeof d.online!=='boolean'||!uint(d.firmwareCode,65535)||!uint(d.lastFlashToken,0xffffff)))throw new ConnectionError('INVALID_RELAY_RESPONSE','Main returned an invalid receiver identity');
    return report;
  }
  async readBuilds(scope=this.job,nonce=0,password='',target=0){
    const r=await this.request(password?{password}:{},'/api/builds'+(nonce?'?nonce='+nonce+(target?'&target='+target:''):''));
    if(r.status!==200)throw new ConnectionError(r.status===409?'BUILD_PROBE_BUSY':r.status===503?'HOST_BUSY':'BUILD_IDENTITY_REQUIRED','Main build identity unavailable');
    let data;try{data=JSON.parse(r.text);}catch{throw new ConnectionError('INVALID_BUILD_REPORT','Malformed firmware build report');}
    if(data.hostPlayer!==scope.hostPlayer||data.mainPlayer!==scope.hostPlayer||data.mainTerm!==scope.term||data.requestId!==nonce||!Array.isArray(data.builds)||data.builds.length>15)throw new ConnectionError('SOURCE_CHANGED','Build report authority changed');
    const seen=new Set();for(const b of data.builds){if(b.kind!==(target?'target':'gun')||!Number.isInteger(b.id)||b.id<1||b.id>(target?254:15)||target&&b.id!==target||seen.has(b.id)||!Number.isInteger(b.firmwareCode)||b.firmwareCode<0||b.firmwareCode>65535||(b.fingerprint===null?b.ageMs!==null:typeof b.fingerprint!=='string'||!/^[a-fA-F0-9]{16}$/.test(b.fingerprint)||!Number.isInteger(b.ageMs)||b.ageMs<0||b.ageMs>=6000))throw new ConnectionError('INVALID_BUILD_REPORT','Invalid device build identity');seen.add(b.id);}
    return data;
  }
  async probeBuilds(scope,password,ids,target=0){
    let nonce;do{nonce=randomInt(1,65536);}while(nonce===this.lastBuildNonce);this.lastBuildNonce=nonce;let result;
    for(let attempt=0;attempt<10;attempt++){
      try{result=await this.readBuilds(scope,nonce,password,target);}catch(error){if(!['BUILD_PROBE_BUSY','HOST_BUSY','TIMEOUT','NETWORK_UNREACHABLE','CONNECTION_REFUSED'].includes(error.code)||attempt===9)throw error;await this.wait(400);this.checkOpen();continue;}
      if(ids.every(id=>result.builds.some(b=>b.id===id&&b.fingerprint)))break;
      if(attempt<9){await this.wait(300);this.checkOpen();}
    }
    if(!result)throw new ConnectionError('BUILD_PROBE_BUSY','Main build probe did not become available');return result;
  }
  async selectedBuilds(scope,password,plan,images,devices){
    const guns=plan.filter(d=>d.kind==='gun'&&images.some(i=>i.kind==='gun'&&i.buildIdentity)).map(d=>d.id);
    const result=guns.length?await this.probeBuilds(scope,password,guns):{builds:[]};
    const image=images.find(i=>i.kind==='target'&&i.buildIdentity);
    if(image)for(const d of plan.filter(d=>d.kind==='target')){
      // An older label cannot be current: don't spend a probe timeout on it.
      if(!devices.some(peer=>peer.kind==='target'&&peer.id===d.id&&peer.firmwareCode===image.firmwareCode))continue;
      const report=await this.probeBuilds(scope,password,[d.id],d.id);result.builds.push(...report.builds);
    }
    return result;
  }
  async relayReport(device,scopeOnly=false){
    const report=await this.readRelay(scopeOnly),{relay,device:d}=report;
    if(report.mainPlayer!==this.job.hostPlayer)throw new ConnectionError('SOURCE_CHANGED','Main changed during upload; outcome needs inspection');
    if(device&&(relay.token!==device.token||relay.state===0||d!==null&&(d.kind!==device.kind||d.id!==device.id)))throw new ConnectionError('UPDATE_JOB_CHANGED','Main lost or replaced this receiver update job; outcome unknown');
    if(report.mainTerm!==this.job.term){
      if(!confirmedPolicyMigration(report,this.job,device))throw new ConnectionError('SOURCE_CHANGED','Main changed during upload; outcome needs inspection');
      this.job.migrationFromTerm=this.job.term;this.job.term=report.mainTerm;this.job.migrationPending=false;
    }
    return report;
  }
  async repairSnapshot(input){
    const id=input.expectedHostPlayer;
    if(input.repairMain!==true||!Number.isInteger(id)||id<1||id>15||input.keys.length!==1||input.keys[0]!=='gun:'+id||input.recoverGun!==undefined)throw new ConnectionError('INVALID_SELECTION','Main repair requires exactly the freshly discovered Main gun');
    const report=await this.readRelay(),d=report.device;
    if(report.mainPlayer!==id||d?.kind!=='gun'||d.id!==id||!d.online||d.firmwareCode<403||!report.lastFlashToken||d.lastFlashToken!==report.lastFlashToken||report.binaryCache!==true||report.cache.receiving||report.cache.initializing||report.cache.error||[1,2,3].includes(report.relay.state))throw new ConnectionError('MAIN_REPAIR_UNVERIFIED','Main repair needs an idle, identified 4.3 Main and its exact self-flash report');
    // This is identity evidence only, not a replacement gameplay snapshot.
    return {hostPlayer:id,mainPlayer:id,mainTerm:report.mainTerm,devices:[d],repairReport:report};
  }
  async synchronizeUpdates(data,keys,password){
    // The current API Main self-flashes locally, not through a radio command.
    // Its own radio ACK observation can be stale on older builds; keep every
    // remote receiver's reconciliation and all HTTP identity/scope checks.
    const wanted=data.devices.filter(d=>keys.includes(d.kind+':'+d.id)&&d.controlReady===false&&
      !(data.hostPlayer===data.mainPlayer&&d.kind==='gun'&&d.id===data.hostPlayer));
    if(!wanted.length)return data;
    const capability=await this.readRelay();
    if(capability.reconcileUpdates!==true)throw new ConnectionError('MAIN_SYNC_UPDATE_REQUIRED','Main needs the update-synchronization fix first');
    for(const device of wanted){
      this.checkStop();
      const reply=await this.post('/api/reconcile',{kind:device.kind,id:device.id,main:data.mainPlayer,term:data.mainTerm},password);
      if(reply.hostPlayer!==data.hostPlayer||!Number.isInteger(reply.mainTerm)||reply.mainTerm<data.mainTerm||reply.mainTerm>0xffffffff)throw new ConnectionError('SOURCE_CHANGED','Invalid synchronization authority reply');
      let synchronized=false;
      for(let attempt=0;attempt<24;attempt++){
        await this.wait(250);this.checkStop();this.checkOpen();const fresh=await this.snapshot();this.checkStop();
        if(fresh.hostPlayer!==data.hostPlayer||fresh.mainPlayer!==data.mainPlayer||fresh.mainTerm!==reply.mainTerm)throw new ConnectionError('SOURCE_CHANGED','Main changed during update synchronization');
        data=fresh;const current=fresh.devices.find(d=>d.kind===device.kind&&d.id===device.id);
        if(current?.controlReady===true){synchronized=true;break;}
      }
      if(!synchronized)throw new ConnectionError('UPDATE_SYNC_TIMEOUT',`${device.kind==='gun'?'Gun':'Target'} ${device.id} did not acknowledge Main; no receiver firmware was dispatched`);
    }
    return data;
  }
  powerScope411(data){
    if(data.hostPlayer!==this.job.hostPlayer||data.mainPlayer!==this.job.hostPlayer||data.mainTerm!==this.job.term)
      throw new ConnectionError('SOURCE_CHANGED','Main changed during update power control; no command repeated');
    const game=readyGameScope(data),previous=this.job.powerGame411;
    if(game&&!game.ended||data.devices?.some(d=>d.kind==='gun'&&d.online&&d.playing)||
       previous&&(!game||game.id!==previous.id||game.ended!==previous.ended))
      throw new ConnectionError('SOURCE_CHANGED','Game changed during update power control; no command repeated');
    if(!previous&&game)this.job.powerGame411=game;
    return data;
  }
  async updateControl411(kind,enabled,device=null,cleanup=false){
    this.checkOpen();if(!cleanup)this.checkStop();
    const requestId=randomInt(1,0xffffffff),bytes=namedCommand(kind,{version:4,mainPlayer:this.job.hostPlayer,mainTerm:this.job.term,
      requestId,enabled,...(device?{deviceKind:device.kind,deviceId:device.id}:{})}),command=decodeCommand(bytes);
    const response=await this.request({},'/api/command',{method:'POST',body:bytes,headers:{'Content-Type':CONTROL_MIME}});
    let ack;try{ack=JSON.parse(response.text);}catch{throw new ConnectionError('UPDATE_POWER_UNCONFIRMED','Power command reply was unreadable; no command repeated');}
    const bound=ack.version===4&&ack.requestId===command.requestId&&ack.status===response.status;
    if(!bound||response.status!==200||ack.code!==0||!Number.isInteger(ack.revision)||ack.revision<1||ack.revision>0xffffff){
      const error=new ConnectionError('UPDATE_POWER_UNCONFIRMED','Update power control was not fully acknowledged; no command repeated');
      throw error;
    }
    return ack;
  }
  async confirmedPower411(keys,enabled,cleanup=false){
    const deadline=this.now()+5000;
    for(let attempt=0;attempt<11;attempt++){
      this.checkOpen();if(!cleanup)this.checkStop();const data=this.powerScope411(await this.snapshot());
      if(keys.every(key=>data.devices.some(d=>d.kind+':'+d.id===key&&d.online&&d.statusFresh!==false&&d.lowPower===enabled)))return data;
      if(this.now()>=deadline||attempt===10)break;
      await this.wait(Math.min(500,deadline-this.now()));
    }
    throw new ConnectionError('UPDATE_POWER_UNCONFIRMED','Power ACK received, but fresh equipment power reports are incomplete; no command repeated');
  }
  async updatePower411(enabled,cleanup=false,only=null){
    // Automatic OTA standby never changes a gun, including the API Main.
    if(only&&only.kind!=='target')return;
    let data=this.powerScope411(await this.snapshot());this.job.power??={};
    const restoring=cleanup&&!enabled?this.job.power.standbyTargets??[]:[];
    if(restoring.length){
      const deadline=this.now()+30000;
      for(let attempt=0;;++attempt){
        const missing=restoring.filter(key=>!data.devices.some(d=>d.kind+':'+d.id===key&&d.online&&d.statusFresh!==false&&(d.lowPower===false||d.firmwareCode>=410&&d.controlReady!==false)));
        if(!missing.length)break;
        if(attempt>=60||this.now()>=deadline)throw new ConnectionError('UPDATE_POWER_UNCONFIRMED','Normal-power restoration lacks fresh reports for '+missing.join(', '));
        await this.wait(Math.min(500,deadline-this.now()));this.checkOpen();data=this.powerScope411(await this.snapshot());
      }
    }
    const candidates=data.devices.filter(d=>d.kind==='target'&&d.online&&(!only||d.id===only.id)&&(!restoring.length||restoring.includes(d.kind+':'+d.id)));
    const eligible=candidates.filter(d=>{
      const selected=this.job.devices.find(p=>p.kind==='target'&&p.id===d.id);
      // Old paired builds can disappear when only their target sleeps. Do not
      // enable standby until an exact current-build skip or verified upgrade.
      const safeStandby=d.paired===0||d.paired===false||selected?.state==='skipped'||selected?.receiptVerified===true;
      return d.firmwareCode>=410&&d.statusFresh!==false&&d.controlReady!==false&&(!enabled||safeStandby);
    });
    this.job.power.skipped=candidates.filter(d=>!eligible.includes(d)).map(d=>d.kind+':'+d.id);
    const keys=eligible.map(d=>d.kind+':'+d.id),needed=eligible.filter(d=>d.lowPower!==enabled);
    const confirmedKeys=restoring.length?restoring:keys;
    if(enabled)this.job.power.standbyTargets=[...new Set([...(this.job.power.standbyTargets??[]),...keys])];
    if(!needed.length){if(restoring.length)await this.confirmedPower411(confirmedKeys,false,cleanup);this.job.power[enabled?'onConfirmed':'offConfirmed']=[...new Set([...(this.job.power[enabled?'onConfirmed':'offConfirmed']??[]),...confirmedKeys])];return data;}
    this.checkOpen();if(!cleanup)this.checkStop();this.job.state=enabled?'power-on':'power-off';
    for(const device of needed){
      this.checkOpen();if(!cleanup)this.checkStop();const current=this.powerScope411(await this.snapshot());
      if(current.devices.some(d=>d.kind===device.kind&&d.id===device.id&&d.online&&d.statusFresh!==false&&d.lowPower===enabled))continue;
      await this.updateControl411('lowPower',enabled,device,cleanup);
    }
    const confirmed=await this.confirmedPower411(confirmedKeys,enabled,cleanup);
    this.job.power[enabled?'onConfirmed':'offConfirmed']=[...new Set([...(this.job.power[enabled?'onConfirmed':'offConfirmed']??[]),...confirmedKeys])];return confirmed;
  }
  async prepareUpdatePower411(report){
    if(report.deviceTools411!==true)return;
    const data=this.powerScope411(await this.snapshot());
    if(data.testMode===true||data.devices.some(d=>d.online&&d.testMode===true)){
      this.job.state='stopping-test';await this.updateControl411('testMode',false);
      const fresh=this.powerScope411(await this.snapshot());
      if(fresh.testMode===true)throw new ConnectionError('UPDATE_TEST_MODE_UNCONFIRMED','Test mode stop has not been confirmed; no receiver dispatched');
    }
    this.job.powerReady411=this.job.powerPrepared411=true;
    if(this.job.autoPower411&&this.job.devices.some(d=>d.state!=='skipped'))await this.updatePower411(true);
  }
  async start(input){
    if(this.closed||this.active()){if(!this.active())this.password='';throw new ConnectionError('OTA_BUSY','Updater unavailable or already running');}
    this.password='';
    if(input?.confirmed!==true||!validUpdateKeys(input.keys))throw new ConnectionError('INVALID_SELECTION',input?.recoverGun!==undefined?'Recovery requires one valid known other gun ID':'Confirm stopped games, stable power and valid unique selected devices');
    this.starting=true;this.stopRequested=false;
    try {
      const repair=input.repairMain===true;
      const readyBudget={deadline:this.now()+30000,samples:0};
      let data=repair?await this.repairSnapshot(input):input.recoverGun!==undefined?await this.snapshot():await this.readinessSnapshot(readyBudget,input.keys);
      if(!Number.isInteger(data.hostPlayer)||data.hostPlayer<1||data.hostPlayer>15||!Number.isInteger(data.mainPlayer)||data.mainPlayer<1||data.mainPlayer>15||!Number.isInteger(data.mainTerm)||data.mainTerm<1||data.mainTerm>0xffffffff)throw new ConnectionError('INVALID_HOST','No valid Main identity or generation report');
      if(data.mainPlayer!==data.hostPlayer)throw new ConnectionError('MAIN_REQUIRED','Connect to the main gun for updates, or select this gun as main through USB monitoring');
      if((input.expectedMainTerm!==undefined||!repair&&input.expectedHostPlayer!==undefined)&&(input.expectedHostPlayer!==data.mainPlayer||input.expectedMainTerm!==data.mainTerm))throw new ConnectionError('SOURCE_CHANGED','Main changed since the retry selection; review equipment first');
      const recovery=input.recoverGun;
      if(recovery!==undefined && (!Number.isInteger(recovery)||recovery<1||recovery>15||recovery===data.mainPlayer||input.keys.length!==1||input.keys[0]!=='gun:'+recovery))throw new ConnectionError('INVALID_SELECTION','Recovery requires one known other gun ID');
      const password=input.password||configuredPassword();
      this.password=password;
      if(typeof password!=='string'||!password||password.length>63)throw new ConnectionError('OTA_PASSWORD_REQUIRED','Configure the private OTA password on this laptop');
      let plan=repair?[{kind:'gun',id:data.mainPlayer}]:recovery!==undefined?[{kind:'gun',id:recovery,recovery:true}]:null;
      let metadataReconcile410Required=false,deviceTools411Required=false,deferReconcile410=false;
      if(!repair&&recovery===undefined){
        // A selected Main can install the observer fix before unknown receiver
        // metadata is available. Only Main is admitted here; the full original
        // selection must pass strict readiness after its verified reboot.
        ({data}=await this.readyPlan(data,['gun:'+data.mainPlayer],{allowLocalMain:true},readyBudget));
        metadataReconcile410Required=this.image('gun').metadataReconcile410===true;
        const gunManifest=this.image('gun');deviceTools411Required=gunManifest.firmwareCode>=411&&gunManifest.deviceTools411===true;
        if(metadataReconcile410Required||deviceTools411Required){
          const report=await this.readRelay();
          if(report.mainPlayer!==data.mainPlayer||report.mainTerm!==data.mainTerm)throw new ConnectionError('SOURCE_CHANGED','Main changed during reconciliation preflight');
          deferReconcile410=metadataReconcile410Required&&report.metadataReconcile410!==true||deviceTools411Required&&report.deviceTools411!==true||gunManifest.otaLifecycleV1===true&&report.otaLifecycleV1!==true;
          if(deferReconcile410&&!input.keys.includes('gun:'+data.mainPlayer))throw new ConnectionError('BUILD_IDENTITY_REQUIRED','Include Main once to install current device controls before receiver updates');
        }
        if(deferReconcile410){
          plan=input.keys.map(key=>{const [kind,id]=key.split(':');return {kind,id:Number(id)};});
          plan.sort((a,b)=>(a.kind==='gun'&&a.id===data.mainPlayer?-1:b.kind==='gun'&&b.id===data.mainPlayer?1:a.kind===b.kind?a.id-b.id:a.kind==='target'?-1:1));
        }else{
          ({data,plan}=await this.readyPlan(data,input.keys,{allowSynchronization:true},readyBudget));
          data=await this.synchronizeUpdates(data,input.keys,password);
          ({data,plan}=await this.readyPlan(data,input.keys,{allowLocalMain:true},readyBudget));
        }
      }
      const images=[];
      for(const kind of new Set(plan.map(d=>d.kind))) {
        const manifest=this.image(kind),bytes=Buffer.from(this.read(manifest.path));
        const sha256=createHash('sha256').update(bytes).digest('hex');
        if(manifest.sha256&&manifest.sha256!==sha256)throw new ConnectionError('FIRMWARE_CHANGED','Firmware changed during preparation; rebuild before retrying');
        if(bytes.length<4096||bytes.length>900000||bytes[0]!==0xe9)throw new ConnectionError('INVALID_FIRMWARE','Invalid role image or image exceeds the cache/staging limit');
        const firmwareCode=manifest.firmwareCode??400;
        if(!Number.isInteger(firmwareCode)||firmwareCode<100||firmwareCode>65535)throw new ConnectionError('INVALID_FIRMWARE','Invalid image firmware version');
        images.push({kind,bytes,firmwareCode,md5:createHash('md5').update(bytes).digest('hex'),sha256,scopedTelemetryV1:manifest.scopedTelemetryV1===true,scopedTelemetryV2:manifest.scopedTelemetryV2===true,arena15V1:manifest.arena15V1===true,irTiming49:manifest.irTiming49===true,healthScope49:manifest.healthScope49===true,dispatchMemory49:manifest.dispatchMemory49===true,kitControls49:manifest.kitControls49===true,mainLease410:manifest.mainLease410===true,lowPowerControl410:manifest.lowPowerControl410===true,metadataReconcile410:manifest.metadataReconcile410===true,deviceTools411:firmwareCode>=411&&manifest.deviceTools411===true,gunOnlyPower412:manifest.gunOnlyPower412===true,buildIdentity:manifest.buildIdentity===true});
      }
      deviceTools411Required=deviceTools411Required||images.some(image=>image.deviceTools411);
      if(images.reduce((n,i)=>n+i.bytes.length+8192,0)>2000000)throw new ConnectionError('CACHE_FULL','Role images exceed the two-megabyte cache budget');
      // This is a Main/HTTP capability, not a target decoder marker. A target-
      // only batch still needs the uploader tier from the checked Main image.
      const dispatchMemory49Required=images.some(image=>image.dispatchMemory49)||
        images.some(image=>image.kind==='target'&&image.firmwareCode>=409)&&this.image('gun').dispatchMemory49===true;
      const otaLifecycleRequired=this.image('gun').otaLifecycleV1===true;
      const sourceFirmware=hostFirmware(data),modernImages=images.some(image=>image.firmwareCode>=403);
      if(recovery>9&&sourceFirmware<408)
        throw new ConnectionError('UPGRADE_MAIN_FIRST','Upgrade the selected Main before recovering gun IDs above 9; the old decoder rejects them');
      if(data.mainPlayer>9&&plan.some(device=>{const observed=data.devices.find(d=>d.kind===device.kind&&d.id===device.id);return !Number.isInteger(observed?.firmwareCode)||observed.firmwareCode<408;}))
        throw new ConnectionError('LEGACY_MAIN_ID_REQUIRED','Use a Main with ID 1–9 to upgrade legacy boards first; older receivers reject Main IDs above 9');
      if(modernImages&&sourceFirmware===null)throw new ConnectionError('UNKNOWN_HOST_FIRMWARE','Main firmware identity is unknown; inspect it before a policy upgrade');
      const migrationPending=modernImages&&sourceFirmware<403;
      const expectedMainFirmware=images.find(image=>image.kind==='gun')?.firmwareCode;
      if(repair&&expectedMainFirmware<403)throw new ConnectionError('INVALID_FIRMWARE','Main repair requires a 4.3 or newer image');
      if(migrationPending&&(!plan.some(d=>d.kind==='gun'&&d.id===data.mainPlayer)||expectedMainFirmware<403))throw new ConnectionError('UPGRADE_MAIN_FIRST','Include Main gun '+data.mainPlayer+' with its 4.3 image in this selection; it will upgrade first and then continue automatically');
      let buildBootstrap=deferReconcile410;
      if(images.some(image=>image.buildIdentity)){
        let report;try{report=await this.readRelay();}catch(error){if(error.code!=='OTA_STATUS_REQUIRED')throw error;}
        if(report&&(report.mainPlayer!==data.mainPlayer||report.mainTerm!==data.mainTerm))throw new ConnectionError('SOURCE_CHANGED','Main changed during build preflight');
        if(report?.buildNonce!==undefined)this.lastBuildNonce=report.buildNonce;
        buildBootstrap=buildBootstrap||report?.buildIdentity!==true||images.some(image=>image.kind==='target'&&image.buildIdentity)&&report?.targetBuildIdentity!==true||images.some(image=>image.firmwareCode>=405)&&sourceFirmware<405||images.some(image=>image.firmwareCode>=406)&&(report?.relayFirstBody!==true||report?.fleetMemoryV2!==true||report?.relayFailureReport!==true||report?.runtimeMemoryV3!==true);
        if(images.some(image=>image.firmwareCode>=407&&image.firmwareCode<408)&&report?.efficientReportsV1!==true)buildBootstrap=true;
        if(images.some(image=>image.firmwareCode>=408)&&(report?.arena15V1!==true||report?.scopedTelemetryV2!==true))buildBootstrap=true;
        if(images.some(image=>image.irTiming49)&&report?.irTiming49!==true)buildBootstrap=true;
        if(images.some(image=>image.healthScope49)&&report?.healthScope49!==true)buildBootstrap=true;
        if(dispatchMemory49Required&&report?.dispatchMemory49!==true)buildBootstrap=true;
        if(otaLifecycleRequired&&report?.otaLifecycleV1!==true)buildBootstrap=true;
        if(images.some(image=>image.kitControls49)&&report?.kitControls49!==true)buildBootstrap=true;
        if(images.some(image=>image.gunOnlyPower412)&&report?.gunOnlyPower412!==true)buildBootstrap=true;
        if(images.some(image=>image.firmwareCode>=410)&&(sourceFirmware<410||report?.mainLease410!==true||report?.lowPowerControl410!==true))buildBootstrap=true;
        if(metadataReconcile410Required&&report?.metadataReconcile410!==true)buildBootstrap=true;
        if(deviceTools411Required&&report?.deviceTools411!==true)buildBootstrap=true;
        if(images.some(image=>image.scopedTelemetryV1)&&report?.scopedTelemetryV1!==true)buildBootstrap=true;
        if(buildBootstrap&&!plan.some(d=>d.kind==='gun'&&d.id===data.mainPlayer))throw new ConnectionError('BUILD_IDENTITY_REQUIRED','Include Main once to install build-aware updates');
      }
      if((migrationPending||buildBootstrap)&&!deferReconcile410)({data,plan}=await this.readyPlan(data,input.keys,{mainFirst:true,allowLocalMain:true},readyBudget));
      const knownBuilds=images.some(image=>image.buildIdentity)&&!buildBootstrap?await this.selectedBuilds({hostPlayer:data.mainPlayer,term:data.mainTerm},password,plan,images,data.devices):null;
      this.job={state:'caching',phase:migrationPending||repair||plan.length===1&&plan[0].kind==='gun'&&plan[0].id===data.mainPlayer?'main':'receivers',bootstrapMain:migrationPending,repairMain:repair,repairFlashToken:data.repairReport?.lastFlashToken,hostPlayer:data.mainPlayer,term:data.mainTerm,sourceFirmware,expectedMainFirmware,migrationPending,index:0,cache:{progress:0},devices:plan.map(d=>({...d,state:'queued'})),lastKnownDevices:structuredClone(data.devices).map(d=>({...d,online:false,statusFresh:false,scoreFresh:false})),error:null};
      this.job.bootstrapMain=migrationPending||buildBootstrap;
      this.job.dispatchMemory49Required=dispatchMemory49Required;
      this.job.otaLifecycleRequired=otaLifecycleRequired;
      this.job.metadataReconcile410Required=metadataReconcile410Required;this.job.deferReconcile410=deferReconcile410;
      this.job.deviceTools411Required=deviceTools411Required;this.job.autoPower411=!repair&&recovery===undefined&&input.probeCache!==true&&input.keys.length>1&&deviceTools411Required;
      this.job.powerGame411=readyGameScope(data);
      this.job.jobId=randomInt(1,0xffffffff);
      this.job.probeCache=input.probeCache===true;
      if(knownBuilds&&!repair){
        for(const device of this.job.devices){const image=images.find(i=>i.kind===device.kind),build=knownBuilds.builds.find(b=>b.kind===device.kind&&b.id===device.id);
          if(image?.buildIdentity&&build?.firmwareCode===image.firmwareCode&&build.fingerprint?.toLowerCase()===image.md5.slice(0,16))device.state='skipped';}
      }
      if(this.job.devices.every(d=>d.state==='skipped')){this.job.cache={progress:100,reused:true,source:'current',copiedBytes:0};if(!this.job.autoPower411){this.job.state='complete';return this.status();}}
      void this.run(password,images);return this.status();
    }finally{this.starting=false;if(!this.job||['complete','failed','cancelled','cache-ready'].includes(this.job.state))this.password='';}
  }
  checkOpen(){if(this.closed)throw new Error('Updater closed; remaining devices were not updated');}
  close(){this.closed=true;}
  storageError(kind,id){return new ConnectionError('UPDATE_STORAGE_UNAVAILABLE',
    'Main Gun '+this.job.hostPlayer+' could not save the update job to flash storage. '+
    (kind==='gun'?'Gun ':'Target ')+id+' was not dispatched. This is not a RAM error; inspect Main update storage before retrying.');}
  async post(path,fields,password){
    this.checkOpen();
    const r=await this.request({password},path,{method:'POST',body:new URLSearchParams(fields).toString()});
    if(![200,202].includes(r.status)){
      let detail,memory;try{const data=JSON.parse(r.text);detail=data.error?.message;
        const m=data.memory;if(Number.isInteger(m?.heap)&&m.heap>=0&&m.heap<=81920&&Number.isInteger(m.required)&&m.required>=0&&m.required<=81920&&typeof m.largeSnapshot==='boolean')memory={heap:m.heap,required:m.required,largeSnapshot:m.largeSnapshot};
      }catch{}
      if(path==='/api/dispatch'&&detail==='Cannot journal update job')
        throw Object.assign(this.storageError(fields.kind,fields.id),{status:r.status,path});
      throw Object.assign(new Error(detail||'Main rejected '+path+' (HTTP '+r.status+')'),{status:r.status,path,...(memory?{memory}:{})});
    }
    return JSON.parse(r.text);
  }
  async chunk(image,offset,bytes,password) {
    try {
      if(!this.binaryChunks)return await this.post('/api/chunk',{offset,data:bytes.toString('hex')},password);
      this.checkOpen();
      const r=await this.request({password},'/api/blob',{method:'POST',body:bytes,headers:{'Content-Type':'application/octet-stream','X-LaserGame-Offset':String(offset)}});
      if(r.status!==200)throw new Error('Main rejected binary chunk (HTTP '+r.status+')');
      return JSON.parse(r.text);
    }
    catch(error) {
      if(!['TIMEOUT','NETWORK_UNREACHABLE'].includes(error.code))throw error;
      // A lost reply is not permission to resend. Read the exact committed
      // offset on the same Main; the final image digest still verifies bytes.
      let report;
      for(let attempt=0;attempt<3;++attempt) {
        try{report=this.cacheReports?await this.relayReport():await this.snapshot();break;}
        catch(readError){
          if(attempt===2||!['HOST_BUSY','TIMEOUT','NETWORK_UNREACHABLE'].includes(readError.code))throw readError;
          await this.wait(200);this.checkOpen();
        }
      }
      const cache=report.cache;
      if(report.mainPlayer!==this.job.hostPlayer||report.mainTerm!==this.job.term||
          !cache?.receiving||cache.error||cache.total!==image.bytes.length||cache.received!==offset+bytes.length)throw error;
      return {received:cache.received};
    }
  }
  async capabilities(report){
    this.binaryChunks=false;this.cacheReports=false;this.dispatchManifest=false;this.dispatchMemory49=false;
    try{
      report=report??await this.relayReport();
      this.cacheReports=report.binaryCache===true;
      this.binaryChunks=this.cacheReports&&this.binary();
      this.dispatchManifest=report.dispatchImageGuard===true;
      this.dispatchMemory49=report.dispatchMemory49===true;
      if(report.buildNonce!==undefined)this.lastBuildNonce=report.buildNonce;
      return report;
    }catch(error){
      const onlyMain=this.job.devices.every(d=>d.kind==='gun'&&d.id===this.job.hostPlayer);
      if(error.code!=='OTA_STATUS_REQUIRED'||!(onlyMain||this.job.bootstrapMain))throw error;
    }
  }
  async cacheImages(password,images,retainedReport){
    this.job.state='caching';this.cacheStarted=false;
    const total=images.reduce((sum,image)=>sum+image.bytes.length,0);let committed=0,copied=0;const started=this.now();
    this.job.cache={received:0,total,progress:0};
    for(const image of images) {
      const retained=retainedReport?.cachedImages?.[image.kind];
      const running=image.kind==='gun'&&retainedReport?.runningImageRelay===true?retainedReport.runningImage:null;
      // Serving sketch flash still needs a writable filesystem for its job.
      // A verified cached role proves it mounted; otherwise the normal copy
      // performs the guarded blank-storage inspection/initialization first.
      const storageReady=!!(retainedReport?.cachedImages?.gun||retainedReport?.cachedImages?.target);
      const fromRunning=storageReady&&running?.size===image.bytes.length&&running.md5.toLowerCase()===image.md5;
      // Reboot retention is unknown on older Main. Reuse only a verified exact
      // manifest, with dispatch binding that prevents a later cache swap.
      if(this.dispatchManifest&&(retained?.size===image.bytes.length&&retained.md5.toLowerCase()===image.md5||fromRunning)){
        committed+=image.bytes.length;this.job.cache={kind:image.kind,received:committed,total,progress:Math.round(committed/total*100),reused:true,source:fromRunning?'running':'cache',copiedBytes:copied,elapsedMs:Math.round(this.now()-started)};continue;
      }
      const prepared=await this.post('/api/image',{kind:image.kind,size:image.bytes.length,md5:image.md5},password);
      this.cacheStarted=true;
      if(prepared.initializing===true) {
        let ready=false;
        for(let attempt=0;attempt<150;attempt++) {
          await this.wait(200);this.checkOpen();const report=this.cacheReports?await this.relayReport():await this.snapshot();
          if(report.mainPlayer!==this.job.hostPlayer||report.mainTerm!==this.job.term)throw new Error('Main changed during cache initialization');
          if(report.cache?.error)throw new Error(report.cache.error);
          if(report.cache?.receiving===true && report.cache.total===image.bytes.length){ready=true;break;}
        }
        if(!ready)throw new Error('Flash cache initialization was not confirmed');
      }
      const chunkBytes=this.binaryChunks?1024:96;
      for(let offset=0;offset<image.bytes.length;offset+=chunkBytes) {
        this.checkStop();
        const chunk=image.bytes.subarray(offset,offset+chunkBytes);
        const chunkAt=this.now(),r=await this.chunk(image,offset,chunk,password);
        if(r.received!==offset+chunk.length)throw new Error('Unexpected cache offset; transfer halted');
        committed+=chunk.length;copied+=chunk.length;const elapsedMs=Math.max(1,this.now()-started),bytesPerSecond=Math.round(copied*1000/elapsedMs);
        this.job.cache={kind:image.kind,received:committed,total,copiedBytes:copied,chunkBytes,progress:Math.round(committed/total*100),elapsedMs:Math.round(elapsedMs),bytesPerSecond,lastChunkMs:Math.round(this.now()-chunkAt),etaMs:bytesPerSecond?Math.round((total-committed)*1000/bytesPerSecond):null};
      }
      await this.post('/api/image',{action:'finish'},password);
      this.cacheStarted=false;
    }
  }
  async verifiedMainSnapshot(device,expectedFirmware,report){
    let data=await this.snapshot();
    const verify=()=>{const self=data.devices?.find(d=>d.kind==='gun'&&d.id===this.job.hostPlayer);
      if(data.hostPlayer!==this.job.hostPlayer||data.mainPlayer!==this.job.hostPlayer||data.mainTerm!==this.job.term||data.relay?.state!==5||data.relay.token!==device.token||data.lastFlashToken!==device.token||!self?.online||self.statusFresh===false||self.firmwareCode!==expectedFirmware)
        throw new ConnectionError('MAIN_RECOVERY_UNVERIFIED','Main reboot was reported, but a fresh matching full snapshot could not verify it');};
    verify();
    // A tiny current fleet must not hide insufficient headroom for the full
    // 4,998-byte feed. Retain the firmware's 6,000-byte networking reserve.
    const maximum=report.arena15V1===true?5910:4998;
    const low=()=>report.memory&&(report.memory.heap<maximum+6000+512||report.memory.maxBlock<maximum+256);
    const deadline=this.now()+30000;let attempts=0;
    try{
      while(low()){
        if(attempts++>=60||this.now()>=deadline)throw new ConnectionError('MAIN_MEMORY_LOW','Main recovered, but lacks full-fleet monitoring memory headroom');
        this.job.waitReason='Waiting for post-reboot RAM to settle; firmware is not sent again';
        await this.wait(Math.min(500,deadline-this.now()));this.checkOpen();
        report=await this.relayReport(device,true);
        if(report.relay.state!==5||report.lastFlashToken!==device.token||report.device?.kind!=='gun'||report.device.id!==this.job.hostPlayer||
           report.device.firmwareCode!==expectedFirmware||report.device.lastFlashToken!==device.token||!report.device.online||!report.memory)
          throw new ConnectionError('MAIN_RECOVERY_UNVERIFIED','Main reboot proof changed while waiting for RAM; no upload repeated');
      }
      if(attempts){data=await this.snapshot();verify();}
    }finally{delete this.job.waitReason;}
    this.job.sourceFirmware=expectedFirmware;
    this.job.lastKnownDevices=structuredClone(data.devices).map(d=>({...d,online:false,statusFresh:false,scoreFresh:false}));
    await this.onVerifiedMain(structuredClone(data));
    return data;
  }
  async updateDevice(index,password,images){
    this.checkStop();
    this.job.index=index;const device=this.job.devices[index];
    const image=images.find(image=>image.kind===device.kind),expectedFirmware=image.firmwareCode;
    this.job.state=device.state='preparing';
    const main=device.kind==='gun'&&device.id===this.job.hostPlayer;
    this.job.phase=main?'main':'receivers';
    const current=main&&!this.job.repairMain?await this.snapshot():await this.relayReport(undefined,!main);
    if(current.memory)device.mainMemoryBefore=structuredClone(current.memory);
    if(current.mainPlayer!==this.job.hostPlayer||current.mainTerm!==this.job.term||main&&!this.job.repairMain&&current.hostPlayer!==this.job.hostPlayer)throw new Error('Main changed; update queue halted');
    if(main&&this.job.repairMain){
      const self=current.device;
      if(self?.kind!=='gun'||self.id!==this.job.hostPlayer||!self.online||self.firmwareCode!==this.job.sourceFirmware||current.lastFlashToken!==this.job.repairFlashToken||self.lastFlashToken!==this.job.repairFlashToken)throw new ConnectionError('MAIN_REPAIR_UNVERIFIED','Main identity changed before its repair dispatch');
    }else if(main&&!device.recovery)planUpdates(current.devices,[device.kind+':'+device.id],current.mainPlayer,{allowLocalMain:true});
    // Receiver eligibility is checked authoritatively by /api/dispatch;
    // avoid another full snapshot after the image cache copy.
    // Other receivers must not enter maintenance behind an older Main.
    let r,lastRejection;const dispatchStarted=this.now();
    for(let attempt=0;attempt<60;attempt++){
      if(attempt&&this.now()-dispatchStarted>=30000)throw lastRejection;
      this.checkStop();
      try{r=await this.post('/api/dispatch',{kind:device.kind,id:device.id,...(this.dispatchManifest?{size:image.bytes.length,md5:image.md5}:{}),...(device.recovery?{recovery:1}:{})},password);break;}
      catch(error){
        if(error.memory)device.mainMemoryBlocked=structuredClone(error.memory);
        if(!(error.status===409&&['Command pending','Finish the pending game command first'].includes(error.message)||error.status===503&&error.message==='Relay memory busy; wait for status response')||attempt===59)throw error;
        lastRejection=error;
        // An explicit rejection is not an ambiguous dispatch. Recheck authority
        // before retrying; lost/invalid dispatch replies are never replayed.
        const report=await this.relayReport(undefined,true);if([1,2,3].includes(report.relay.state))throw error;
        this.job.waitReason=error.status===503?'Waiting for Main RAM/status response':'Waiting for Main command queue';await this.wait(500);this.checkOpen();
      }
    }
    delete this.job.waitReason;
    if(!Number.isInteger(r.token)||r.kind!==device.kind||r.id!==device.id)throw new Error('Invalid dispatch identity; no retry');
    if(r.token<1||r.token>0xffffff)throw new Error('Invalid dispatch token; no retry');
    device.token=r.token;this.job.state=device.state='uploading';this.job.upload={state:'uploading',progress:0};
    // Never reopen/reset USB while the main is committing its own image.
    if(main){this.job.state=device.state='restarting';await this.wait(45000);}
    let recovered=null;
    for(let attempt=0;attempt<180;attempt++) {
      await this.wait(1000);this.checkOpen();
      let report;try{report=await this.relayReport(device,!main);}catch(error){if(['HOST_BUSY','TIMEOUT','NETWORK_UNREACHABLE',...(main?['CONNECTION_REFUSED','USB_API_TIMEOUT','USB_DISCONNECTED']:[])].includes(error.code))continue;throw error;}
      const d=report.device;
      if(report.relay.state===4)throw new Error(report.relay.error||'Receiver did not recover');
      if(main){
        if(report.relay.state===5&&report.lastFlashToken===device.token&&d?.online&&d.firmwareCode===expectedFirmware&&d.lastFlashToken===device.token){recovered=report;break;}
      }else{
        if(report.relay.state===1){this.job.state=device.state='waiting';this.job.waitReason='Waiting for receiver to pull; check its paired gun/game state';}
        else {this.job.state='uploading';delete this.job.waitReason;}
        this.job.upload={state:'uploading',progress:report.relay.bytes?Math.min(100,Math.round(report.relay.sent/report.relay.bytes*100)):0};
        if(report.relay.state!==1)device.state=report.relay.state>=3?'restarting':report.relay.bytes>0&&report.relay.sent===report.relay.bytes?'verifying':'uploading';
        if(report.relay.state===5&&d?.online&&d.firmwareCode===expectedFirmware&&d.lastFlashToken===device.token){recovered=report;break;}
      }
    }
    if(!recovered)throw new Error('No verified firmware recovery; remaining devices were not updated');
    device.receiptVerified=true;
    if(image.buildIdentity){
      this.job.state=device.state='verifying';let exact=false;
      for(let attempt=0;attempt<2;attempt++){
        const builds=await this.probeBuilds(this.job,password,[device.id],device.kind==='target'?device.id:0),build=builds.builds.find(b=>b.kind===device.kind&&b.id===device.id);
        if(build?.fingerprint){
          if(build.firmwareCode!==expectedFirmware||build.fingerprint.toLowerCase()!==image.md5.slice(0,16))throw new ConnectionError('BUILD_RECOVERY_UNVERIFIED','Installed build differs from selected image: '+build.fingerprint);
          exact=true;break;
        }
        // Reboot telemetry can invalidate the first identity probe. Retry only
        // the read with a new nonce, never the image or dispatch operation.
        if(!attempt){const still=await this.relayReport(device,!main);
          if(still.relay.state!==5||still.device?.lastFlashToken!==device.token||still.device.firmwareCode!==expectedFirmware)throw new ConnectionError('BUILD_RECOVERY_UNVERIFIED','Receiver changed during build verification');}
      }
      if(!exact)throw new ConnectionError('BUILD_REPORT_UNAVAILABLE','Upload and reboot verified, but the build report is unavailable. No firmware was resent');
    }
    let data;
    if(main){this.job.state=device.state='verifying';data=await this.verifiedMainSnapshot(device,expectedFirmware,recovered);}
    if(recovered?.memory)device.mainMemoryAfter=structuredClone(recovered.memory);
    device.state='complete';return {report:recovered,data};
  }
  async run(password,images){
    try {
      this.checkStop();
      const retained=await this.capabilities();
      let start=0;
      if(this.job.probeCache){await this.cacheImages(password,images,retained);this.job.state='cache-ready';return;}
      if(this.job.deviceTools411Required&&retained.deviceTools411===true)await this.prepareUpdatePower411(retained);
      if(this.job.bootstrapMain){
        await this.cacheImages(password,images.filter(image=>image.kind==='gun'),retained);
        const verified=await this.updateDevice(0,password,images);
        const remaining=this.job.devices.slice(1).filter(d=>d.state!=='skipped').map(d=>d.kind+':'+d.id);
        // The original selection remains immutable. Missing or now-ineligible
        // receivers fail the batch; no newly observed device is added.
        await this.capabilities(verified.report);
        if(images.some(image=>image.firmwareCode>=408)&&(verified.report.arena15V1!==true||verified.report.scopedTelemetryV2!==true))
          throw new ConnectionError('MAIN_RECOVERY_UNVERIFIED','Main has not confirmed the fifteen-player decoder');
        if(images.some(image=>image.scopedTelemetryV1)&&verified.report.scopedTelemetryV1!==true)
          throw new ConnectionError('MAIN_RECOVERY_UNVERIFIED','Main has not confirmed the scoped telemetry decoder');
        if(images.some(image=>image.irTiming49)&&verified.report.irTiming49!==true)
          throw new ConnectionError('MAIN_RECOVERY_UNVERIFIED','Main has not confirmed IR timing and settled-score reports');
        if(images.some(image=>image.healthScope49)&&verified.report.healthScope49!==true)
          throw new ConnectionError('MAIN_RECOVERY_UNVERIFIED','Main has not confirmed post-reboot metadata preservation');
        if(this.job.dispatchMemory49Required&&verified.report.dispatchMemory49!==true)
          throw new ConnectionError('MAIN_RECOVERY_UNVERIFIED','Main has not confirmed dispatch memory isolation');
        if(this.job.otaLifecycleRequired&&verified.report.otaLifecycleV1!==true)
          throw new ConnectionError('MAIN_RECOVERY_UNVERIFIED','Main has not confirmed bounded OTA connection lifetimes');
        if(images.some(image=>image.kitControls49)&&verified.report.kitControls49!==true)
          throw new ConnectionError('MAIN_RECOVERY_UNVERIFIED','Main has not confirmed kit controls and hardware metadata');
        if(images.some(image=>image.gunOnlyPower412)&&verified.report.gunOnlyPower412!==true)
          throw new ConnectionError('MAIN_RECOVERY_UNVERIFIED','Main has not confirmed gun-only power control');
        if(images.some(image=>image.firmwareCode>=410)&&(verified.report.mainLease410!==true||verified.report.lowPowerControl410!==true))
          throw new ConnectionError('MAIN_RECOVERY_UNVERIFIED','Main has not confirmed election and low-power controls');
        if(this.job.metadataReconcile410Required&&verified.report.metadataReconcile410!==true)
          throw new ConnectionError('MAIN_RECOVERY_UNVERIFIED','Main has not confirmed metadata reconciliation');
        if(this.job.deviceTools411Required&&verified.report.deviceTools411!==true)
          throw new ConnectionError('MAIN_RECOVERY_UNVERIFIED','Main has not confirmed per-device power and test tools');
        if(this.job.deviceTools411Required&&verified.report.deviceTools411===true)this.job.powerReady411=true;
        if(remaining.length){
          this.job.index=1;
          if(this.job.deferReconcile410){
            const budget={deadline:this.now()+30000,samples:0};
            ({data:verified.data}=await this.readyPlan(verified.data,remaining,{allowSynchronization:true},budget));
            verified.data=await this.synchronizeUpdates(verified.data,remaining,password);
            ({data:verified.data}=await this.readyPlan(verified.data,remaining,{allowLocalMain:true},budget));
            if(verified.data.mainTerm!==this.job.term){
              this.job.term=verified.data.mainTerm;verified.report=await this.readRelay();
              if(verified.report.mainPlayer!==this.job.hostPlayer||verified.report.mainTerm!==this.job.term||verified.report.metadataReconcile410!==true)
                throw new ConnectionError('SOURCE_CHANGED','Main changed after explicit metadata reconciliation');
            }
          }else ({data:verified.data}=await this.readyPlan(verified.data,remaining));
        }
        if(images.some(image=>image.buildIdentity)&&this.job.devices.slice(1).some(d=>d.state!=='skipped')){
          const pending=this.job.devices.slice(1).filter(d=>d.state!=='skipped');
          const builds=await this.selectedBuilds(this.job,password,pending,images,verified.data.devices);
          for(const device of pending){const image=images.find(i=>i.kind===device.kind),build=builds.builds.find(b=>b.kind===device.kind&&b.id===device.id);
            if(image.buildIdentity&&build?.kind===device.kind&&build.firmwareCode===image.firmwareCode&&build.fingerprint?.toLowerCase()===image.md5.slice(0,16))device.state='skipped';}
        }
        if(this.job.deviceTools411Required&&!this.job.powerPrepared411)await this.prepareUpdatePower411(verified.report);
        if(remaining.length)this.job.phase='receivers';
        const kinds=new Set(this.job.devices.slice(1).filter(d=>d.state!=='skipped').map(d=>d.kind));
        if(kinds.size)await this.cacheImages(password,images.filter(image=>kinds.has(image.kind)),verified.report);
        start=1;
      }else await this.cacheImages(password,images.filter(image=>this.job.devices.some(d=>d.state!=='skipped'&&d.kind===image.kind)),retained);
      for(let index=start;index<this.job.devices.length;index++) {
        this.checkStop();
        if(this.job.devices[index].state==='skipped')continue;
        await this.updateDevice(index,password,images);
        if(this.job.autoPower411&&this.job.powerReady411&&this.job.devices[index].kind==='target')await this.updatePower411(true,false,this.job.devices[index]);
      }
      this.job.state=this.stopRequested?'cancelled':'complete';
    }catch(error){
      if(this.job.state==='caching'&&this.cacheStarted)try{await this.post('/api/image',{action:'abort'},password);}catch{}
      if(error.path==='/api/dispatch'&&error.status===503&&error.message==='Relay memory busy; wait for status response')
        error=Object.assign(new Error('Main Gun '+this.job.hostPlayer+' could not reserve update RAM after the bounded wait. No receiver was dispatched. Close extra monitoring clients, then retry.'),{code:'UPDATE_MEMORY_BUSY'});
      const failedPhase=this.job.state;this.job.state=this.stopRequested?'cancelled':'failed';this.job.failedPhase=failedPhase;this.job.error=error.message;
      this.job.errorCode=error.code??null;
      if(!['caching','power-on','power-off','stopping-test'].includes(failedPhase)&&this.job.devices[this.job.index]&&this.job.devices[this.job.index].state!=='complete'&&error.code!=='OTA_STOPPED'){this.job.devices[this.job.index].state='failed';this.job.devices[this.job.index].error=error.message;}
    }finally{
      if(this.job.autoPower411&&this.job.powerReady411){
        const terminal=this.job.state;this.job.state='power-off';
        try{
          const settled=await this.readRelay(true);
          if(settled.mainPlayer!==this.job.hostPlayer||settled.mainTerm!==this.job.term)throw new ConnectionError('SOURCE_CHANGED','Main changed before power cleanup');
          if([1,2,3].includes(settled.relay.state))throw new ConnectionError('UPDATE_POWER_UNCONFIRMED','An update is still active; power cleanup was not sent');
          await this.updatePower411(false,true);this.job.state=terminal;
        }
        catch(error){this.job.state=this.stopRequested?'cancelled':'failed';this.job.failedPhase='power-off';
          this.job.error=(this.job.error?this.job.error+'; ':'')+'Normal-power restoration is incomplete: '+error.message;
          this.job.errorCode='UPDATE_POWER_UNCONFIRMED';this.job.power??={};this.job.power.restoreError=error.message;}
      }
      delete this.job.waitReason;
      if(this.stopRequested)for(const d of this.job.devices)if(d.state==='queued'||d.state==='preparing')d.state='cancelled';
      this.password='';
    }
  }
}
