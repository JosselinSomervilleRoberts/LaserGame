import {DEFAULT_NAMES,DEFAULT_TEAMS,DEFAULT_RULES} from './arena.mjs';
import {decodeCommand,readNameField,rulesFromBytes,ACTIONS,GLOBAL_ACTIONS} from './control-wire.mjs';

export function fixtures(){
  const base={kind:'gun',protocol:5,firmwareCode:402,team:0,online:true,front:1,back:1,playing:1,alive:1,lights:1,ammo:34,ammoMax:40,reloading:false,actionMs:0,actionFresh:true,actionKnown:true,teamConfirmed:true,hasSavedKit:true,setupRevs:{names:1,teams:1,rules:1,defaults:1},clockEpoch:1,respawns:255,respawnsUnlimited:true,remainingMs:754000,age:0,match:2201,scoreFresh:true,statusFresh:true,shotsKnown:true,cheats:0,disabled:false,paused:false,enabled:true,adminRevision:1,updateReady:true,sharedUpdateReady:true,uptime:843,rx:3142,drops:0,heap:31800,gap:72};
  const guns=[{id:1,team:1,score:1150,kills:14,deaths:5,shots:38},{id:2,team:2,score:950,kills:12,deaths:5,shots:41,ammo:21},{id:3,team:1,score:450,kills:7,deaths:5,shots:29,ammo:8,alive:0,respawns:0},{id:4,team:3,score:250,kills:4,deaths:3,shots:18,playing:0,back:0},{id:5,team:2,score:-50,kills:1,deaths:3,shots:null,shotsKnown:false,online:false,scoreFresh:false,statusFresh:false,age:18}].map(d=>({...base,...d,mac:'32:32:32:32:32:'+d.id.toString(16).padStart(2,'0'),factoryMac:'A4:CF:12:84:30:'+d.id.toString(16).padStart(2,'0')}));
  const targets=[[19,42,1],[21,56,2],[23,24,3],[25,26,4],[80,91,null]].flatMap(([front,back,gun])=>[[front,back,'Front'],[back,front,'Back']].map(([id,sibling,position])=>({kind:'target',id,sibling,position,gun,protocol:5,firmwareCode:402,updateReady:true,sharedUpdateReady:true,online:gun!==null,linked:gun?1:0,paired:gun?1:0,finalized:!!gun,statusFresh:!!gun,age:0,uptime:812,rx:2498,drops:0,heap:34000,gap:23,mac:'32:32:32:32:50:'+id.toString(16).padStart(2,'0')})));
  targets.find(d=>d.id===26).linked=0;return [...guns,...targets];
}
export function createDemoSource(){
  let devices=fixtures(),session=2201,serial=1,clockEpoch=1,update=null;
  const arena={names:[...DEFAULT_NAMES],teams:structuredClone(DEFAULT_TEAMS),rules:{...DEFAULT_RULES},defaults:{...DEFAULT_RULES},revisions:{names:1,teams:1,rules:1,defaults:1}},globalAdmin={known:true,revision:1,paused:false};
  let descriptor={descriptorKnown:true,gameId:'0100000100000001',gameEnded:false,participantMask:15,mode:'score',rulesRevision:1};
  const selected=player=>devices.filter(d=>d.kind==='gun'&&d.online&&(player===null||d.id===player)),sync=key=>selected(null).forEach(d=>d.setupRevs[key]=arena.revisions[key]);
  return {
    snapshot(){return {demo:true,controlVersion:2,firmware:'4.2',hostPlayer:1,mainPlayer:1,mainTerm:1,mainReady:true,channel:1,protocol:5,clockEpoch,arena:structuredClone(arena),meta:{...descriptor},globalAdmin:{...globalAdmin},match:session,uptime:843,heap:31800,rx:3142,queued:2860,delivered:2858,deliveryErrors:2,malformed:0,overflow:0,serviceGap:72,events:[],update,devices:structuredClone(devices).map(d=>d.kind==='gun'?{...d,name:arena.names[d.id-1],teamName:arena.teams[d.team].name,color:arena.teams[d.team].color}:d)};},
    command(bytes){
      const c=decodeCommand(bytes),v=new DataView(c.payload.buffer,c.payload.byteOffset,c.payload.byteLength);if(c.version!==2)throw new Error('Demo requires 4.2 commands');let revision=0;
      const expected=key=>{if(c.expectedRevision!==arena.revisions[key])throw new Error('Settings changed; reopen the editor');};
      if(c.operation===1){expected('names');arena.names[c.target-1]=readNameField(c.payload);revision=++arena.revisions.names;sync('names');}
      else if(c.operation===2){expected('teams');const d=selected(c.target)[0];if(!d||c.payload[0]>7)throw new Error('Player unavailable');d.team=c.payload[0];d.teamConfirmed=true;revision=arena.revisions.teams;}
      else if(c.operation===3){expected('teams');if(c.payload[11]&~1)throw new Error('Invalid team lights');arena.teams[c.target]={id:c.target,name:readNameField(c.payload.slice(0,8)),color:'#'+Array.from(c.payload.slice(8,11),x=>x.toString(16).padStart(2,'0')).join(''),lightsOff:!!c.payload[11]};revision=++arena.revisions.teams;sync('teams');}
      else if([4,11,12].includes(c.operation)){const key=c.operation===11?'defaults':'rules';expected(key);const r=c.operation===12?{...arena.defaults}:rulesFromBytes(c.payload);if(key==='rules'&&r.mode!==arena.rules.mode&&selected(null).some(d=>d.playing))throw new Error('Mode changes are lobby-only');arena[key]=r;revision=++arena.revisions[key];sync(key);}
      else if(c.operation===5){if(v.getUint16(2,true)!==session||c.expectedRevision!==clockEpoch)throw new Error('Clock changed');revision=++clockEpoch;for(const d of selected(null).filter(d=>d.playing)){d.remainingMs=Math.max(0,d.remainingMs+v.getInt16(0,true)*60000);d.clockEpoch=clockEpoch;}}
      else if(c.operation===7){const d=selected(c.target)[0];if(!d||c.payload[0]>7)throw new Error('Player unavailable');d.cheats=c.payload[0];revision=++d.adminRevision;}
      else if(c.operation===6||c.operation===8){const actions=c.operation===8?GLOBAL_ACTIONS:ACTIONS,action=Object.keys(actions).find(key=>actions[key]===c.payload[0]);revision=this.control(action,c.operation===8?null:c.target).revision;}
      else if(c.operation!==9)throw new Error('Unsupported demo command');
      return {version:2,queued:true,status:202,code:0,requestId:c.requestId,revision};
    },
    control(action,player=null){
      let affected=selected(player);if(!affected.length)throw new Error('Player unavailable');
      if(action==='start'){if(selected(null).some(d=>d.playing))throw new Error('Stop the current match first');affected=affected.filter(d=>d.front&&d.back&&!d.disabled);if(!affected.length)throw new Error('No ready kits');session++;serial++;descriptor={descriptorKnown:true,gameId:'01000001'+serial.toString(16).padStart(8,'0'),gameEnded:false,participantMask:affected.reduce((mask,d)=>mask|(1<<(d.id-1)),0),mode:arena.rules.mode,rulesRevision:arena.revisions.rules};clockEpoch=1;for(const d of affected)Object.assign(d,{playing:1,alive:1,score:0,kills:0,deaths:0,shots:0,shotsKnown:true,match:session,ammo:arena.rules.ammoMax,ammoMax:arena.rules.ammoMax,respawns:arena.rules.mode==='score'?arena.rules.lives:undefined,lives:arena.rules.mode==='lives'?arena.rules.lives:undefined,remainingMs:arena.rules.minutes?arena.rules.minutes*60000:null,clockEpoch});}
      else if(action==='stop'){for(const d of affected)d.playing=0;if(player===null)descriptor.gameEnded=true;}
      else if(player===null&&['pause','resume','clear-cheats','synchronize'].includes(action)){globalAdmin.revision++;if(action==='pause'||action==='resume')globalAdmin.paused=action==='pause';if(action==='clear-cheats')for(const d of affected)d.cheats=0;}
      else for(const d of affected){d.adminRevision++;if(action==='kill')d.alive=0;else if(action==='revive'){d.alive=1;if(d.lives===0)d.lives=1;}else if(action==='pause'||action==='resume')d.paused=action==='pause';else if(action==='disable'||action==='enable'){d.disabled=action==='disable';d.enabled=!d.disabled;}else if(action==='lights-on'||action==='lights-off')d.lights=action==='lights-on'?1:0;else if(action==='disconnect'){d.hasSavedKit=false;d.front=d.back=d.playing=0;for(const t of devices.filter(t=>t.kind==='target'&&t.gun===d.id)){t.finalized=false;t.linked=t.paired=0;}}else throw new Error('Unknown action');}
      return {queued:true,action,match:session,players:affected.map(d=>d.id),revision:['start','stop'].includes(action)?session:player===null?globalAdmin.revision:affected[0].adminRevision};
    },
    maintenance(kind,id){if(selected(null).some(d=>d.playing))throw new Error('Stop the match before updating');const d=devices.find(d=>d.kind===kind&&d.id===id);if(!d?.online)throw new Error('Device unavailable');return update={token:1,state:'accepted',kind,id,ap:'lasergame-'+kind+'-'+id};}
  };
}
