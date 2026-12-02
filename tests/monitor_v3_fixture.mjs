import {readFileSync} from 'node:fs';
import {crc32} from '../web/control-wire.mjs';
export function monitor3(stale=false){
  const old=Buffer.from(readFileSync(new URL('./fixtures/monitor-v2-40-'+(stale?'stale':'fresh')+'.hex',import.meta.url),'utf8').replace(/\s/g,''),'hex');
  const bytes=new Uint8Array(4994),view=new DataView(bytes.buffer);bytes.set(old.subarray(0,136));bytes[3]=3;view.setUint16(4,bytes.length,true);view.setUint16(14,402,true);view.setUint16(126,248,true);
  view.setUint32(136,1,true);view.setUint16(140,3,true);bytes[142]=0;bytes[143]=1;view.setUint32(144,1,true);bytes[148]=2;bytes[149]=bytes[150]=32;
  view.setUint32(152,0x01000001,true);view.setUint32(156,0x09000000,true);view.setUint16(160,511,true);
  for(let i=0;i<40;i++){
    const at=164+i*96;bytes.set(old.subarray(136+i*76,136+i*76+76),at);bytes[at+10]=i<9?7:0;bytes[at+56]=0;
    view.setUint16(at+4,view.getUint16(at+4,true)|0x8000,true);bytes.set([0xf4,0xcf,i<9?0x32:0x50,1,2,i<9?i+1:i-8],at+88);
    view.setUint32(at+76,1,true);view.setUint32(at+80,1,true);view.setUint32(at+84,0xffffffff,true);
    if(i<9)bytes[at+58]=stale?126:255;
    else{const id=i-8;bytes[at+94]=id%2?id+1:id-1;bytes[at+95]=id%2?1:2;}
  }
  const oldEvents=136+40*76,events=164+40*96;bytes.set(old.subarray(oldEvents,oldEvents+20*21),events);
  let at=events+20*21;bytes.fill(114,at,at+127);bytes.fill(99,at+127,at+254);at+=254;bytes.fill(72,at,at+32);bytes.fill(71,at+32,at+64);at+=64;
  const oldProfile=oldEvents+20*21+254;bytes.set(old.subarray(oldProfile,oldProfile+168),at);
  for(let i=0;i<8;i++)bytes[at+72+i*12+11]=i%2;
  const rules=(offset,mode)=>{view.setUint32(offset,8000,true);view.setUint32(offset+4,2000,true);view.setUint16(offset+8,120,true);bytes[offset+10]=40;bytes[offset+11]=mode;bytes[offset+12]=mode?5:255;bytes[offset+13]=3;bytes[offset+14]=mode?0:20;view.setInt16(offset+16,100,true);view.setInt16(offset+18,100,true);view.setInt16(offset+20,-50,true);view.setInt16(offset+22,-50,true);};
  rules(at+168,0);rules(at+200,1);for(let i=0;i<4;i++)view.setUint32(at+232+i*4,1,true);seal(bytes);return bytes;
}
export function seal(bytes){new DataView(bytes.buffer,bytes.byteOffset,bytes.length).setUint32(bytes.length-4,crc32(bytes.subarray(0,-4)),true);return bytes;}
