import {setTimeout as pause} from 'node:timers/promises';
import {readFileSync} from 'node:fs';
import {randomInt} from 'node:crypto';
import {planUpdates,canUpdate} from '../web/updates.mjs';
import {requestHost,ConnectionError} from './real-source.mjs';
import {firmwareImage} from './ota-source.mjs';

export function validUpdateKeys(keys){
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

// Shared bounded readiness and nonce proofs; firmware is never stored on Main.
export class UpdateCoordinator {
  constructor({request=requestHost,image=firmwareImage,read=readFileSync,wait=pause,onVerifiedMain=()=>{},now=()=>performance.now(),initialJob=null}={}){
    this.request=request;this.image=image;this.read=read;this.wait=wait;this.now=now;this.onVerifiedMain=onVerifiedMain;
    this.job=null;this.starting=false;this.closed=false;this.lastBuildNonce=0;this.stopRequested=false;this.password='';this.lastOutcome=null;
    if(initialJob&&['failed','cancelled','complete'].includes(initialJob.state)&&Array.isArray(initialJob.devices)&&initialJob.devices.length<=48)this.job=structuredClone(initialJob);
  }
  active(){return this.starting||!!(this.job&&!['complete','failed','cancelled'].includes(this.job.state));}
  status(){return this.job??{state:'idle',...(this.lastOutcome?{lastOutcome:this.lastOutcome}:{})};}
  checkStop(){if(this.stopRequested)throw Object.assign(new Error('Stopped by operator'),{code:'OTA_STOPPED'});}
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
  async readBuilds(scope=this.job,nonce=0,password='',target=0){
    const r=await this.request(password?{password}:{},'/api/builds'+(nonce?'?nonce='+nonce+(target?'&target='+target:''):''));
    if(r.status!==200)throw new ConnectionError(r.status===409?'BUILD_PROBE_BUSY':r.status===503?'HOST_BUSY':'BUILD_IDENTITY_REQUIRED','Main build identity unavailable');
    let data;try{data=JSON.parse(r.text);}catch{throw new ConnectionError('INVALID_BUILD_REPORT','Malformed firmware build report');}
    if(data.hostPlayer!==scope.hostPlayer||data.mainPlayer!==scope.hostPlayer||data.mainTerm!==scope.term||data.requestId!==nonce||!Array.isArray(data.builds)||data.builds.length>15)throw new ConnectionError('SOURCE_CHANGED','Build report authority changed');
    const seen=new Set();for(const b of data.builds){if(b.kind!==(target?'target':'gun')||!Number.isInteger(b.id)||b.id<1||b.id>(target?254:15)||target&&b.id!==target||seen.has(b.id)||!Number.isInteger(b.firmwareCode)||b.firmwareCode<0||b.firmwareCode>65535||(b.fingerprint===null?b.ageMs!==null:typeof b.fingerprint!=='string'||!/^[a-fA-F0-9]{16}$/.test(b.fingerprint)||!Number.isInteger(b.ageMs)||b.ageMs<0||b.ageMs>=6000))throw new ConnectionError('INVALID_BUILD_REPORT','Invalid device build identity');seen.add(b.id);}
    return data;
  }
  async probeBuilds(scope,password,ids,target=0,deadline=Infinity){
    let nonce;do{nonce=randomInt(1,65536);}while(nonce===this.lastBuildNonce);this.lastBuildNonce=nonce;let result;
    for(let attempt=0;attempt<10;attempt++){
      if(this.now()>=deadline)throw this.reportsUnavailable(ids.map(id=>(target?'target:':'gun:')+id));
      try{result=await this.readBuilds(scope,nonce,password,target);}catch(error){if(!['BUILD_PROBE_BUSY','HOST_BUSY','TIMEOUT','NETWORK_UNREACHABLE','CONNECTION_REFUSED'].includes(error.code)||attempt===9)throw error;await this.wait(400);this.checkOpen();continue;}
      if(ids.every(id=>result.builds.some(b=>b.id===id&&b.fingerprint)))break;
      if(attempt<9){await this.wait(300);this.checkOpen();}
    }
    if(!result)throw new ConnectionError('BUILD_PROBE_BUSY','Main build probe did not become available');return result;
  }
  async selectedBuilds(scope,password,plan,images,devices,deadline=Infinity){
    const guns=plan.filter(d=>d.kind==='gun'&&images.some(i=>i.kind==='gun'&&i.buildIdentity)).map(d=>d.id);
    const result=guns.length?await this.probeBuilds(scope,password,guns,0,deadline):{builds:[]};
    const gunImage=images.find(i=>i.kind==='gun'&&i.buildIdentity);
    const missing=guns.filter(id=>devices.some(d=>d.kind==='gun'&&d.id===id&&d.firmwareCode===gunImage.firmwareCode)&&
      !result.builds.some(b=>b.kind==='gun'&&b.id===id&&b.firmwareCode===gunImage.firmwareCode&&b.fingerprint));
    if(missing.length){const retry=await this.probeBuilds(scope,password,missing,0,deadline);
      for(const id of missing){const replacement=retry.builds.find(b=>b.kind==='gun'&&b.id===id),index=result.builds.findIndex(b=>b.kind==='gun'&&b.id===id);
        if(replacement){if(index>=0)result.builds[index]=replacement;else result.builds.push(replacement);}}
    }
    const image=images.find(i=>i.kind==='target'&&i.buildIdentity);
    if(image)for(const d of plan.filter(d=>d.kind==='target')){
      // An older label cannot be current: don't spend a probe timeout on it.
      if(!devices.some(peer=>peer.kind==='target'&&peer.id===d.id&&peer.firmwareCode===image.firmwareCode))continue;
      let report;
      for(let attempt=0;attempt<2;++attempt){
        report=await this.probeBuilds(scope,password,[d.id],d.id,deadline);
        if(report.builds.some(b=>b.id===d.id&&b.firmwareCode===image.firmwareCode&&b.fingerprint))break;
      }
      result.builds.push(...report.builds);
    }
    if(this.now()>=deadline)throw this.reportsUnavailable(plan.map(d=>d.kind+':'+d.id));
    return result;
  }
  checkOpen(){if(this.closed)throw new Error('Updater closed; remaining devices were not updated');}
  close(){this.closed=true;}
  async readUpdateInfo(){
    let r=await this.request({},'/api/ota');
    // Older direct-capable Mains expose the same identity under the old name.
    // Read-only compatibility: never request a cache, image, relay or dispatch.
    if(r.status===404)r=await this.request({},'/api/relay');
    if(r.status===503)throw new ConnectionError('HOST_BUSY','Main update status is temporarily busy');
    if(r.status!==200)throw new ConnectionError('HOME_OTA_STATUS','Main update identity unavailable');
    let report;try{report=JSON.parse(r.text);}catch{throw new ConnectionError('HOME_OTA_STATUS','Malformed Main update identity');}
    const uint=(value,max)=>Number.isInteger(value)&&value>=0&&value<=max;
    if(!uint(report?.mainPlayer,15)||!report.mainPlayer||!uint(report.mainTerm,0xffffffff)||!report.mainTerm||!uint(report.lastFlashToken,0xffffff))throw new ConnectionError('SOURCE_CHANGED','Main update identity changed');
    if(report.homeOtaV1!==true)throw new ConnectionError('HOME_OTA_USB_REQUIRED','Install direct home OTA on the selected Main by checked USB first; Main was not added');
    const m=report.memory,i=report.runningImage;
    if(!m||!uint(m.heap,81920)||!uint(m.maxBlock,m.heap)||!uint(m.monitorBytes,5910)||i!==null&&(!i||!uint(i.size,900000)||i.size<4096||typeof i.md5!=='string'||!/^[a-fA-F0-9]{32}$/.test(i.md5)))throw new ConnectionError('HOME_OTA_STATUS','Invalid Main image/RAM identity');
    if(report.busy===true||report.storageReady===false)throw new ConnectionError('HOME_OTA_STATUS','Finish the current update or inspect journal storage through USB');
    return report;
  }
  async readScope(){
    let r=await this.request({},'/api/ota');
    if(r.status===404)r=await this.request({},'/api/relay?scope=1');
    let report;try{report=JSON.parse(r.text);}catch{}
    if(r.status!==200||!Number.isInteger(report?.mainPlayer)||report.mainPlayer<1||report.mainPlayer>15||!Number.isInteger(report.mainTerm)||report.mainTerm<1||report.mainTerm>0xffffffff)
      throw new ConnectionError('SOURCE_CHANGED','Main update scope unavailable');
    return report;
  }
}
