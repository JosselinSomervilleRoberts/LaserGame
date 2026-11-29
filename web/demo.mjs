export function fixtures() {
  const base={kind:'gun',protocol:5,online:true,front:1,back:1,playing:1,alive:1,lights:1,hue:0,ammo:34,respawns:3,usedBaseReturns:0,rules:{respawns:3,returns:2,respawn:8,minutes:20},remainingMs:754000,age:0,match:2201,scoreFresh:true,statusFresh:true,updateReady:true,sharedUpdateReady:true,uptime:843,rx:3142,drops:0,heap:31800,gap:72};
  const guns=[
    {...base,id:1,hue:64,score:1150,kills:14,deaths:5},
    {...base,id:2,hue:160,score:950,kills:12,deaths:5,ammo:21},
    {...base,id:3,hue:224,score:450,kills:7,deaths:5,ammo:8,alive:0,respawns:0},
    {...base,id:4,hue:32,score:250,kills:4,deaths:3,playing:0,back:0,drops:2,gap:348},
    {...base,id:5,hue:0,score:-50,kills:1,deaths:3,online:false,scoreFresh:false,statusFresh:false,age:18,uptime:null,rx:null,drops:null,heap:null,gap:null}
  ].map(d=>({...d,mac:'32:32:32:32:32:'+d.id.toString(16).padStart(2,'0')}));
  const targets=[{id:19,gun:1,position:'Front'},{id:20,gun:1,position:'Back'},{id:21,gun:2,position:'Front'},{id:22,gun:2,position:'Back'},{id:23,gun:4,position:'Front'},{id:24,gun:4,position:'Back',linked:0}].map(d=>({kind:'target',protocol:5,updateReady:true,sharedUpdateReady:true,online:true,linked:1,paired:1,age:0,uptime:812,rx:2498,drops:0,heap:34000,gap:23,...d,mac:'32:32:32:32:50:'+d.id.toString(16).padStart(2,'0')}));
  return [...guns,...targets];
}
export function createDemoSource() {
  let devices=fixtures(),session=2201,update=null;
  const started=Date.now();
  return {
    snapshot() { return {demo:true,hostPlayer:1,mainPlayer:1,mainTerm:1,channel:1,protocol:5,match:session,uptime:843+Math.floor((Date.now()-started)/1000),heap:31800,rx:3142,queued:2860,delivered:2858,sendErrors:0,deliveryErrors:2,malformed:0,overflow:0,serviceGap:72,registryDrops:0,events:[],update,devices:structuredClone(devices)}; },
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
        const previousReturns=d.usedBaseReturns;d.usedBaseReturns++;d.alive=1;d.respawns=d.rules.respawns;d.ammo=40;
        return {queued:true,action,match:d.match,previousReturns,players:[d.id]};
      }
      if(!['start','stop','lights-on','lights-off'].includes(action))throw new Error('Unknown action');
      const playing=devices.find(d=>d.kind==='gun'&&d.online&&d.playing);
      if(player===null&&action==='start'&&playing)throw new Error('Stop the current match first');
      const selected=devices.filter(d=>d.kind==='gun'&&d.online&&(player===null?(action==='start'?(d.front&&d.back):d.playing):d.id===Number(player))&&(action!=='start'||(d.front&&d.back)));
      if(!selected.length)throw new Error('Gun not ready');
      if(action==='start')session=player===null?session+1:playing?.match??session+1;
      for(const d of selected) {
        if(action==='start'){if(d.match!==session)d.score=d.kills=d.deaths=0;d.playing=1;d.match=session;d.scoreFresh=true;}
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
