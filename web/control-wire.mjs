// Software 4.2 controls; explicit 4.1 decoders remain for old monitor profiles.
// game state is confirmed from reported state/revisions by the dashboard.
export const CONTROL_MIME='application/vnd.lasergame.control',ACK_MIME='application/vnd.lasergame.ack';
export const PLAYER_CAPACITY=15,TEAM_CAPACITY=16;
export const CONTROL_OPS={name:1,team:2,teamEntry:3,rules:4,clock:5,player:6,cheats:7,match:8,sound:9,soundMap:10,defaults:11,resetRules:12,freeForAll:13,volume:14,resetDevice:15,makeMain:16,lowPower:17,targetSetup:18,testMode:19};
export const ACTIONS={start:1,stop:2,disconnect:3,kill:4,'lights-on':5,'lights-off':6,revive:7,pause:8,resume:9,disable:10,enable:11};
export const GLOBAL_ACTIONS={start:1,stop:2,pause:3,resume:4,'clear-cheats':5,synchronize:6};
export const ACK_MESSAGES=['Accepted','Invalid request','Settings changed; reload before editing','Use the current Main','Equipment busy','Configuration could not be saved','Not confirmed before timeout','Equipment unavailable','Firmware 4.2 required'];
const check=(value,message)=>{if(!value)throw new Error(message);};
const integer=(value,low,high)=>Number.isInteger(value)&&value>=low&&value<=high;
export function crc32(bytes){let crc=0xffffffff;for(const byte of bytes){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (~crc)>>>0;}
export function nameValue(value){check(typeof value==='string'&&/^[A-Za-z0-9 _-]{1,7}$/.test(value),'Use 1–7 letters, digits, spaces, - or _');return value.toUpperCase();}
export function nameBytes(value){const name=nameValue(value),bytes=new Uint8Array(8);for(let i=0;i<name.length;i++)bytes[i]=name.charCodeAt(i);return bytes;}
export function readNameField(bytes){check(bytes instanceof Uint8Array&&bytes.length===8,'Invalid name field');const end=bytes.indexOf(0);check(end>=1&&end<=7&&bytes.slice(end).every(value=>value===0),'Invalid name padding');const value=String.fromCharCode(...bytes.slice(0,end));check(nameValue(value)===value,'Invalid stored name');return value;}
export function colorValue(value){check(typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value),'Choose a six-digit RGB color');return value.toLowerCase();}
export function teamBytes(name,color,lightsOff=false){check(typeof lightsOff==='boolean','Invalid team lights');const bytes=new Uint8Array(12);bytes.set(nameBytes(name));const hex=colorValue(color).slice(1);for(let i=0;i<3;i++)bytes[8+i]=parseInt(hex.slice(i*2,i*2+2),16);bytes[11]=Number(lightsOff);return bytes;}
export function validRules41(r){
  return !!r&&(r.irCorrection===undefined||typeof r.irCorrection==='boolean')&&(r.unsafeIr===undefined||typeof r.unsafeIr==='boolean')&&(!r.unsafeIr||r.mode==='lives')&&integer(r.respawnMs,0,600000)&&integer(r.reloadMs,100,60000)&&integer(r.fireIntervalMs,80,5000)&&integer(r.ammoMax,1,99)&&integer(r.healthMax,1,9)&&
    ['respawns','returns','minutes'].every(key=>integer(r[key],0,255))&&['hitFront','hitBack','killFront','killBack'].every(key=>integer(r[key],-32768,32767))&&typeof r.lights==='boolean'&&typeof r.friendlyFire==='boolean';
}
export function rulesBytes41(r){
  check(validRules41(r),'Invalid legacy rules');const bytes=new Uint8Array(32),view=new DataView(bytes.buffer);
  view.setUint32(0,r.respawnMs,true);view.setUint32(4,r.reloadMs,true);view.setUint16(8,r.fireIntervalMs,true);bytes[10]=r.ammoMax;bytes[11]=r.healthMax;
  bytes[12]=r.respawns;bytes[13]=r.returns;bytes[14]=r.minutes;bytes[15]=Number(r.lights)|(Number(r.friendlyFire)<<1);
  for(const [at,key] of [[16,'hitFront'],[18,'hitBack'],[20,'killFront'],[22,'killBack']])view.setInt16(at,r[key],true);
  return bytes;
}
export function rulesFromBytes41(bytes){
  check(bytes instanceof Uint8Array&&bytes.length===32&&!(bytes[15]&~3)&&bytes.slice(24).every(value=>value===0),'Invalid rules field');const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const r={respawnMs:v.getUint32(0,true),reloadMs:v.getUint32(4,true),fireIntervalMs:v.getUint16(8,true),ammoMax:bytes[10],healthMax:bytes[11],respawns:bytes[12],returns:bytes[13],minutes:bytes[14],lights:!!(bytes[15]&1),friendlyFire:!!(bytes[15]&2),hitFront:v.getInt16(16,true),hitBack:v.getInt16(18,true),killFront:v.getInt16(20,true),killBack:v.getInt16(22,true)};check(validRules41(r),'Invalid rules limits');return r;
}
export function validRules(r){return !!r&&['score','lives'].includes(r.mode)&&(r.irCorrection===undefined||typeof r.irCorrection==='boolean')&&(r.unsafeIr===undefined||typeof r.unsafeIr==='boolean')&&integer(r.irDecoder===undefined?0:r.irDecoder,0,3)&&(r.irDecoder!==3||r.unsafeIr===true)&&(!r.unsafeIr||r.mode==='lives')&&integer(r.respawnMs,0,600000)&&integer(r.reloadMs,100,60000)&&integer(r.fireIntervalMs,80,5000)&&integer(r.ammoMax,1,99)&&integer(r.lives,r.mode==='lives'?1:0,255)&&integer(r.minutes,r.mode==='score'?1:0,255)&&['lights','friendlyFire','ammoUnlimited','holdToFire','disableShootingSound','disableKillConfirmationSound'].every(key=>typeof r[key]==='boolean')&&['killFront','killBack','deathFront','deathBack'].every(key=>integer(r[key],-32768,32767));}
export function rulesBytes(r){check(validRules(r),'Invalid rules; check the field limits');const b=new Uint8Array(32),v=new DataView(b.buffer);v.setUint32(0,r.respawnMs,true);v.setUint32(4,r.reloadMs,true);v.setUint16(8,r.fireIntervalMs,true);b[10]=r.ammoMax;b[11]=Number(r.mode==='lives');b[12]=r.lives;b[13]=Number(r.lights)|(Number(r.friendlyFire)<<1)|(Number(r.ammoUnlimited)<<2)|(Number(r.holdToFire)<<3)|(Number(r.disableShootingSound)<<4)|(Number(r.disableKillConfirmationSound)<<5)|(Number(r.irCorrection===true)<<6)|(Number(r.unsafeIr===true)<<7);b[14]=r.minutes;b[15]=r.irDecoder===undefined?0:r.irDecoder;for(const [at,key] of [[16,'killFront'],[18,'killBack'],[20,'deathFront'],[22,'deathBack']])v.setInt16(at,r[key],true);return b;}
export function rulesEqual(a,b){try{const left=rulesBytes(a),right=rulesBytes(b);return left.every((value,index)=>value===right[index]);}catch{return false;}}
export function rulesFromBytes(b,version=2){if(version===1)return rulesFromBytes41(b);check(b instanceof Uint8Array&&b.length===32&&b[11]<=1&&!(b[13]&~255)&&b[15]<=3&&b.slice(24).every(x=>x===0),'Invalid rules field');const v=new DataView(b.buffer,b.byteOffset,b.byteLength),r={mode:b[11]?'lives':'score',respawnMs:v.getUint32(0,true),reloadMs:v.getUint32(4,true),fireIntervalMs:v.getUint16(8,true),ammoMax:b[10],lives:b[12],lights:!!(b[13]&1),friendlyFire:!!(b[13]&2),ammoUnlimited:!!(b[13]&4),holdToFire:!!(b[13]&8),disableShootingSound:!!(b[13]&16),disableKillConfirmationSound:!!(b[13]&32),irCorrection:!!(b[13]&64),unsafeIr:!!(b[13]&128),...(b[15]?{irDecoder:b[15]}:{}),minutes:b[14],killFront:v.getInt16(16,true),killBack:v.getInt16(18,true),deathFront:v.getInt16(20,true),deathBack:v.getInt16(22,true)};check(validRules(r),'Invalid rules limits');return r;}
export function ffaBytes(assignments,version=3){const players=version>=4?15:9,teamsMax=version>=4?16:8;check(Array.isArray(assignments)&&assignments.length>=1&&assignments.length<=Math.min(players,teamsMax),'Select 1–'+Math.min(players,teamsMax)+' guns');const bytes=new Uint8Array(2+players);bytes.fill(255,2);let mask=0;const teams=new Set();for(const entry of assignments){check(integer(entry.player,1,version>=4?15:9)&&integer(entry.team,0,teamsMax-1)&&!(mask&(1<<(entry.player-1)))&&!teams.has(entry.team),'FFA needs unique guns and teams');mask|=1<<(entry.player-1);teams.add(entry.team);bytes[entry.player+1]=entry.team;}new DataView(bytes.buffer).setUint16(0,mask,true);return bytes;}
export function ffaFromBytes(bytes,version=bytes?.length===17?4:3){const players=version>=4?15:9;check(bytes instanceof Uint8Array&&bytes.length===2+players,'Invalid FFA payload');const mask=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint16(0,true);check(mask>=1&&mask<=(version>=4?32767:511),'Invalid FFA mask');const assignments=[];for(let id=1;id<=players;id++){if(mask&(1<<(id-1)))assignments.push({player:id,team:bytes[id+1]});else check(bytes[id+1]===255,'Invalid unselected FFA byte');}const encoded=ffaBytes(assignments,version);check(encoded.every((value,index)=>value===bytes[index]),'Invalid FFA payload');return {mask,assignments};}
function shape(op,target,size,version=2){const player=integer(target,1,version>=4?15:9),global=target===0;return op===1?player&&size===8:op===2?player&&size===1:op===3?integer(target,0,version>=4?15:7)&&size===12:op===4?global&&size===32:op===5?global&&size===4:op===6?player&&size===3:op===7?player&&size===1:op===8?global&&(size===3||version>=3&&size===5):op===9?player&&size===1:op===10?player&&size===29:version>=2&&op===11?global&&size===32:version>=2&&op===12?global&&size===0:version>=3&&op===13?global&&size===(version>=4?17:11):version>=3&&op===14?player&&size===1:version===4&&op===15?global&&size===3:version===4&&op===16?player&&size===0:version===4&&op===17?global&&(size===1||size===3):version===4&&op===18?global&&size===2:version===4&&op===19?global&&size===1:false;}
function maintenanceValues(op,target,payload,revision){
  if(op===15)check(revision===0&&[1,2].includes(payload[0])&&integer(payload[1],1,payload[0]===1?15:254)&&payload[2]%16===0,'Invalid kit reset');
  if(op===16)check(revision===0&&integer(target,1,15),'Invalid Main selection');
  if(op===17)check(revision===0&&(payload.length===1?payload[0]<=1:[1,2,3].includes(payload[0])&&integer(payload[1],1,payload[0]===2?254:15)&&payload[2]<=1),'Invalid low-power control');
  if(op===18)check(revision===0&&integer(payload[0],1,254)&&payload[1]%16===0,'Invalid target setup');
  if(op===19)check(revision===0&&payload[0]<=1,'Invalid testing control');
}
let fallbackRequest=0;
export function requestId(){if(globalThis.crypto?.getRandomValues){const value=new Uint32Array(1);do{globalThis.crypto.getRandomValues(value);}while(!value[0]);return value[0];}fallbackRequest=(fallbackRequest+1)>>>0;return fallbackRequest||++fallbackRequest;}
export function encodeCommand({operation,target,expectedRevision=0,payload,requestId:id=requestId(),version=2,mainPlayer,mainTerm}){
  if(target===undefined)target=0;
  check([1,2,3,4].includes(version)&&payload instanceof Uint8Array&&payload.length<=(version>=3?123:128)&&integer(id,1,0xffffffff)&&integer(expectedRevision,0,0xffffffff)&&shape(operation,target,payload.length,version),'Invalid control request');
  check(!(version===1&&operation===6&&payload[0]===4),'Retired legacy action');if(operation===13)ffaFromBytes(payload,version);
  maintenanceValues(operation,target,payload,expectedRevision);
  const header=version>=3?21:16;check(version<3||(integer(mainPlayer,1,version>=4?15:9)&&integer(mainTerm,1,0xffffffff)),'Capture the expected Main and generation');const bytes=new Uint8Array(header+4+payload.length),view=new DataView(bytes.buffer);bytes.set([76,71,67,version]);view.setUint32(4,id,true);bytes[8]=operation;bytes[9]=target;
  view.setUint16(10,payload.length,true);view.setUint32(12,expectedRevision,true);if(version>=3){bytes[16]=mainPlayer;view.setUint32(17,mainTerm,true);}bytes.set(payload,header);view.setUint32(bytes.length-4,crc32(bytes.subarray(0,-4)),true);return bytes;
}
export function decodeCommand(value){
  const bytes=value instanceof ArrayBuffer?new Uint8Array(value):value;check(bytes instanceof Uint8Array&&bytes.length>=20&&bytes.length<=148,'Invalid control frame length');
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),length=view.getUint16(10,true),header=bytes[3]>=3?21:16;
  check(bytes[0]===76&&bytes[1]===71&&bytes[2]===67&&[1,2,3,4].includes(bytes[3])&&view.getUint32(4,true)!==0&&bytes.length===header+4+length&&shape(bytes[8],bytes[9],length,bytes[3])&&view.getUint32(bytes.length-4,true)===crc32(bytes.subarray(0,-4)),'Invalid control frame');
  check(!(bytes[3]===1&&bytes[8]===6&&bytes[16]===4),'Retired legacy action');if(bytes[3]>=3)check(integer(bytes[16],1,bytes[3]>=4?15:9)&&view.getUint32(17,true)!==0,'Invalid expected Main proof');if(bytes[8]===13)ffaFromBytes(bytes.slice(header,-4),bytes[3]);
  maintenanceValues(bytes[8],bytes[9],bytes.slice(header,-4),view.getUint32(12,true));
  return {version:bytes[3],requestId:view.getUint32(4,true),operation:bytes[8],target:bytes[9],expectedRevision:view.getUint32(12,true),payload:bytes.slice(header,-4),...(bytes[3]>=3?{mainPlayer:bytes[16],mainTerm:view.getUint32(17,true)}:{})};
}
export function decodeAck(value,expectedVersion){
  const bytes=value instanceof ArrayBuffer?new Uint8Array(value):value;check(bytes instanceof Uint8Array&&bytes.length===20,'Invalid acknowledgement length');const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const id=view.getUint32(4,true),status=view.getUint16(8,true),code=view.getUint16(10,true);
  check(bytes[0]===76&&bytes[1]===71&&bytes[2]===65&&[1,2,3,4].includes(bytes[3])&&(!expectedVersion||bytes[3]===expectedVersion)&&id!==0&&integer(status,100,599)&&code<=8&&view.getUint32(16,true)===crc32(bytes.subarray(0,16)),'Invalid acknowledgement');
  return {version:bytes[3],queued:status===202&&code===0,requestId:id,revision:view.getUint32(12,true),status,code};
}
export function namedCommand(kind,{player=0,team=0,name,color,lightsOff=false,rules,minutes=0,match=0,action,cheats=0,volume=22,participants,expectedRevision=0,requestId:id,version=2,assignments,mainPlayer,mainTerm,deviceKind,deviceId,hue,enabled}={}){
  let payload,target=player;
  if(kind==='name')payload=nameBytes(name);
  else if(kind==='team'){check(integer(team,0,version>=4?15:7),'Invalid team');payload=Uint8Array.of(team);}
  else if(kind==='teamEntry'){target=team;payload=teamBytes(name,color,lightsOff);}
  else if(kind==='rules'||kind==='defaults'){target=0;payload=rulesBytes(rules);}
  else if(kind==='resetRules'){target=0;payload=new Uint8Array();}
  else if(kind==='freeForAll'){target=0;payload=ffaBytes(assignments,version);check(version>=3,'FFA requires scoped controls');}
  else if(kind==='cheats'){check(integer(cheats,0,7),'Invalid cheats');payload=Uint8Array.of(cheats);}
  else if(kind==='volume'){check(integer(volume,0,30)&&expectedRevision===0&&version>=3,'Volume needs firmware 4.4 and a level 0–30');payload=Uint8Array.of(volume);}
  else if(kind==='resetDevice'){check(version===4&&['gun','target'].includes(deviceKind)&&integer(deviceId,1,deviceKind==='gun'?15:254)&&integer(hue,0,240)&&hue%16===0&&expectedRevision===0,'Invalid kit reset');target=0;payload=Uint8Array.of(deviceKind==='gun'?1:2,deviceId,hue);}
  else if(kind==='makeMain'){check(version===4&&integer(player,1,15)&&expectedRevision===0,'Main selection needs current scoped controls');payload=new Uint8Array();}
  else if(kind==='lowPower'){check(version===4&&typeof enabled==='boolean'&&expectedRevision===0,'Low power needs current scoped controls and a boolean');target=0;
    if(deviceKind!==undefined||deviceId!==undefined){check(['gun','gun-only','target'].includes(deviceKind)&&integer(deviceId,1,deviceKind==='target'?254:15),'Invalid power device');payload=Uint8Array.of(deviceKind==='gun'?1:deviceKind==='gun-only'?3:2,deviceId,Number(enabled));}
    else payload=Uint8Array.of(Number(enabled));}
  else if(kind==='targetSetup'){check(version===4&&integer(deviceId,1,254)&&integer(hue,0,240)&&hue%16===0&&expectedRevision===0&&(deviceKind===undefined||deviceKind==='target'),'Invalid target setup');target=0;payload=Uint8Array.of(deviceId,hue);}
  else if(kind==='testMode'){check(version===4&&typeof enabled==='boolean'&&expectedRevision===0,'Testing needs current scoped controls and a boolean');target=0;payload=Uint8Array.of(Number(enabled));}
  else if(kind==='clock'){target=0;check(integer(minutes,-32768,32767)&&integer(match,0,65535),'Invalid clock adjustment');payload=new Uint8Array(4);const v=new DataView(payload.buffer);v.setInt16(0,minutes,true);v.setUint16(2,match,true);}
  else if(kind==='player'||kind==='match'){target=kind==='match'?0:player;const actions=kind==='match'?GLOBAL_ACTIONS:ACTIONS;check(actions[action]&&integer(match,0,65535),'Invalid action');if(participants!==undefined)check(kind==='match'&&action==='start'&&version>=3&&match===0&&integer(participants,1,version>=4?32767:511),'Invalid start selection');payload=new Uint8Array(participants===undefined?3:5);payload[0]=actions[action];const v=new DataView(payload.buffer);v.setUint16(1,match,true);if(participants!==undefined)v.setUint16(3,participants,true);}
  else if(kind==='sound'){check(integer(action,1,28),'Invalid sound event');payload=Uint8Array.of(action);}
  else throw new Error('Unsupported named command');
  return encodeCommand({operation:CONTROL_OPS[kind],target,expectedRevision,payload,version,mainPlayer,mainTerm,...(id?{requestId:id}:{})});
}
