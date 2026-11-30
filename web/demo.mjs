import {DEFAULT_NAMES,DEFAULT_TEAMS,DEFAULT_RULES} from './arena.mjs';
import {decodeCommand,readNameField,rulesFromBytes,ACTIONS} from './control-wire.mjs';

export function fixtures() {
  const base={kind:'gun',protocol:5,firmwareCode:401,team:0,friendlyFire:true,online:true,front:1,back:1,playing:1,alive:1,lights:1,hue:0,ammo:34,ammoMax:40,health:1,reloading:false,actionMs:0,actionFresh:true,actionKnown:true,teamConfirmed:true,hasSavedKit:true,setupRevs:{names:1,teams:1,rules:1},clockEpoch:1,respawns:3,usedBaseReturns:0,rules:{respawns:3,returns:2,respawn:8,minutes:20},remainingMs:754000,age:0,match:2201,scoreFresh:true,statusFresh:true,updateReady:true,sharedUpdateReady:true,uptime:843,rx:3142,drops:0,heap:31800,gap:72};
  const guns=[
    {...base,id:1,team:1,hue:64,score:1150,kills:14,deaths:5},
    {...base,id:2,team:2,hue:160,score:950,kills:12,deaths:5,ammo:21},
    {...base,id:3,team:1,hue:224,score:450,kills:7,deaths:5,ammo:8,alive:0,health:0,respawns:0},
    {...base,id:4,team:3,hue:32,score:250,kills:4,deaths:3,playing:0,back:0,drops:2,gap:348},
    {...base,id:5,team:2,hue:0,score:-50,kills:1,deaths:3,online:false,scoreFresh:false,statusFresh:false,age:18,uptime:null,rx:null,drops:null,heap:null,gap:null}
  ].map(d=>({...d,mac:'32:32:32:32:32:'+d.id.toString(16).padStart(2,'0')}));
  const targets=[{id:19,gun:1,position:'Front'},{id:20,gun:1,position:'Back'},{id:21,gun:2,position:'Front'},{id:22,gun:2,position:'Back'},{id:23,gun:3,position:'Front'},{id:24,gun:3,position:'Back'},{id:25,gun:4,position:'Front'},{id:26,gun:4,position:'Back',linked:0}].map(d=>({kind:'target',protocol:5,firmwareCode:401,updateReady:true,sharedUpdateReady:true,online:true,linked:1,paired:1,finalized:true,age:0,uptime:812,rx:2498,drops:0,heap:34000,gap:23,...d,mac:'32:32:32:32:50:'+d.id.toString(16).padStart(2,'0')}));
  return [...guns,...targets];
}
export function createDemoSource() {
  let devices=fixtures(),session=2201,update=null,clockEpoch=1,arena={names:[...DEFAULT_NAMES],teams:structuredClone(DEFAULT_TEAMS),rules:{...DEFAULT_RULES,returns:2},revisions:{names:1,teams:1,rules:1}};
  const started=Date.now();
  return {
    snapshot() { return {demo:true,controlVersion:1,firmware:'4.1',hostPlayer:1,mainPlayer:1,mainTerm:1,channel:1,protocol:5,clockEpoch,arena:structuredClone(arena),match:session,uptime:843+Math.floor((Date.now()-started)/1000),heap:31800,rx:3142,queued:2860,delivered:2858,sendErrors:0,deliveryErrors:2,malformed:0,overflow:0,serviceGap:72,registryDrops:0,events:[],update,devices:structuredClone(devices).map(d=>d.kind==='gun'?{...d,name:arena.names[d.id-1],teamName:arena.teams[d.team].name,color:arena.teams[d.team].color}:d)}; },
    command(bytes){
      const c=decodeCommand(bytes),v=new DataView(c.payload.buffer,c.payload.byteOffset,c.payload.byteLength);let revision=0;
      const sync=key=>devices.filter(d=>d.kind==='gun'&&d.online).forEach(d=>d.setupRevs={...d.setupRevs,[key]:arena.revisions[key]});
      const expected=key=>{if(c.expectedRevision!==arena.revisions[key])throw new Error('Settings changed; reopen the editor');};
      if(c.operation===1){expected('names');const name=readNameField(c.payload);if(arena.names[c.target-1]!==name){arena.names[c.target-1]=name;arena.revisions.names++;sync('names');}revision=arena.revisions.names;}
      else if(c.operation===2){expected('teams');if(devices.some(d=>d.kind==='gun'&&d.online&&d.playing))throw new Error('Team choice is lobby-only');const d=devices.find(d=>d.kind==='gun'&&d.id===c.target);if(!d?.online||c.payload[0]>7)throw new Error('Player unavailable');d.team=c.payload[0];d.teamConfirmed=true;revision=arena.revisions.teams;}
      else if(c.operation===3){expected('teams');if(c.payload[11])throw new Error('Invalid team record');const team={id:c.target,name:readNameField(c.payload.slice(0,8)),color:'#'+Array.from(c.payload.slice(8,11),value=>value.toString(16).padStart(2,'0')).join('')};if(JSON.stringify(team)!==JSON.stringify(arena.teams[c.target])){arena.teams[c.target]=team;arena.revisions.teams++;sync('teams');}revision=arena.revisions.teams;}
      else if(c.operation===4){expected('rules');const rules=rulesFromBytes(c.payload);if(JSON.stringify(rules)!==JSON.stringify(arena.rules)){arena.rules=rules;arena.revisions.rules++;sync('rules');for(const d of devices.filter(d=>d.kind==='gun'&&d.online))d.rules={respawns:rules.respawns,returns:rules.returns,respawn:rules.respawnMs/1000,minutes:rules.minutes};}revision=arena.revisions.rules;}
      else if(c.operation===5){if(v.getUint16(2,true)!==session||c.expectedRevision!==clockEpoch||clockEpoch===255)throw new Error('Clock unavailable or changed');clockEpoch++;for(const d of devices.filter(d=>d.kind==='gun'&&d.online&&d.playing)){d.remainingMs=Math.max(0,Math.min(0xffffff,d.remainingMs+v.getInt16(0,true)*60000));d.clockEpoch=clockEpoch;if(!d.remainingMs)d.playing=0;}revision=clockEpoch;}
      else if(c.operation===6||c.operation===8){const action=Object.keys(ACTIONS).find(key=>ACTIONS[key]===c.payload[0]);if(action==='disconnect'){const d=devices.find(d=>d.kind==='gun'&&d.id===c.target);if(!d)throw new Error('Player unavailable');d.hasSavedKit=false;d.front=d.back=d.playing=0;d.teamConfirmed=false;for(const target of devices.filter(t=>t.kind==='target'&&t.gun===d.id)){target.finalized=false;target.linked=target.paired=0;}}
        else {const result=this.control(action,c.operation===8?null:c.target);revision=action==='base-return'?result.previousReturns+1:action==='start'||action==='stop'?session:0;}}
      else if(c.operation!==9)throw new Error('Unsupported demo command');
      return {queued:true,status:202,code:0,requestId:c.requestId,revision};
    },
    configure(player,rule,value) {
      if(devices.some(d=>d.kind==='gun'&&d.online&&d.playing))throw new Error('Stop the match first');
      const d=devices.find(d=>d.kind==='gun'&&d.id===player);if(!d?.online)throw new Error('Gun offline');
      if(rule==='team'){d.team=(value>>8)&7;d.hue=value&255;d.friendlyFire=Boolean(value&(1<<16));}
      else d.rules={...d.rules,[rule]:value};
    },
    control(action,player=null) {
      if(action==='base-return'){
        const d=devices.find(d=>d.kind==='gun'&&d.id===Number(player));
        if(!d?.online||!d.playing||d.alive||d.respawns!==0||!d.front||!d.back||d.usedBaseReturns>=d.rules.returns)throw new Error('No base return available');
        const previousReturns=d.usedBaseReturns;d.usedBaseReturns++;d.alive=1;d.health=arena.rules.healthMax;d.respawns=d.rules.respawns;d.ammo=d.ammoMax=arena.rules.ammoMax;
        return {queued:true,action,match:d.match,previousReturns,players:[d.id]};
      }
      if(!['start','stop','lights-on','lights-off'].includes(action))throw new Error('Unknown action');
      const playing=devices.find(d=>d.kind==='gun'&&d.online&&d.playing);
      if(player===null&&action==='start'&&playing)throw new Error('Stop the current match first');
      const selected=devices.filter(d=>d.kind==='gun'&&d.online&&(player===null?(action==='start'?(d.front&&d.back):d.playing):d.id===Number(player))&&(action!=='start'||(d.front&&d.back)));
      if(!selected.length)throw new Error('Gun not ready');
      if(action==='start')session=player===null?session+1:playing?.match??session+1;
      for(const d of selected) {
        if(action==='start'){if(d.match!==session)d.score=d.kills=d.deaths=0;d.playing=1;d.alive=1;d.health=arena.rules.healthMax;d.ammo=d.ammoMax=arena.rules.ammoMax;d.match=session;d.scoreFresh=true;d.clockEpoch=clockEpoch=1;d.remainingMs=arena.rules.minutes?arena.rules.minutes*60000:null;}
        else if(action==='stop')d.playing=0;
        else d.lights=action==='lights-on'?1:0;
      }
      return {queued:true,action,match:action==='start'?session:0,players:selected.map(d=>d.id)};
    },
    maintenance(kind,id) {
      if(devices.some(d=>d.kind==='gun'&&d.online&&d.playing))throw new Error('Stop the match before updating');
      const d=devices.find(d=>d.kind===kind&&d.id===Number(id));
      if(!d?.online||!d.updateReady)throw new Error('Device not ready');
      update={token:1,state:'accepted',kind,id:Number(id),ap:'lasergame-'+kind+'-'+id};
      return update;
    }
  };
}
