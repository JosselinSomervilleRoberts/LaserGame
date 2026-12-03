import {DEFAULT_NAMES,DEFAULT_TEAMS,DEFAULT_RULES} from './arena.mjs';
import {decodeCommand,readNameField,rulesFromBytes,ACTIONS,GLOBAL_ACTIONS,ffaFromBytes} from './control-wire.mjs';

// A clearly labelled Demo preview, ending at the existing simulated scoreboard.
// Real capture never consumes this; it must begin with actual received reports.
export function demoStatsPreview(snapshot,now=Date.now()){
  const ids=Array.from({length:snapshot.arena.names.length},(_,i)=>i+1).filter(id=>snapshot.meta.participantMask&(1<<(id-1))),span=600000;
  const samples=Array.from({length:41},(_,step)=>[step*span/40,...ids.map(id=>{
    const p=snapshot.devices.find(p=>p.kind==='gun'&&p.id===id),f=(step/40)**(0.8+id%3*0.25);
    if(!p?.online||p.statusFresh===false)return Array(6).fill(null);
    const scale=key=>Number.isInteger(p[key])?Math.round(p[key]*f):null;
    return [Number.isInteger(p.team)?p.team:null,scale('score'),scale('kills'),scale('deaths'),p.shotsKnown?scale('shots'):null,snapshot.meta.mode==='lives'&&Number.isInteger(p.lives)?Math.round(snapshot.arena.rules.lives-(snapshot.arena.rules.lives-p.lives)*f):null];
  })]);
  return {version:1,startedAt:new Date(now-span).toISOString(),stepMs:15000,players:ids,samples};
}

export function fixtures(version=4){
  const base={kind:'gun',protocol:5,firmwareCode:version>=4?416:version>=3?404:402,team:0,online:true,front:1,back:1,playing:1,alive:1,lights:1,ammo:34,ammoMax:40,reloading:false,actionMs:0,actionFresh:true,actionKnown:true,teamConfirmed:true,hasSavedKit:true,setupRevs:{names:1,teams:1,rules:1,defaults:1},clockEpoch:1,respawns:255,respawnsUnlimited:true,remainingMs:754000,age:0,match:2201,scoreFresh:true,statusFresh:true,shotsKnown:true,cheats:0,disabled:false,paused:false,enabled:true,adminRevision:1,controlReady:true,updateReady:true,sharedUpdateReady:true,uptime:843,rx:3142,drops:0,heap:31800,gap:72};
  const guns=[{id:1,team:1,score:1150,kills:14,deaths:5,shots:38},{id:2,team:2,score:950,kills:12,deaths:5,shots:41,ammo:21},{id:3,team:1,score:450,kills:7,deaths:5,shots:29,ammo:8,alive:0,respawns:0},{id:4,team:3,score:250,kills:4,deaths:3,shots:18,playing:0,back:0},{id:5,team:2,score:-50,kills:1,deaths:3,shots:null,shotsKnown:false,online:false,scoreFresh:false,statusFresh:false,age:18}].map(d=>({...base,...d,mac:'32:32:32:32:32:'+d.id.toString(16).padStart(2,'0'),factoryMac:'A4:CF:12:84:30:'+d.id.toString(16).padStart(2,'0')}));
  const targets=[[19,42,1],[21,56,2],[23,24,3],[25,26,4],[80,91,null]].flatMap(([front,back,gun])=>[[front,back,'Front'],[back,front,'Back']].map(([id,sibling,position])=>({kind:'target',id,sibling,position,gun,hue:(gun??0)*16,idleHue:(gun??0)*16,protocol:5,firmwareCode:version>=4?414:version>=3?404:402,updateReady:true,sharedUpdateReady:true,online:gun!==null,linked:gun?1:0,paired:gun?1:0,finalized:!!gun,statusFresh:!!gun,age:0,uptime:812,rx:2498,drops:0,heap:34000,gap:23,mac:'32:32:32:32:50:'+id.toString(16).padStart(2,'0')})));
  targets.find(d=>d.id===26).linked=0;return [...guns,...targets];
}
export function createDemoSource({version=4,initialDevices=null,now=()=>Date.now()}={}){
  let devices=initialDevices?structuredClone(initialDevices):fixtures(version),ticket=1,setupJob=null,session=2201,serial=1,clockEpoch=1,update=null,mainPlayer=1,mainTerm=1,testMode=false;const testDarkUntil=new Map();
  const setup={known:version>=3,busy:false,failed:false,errorCode:0,mask:0,requestId:0};
  const arena={teamPolicy:version>=3?'all-teams':'zero-is-solo',names:[...DEFAULT_NAMES],teams:structuredClone(DEFAULT_TEAMS.slice(0,version>=4?16:8)),rules:{...DEFAULT_RULES},defaults:{...DEFAULT_RULES},revisions:{names:1,teams:1,rules:1,defaults:1}},globalAdmin={known:true,revision:1,paused:false};
  let descriptor={descriptorKnown:true,gameId:'0100000100000001',gameEnded:false,participantMask:15,mode:'score',rulesRevision:1,teamPolicy:version>=3?'all-teams':'zero-is-solo'};
  const selected=player=>devices.filter(d=>d.kind==='gun'&&d.online&&(player===null||d.id===player)),sync=key=>selected(null).forEach(d=>d.setupRevs[key]=arena.revisions[key]);
  return {
    controlVersion:version,
    snapshot(){
      if(setupJob&&setup.busy){const entry=setupJob.assignments[setupJob.index],d=selected(entry.player)[0];if(!d||d.statusFresh===false){setup.busy=false;setup.failed=true;setup.errorCode=6;}else{if(d.team!==entry.team||!d.teamConfirmed){d.team=entry.team;d.teamConfirmed=true;d.adminRevision=++ticket;}setup.mask&=~(1<<(entry.player-1));setupJob.index++;if(setupJob.index===setupJob.assignments.length){setup.busy=false;setup.mask=0;setupJob=null;}}}
      const reports=structuredClone(devices).map(d=>({...d,kitControls49:version>=4,...(version>=4?{lowPower:!!d.lowPower,testMode:d.online&&d.statusFresh!==false?!!d.testMode:null}:{}),...(d.kind==='gun'?{name:arena.names[d.id-1],teamName:arena.teams[d.team].name,color:arena.teams[d.team].color}:version>=4?{idleHue:d.online&&d.statusFresh!==false?(d.idleHue??d.hue??0):null,testDark:d.online&&d.statusFresh!==false&&d.testMode===true?now()<(testDarkUntil.get(d.id)??0):null}:{})}));
      return {demo:true,setup:{...setup},controlVersion:version,firmware:version>=4?'4.16':version>=3?'4.4':'4.2',hostPlayer:mainPlayer,mainPlayer,mainTerm,kitControls49:version>=4,...(version>=4?{lowPower:!!devices.find(d=>d.kind==='gun'&&d.id===mainPlayer)?.lowPower,testMode}:{}),mainReady:true,channel:1,protocol:5,clockEpoch,arena:structuredClone(arena),meta:{...descriptor},globalAdmin:{...globalAdmin},match:session,uptime:843,heap:31800,rx:3142,queued:2860,delivered:2858,deliveryErrors:2,malformed:0,overflow:0,serviceGap:72,events:[],update,devices:reports};
    },
    command(bytes){
      const c=decodeCommand(bytes),v=new DataView(c.payload.buffer,c.payload.byteOffset,c.payload.byteLength);if(c.version!==version)throw new Error('Demo control version mismatch');if(version>=3&&(c.mainPlayer!==mainPlayer||c.mainTerm!==mainTerm))throw new Error('Expected Main changed');let revision=0,status=202;if(setup.busy&&c.operation!==9)throw new Error('Main setup is busy');
      const expected=key=>{if(c.expectedRevision!==arena.revisions[key])throw new Error('Settings changed; reopen the editor');};
      if(c.operation===1){expected('names');arena.names[c.target-1]=readNameField(c.payload);revision=++arena.revisions.names;sync('names');}
      else if(c.operation===2){expected('teams');const d=selected(c.target)[0];if(!d||c.payload[0]>(version>=4?15:7))throw new Error('Player unavailable');if(version>=3&&d.team===c.payload[0]&&d.teamConfirmed){revision=d.adminRevision;status=200;}else{d.team=c.payload[0];d.teamConfirmed=true;revision=version>=3?(d.adminRevision=++ticket):arena.revisions.teams;}}
      else if(c.operation===3){expected('teams');if(c.payload[11]&~1)throw new Error('Invalid team lights');arena.teams[c.target]={id:c.target,name:readNameField(c.payload.slice(0,8)),color:'#'+Array.from(c.payload.slice(8,11),x=>x.toString(16).padStart(2,'0')).join(''),lightsOff:!!c.payload[11]};revision=++arena.revisions.teams;sync('teams');}
      else if([4,11,12].includes(c.operation)){const key=c.operation===11?'defaults':'rules';expected(key);const r=c.operation===12?{...arena.defaults}:rulesFromBytes(c.payload);if(key==='rules'&&r.mode!==arena.rules.mode&&selected(null).some(d=>d.playing))throw new Error('Mode changes are lobby-only');arena[key]=r;revision=++arena.revisions[key];sync(key);}
      else if(c.operation===5){if(v.getUint16(2,true)!==session||c.expectedRevision!==clockEpoch)throw new Error('Clock changed');revision=++clockEpoch;for(const d of selected(null).filter(d=>d.playing)){d.remainingMs=Math.max(0,d.remainingMs+v.getInt16(0,true)*60000);d.clockEpoch=clockEpoch;}}
      else if(c.operation===7){const d=selected(c.target)[0];if(!d||c.payload[0]>7)throw new Error('Player unavailable');d.cheats=c.payload[0];revision=++d.adminRevision;}
      else if(c.operation===14){const d=selected(c.target)[0];if(!d||c.payload[0]>30||c.expectedRevision)throw new Error('Invalid volume');d.volume=c.payload[0];revision=d.volume;status=200;}
      else if(c.operation===15){if(descriptor.gameEnded===false||selected(null).some(d=>d.playing))throw new Error('Stop the game before resetting kits');
        const kind=c.payload[0]===1?'gun':'target',d=devices.find(d=>d.kind===kind&&d.id===c.payload[1]&&d.online);if(!d)throw new Error('Device unavailable');
        testMode=false;for(const peer of devices)peer.testMode=false;testDarkUntil.clear();d.lowPower=false;d.lights=1;
        if(kind==='gun'){d.hue=c.payload[2];d.hasSavedKit=false;d.front=d.back=d.playing=0;}else{d.idleHue=c.payload[2];d.gun=d.linked=d.paired=0;d.finalized=false;}revision=++ticket;status=200;}
      else if(c.operation===16){if(descriptor.gameEnded===false||selected(null).some(d=>d.playing)||!selected(c.target).length)throw new Error('Main selection needs a stopped online gun');mainPlayer=c.target;revision=++mainTerm;status=200;}
      else if(c.operation===17){if(descriptor.gameEnded===false||selected(null).some(d=>d.playing))throw new Error('Stop the game before changing low power');
        const global=c.payload.length===1,kind=global?null:c.payload[0]===2?'target':'gun',id=global?0:c.payload[1],enabled=!!c.payload[global?0:2],gun=!global&&c.payload[0]===1?devices.find(d=>d.kind==='gun'&&d.id===id&&d.online):null;
        const affected=devices.filter(d=>d.online&&(global||d.kind===kind&&d.id===id||gun&&d.kind==='target'&&d.gun===id&&d.finalized&&d.linked&&d.statusFresh!==false));if(!affected.length)throw new Error('Device unavailable');
        if(global&&enabled){testMode=false;for(const d of devices)d.testMode=false;testDarkUntil.clear();}for(const d of affected)d.lowPower=enabled;revision=++ticket;status=200;}
      else if(c.operation===18){if(descriptor.gameEnded===false||selected(null).some(d=>d.playing))throw new Error('Target color is lobby-only');const d=devices.find(d=>d.kind==='target'&&d.id===c.payload[0]&&d.online);if(!d)throw new Error('Target unavailable');d.idleHue=c.payload[1];revision=++ticket;status=200;}
      else if(c.operation===19){if(descriptor.gameEnded===false||selected(null).some(d=>d.playing))throw new Error('Stop the game before testing');testMode=!!c.payload[0];for(const d of devices.filter(d=>d.online)){d.testMode=testMode;if(testMode)d.lowPower=false;}testDarkUntil.clear();revision=++ticket;status=200;}
      else if(c.operation===6||c.operation===8){const actions=c.operation===8?GLOBAL_ACTIONS:ACTIONS,action=Object.keys(actions).find(key=>actions[key]===c.payload[0]);const mask=c.payload.length===5?v.getUint16(3,true):0;if(c.payload.length===5&&(action!=='start'||v.getUint16(1,true)||!mask||mask>(version>=4?32767:511)))throw new Error('Invalid start selection');revision=this.control(action,c.operation===8?null:c.target,mask).revision;}
      else if(c.operation===13){expected('teams');if(descriptor.gameEnded===false||selected(null).some(d=>d.playing))throw new Error('Setup is lobby-only');const plan=ffaFromBytes(c.payload);if(plan.assignments.some(entry=>{const d=selected(entry.player)[0];return !d||d.statusFresh===false||d.firmwareCode<403||!d.adminRevision||d.controlReady!==true;}))throw new Error('Every selected gun must be fresh and online');const fulfilled=plan.assignments.every(entry=>{const d=selected(entry.player)[0];return d.team===entry.team&&d.teamConfirmed;});if(fulfilled){revision=ticket;status=200;}else{Object.assign(setup,{known:true,busy:true,failed:false,errorCode:0,mask:plan.mask,requestId:c.requestId});ticket=Math.max(ticket,...devices.filter(d=>d.kind==='gun').map(d=>d.adminRevision??0));revision=++ticket;setupJob={assignments:plan.assignments,index:0};}}
      else if(c.operation!==9)throw new Error('Unsupported demo command');
      return {version,queued:status===202,status,code:0,requestId:c.requestId,revision};
    },
    control(action,player=null,participants=0){
      if(action==='start'){testMode=false;for(const d of devices)d.testMode=false;testDarkUntil.clear();}
      let affected=selected(player).filter(d=>!participants||participants&(1<<(d.id-1)));if(!affected.length||participants&&affected.reduce((mask,d)=>mask|(1<<(d.id-1)),0)!==participants)throw new Error('Player unavailable');
      if(action==='start'&&(devices.some(d=>d.kind==='gun'&&d.id===mainPlayer&&d.lowPower)||affected.some(d=>d.lowPower)||devices.some(d=>d.kind==='target'&&d.lowPower&&affected.some(gun=>gun.id===d.gun))))throw new Error('Low power blocks Start');
      if(action==='start'){if(selected(null).some(d=>d.playing))throw new Error('Stop the current match first');affected=affected.filter(d=>d.front&&d.back&&!d.disabled);if(!affected.length)throw new Error('No ready kits');session++;serial++;descriptor={descriptorKnown:true,gameId:'01000001'+serial.toString(16).padStart(8,'0'),gameEnded:false,participantMask:affected.reduce((mask,d)=>mask|(1<<(d.id-1)),0),mode:arena.rules.mode,rulesRevision:arena.revisions.rules,teamPolicy:arena.teamPolicy};clockEpoch=1;for(const d of affected)Object.assign(d,{playing:1,alive:1,score:0,kills:0,deaths:0,shots:0,shotsKnown:true,match:session,ammo:arena.rules.ammoMax,ammoMax:arena.rules.ammoMax,respawns:arena.rules.mode==='score'?arena.rules.lives:undefined,lives:arena.rules.mode==='lives'?arena.rules.lives:undefined,remainingMs:arena.rules.minutes?arena.rules.minutes*60000:null,clockEpoch});}
      else if(action==='stop'){for(const d of affected)d.playing=0;if(player===null){descriptor.gameEnded=true;testMode=false;for(const d of devices)d.testMode=false;testDarkUntil.clear();}}
      else if(player===null&&['pause','resume','clear-cheats','synchronize'].includes(action)){globalAdmin.revision++;if(action==='pause'||action==='resume')globalAdmin.paused=action==='pause';if(action==='clear-cheats')for(const d of affected)d.cheats=0;}
      else for(const d of affected){d.adminRevision++;if(action==='kill')d.alive=0;else if(action==='revive'){d.alive=1;if(d.lives===0)d.lives=1;}else if(action==='pause'||action==='resume')d.paused=action==='pause';else if(action==='disable'||action==='enable'){d.disabled=action==='disable';d.enabled=!d.disabled;}else if(action==='lights-on'||action==='lights-off')d.lights=action==='lights-on'?1:0;else if(action==='disconnect'){d.hasSavedKit=false;d.front=d.back=d.playing=0;for(const t of devices.filter(t=>t.kind==='target'&&t.gun===d.id)){t.finalized=false;t.linked=t.paired=0;}}else throw new Error('Unknown action');}
      return {queued:true,action,match:session,players:affected.map(d=>d.id),revision:['start','stop'].includes(action)?session:player===null?globalAdmin.revision:affected[0].adminRevision};
    },
    testHit(targetId,playerId=null){
      const target=devices.find(d=>d.kind==='target'&&d.id===targetId&&d.online&&d.testMode&&!d.lowPower),gun=devices.find(d=>d.kind==='gun'&&d.id===playerId&&d.online&&d.testMode&&!d.lowPower);
      if(!testMode||!target||now()<(testDarkUntil.get(targetId)??0)||playerId!==null&&!gun||playerId===null&&!arena.rules.unsafeIr)return null;
      testDarkUntil.set(targetId,now()+2000);return {target:targetId,player:playerId,confirmed:playerId!==null};
    },
    maintenance(kind,id){if(selected(null).some(d=>d.playing))throw new Error('Stop the match before updating');const d=devices.find(d=>d.kind===kind&&d.id===id);if(!d?.online)throw new Error('Device unavailable');return update={token:1,state:'accepted',kind,id,ap:'lasergame-'+kind+'-'+id};}
  };
}
