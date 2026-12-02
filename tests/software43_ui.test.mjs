import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync} from 'node:fs';
import {namedCommand,decodeCommand,ffaBytes,ffaFromBytes,encodeCommand,decodeAck,crc32} from '../web/control-wire.mjs';
import {CONFIGURED_GUNS} from '../web/equipment-config.mjs';
import {createDemoSource,fixtures} from '../web/demo.mjs';
test('LGC3 FFA is one validated 11-byte mask/assignment payload with untouched slots set to255',()=>{
  const assignments=CONFIGURED_GUNS.map((gun,team)=>({player:gun.id,team})),payload=ffaBytes(assignments);assert.equal(payload.length,11);assert.deepEqual([...payload],[223,1,0,1,2,3,4,255,5,6,7]);const frame=decodeCommand(namedCommand('freeForAll',{version:3,mainPlayer:1,mainTerm:1,assignments,expectedRevision:7}));assert.equal(frame.version,3);assert.equal(frame.operation,13);assert.deepEqual(ffaFromBytes(frame.payload).assignments,assignments);assert.throws(()=>namedCommand('freeForAll',{version:2,assignments}));
  for(const invalid of [[],[{player:1,team:0},{player:1,team:1}],[{player:1,team:0},{player:2,team:0}],[{player:10,team:0}],[{player:1,team:8}]])assert.throws(()=>ffaBytes(invalid));const bad=payload.slice();bad[7]=0;assert.throws(()=>ffaFromBytes(bad));assert.throws(()=>encodeCommand({version:2,operation:13,target:0,payload}));
});
test('LGA3 version matches its request and old acknowledgements cannot confirm it',()=>{
  const bytes=new Uint8Array(20),v=new DataView(bytes.buffer);bytes.set([76,71,65,3]);v.setUint32(4,7,true);v.setUint16(8,202,true);v.setUint32(12,9,true);v.setUint32(16,crc32(bytes.subarray(0,16)),true);assert.equal(decodeAck(bytes,3).version,3);assert.throws(()=>decodeAck(bytes,2));
});
test('LGC3 authority proof is mandatory and its 21-byte header matches actual C++',()=>{
  assert.throws(()=>namedCommand('name',{version:3,player:2,name:'PAM'}));mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Ilib/LaserGame','-o','.build/test_control43_ui','-'],{input:'#include <cstdio>\n#include "control_wire.h"\nint main(){uint8_t p[8]={80,65,77,0,0,0,0,0},b[148];size_t n=lasergame::encodeControl43(b,148,0x12345678,1,2,7,p,8,5,0x10203040);for(size_t i=0;i<n;i++)printf("%02x",b[i]);}\n'});const bytes=namedCommand('name',{version:3,player:2,name:'PAM',requestId:0x12345678,expectedRevision:7,mainPlayer:5,mainTerm:0x10203040});assert.equal(Buffer.from(bytes).toString('hex'),execFileSync('.build/test_control43_ui',{encoding:'utf8'}));const decoded=decodeCommand(bytes);assert.equal(decoded.mainPlayer,5);assert.equal(decoded.mainTerm,0x10203040);assert.equal(bytes.length,33);const invalid=bytes.slice();invalid[16]=0;new DataView(invalid.buffer).setUint32(invalid.length-4,crc32(invalid.subarray(0,-4)),true);assert.throws(()=>decodeCommand(invalid));
});
test('portable actual-C++ team-zero and FFA commands/ACKs match the JS codec',()=>{
  const fixture=name=>Buffer.from(readFileSync(new URL('./fixtures/'+name+'.hex',import.meta.url),'utf8').trim(),'hex');
  mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Ilib/LaserGame','-o','.build/test_control43_fixtures','-'],{input:'#include <cstdio>\n#include "control_wire.h"\nvoid print(const uint8_t* b,size_t n){for(size_t i=0;i<n;i++)printf("%02x",b[i]);puts("");}\nint main(){uint8_t b[148],t[1]={0},p[11]={223,1,0,1,2,3,4,255,5,6,7},a[20];size_t n=lasergame::encodeControl43(b,148,0x10203040,2,1,7,t,1,9,0x01020304);print(b,n);lasergame::encodeAck43(a,0x10203040,202,lasergame::AckOk41,9);print(a,20);n=lasergame::encodeControl43(b,148,0x55667788,13,0,7,p,11,9,0x01020304);print(b,n);lasergame::encodeAck43(a,0x55667788,202,lasergame::AckOk41,10);print(a,20);}\n'});const produced=execFileSync('.build/test_control43_fixtures',{encoding:'utf8'}).trim().split('\n');for(const [index,name] of ['control-v3-team0','ack-v3-team0','control-v3-ffa','ack-v3-ffa'].entries())assert.equal(produced[index],fixture(name).toString('hex'));
  const team=namedCommand('team',{version:3,player:1,team:0,mainPlayer:9,mainTerm:0x01020304,requestId:0x10203040,expectedRevision:7});assert.deepEqual(Buffer.from(team),fixture('control-v3-team0'));assert.equal(decodeAck(fixture('ack-v3-team0'),3).revision,9);
  const ffa=namedCommand('freeForAll',{version:3,mainPlayer:9,mainTerm:0x01020304,requestId:0x55667788,expectedRevision:7,assignments:CONFIGURED_GUNS.map((gun,team)=>({player:gun.id,team}))});assert.deepEqual(Buffer.from(ffa),fixture('control-v3-ffa'));assert.equal(decodeAck(fixture('ack-v3-ffa'),3).revision,10);
});
test('Demo4.8 binds setup to request ID and applies one gun per report without score/life/timer resets',()=>{
  const base=fixtures().find(d=>d.kind==='gun'),guns=CONFIGURED_GUNS.map(g=>({...base,id:g.id,team:7,playing:0,lives:4,score:100+g.id})),demo=createDemoSource({initialDevices:guns});demo.control('stop');const before=demo.snapshot(),assignments=CONFIGURED_GUNS.map((gun,team)=>({player:gun.id,team})),ack=demo.command(namedCommand('freeForAll',{version:4,mainPlayer:1,mainTerm:1,assignments,expectedRevision:1,requestId:123}));assert.equal(ack.requestId,123);assert.equal(ack.status,202);let report=demo.snapshot();assert.equal(report.setup.requestId,123);assert.equal(report.setup.busy,true);for(let i=1;i<8;i++)report=demo.snapshot();assert.equal(report.setup.busy,false);assert.equal(report.setup.mask,0);assert.equal(report.meta.teamPolicy,'all-teams');assert.equal(report.arena.teamPolicy,'all-teams');for(const desired of assignments){const d=report.devices.find(d=>d.kind==='gun'&&d.id===desired.player),prior=before.devices.find(d=>d.id===desired.player);assert.equal(d.team,desired.team);for(const key of ['score','lives','remainingMs','ammo'])assert.equal(d[key],prior[key]);}
});
test('Demo setup refuses offline preflight before changing any participant',()=>{
  const base=fixtures().find(d=>d.kind==='gun'),guns=CONFIGURED_GUNS.map(g=>({...base,id:g.id,playing:0,online:g.id!==9,team:3})),demo=createDemoSource({initialDevices:guns});demo.control('stop');assert.throws(()=>demo.command(namedCommand('freeForAll',{version:4,mainPlayer:1,mainTerm:1,assignments:CONFIGURED_GUNS.map((gun,team)=>({player:gun.id,team})),expectedRevision:1})));assert.ok(demo.snapshot().devices.every(d=>d.team===3));
});
test('default Demo targets match4.11 firmware and a verified no-op does not replace old setup state or advance its ticket',()=>{
  assert.ok(fixtures().filter(d=>d.kind==='target').every(d=>d.firmwareCode===411));assert.ok(fixtures(2).filter(d=>d.kind==='target').every(d=>d.firmwareCode===402));const base=fixtures().find(d=>d.kind==='gun'),guns=CONFIGURED_GUNS.map(g=>({...base,id:g.id,team:7,playing:0})),demo=createDemoSource({initialDevices:guns});demo.control('stop');const assignments=CONFIGURED_GUNS.map((gun,team)=>({player:gun.id,team}));demo.command(namedCommand('freeForAll',{version:4,mainPlayer:1,mainTerm:1,assignments,expectedRevision:1,requestId:123}));for(let i=0;i<8;i++)demo.snapshot();const before=demo.snapshot(),noop=demo.command(namedCommand('freeForAll',{version:4,mainPlayer:1,mainTerm:1,assignments,expectedRevision:1,requestId:456}));assert.equal(noop.status,200);assert.deepEqual(demo.snapshot().setup,before.setup);assert.equal(demo.snapshot().setup.requestId,123);const second=demo.command(namedCommand('freeForAll',{version:4,mainPlayer:1,mainTerm:1,assignments,expectedRevision:1,requestId:789}));assert.equal(second.revision,noop.revision);
});
test('current Demo applies all fifteen selected guns with the highest team ID and no sixteen/zero alias',()=>{
  const base=fixtures().find(d=>d.kind==='gun'),guns=Array.from({length:15},(_,i)=>({...base,id:i+1,team:3,playing:0,score:100+i}));
  const demo=createDemoSource({initialDevices:guns});demo.control('stop');
  const assignments=guns.map((gun,i)=>({player:gun.id,team:i===14?15:i}));
  const bytes=namedCommand('freeForAll',{version:4,mainPlayer:1,mainTerm:1,assignments,expectedRevision:1,requestId:456});
  assert.equal(ffaFromBytes(decodeCommand(bytes).payload).mask,32767);assert.equal(demo.command(bytes).requestId,456);
  let report;for(let i=0;i<15;i++)report=demo.snapshot();
  assert.equal(report.setup.busy,false);assert.equal(report.setup.mask,0);assert.equal(report.devices.find(d=>d.id===15).team,15);
  assert.ok(report.devices.every(d=>d.id>=1&&d.id<=15));assert.equal(report.devices[14].score,114);
  for(const player of [0,16])assert.throws(()=>namedCommand('team',{version:4,mainPlayer:1,mainTerm:1,player,team:1}));
});
