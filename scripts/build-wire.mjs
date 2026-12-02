export const BUILDS_MIME='application/vnd.lasergame.builds';
export function decodeBuilds(bytes){
  const fail=()=>{throw Object.assign(new Error('Malformed firmware build report'),{code:'INVALID_BUILD_REPORT'});};
  if(!(bytes instanceof Uint8Array)||bytes.length<20||bytes.length>260)fail();
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.length),u32=at=>v.getUint32(at,true);
  const players=bytes[3]===2?15:9;
  if(bytes[0]!==76||bytes[1]!==71||bytes[2]!==66||![1,2].includes(bytes[3])||bytes[4]<1||bytes[4]>players||bytes[5]<1||bytes[5]>players||bytes[6]>players||bytes[7]||!u32(8)||v.getUint16(14,true)||bytes.length!==20+16*bytes[6])fail();
  let crc=0xffffffff;for(const b of bytes.subarray(0,-4)){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
  if((~crc>>>0)!==u32(bytes.length-4))fail();
  const builds=[],seen=new Set();
  for(let i=0;i<bytes[6];i++){
    const at=16+i*16,id=bytes[at+1],ageMs=u32(at+4),tag=bytes.subarray(at+8,at+16),zero=tag.every(b=>b===0);
    const kind=bytes[at]===1?'gun':bytes[at]===2?'target':null,key=kind+':'+id;
    if(!kind||id<1||id>(kind==='gun'?players:254)||seen.has(key)||(ageMs===0xffffffff?!zero:zero||ageMs>=6000))fail();seen.add(key);
    builds.push({kind,id,firmwareCode:v.getUint16(at+2,true),fingerprint:zero?null:Array.from(tag,b=>b.toString(16).padStart(2,'0')).join(''),ageMs:zero?null:ageMs});
  }
  return {hostPlayer:bytes[4],mainPlayer:bytes[5],mainTerm:u32(8),requestId:v.getUint16(12,true),builds};
}
