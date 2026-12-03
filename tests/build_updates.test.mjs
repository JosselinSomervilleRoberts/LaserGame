import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {decodeBuilds,BUILDS_MIME} from '../scripts/build-wire.mjs';
import {requestHost} from '../scripts/real-source.mjs';
const image=Buffer.alloc(4096,233),md5=createHash('md5').update(image).digest('hex'),tag=md5.slice(0,16);
function frame(nonce=7){const b=Buffer.alloc(52);b.write('LGB');b[3]=1;b[4]=b[5]=2;b[6]=2;b.writeUInt32LE(7,8);b.writeUInt16LE(nonce,12);
  for(const [i,id] of [2,3].entries()){const at=16+i*16;b[at]=1;b[at+1]=id;b.writeUInt16LE(403,at+2);b.writeUInt32LE(i?0xffffffff:0,at+4);if(!i)Buffer.from(tag,'hex').copy(b,at+8);}
  let crc=0xffffffff;for(const x of b.subarray(0,-4)){crc^=x;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}b.writeUInt32LE(~crc>>>0,b.length-4);return b;
}
test('build wire retains nonce, CRC and unknown identities without changing LGM4',()=>{
  const d=decodeBuilds(frame());assert.equal(d.requestId,7);assert.equal(d.builds[0].fingerprint,tag);assert.equal(d.builds[1].fingerprint,null);
  for(const mutate of [b=>b[14]=1,b=>b[6]=10,b=>b[8]=0,b=>b[25]^=1]){const b=frame();mutate(b);assert.throws(()=>decodeBuilds(b));}
  assert.throws(()=>decodeBuilds(frame().subarray(0,-1)));
});
