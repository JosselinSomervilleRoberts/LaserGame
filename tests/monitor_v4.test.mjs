import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeMonitor,MONITOR_V4_MAX_BYTES} from '../scripts/monitor-wire.mjs';
import {monitor3} from './monitor_v3_fixture.mjs';
import {monitor4,seal} from './monitor_v4_fixture.mjs';
test('LGM4 uses explicit policy, full setup IDs and unchanged record/profile fields',()=>{
  const bytes=monitor4(),data=decodeMonitor(bytes);assert.equal(bytes.length,MONITOR_V4_MAX_BYTES);
  assert.equal(data.controlVersion,3);assert.equal(data.firmware,'4.3');assert.equal(data.devices.length,40);
  assert.equal(data.arena.teamPolicy,'all-teams');assert.equal(data.meta.teamPolicy,'all-teams');
  assert.deepEqual(data.setup,{known:true,busy:false,failed:false,errorCode:0,mask:0,requestId:0});
  assert.equal(data.arena.teams[0].name,'SOLO'); // Labels never determine policy.
  const view=new DataView(bytes.buffer);bytes[151]=15;view.setUint16(162,479,true);view.setUint32(164,0xffffffff,true);seal(bytes);
  assert.deepEqual(decodeMonitor(bytes).setup,{known:true,busy:true,failed:false,errorCode:0,mask:479,requestId:0xffffffff});
  for(let error=1;error<=6;error++){bytes[151]=23|(error<<5);seal(bytes);assert.deepEqual(decodeMonitor(bytes).setup,{known:true,busy:false,failed:true,errorCode:error,mask:479,requestId:0xffffffff});}
  bytes[151]=7;view.setUint16(162,0,true);seal(bytes);assert.equal(decodeMonitor(bytes).setup.requestId,0xffffffff);
});
test('unknown setup/descriptor facts stay null and older frames remain zero-is-solo',()=>{
  const bytes=monitor4(),view=new DataView(bytes.buffer);bytes[151]=3;seal(bytes);
  assert.deepEqual(decodeMonitor(bytes).setup,{known:false,busy:null,failed:null,errorCode:null,mask:null,requestId:null});
  bytes[143]=0;bytes[151]=1;view.setUint32(152,0,true);view.setUint32(156,0,true);view.setUint16(160,0,true);seal(bytes);
  assert.equal(decodeMonitor(bytes).meta.teamPolicy,null);assert.equal(decodeMonitor(bytes).arena.teamPolicy,'all-teams');
  const old=decodeMonitor(monitor3());assert.equal(old.meta.teamPolicy,'zero-is-solo');assert.equal(old.arena.teamPolicy,'zero-is-solo');assert.equal(old.setup.known,false);
});
test('malformed policy/setup flags, impossible masks, old version headers and CRC fail closed',()=>{
  const changes=[b=>b[148]=2,b=>new DataView(b.buffer).setUint16(14,402,true),b=>new DataView(b.buffer).setUint16(162,512,true)];
  for(const flags of [8,15,23,31,39,247])changes.push(b=>b[151]=flags);
  changes.push(b=>{b[151]=3;new DataView(b.buffer).setUint32(164,1,true);});
  changes.push(b=>{b[151]=15;new DataView(b.buffer).setUint16(162,1,true);});
  changes.push(b=>{b[143]=0;const v=new DataView(b.buffer);v.setUint32(152,0,true);v.setUint32(156,0,true);v.setUint16(160,0,true);});
  for(const change of changes){const bytes=monitor4();change(bytes);seal(bytes);assert.throws(()=>decodeMonitor(bytes));}
  const corrupt=monitor4();corrupt[200]^=1;assert.throws(()=>decodeMonitor(corrupt));
  assert.throws(()=>decodeMonitor(monitor4().subarray(0,4997)));
  const oversized=new Uint8Array(4999);oversized.set(monitor4());assert.throws(()=>decodeMonitor(oversized));
});
