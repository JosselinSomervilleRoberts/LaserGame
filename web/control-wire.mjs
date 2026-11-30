// Software 4.1 control transport. Only acknowledgements are decoded here;
// game state is confirmed from reported state/revisions by the dashboard.
export const CONTROL_MIME='application/vnd.lasergame.control',ACK_MIME='application/vnd.lasergame.ack';
export const CONTROL_OPS={name:1,team:2,teamEntry:3,rules:4,clock:5,player:6,cheats:7,match:8,sound:9,soundMap:10};
export const ACTIONS={start:1,stop:2,disconnect:3,'base-return':4,'lights-on':5,'lights-off':6};
export const ACK_MESSAGES=['Accepted','Invalid request','Settings changed; reload before editing','Use the current Main','Equipment busy','Configuration could not be saved','Not confirmed before timeout','Equipment unavailable','Firmware 4.1 required'];
const check=(value,message)=>{if(!value)throw new Error(message);};
const integer=(value,low,high)=>Number.isInteger(value)&&value>=low&&value<=high;
export function crc32(bytes){let crc=0xffffffff;for(const byte of bytes){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (~crc)>>>0;}
export function nameValue(value){check(typeof value==='string'&&/^[A-Za-z0-9 _-]{1,7}$/.test(value),'Use 1–7 letters, digits, spaces, - or _');return value.toUpperCase();}
export function nameBytes(value){const name=nameValue(value),bytes=new Uint8Array(8);for(let i=0;i<name.length;i++)bytes[i]=name.charCodeAt(i);return bytes;}
export function readNameField(bytes){check(bytes instanceof Uint8Array&&bytes.length===8,'Invalid name field');const end=bytes.indexOf(0);check(end>=1&&end<=7&&bytes.slice(end).every(value=>value===0),'Invalid name padding');const value=String.fromCharCode(...bytes.slice(0,end));check(nameValue(value)===value,'Invalid stored name');return value;}
export function colorValue(value){check(typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value),'Choose a six-digit RGB color');return value.toLowerCase();}
export function teamBytes(name,color){const bytes=new Uint8Array(12);bytes.set(nameBytes(name));const hex=colorValue(color).slice(1);for(let i=0;i<3;i++)bytes[8+i]=parseInt(hex.slice(i*2,i*2+2),16);return bytes;}
export function validRules(r){
  return !!r&&integer(r.respawnMs,0,600000)&&integer(r.reloadMs,100,60000)&&integer(r.fireIntervalMs,80,5000)&&integer(r.ammoMax,1,99)&&integer(r.healthMax,1,9)&&
    ['respawns','returns','minutes'].every(key=>integer(r[key],0,255))&&['hitFront','hitBack','killFront','killBack'].every(key=>integer(r[key],-32768,32767))&&typeof r.lights==='boolean'&&typeof r.friendlyFire==='boolean';
}
export function rulesBytes(r){
  check(validRules(r),'Invalid rules; check the field limits');const bytes=new Uint8Array(32),view=new DataView(bytes.buffer);
  view.setUint32(0,r.respawnMs,true);view.setUint32(4,r.reloadMs,true);view.setUint16(8,r.fireIntervalMs,true);bytes[10]=r.ammoMax;bytes[11]=r.healthMax;
  bytes[12]=r.respawns;bytes[13]=r.returns;bytes[14]=r.minutes;bytes[15]=Number(r.lights)|(Number(r.friendlyFire)<<1);
  for(const [at,key] of [[16,'hitFront'],[18,'hitBack'],[20,'killFront'],[22,'killBack']])view.setInt16(at,r[key],true);
  return bytes;
}
export function rulesFromBytes(bytes){
  check(bytes instanceof Uint8Array&&bytes.length===32&&!(bytes[15]&~3)&&bytes.slice(24).every(value=>value===0),'Invalid rules field');const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const r={respawnMs:v.getUint32(0,true),reloadMs:v.getUint32(4,true),fireIntervalMs:v.getUint16(8,true),ammoMax:bytes[10],healthMax:bytes[11],respawns:bytes[12],returns:bytes[13],minutes:bytes[14],lights:!!(bytes[15]&1),friendlyFire:!!(bytes[15]&2),hitFront:v.getInt16(16,true),hitBack:v.getInt16(18,true),killFront:v.getInt16(20,true),killBack:v.getInt16(22,true)};check(validRules(r),'Invalid rules limits');return r;
}
function shape(op,target,size){const player=integer(target,1,9);return op===1?player&&size===8:op===2?player&&size===1:op===3?integer(target,0,7)&&size===12:op===4?!target&&size===32:op===5?!target&&size===4:op===6?player&&size===3:op===7?player&&size===1:op===8?!target&&size===3:op===9?player&&size===1:op===10?player&&size===29:false;}
let fallbackRequest=0;
export function requestId(){if(globalThis.crypto?.getRandomValues){const value=new Uint32Array(1);do{globalThis.crypto.getRandomValues(value);}while(!value[0]);return value[0];}fallbackRequest=(fallbackRequest+1)>>>0;return fallbackRequest||++fallbackRequest;}
export function encodeCommand({operation,target=0,expectedRevision=0,payload,requestId:id=requestId()}){
  check(payload instanceof Uint8Array&&payload.length<=128&&integer(id,1,0xffffffff)&&integer(expectedRevision,0,0xffffffff)&&shape(operation,target,payload.length),'Invalid control request');
  const bytes=new Uint8Array(20+payload.length),view=new DataView(bytes.buffer);bytes.set([76,71,67,1]);view.setUint32(4,id,true);bytes[8]=operation;bytes[9]=target;
  view.setUint16(10,payload.length,true);view.setUint32(12,expectedRevision,true);bytes.set(payload,16);view.setUint32(bytes.length-4,crc32(bytes.subarray(0,-4)),true);return bytes;
}
export function decodeCommand(value){
  const bytes=value instanceof ArrayBuffer?new Uint8Array(value):value;check(bytes instanceof Uint8Array&&bytes.length>=20&&bytes.length<=148,'Invalid control frame length');
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),length=view.getUint16(10,true);
  check(bytes[0]===76&&bytes[1]===71&&bytes[2]===67&&bytes[3]===1&&view.getUint32(4,true)!==0&&bytes.length===20+length&&shape(bytes[8],bytes[9],length)&&view.getUint32(bytes.length-4,true)===crc32(bytes.subarray(0,-4)),'Invalid control frame');
  return {requestId:view.getUint32(4,true),operation:bytes[8],target:bytes[9],expectedRevision:view.getUint32(12,true),payload:bytes.slice(16,-4)};
}
export function decodeAck(value){
  const bytes=value instanceof ArrayBuffer?new Uint8Array(value):value;check(bytes instanceof Uint8Array&&bytes.length===20,'Invalid acknowledgement length');const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const id=view.getUint32(4,true),status=view.getUint16(8,true),code=view.getUint16(10,true);
  check(bytes[0]===76&&bytes[1]===71&&bytes[2]===65&&bytes[3]===1&&id!==0&&integer(status,100,599)&&code<=8&&view.getUint32(16,true)===crc32(bytes.subarray(0,16)),'Invalid acknowledgement');
  return {queued:status===202&&code===0,requestId:id,revision:view.getUint32(12,true),status,code};
}
export function namedCommand(kind,{player=0,team=0,name,color,rules,minutes=0,match=0,action,expectedRevision=0,requestId:id}={}){
  let payload,target=player;
  if(kind==='name')payload=nameBytes(name);
  else if(kind==='team'){check(integer(team,0,7),'Invalid team');payload=Uint8Array.of(team);}
  else if(kind==='teamEntry'){target=team;payload=teamBytes(name,color);}
  else if(kind==='rules'){target=0;payload=rulesBytes(rules);}
  else if(kind==='clock'){target=0;check(integer(minutes,-32768,32767)&&integer(match,0,65535),'Invalid clock adjustment');payload=new Uint8Array(4);const v=new DataView(payload.buffer);v.setInt16(0,minutes,true);v.setUint16(2,match,true);}
  else if(kind==='player'||kind==='match'){target=kind==='match'?0:player;check(ACTIONS[action]&&integer(match,0,65535),'Invalid action');payload=new Uint8Array(3);payload[0]=ACTIONS[action];new DataView(payload.buffer).setUint16(1,match,true);}
  else if(kind==='sound'){check(integer(action,1,28),'Invalid sound event');payload=Uint8Array.of(action);}
  else throw new Error('Unsupported named command');
  return encodeCommand({operation:CONTROL_OPS[kind],target,expectedRevision,payload,...(id?{requestId:id}:{})});
}
