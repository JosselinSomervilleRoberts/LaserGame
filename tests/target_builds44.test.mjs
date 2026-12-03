import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdirSync} from 'node:fs';
import {decodeBuilds} from '../scripts/build-wire.mjs';
import {crc32} from '../web/control-wire.mjs';
const md5=createHash('md5').update(Buffer.alloc(4096,233)).digest('hex');
test('target build wire accepts target 254, distinguishes gun/target IDs and rejects malformed identities',()=>{
  const bytes=Buffer.alloc(36);bytes.write('LGB');bytes[3]=1;bytes[4]=bytes[5]=9;bytes[6]=1;bytes.writeUInt32LE(8,8);bytes.writeUInt16LE(7,12);
  bytes[16]=2;bytes[17]=254;bytes.writeUInt16LE(404,18);Buffer.from(md5.slice(0,16),'hex').copy(bytes,24);bytes.writeUInt32LE(crc32(bytes.subarray(0,-4)),32);
  assert.equal(decodeBuilds(bytes).builds[0].kind,'target');assert.equal(decodeBuilds(bytes).builds[0].id,254);
  for(const [at,value]of [[16,3],[17,0],[17,255]]){const bad=Buffer.from(bytes);bad[at]=value;bad.writeUInt32LE(crc32(bad.subarray(0,-4)),32);assert.throws(()=>decodeBuilds(bad));}
});
