import {colorSynced,playerTeam,rgbaTint,lifeState} from './arena.mjs';
import {CONFIGURED_GUNS} from './equipment-config.mjs';

export const colors = ['#d08680','#d4b878','#a8bf83','#83b298','#85b9bb','#88a8d4','#b29cce','#cb9fba'];
export const teamColor = hue => 'hsl('+Math.round((Number(hue)&255)*360/256)+' 55% 65%)';
export function playerCardStyle(player,arena=null){
  if(lifeState(player)==='offline')return '';
  if(arena){if(!colorSynced(player,arena))return '';const color=playerTeam(player,arena).color;return '--kit-surface:'+rgbaTint(color)+';--kit-hover:'+rgbaTint(color,.18);}
  if(player.seen===false||!Number.isInteger(player.hue)||player.hue<0||player.hue>255)return '';
  const hue=Math.round(player.hue*360/256);
  return '--kit-surface:hsl('+hue+' 32% 13%);--kit-hover:hsl('+hue+' 28% 16%)';
}
export const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const gunLabel = id => 'Gun ' + String(id).padStart(2,'0');
export const ready = d => !!d.online && !d.usbUploading && !d.usbUnavailableTarget && d.statusFresh !== false && !!d.front && !!d.back && d.protocol === 5;
export const scoreKnown = d => Number.isFinite(d.score) && Number.isInteger(d.kills) && Number.isInteger(d.deaths);
export const number = n => Number.isFinite(n) ? n.toLocaleString('en-US') : '—';
export const activeMatch = devices => devices.find(d => d.kind === 'gun' && d.online && d.playing && d.match)?.match ?? 0;
export const currentScore = (d,match) => d.online && !d.usbUploading && d.scoreFresh && scoreKnown(d) && (!match || d.match === match);
export const uptime = n => Number.isFinite(n) ? Math.floor(n/3600).toString().padStart(2,'0') + ':' + Math.floor(n/60%60).toString().padStart(2,'0') + ':' + Math.floor(n%60).toString().padStart(2,'0') : '—';
export const firmwareVersion = code => Number.isInteger(code)&&code>=100&&code<=65535?Math.floor(code/100)+'.'+code%100:'—';
export function firmwareLabel(device){
  const version=firmwareVersion(device?.firmwareCode);
  return version==='—'?version:version+(!device.online||device.statusFresh===false?' · last known':'');
}
export function rankPlayers(devices,match=activeMatch(devices)) {
  return devices.filter(d => d.kind === 'gun').sort((a,b) => {
    const af = currentScore(a,match), bf = currentScore(b,match);
    if (af !== bf) return af ? -1 : 1;
    if (af) return b.score - a.score || b.kills - a.kills || a.deaths - b.deaths || a.id - b.id;
    return a.id - b.id;
  });
}
export function deviceState(d,mode=null) {
  if (d.verifyingFirmware) return 'Verifying';
  if (d.updating) return 'Updating';
  if (d.monitoringPaused) return 'Monitoring paused';
  if (d.seen === false) return 'Not seen';
  if (!d.online) return 'Offline';
  if (d.protocol !== 5) return 'Update firmware';
  if (d.statusFresh === false) return 'Status stale';
  if (d.lowPower===true) return 'Low power';
  if (d.testMode===true) return d.kind==='target'?(d.testDark===true?'Test hit · dark':'Testing · ready'):'Testing · unlimited ammo';
  if (d.disabled===true) return 'Paused by admin';
  if (d.paused===true) return 'Player paused';
  if (d.kind === 'target') return targetLinked(d) ? 'Paired' : targetAssociated(d) ? 'Reconnecting' : 'Unpaired';
  if (!ready(d)) return 'Partial link';
  if (!d.playing) return 'Idle';
  return d.alive ? 'Playing' : mode==='score'||d.respawnsUnlimited===true||d.respawns>0 ? 'Respawning' : 'Out';
}
export function targetAssociated(target) {
  return target.kind==='target' && Number.isInteger(target.gun) && target.gun>=1 && target.gun<=15 &&
    (target.finalized===true || target.finalized===1 || (target.finalized===undefined && !!target.linked));
}
export const targetLinked = target => targetAssociated(target)&&!!target.linked;
export function targetLedState(target,devices){
  if(!target.online||target.statusFresh===false)return 'Unknown · no fresh status';
  if(target.lowPower===true)return 'Off · standby';
  if(target.lowPower!==false)return 'Unknown · power not reported';
  if(target.testMode===true)return target.testDark===true?'Off · test hit':'Test pattern';
  if(!targetLinked(target))return 'Pairing indicator';
  const owner=devices.find(d=>d.kind==='gun'&&d.id===target.gun);
  if(!owner?.online||owner.statusFresh===false)return 'Unknown · owner state unavailable';
  if(owner.lights===false||owner.lights===0)return 'Off · lights disabled';
  if(owner.lights!==true&&owner.lights!==1)return 'Unknown · lights not reported';
  if(owner.alive===false||owner.alive===0){
    if(owner.playing===true||owner.playing===1)return 'Off · in-game death';
    if(!Number.isInteger(target.firmwareCode)||!target.firmwareCode)return 'Unknown · firmware not reported';
    if(target.firmwareCode<416)return 'Off · old lobby death flag';
  }
  return owner.playing?'Game pattern':'Lobby pattern';
}
export function playerKit(gun,devices) {
  return ['Front','Back'].map(position=>devices.filter(d=>targetAssociated(d)&&d.gun===gun.id&&d.position===position)
    .sort((a,b)=>Number(b.online)-Number(a.online)||(a.age??Infinity)-(b.age??Infinity)||a.id-b.id)[0]);
}
export function unpairedTargets(devices) {
  const grouped=new Set(playerRoster(devices).flatMap(gun=>playerKit(gun,devices).filter(Boolean)));
  return devices.filter(d=>d.kind==='target'&&!grouped.has(d)).sort((a,b)=>a.id-b.id);
}
// Sibling identity is physical configuration, not a transient gun link.
export function targetKits(devices){
  const targets=devices.filter(d=>d.kind==='target').sort((a,b)=>a.id-b.id),byId=new Map(targets.map(d=>[d.id,d])),used=new Set(),conflicts=new Set(),kits=[];
  const sibling=d=>{const id=d.sibling??d.siblingId;return Number.isInteger(id)&&id>=1&&id<=254&&id!==d.id?id:null;};
  const claims=new Map();for(const d of targets){const id=sibling(d);if(id!==null)claims.set(id,[...(claims.get(id)??[]),d.id]);}
  for(const [id,owners] of claims)if(owners.length>1){conflicts.add(id);for(const owner of owners)conflicts.add(owner);}
  for(const d of targets){const id=sibling(d),peer=byId.get(id);if(peer&&((sibling(peer)!==null&&sibling(peer)!==d.id)||(d.position&&peer.position&&d.position===peer.position))){conflicts.add(d.id);conflicts.add(peer.id);}}
  for(const d of targets){
    if(used.has(d.id))continue;used.add(d.id);
    // One validated physical claim is sufficient for grouping, even when its
    // sibling sorts first and has not reported its own metadata yet.
    const reverse=claims.get(d.id),claimed=sibling(d)??(reverse?.length===1?reverse[0]:null);
    const id=conflicts.has(d.id)||conflicts.has(claimed)?null:claimed,peer=id===null?null:byId.get(id);
    const members=[d];if(id!==null&&!used.has(id)&&!conflicts.has(id)){members.push(peer??{kind:'target',id,sibling:d.id,seen:false,online:false,statusFresh:false,position:null});used.add(id);}
    const owners=members.map(t=>targetAssociated(t)?t.gun:null),owner=owners.every(value=>value!==null&&value===owners[0])?owners[0]:null;
    kits.push({key:members.map(t=>t.id).sort((a,b)=>a-b).join(':'),members,owner,siblingKnown:id!==null,conflict:conflicts.has(d.id),online:members.filter(t=>t.online).length});
  }
  return kits;
}
export function equipmentLamp(device,paired=false) {
  if(device.updating||device.verifyingFirmware)return 'transfer';
  return device.usbUploading||device.monitoringPaused||!device.online?'off':paired&&device.statusFresh!==false&&device.protocol===5?'on':'warn';
}
export function usbRecord(port){
  const r=port.record;
  return typeof port.connectionKey==='string'&&port.connectionKey&&r&&['gun','target'].includes(r.kind)&&Number.isInteger(r.id)&&r.id>=1&&r.id<=(r.kind==='gun'?15:254)&&['connected','uploading','complete','failed'].includes(r.state)?r:null;
}
export function withUsbStatus(devices,ports,stale=false,now=Date.now()){
  const result=devices.map(d=>({...d,usbConnected:false,usbUploading:false,usbUnavailableTarget:false}));
  if(stale)return result;
  for(const port of ports){
    const r=usbRecord(port);if(!r)continue;
    let device=result.find(d=>d.kind===r.kind&&d.id===r.id);
    if(!device){device={kind:r.kind,id:r.id,seen:false,online:false,statusFresh:false,scoreFresh:false,mac:'',score:null,kills:null,deaths:null,...(['Front','Back'].includes(r.position)?{position:r.position}:{}),...(Number.isInteger(r.firmwareCode)?{firmwareCode:r.firmwareCode}:{})};result.push(device);}
    const age=now-r.updatedAt;device.usbConnected=true;
    device.usbUploading=r.state==='uploading'&&r.statusFresh===true&&Number.isFinite(age)&&age>=0&&age<10000;
    if(device.usbUploading)device.updating=true;
  }
  for(const target of result)if(target.kind==='target'&&target.usbUploading&&targetAssociated(target)){
    const owner=result.find(d=>d.kind==='gun'&&d.id===target.gun);if(owner)owner.usbUnavailableTarget=true;
  }
  return result;
}
export function withUpdateStatus(devices,updates,previous=[],monitoringPaused=false){
  if(monitoringPaused){
    const seen=new Set(devices.map(d=>d.kind+':'+d.id));devices=[...devices];
    for(const d of previous)if(!seen.has(d.kind+':'+d.id)){devices.push(d);seen.add(d.kind+':'+d.id);}
  }
  const states=new Map(updates.map(d=>[d.kind+':'+d.id,d.state]));
  const display=devices.map(d=>({...d,updating:states.has(d.kind+':'+d.id),verifyingFirmware:states.get(d.kind+':'+d.id)==='verifying',monitoringPaused,...(monitoringPaused?{online:false,statusFresh:false,scoreFresh:false}:{})}));
  for(const update of updates)if(!display.some(d=>d.kind===update.kind&&d.id===update.id)){
    const known=previous.find(d=>d.kind===update.kind&&d.id===update.id);
    display.push({...known,kind:update.kind,id:update.id,seen:known?.seen??false,online:false,statusFresh:false,scoreFresh:false,score:null,kills:null,deaths:null,age:null,mac:known?.mac??'',updating:true,verifyingFirmware:update.state==='verifying',monitoringPaused});
  }
  for(const update of updates)if(Number.isFinite(update.progress)){
    const device=display.find(d=>d.kind===update.kind&&d.id===update.id);
    if(device)device.uploadProgress=Math.max(0,Math.min(100,Math.round(update.progress)));
  }
  return display;
}
export function confirmed(pending, devices) {
  if (!pending.players.length) return false;
  return pending.players.every(id => {
    const d = devices.find(d => d.kind === 'gun' && d.id === id);
    if (!d || !d.online || d.statusFresh===false) return false;
    if (pending.action === 'start') return !!d.playing && !!d.match && (!pending.match || d.match === pending.match);
    if (pending.action === 'stop') return (d.playing===false||d.playing===0)&&
      (pending.cancelledStart||!pending.match||d.match===pending.match);
    if(pending.action==='disconnect')return d.actionKnown===true&&d.actionFresh===true&&d.hasSavedKit===false;
    if(['kill','revive','pause','resume','disable','enable'].includes(pending.action)){if(d.adminRevision!==pending.revision)return false;return pending.action==='kill'?d.alive===false||d.alive===0:pending.action==='revive'?!!d.alive:pending.action==='pause'?d.paused===true:pending.action==='resume'?d.paused===false:pending.action==='disable'?d.disabled===true:d.disabled===false;}
    return ['lights-on','lights-off'].includes(pending.action)&&!!d.lights === (pending.action === 'lights-on');
  });
}
export function playerRoster(devices) {
  const configured=new Set(CONFIGURED_GUNS.map(d=>d.id)),observed=new Map(devices.filter(d=>d.kind==='gun'&&Number.isInteger(d.id)&&d.id>=1&&d.id<=15).map(d=>[d.id,d])),ids=new Set([...configured,...observed.keys()]);
  return [...ids].sort((a,b)=>a-b).map(id=>{const gun=observed.get(id);return gun?{...gun,seen:gun.seen!==false,unconfigured:!configured.has(id)}:{kind:'gun',id,seen:false,online:false,statusFresh:false,protocol:0,score:null,kills:null,deaths:null,age:null,mac:'',hue:0,unconfigured:!configured.has(id)};});
}
export function playerSignals(gun,devices) {
  const result=[{label:'Gun'+(gun.usbConnected?' · USB':''),state:equipmentLamp(gun,ready(gun)),text:gun.lowPower===true||gun.testMode===true?deviceState(gun):gun.verifyingFirmware?'Verifying':gun.updating?'Updating':gun.monitoringPaused?'Monitoring paused':gun.seen===false?'Not seen':!gun.online?'Offline':ready(gun)?'Paired':'Unpaired',firmware:firmwareLabel(gun)}];
  const kit=playerKit(gun,devices);
  for(const [index,position,field] of [[0,'Front','front'],[1,'Back','back']]) {
    const target=kit[index];
    // Missing target reports cannot prove the gun's saved pairing was erased.
    let state='off',text=gun.monitoringPaused||gun.hasSavedKit!==false?'Unknown':'Not paired';
    if(target){state=equipmentLamp(target,targetLinked(target)&&!!gun.online&&gun.statusFresh!==false&&!!gun[field]);text=target.lowPower===true||target.testMode===true?deviceState(target):target.verifyingFirmware?'Verifying':target.updating?'Updating':target.monitoringPaused?'Unknown':state==='off'?'Offline':state==='on'?'Paired':'Reconnecting';}
    result.push({label:position+(target?' '+target.id:'')+(target?.usbConnected?' · USB':''),state,text,targetId:target?.id,firmware:firmwareLabel(target)});
  }
  return result;
}
export const messages = {1:'Pair front',2:'Pair accepted',3:'Invite rear',4:'Reconnect',5:'Heartbeat',6:'Heartbeat reply',7:'Probe',8:'Probe reply',10:'Hit',15:'Pair rear',16:'Target state',18:'Hit ack',30:'Game control',40:'Respawns',42:'Respawn time',43:'Game duration',44:'Lights',50:'Unpair',60:'Eliminate',73:'Kill credit',77:'Capabilities',80:'Enter update mode',81:'Update acknowledgement',119:'Shots',122:'Player state',123:'Global state',124:'State report',133:'Game descriptor',136:'Game commit'};
