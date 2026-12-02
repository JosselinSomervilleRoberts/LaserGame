import {monitor3,seal} from './monitor_v3_fixture.mjs';
import {nameBytes,teamBytes} from '../web/control-wire.mjs';
import {DEFAULT_TEAMS} from '../web/arena.mjs';
export {seal};
export function monitor5(){
  const old=monitor4(),bytes=new Uint8Array(5910),v=new DataView(bytes.buffer),oldProfile=old.length-252,profile=bytes.length-396;
  bytes.set(old.slice(0,168));bytes[3]=5;bytes[6]=48;bytes[8]=bytes[9]=15;bytes[148]=4;
  v.setUint16(4,bytes.length,true);v.setUint16(14,408,true);v.setUint16(126,392,true);v.setUint16(160,32767,true);
  for(let i=0;i<48;i++){
    const at=168+i*96,gun=i<15,id=gun?i+1:i-14;
    bytes.set(old.slice(gun?168:168+9*96,gun?264:168+10*96),at);bytes[at]=gun?1:2;bytes[at+1]=id;
    v.setUint16(at+6,408,true);v.setUint16(at+4,v.getUint16(at+4,true)&0x7fff,true);bytes.fill(0,at+88,at+96);
    if(gun){const team=id===15?15:id-1,hue=team<8?team*32:(team&7)*32+16;
      v.setUint32(at+16,(hue|0x1f00|(team<<13)|(99<<17)|(255<<24))>>>0,true);
    }else v.setUint32(at+16,16|256|1024|2048|(15<<16),true);
  }
  bytes.set(old.slice(168+40*96,oldProfile),168+48*96);
  for(let id=1;id<=15;id++)bytes.set(nameBytes('GUN'+id),profile+(id-1)*8);
  for(let team=0;team<16;team++)bytes.set(teamBytes(DEFAULT_TEAMS[team].name,DEFAULT_TEAMS[team].color,false),profile+120+team*12);
  bytes.set(old.slice(oldProfile+168,oldProfile+232),profile+312);
  bytes.set(old.slice(oldProfile+232,oldProfile+248),profile+376);
  return seal(bytes);
}
export function monitor4(stale=false){
  const old=monitor3(stale),bytes=new Uint8Array(old.length+4),view=new DataView(bytes.buffer);
  bytes.set(old.subarray(0,164));bytes.set(old.subarray(164,-4),168);
  bytes[3]=4;view.setUint16(4,bytes.length,true);view.setUint16(14,403,true);
  bytes[148]=3;bytes[151]=7;view.setUint16(162,0,true);view.setUint32(164,0,true);
  for(let index=0;index<40;index++)view.setUint16(168+index*96+6,403,true);
  return seal(bytes);
}
