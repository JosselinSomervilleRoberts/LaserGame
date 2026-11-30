// Compact monitor v1. This decoder does not infer unknown measurements.
import {readNameField,rulesFromBytes} from '../web/control-wire.mjs';
export const MONITOR_MIME='application/vnd.lasergame.monitor';
export const MONITOR_HEADER_BYTES=136,MONITOR_DEVICE_BYTES=56,MONITOR_EVENT_BYTES=21,MONITOR_MAX_BYTES=3050,MONITOR_V2_MAX_BYTES=4062;
export class MonitorWireError extends Error {
  constructor(message){super(message);this.code='INVALID_RESPONSE';}
}
const requireValue=(condition,message)=>{if(!condition)throw new MonitorWireError(message);};
export function decodeMonitor(bytes){
  if(bytes instanceof ArrayBuffer)bytes=new Uint8Array(bytes);
  requireValue(bytes instanceof Uint8Array,'Monitor reply is not binary');
  requireValue(bytes.byteLength>=MONITOR_HEADER_BYTES&&bytes.byteLength<=MONITOR_V2_MAX_BYTES,'Invalid monitor frame size');
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u8=at=>view.getUint8(at),u16=at=>view.getUint16(at,true),u32=at=>view.getUint32(at,true),i32=at=>view.getInt32(at,true);
  const mac=(at,upper=false)=>Array.from(bytes.subarray(at,at+6),value=>value.toString(16).padStart(2,'0')).join(':')[upper?'toUpperCase':'toLowerCase']();
  const ip=at=>Array.from(bytes.subarray(at,at+4)).join('.');
  requireValue(u8(0)===76&&u8(1)===71&&u8(2)===77&&(u8(3)===1||u8(3)===2),'Wrong monitor magic/version');
  const v2=u8(3)===2,deviceBytes=v2?76:56,profileLength=u16(126);
  requireValue(bytes.byteLength<=(v2?MONITOR_V2_MAX_BYTES:MONITOR_MAX_BYTES)&&profileLength===(v2?212:0),'Invalid monitor profile/frame size');
  const count=u8(6),eventCount=u8(7),relayLength=u8(124),cacheLength=u8(125),flags=u16(12),cacheFlags=u8(116);
  requireValue(count<=40&&eventCount<=20&&relayLength<=127&&cacheLength<=127,'Invalid monitor record/string count');
  requireValue(u16(4)===bytes.byteLength&&bytes.byteLength===MONITOR_HEADER_BYTES+count*deviceBytes+eventCount*MONITOR_EVENT_BYTES+relayLength+cacheLength+profileLength,'Monitor length does not match its records');
  requireValue(!(flags&~15)&&!(cacheFlags&~3)&&!u8(95)&&(v2?u16(134)<=255:!u16(134)),'Nonzero reserved monitor bits');
  requireValue(u8(8)>=1&&u8(8)<=9&&u8(9)>=1&&u8(9)<=9&&u8(10)>=1&&u8(10)<=13&&u8(11)===5&&u32(16)!==0&&u16(14)>=(v2?401:400)&&u8(23)<=3,'Invalid monitor identity/protocol');
  requireValue(u8(94)<=5&&u32(24)<=0xffffff&&u32(96)<=0xffffff&&u32(120)<=0xffffff&&u32(100)<=u32(104)&&u32(108)<=u32(112),'Invalid monitor transfer progress/token');
  const maintenanceKind=u8(117),maintenanceId=u8(118),maintenanceState=u8(119),maintenanceToken=u32(120);
  requireValue(maintenanceToken?((maintenanceKind===1||maintenanceKind===2)&&maintenanceId>=1&&maintenanceId<=(maintenanceKind===1?9:254)&&maintenanceState>=1&&maintenanceState<=5):!maintenanceKind&&!maintenanceId&&!maintenanceState,'Invalid maintenance identity/state');
  const errorAt=MONITOR_HEADER_BYTES+count*deviceBytes+eventCount*MONITOR_EVENT_BYTES;
  let relayError,cacheError;
  try{
    const utf8=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
    relayError=utf8.decode(bytes.subarray(errorAt,errorAt+relayLength));
    cacheError=utf8.decode(bytes.subarray(errorAt+relayLength,errorAt+relayLength+cacheLength));
  }catch{throw new MonitorWireError('Malformed UTF-8 monitor error');}
  const firmware=u16(14),data={apiVersion:1,compactMonitor:true,firmware:Math.floor(firmware/100)+'.'+firmware%100,
    radioIdentity:{transportRole:u8(23),station:mac(128,true),ap:mac(88,true)},httpEnabled:!!(flags&4),httpRequests:u32(72),httpReplies:u32(76),
    mainReady:!!(flags&1),lastFlashToken:u32(24),mainPlayer:u8(9),mainTerm:u32(16),channel:u8(10),home:{connected:!!(flags&2),ip:ip(80)},
    authMode:'wifi',usbApiVersion:1,ap:{ip:ip(84),dhcp:!!(flags&8),clients:u8(22)},demo:false,hostPlayer:u8(8),page:0,pages:1,protocol:u8(11),
    relay:{token:u32(96),state:u8(94),sent:u32(100),bytes:u32(104),error:relayError},
    cache:{receiving:!!(cacheFlags&1),initializing:!!(cacheFlags&2),error:cacheError,received:u32(108),total:u32(112)},
    match:u16(20),uptime:u32(28),heap:u32(32),rx:u32(36),queued:u32(40),delivered:u32(44),sendErrors:u32(48),deliveryErrors:u32(52),
    malformed:u32(56),overflow:u32(60),serviceGap:u32(64),registryDrops:u32(68),devices:[],events:[],update:null};
  const seen=new Set();
  if(v2){
    const at=errorAt+relayLength+cacheLength,names=[],teams=[];
    try{for(let i=0;i<9;i++)names.push(readNameField(bytes.slice(at+i*8,at+i*8+8)));
      for(let i=0;i<8;i++){const teamAt=at+72+i*12;requireValue(!u8(teamAt+11),'Nonzero team reserved byte');teams.push({id:i,name:readNameField(bytes.slice(teamAt,teamAt+8)),color:'#'+Array.from(bytes.slice(teamAt+8,teamAt+11),value=>value.toString(16).padStart(2,'0')).join('')});}
      const rules=rulesFromBytes(bytes.slice(at+168,at+200)),revisions={names:u32(at+200),teams:u32(at+204),rules:u32(at+208)};requireValue(revisions.names&&revisions.teams&&revisions.rules,'Invalid profile revision');
      data.arena={names,teams,rules,revisions};data.controlVersion=1;data.clockEpoch=u16(134);
    }catch(error){throw new MonitorWireError(error.message);}
  }
  for(let index=0;index<count;index++){
    const at=MONITOR_HEADER_BYTES+index*deviceBytes,kind=u8(at),id=u8(at+1),bits=u16(at+4),status=u32(at+16),known=!!(bits&(1<<14)),fresh=!!(bits&2);
    requireValue((kind===1||kind===2)&&id>=1&&id<=(kind===1?9:254)&&!seen.has(kind+':'+id),'Invalid/duplicate monitor device');seen.add(kind+':'+id);
    requireValue(!u8(at+3)&&!u8(at+11)&&!(bits&0x8000),'Nonzero reserved device bits');
    requireValue((!fresh||known)&&(!(bits&64)||(bits&32))&&(!(bits&512)||(bits&256)),'Inconsistent known/fresh device flags');
    if(known)requireValue(kind===1?((status>>>16)&255)<=(v2?99:50):!(status&0xff00f000)&&(status&255)%32===0&&((status>>>16)&255)<=9,'Invalid monitor telemetry');
    const d={mac:'32:32:32:32:'+(kind===1?'32':'50')+':'+id.toString(16).padStart(2,'0'),kind:kind===1?'gun':'target',id,online:!!(bits&1),
      age:known?u32(at+12)/1000:null,hue:status&255,protocol:u8(at+2),match:u16(at+8),statusFresh:fresh,updateReady:!!(bits&2048),sharedUpdateReady:!!(bits&4096),controlReady:!!(bits&1024),firmwareCode:u16(at+6),
      uptime:bits&16?u32(at+20):null,rx:bits&4?u32(at+24):null,drops:bits&4?u32(at+28):null,heap:bits&8?u32(at+32):null,gap:bits&8?u32(at+36):null};
    if(kind===1){
      Object.assign(d,{team:(status>>>13)&7,remainingMs:bits&128?u32(at+40):null,front:fresh&&!!(status&256)?1:0,back:fresh&&!!(status&512)?1:0,
        playing:fresh&&!!(status&1024)?1:0,alive:fresh&&!!(status&2048)?1:0,lights:status&4096?1:0,ammo:fresh?(status>>>16)&255:null,respawns:fresh?status>>>24:null,
        score:bits&32?i32(at+44):null,kills:bits&32?u16(at+48):null,deaths:bits&32?u16(at+50):null,scoreFresh:!!(bits&64)});
      if(bits&256){const rules=u32(at+52);Object.assign(d,{usedBaseReturns:bits&512?u8(at+10):null,friendlyFire:!!(bits&8192),rules:{respawns:rules&255,returns:(rules>>>8)&255,respawn:(rules>>>16)&255,minutes:rules>>>24}});}
    }else Object.assign(d,{finalized:known?!!(status&2048):null,linked:fresh&&!!(status&256)?1:0,position:known?(status&512?'Back':'Front'):null,paired:known?(status&1024?1:0):null,gun:known?(status>>>16)&255:null});
    if(v2){const action=u8(at+58),actionKnown=!!(action&8),actionFresh=!!(action&1);requireValue(!(action&~31)&&(!actionFresh||actionKnown)&&(!actionKnown||(u8(at+56)<=9&&u8(at+57)>=1&&u8(at+57)<=99)),'Invalid action state');
      Object.assign(d,{actionKnown,actionFresh,health:actionFresh?u8(at+56):null,ammoMax:actionFresh?u8(at+57):null,actionMs:actionFresh?u32(at+60):null,reloading:actionFresh&&!!(action&2),teamConfirmed:actionKnown?!!(action&4):null,hasSavedKit:actionKnown?!!(action&16):null,clockEpoch:u8(at+59),setupRevs:{names:u32(at+64),teams:u32(at+68),rules:u32(at+72)}});
      if(kind===1)Object.assign(d,{name:data.arena.names[id-1],teamName:data.arena.teams[d.team].name,color:data.arena.teams[d.team].color});
    }
    data.devices.push(d);
  }
  for(let index=0;index<eventCount;index++){
    const at=MONITOR_HEADER_BYTES+count*deviceBytes+index*MONITOR_EVENT_BYTES;
    data.events.push({from:mac(at),id:u8(at+6),match:u16(at+7),at:u32(at+9),value:u32(at+13),term:u32(at+17)});
  }
  if(maintenanceToken){const kind=maintenanceKind===1?'gun':'target';data.update={token:maintenanceToken,state:['none','queued','accepted','busy','disabled','timeout'][maintenanceState],kind,id:maintenanceId,ap:'lasergame-'+kind+'-'+maintenanceId};}
  return data;
}
