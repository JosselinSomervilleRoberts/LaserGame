import {monitor3,seal} from './monitor_v3_fixture.mjs';
export {seal};
export function monitor4(stale=false){
  const old=monitor3(stale),bytes=new Uint8Array(old.length+4),view=new DataView(bytes.buffer);
  bytes.set(old.subarray(0,164));bytes.set(old.subarray(164,-4),168);
  bytes[3]=4;view.setUint16(4,bytes.length,true);view.setUint16(14,403,true);
  bytes[148]=3;bytes[151]=7;view.setUint16(162,0,true);view.setUint32(164,0,true);
  for(let index=0;index<40;index++)view.setUint16(168+index*96+6,403,true);
  return seal(bytes);
}
