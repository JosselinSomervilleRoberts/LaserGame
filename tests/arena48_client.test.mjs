import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeMonitor,MONITOR_V5_MAX_BYTES} from '../scripts/monitor-wire.mjs';
import {decodeBuilds} from '../scripts/build-wire.mjs';
import {namedCommand,decodeCommand,decodeAck,crc32,nameBytes,teamBytes,rulesBytes,rulesFromBytes} from '../web/control-wire.mjs';
import {monitor4,monitor5,seal} from './monitor_v4_fixture.mjs';
import {DEFAULT_TEAMS,DEFAULT_RULES,validArena,scopeGameReports,kitReady42} from '../web/arena.mjs';
import {createDemoSource} from '../web/demo.mjs';
import {buildResult} from '../web/history.mjs';
import {validateResult} from '../scripts/game-history.mjs';
import {validateTimeline} from '../web/timeline.mjs';
import {gameControlReady43} from '../scripts/real-source.mjs';
import {FleetUpdater} from '../scripts/fleet-updater.mjs';

test('LGM5 max48 records,15 guns,16 teams and new ammo bitlayout decode without reinterpreting legacy frames',()=>{
  const bytes=monitor5(),data=decodeMonitor(bytes);assert.equal(bytes.length,MONITOR_V5_MAX_BYTES);
  assert.equal(data.controlVersion,4);assert.equal(data.devices.length,48);assert.equal(data.arena.names.length,15);assert.equal(data.arena.teams.length,16);
  const last=data.devices.find(d=>d.kind==='gun'&&d.id===15);assert.equal(last.name,'GUN15');assert.equal(last.team,15);assert.equal(last.ammo,99);
  assert.equal(data.meta.participantMask,32767);assert.equal(data.hostPlayer,15);assert.ok(validArena(data.arena));
  assert.equal(decodeMonitor(monitor4()).controlVersion,3);
  for(const change of [b=>b[8]=0,b=>b[8]=16,b=>b[6]=49,b=>b[148]=3,b=>new DataView(b.buffer).setUint16(160,32768,true),b=>b[168+1]=16]){
    const bad=monitor5();change(bad);seal(bad);assert.throws(()=>decodeMonitor(bad));
  }
});
test('monitor current/default rules roundtrip all IR modes through the same validation as Apply',()=>{
  for(const field of ['rules','defaults'])for(let irDecoder=0;irDecoder<=3;irDecoder++){
    const rules={...DEFAULT_RULES,irDecoder,...(irDecoder===3?{mode:'lives',minutes:0,lives:5,unsafeIr:true}:{})};
    const bytes=monitor5(),at=bytes.length-396+(field==='rules'?312:344);
    bytes.set(rulesBytes(rules),at);seal(bytes);
    assert.deepEqual(decodeMonitor(bytes).arena[field],rulesFromBytes(rulesBytes(rules)));
  }
  for(const field of ['rules','defaults'])for(const decoder of [3,4,255]){
    const bytes=monitor5(),at=bytes.length-396+(field==='rules'?312:344);
    bytes.set(rulesBytes(DEFAULT_RULES),at);bytes[at+15]=decoder;seal(bytes);
    assert.throws(()=>decodeMonitor(bytes),{code:'INVALID_RESPONSE'});
  }
});
test('LGC4 scopes fifteen selected guns and all sixteen teams, but legacy frames keep their old bounds',()=>{
  const scope={version:4,mainPlayer:15,mainTerm:123,requestId:77};
  const command=decodeCommand(namedCommand('team',{...scope,player:15,team:15}));assert.equal(command.target,15);assert.equal(command.mainPlayer,15);
  const assignments=Array.from({length:15},(_,i)=>({player:i+1,team:i===14?15:i}));
  const ffa=decodeCommand(namedCommand('freeForAll',{...scope,assignments}));assert.equal(ffa.payload.length,17);assert.equal(new DataView(ffa.payload.buffer,ffa.payload.byteOffset).getUint16(0,true),32767);
  assert.equal(decodeCommand(namedCommand('match',{...scope,action:'start',participants:32767})).target,0);
  for(const player of [0,16])assert.throws(()=>namedCommand('team',{...scope,player,team:1}));
  assert.throws(()=>namedCommand('team',{...scope,version:3,mainPlayer:9,player:10,team:1}));
  const ack=new Uint8Array(20),v=new DataView(ack.buffer);ack.set([76,71,65,4]);v.setUint32(4,77,true);v.setUint16(8,200,true);v.setUint32(16,crc32(ack.slice(0,16)),true);
  assert.equal(decodeAck(ack,4).version,4);assert.throws(()=>decodeAck(ack,3));
});
test('LGB2 exposes all fifteen nonce-bound build identities, old LGB1 remains limited to nine',()=>{
  const bytes=new Uint8Array(260),v=new DataView(bytes.buffer);bytes.set([76,71,66,2,15,15,15]);v.setUint32(8,123,true);v.setUint16(12,44,true);
  for(let i=0;i<15;i++){const at=16+i*16;bytes[at]=1;bytes[at+1]=i+1;v.setUint16(at+2,408,true);v.setUint32(at+4,0xffffffff,true);}
  v.setUint32(256,crc32(bytes.slice(0,256)),true);assert.equal(decodeBuilds(bytes).builds.length,15);
  bytes[3]=1;v.setUint32(256,crc32(bytes.slice(0,256)),true);assert.throws(()=>decodeBuilds(bytes));
});
test('current fifteen-player terminal results use historyv3; legacy version2 cannot silently expand',()=>{
  const data=decodeMonitor(monitor5());data.meta.gameEnded=true;const value=buildResult(data);assert.equal(value.version,3);assert.equal(value.players.length,15);
  const result=validateResult({...value,demo:false});assert.equal(result.teams.length,16);
  assert.throws(()=>validateResult({...value,demo:false,version:2}));
  const timeline={version:1,startedAt:'2026-12-02T00:00:00Z',stepMs:2000,players:Array.from({length:15},(_,i)=>i+1),samples:[[0,...Array.from({length:15},()=>[15,0,0,0,0,null])]]};
  assert.equal(validateTimeline(timeline,timeline.players,null,15).players.length,15);assert.throws(()=>validateTimeline(timeline,timeline.players));
  const missing=scopeGameReports([],data.meta,data.match);assert.equal(missing.length,15);assert.equal(missing[14].id,15);assert.equal(missing[14].score,null);
  assert.equal(gameControlReady43(data),true);assert.equal(gameControlReady43({...data,controlVersion:3}),false);
  assert.equal(createDemoSource().snapshot().controlVersion,4);
});
test('fifteen-player batches require a selected new decoder Main and reject legacy receivers under Main10+',async()=>{
  for(const main of [9,15]){
    const devices=[{kind:'gun',id:main},{kind:'target',id:3}].map(d=>({...d,online:true,statusFresh:true,protocol:5,playing:false,firmwareCode:407,updateReady:true,sharedUpdateReady:true,controlReady:true}));
    const updater=new FleetUpdater({image:kind=>({path:kind,firmwareCode:408,buildIdentity:true}),read:()=>Buffer.alloc(4096,233)});
    updater.snapshot=async()=>({hostPlayer:main,mainPlayer:main,mainTerm:10,devices});updater.readRelay=async()=>({mainPlayer:main,mainTerm:10,buildIdentity:true,targetBuildIdentity:true,relayFirstBody:true,fleetMemoryV2:true,relayFailureReport:true,runtimeMemoryV3:true});
    updater.run=async()=>{updater.job.state='complete';};
    if(main>9)await assert.rejects(updater.start({confirmed:true,password:'test-password',keys:['gun:'+main,'target:3']}),{code:'LEGACY_MAIN_ID_REQUIRED'});
    else{await assert.rejects(updater.start({confirmed:true,password:'test-password',keys:['target:3']}),{code:'BUILD_IDENTITY_REQUIRED'});await updater.start({confirmed:true,password:'test-password',keys:['gun:9','target:3']});assert.equal(updater.status().bootstrapMain,true);}
  }
});
