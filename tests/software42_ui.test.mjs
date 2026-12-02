import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_NAMES,DEFAULT_TEAMS,DEFAULT_RULES,presetRules,killAccuracy,kdRatio,lifeState,gameRowStyle} from '../web/arena.mjs';
import {rulesBytes,rulesFromBytes,validRules,namedCommand,decodeCommand,decodeAck,crc32,encodeCommand,nameBytes,rulesFromBytes41,rulesBytes41} from '../web/control-wire.mjs';
import {createDemoSource} from '../web/demo.mjs';
import {targetKits,confirmed} from '../web/model.mjs';
import {buildResult,mergeResult,resultWinner,resultHighlights} from '../web/history.mjs';

test('4.2 rule modes have lethal-only fields and the physical fire floor cannot be bypassed',()=>{
  for(const mode of ['score','lives']){const r=presetRules(mode);assert.equal(validRules(r),true);assert.deepEqual(rulesFromBytes(rulesBytes(r)),r);assert.ok(!('healthMax' in r));assert.ok(!('returns' in r));assert.ok(!('hitFront' in r));}
  for(const r of [{...DEFAULT_RULES,fireIntervalMs:79},{...DEFAULT_RULES,minutes:0},{...presetRules('lives'),lives:0},{...DEFAULT_RULES,ammoUnlimited:1}])assert.equal(validRules(r),false);
  for(const [offset,value] of [[11,2],[13,128],[15,4],[24,1]]){const b=rulesBytes(DEFAULT_RULES);b[offset]=value;assert.throws(()=>rulesFromBytes(b));}
  assert.equal(rulesFromBytes(rulesBytes({...DEFAULT_RULES,holdToFire:true})).holdToFire,true);
  const quiet=rulesBytes({...DEFAULT_RULES,disableShootingSound:true,disableKillConfirmationSound:true});assert.equal(quiet[13]&48,48);assert.equal(rulesFromBytes(quiet).disableShootingSound,true);assert.equal(rulesFromBytes(quiet).disableKillConfirmationSound,true);
});
test('LGC2 actions/defaults differ from retired LGC1 action 4 and old profiles stay diagnostic',()=>{
  const kill=decodeCommand(namedCommand('player',{player:3,action:'kill',match:7}));assert.equal(kill.version,2);assert.equal(kill.payload[0],4);
  assert.equal(decodeCommand(namedCommand('match',{action:'pause'})).payload[0],3);assert.equal(decodeCommand(namedCommand('player',{player:1,action:'pause'})).payload[0],8);
  assert.equal(decodeCommand(namedCommand('defaults',{rules:DEFAULT_RULES})).operation,11);assert.equal(decodeCommand(namedCommand('resetRules')).payload.length,0);
  assert.throws(()=>namedCommand('player',{player:1,action:'base-return'}));assert.throws(()=>encodeCommand({version:1,operation:6,target:1,payload:Uint8Array.of(4,0,0)}));
  assert.equal(decodeCommand(encodeCommand({version:1,operation:1,target:1,payload:nameBytes('PAM')})).version,1);
  const legacy={respawnMs:8000,reloadMs:2000,fireIntervalMs:100,ammoMax:40,healthMax:1,respawns:3,returns:2,minutes:20,lights:true,friendlyFire:true,hitFront:0,hitBack:0,killFront:100,killBack:100};assert.deepEqual(rulesFromBytes41(rulesBytes41(legacy)),legacy);
  const ack=new Uint8Array(20),v=new DataView(ack.buffer);ack.set([76,71,65,1]);v.setUint32(4,5,true);v.setUint16(8,202,true);v.setUint32(16,crc32(ack.subarray(0,16)),true);assert.throws(()=>decodeAck(ack,2));
});
test('actual shots drive accuracy: zero/unknown is unknown and multi-kills can exceed 100%',()=>{
  assert.equal(killAccuracy({kills:8,shots:4,shotsKnown:true}),2);assert.equal(killAccuracy({kills:8,shots:4,shotsKnown:false}),null);assert.equal(killAccuracy({kills:1,shots:0}),null);assert.equal(kdRatio({kills:3,deaths:0}),'∞');
});
test('admin death/revival and pause are reported, without changing competitive score or clock',()=>{
  const demo=createDemoSource({version:2}),before=demo.snapshot().devices.find(d=>d.kind==='gun'&&d.id===1);
  const ack=demo.command(namedCommand('player',{player:1,action:'kill',match:2201})),dead=demo.snapshot().devices.find(d=>d.kind==='gun'&&d.id===1);
  assert.equal(dead.alive,0);for(const key of ['score','kills','deaths','remainingMs'])assert.equal(dead[key],before[key]);assert.equal(confirmed({action:'kill',revision:ack.revision,players:[1]},[dead]),true);assert.equal(confirmed({action:'kill',revision:ack.revision-1,players:[1]},[dead]),false);
  demo.command(namedCommand('player',{player:1,action:'revive',match:2201}));assert.equal(demo.snapshot().devices[0].alive,1);demo.command(namedCommand('match',{action:'pause',match:2201}));assert.equal(demo.snapshot().globalAdmin.paused,true);
  demo.command(namedCommand('player',{player:1,action:'disable',match:2201}));assert.equal(lifeState(demo.snapshot().devices[0]),'disabled');
});
test('physical sibling grouping rejects duplicated absent identities and equal positions',()=>{
  const kits=targetKits([{kind:'target',id:17,sibling:90},{kind:'target',id:18,sibling:90}]);assert.equal(kits.length,2);assert.ok(kits.every(k=>k.conflict&&k.members.length===1));
  assert.ok(targetKits([{kind:'target',id:17,sibling:42,position:'Front'},{kind:'target',id:42,sibling:17,position:'Front'}]).every(k=>k.conflict));
});
test('history requires an immutable terminal descriptor, never all-offline or locally disabled',()=>{
  const demo=createDemoSource(),running=demo.snapshot();assert.equal(buildResult(running),null);
  running.devices.forEach(d=>{d.online=false;d.disabled=true;d.playing=0;});assert.equal(buildResult(running),null);
  demo.control('stop');const stopped=demo.snapshot(),r=buildResult(stopped,'2026-11-30T12:00:00.000Z');assert.ok(r);assert.equal(r.id,stopped.meta.gameId);assert.equal(r.startedAt,null);assert.equal(r.players.length,4);assert.equal(r.outcomeComplete,true);assert.deepEqual(r.winner,{kind:'team',id:1});
  const lost=structuredClone(stopped);lost.devices.find(d=>d.id===1&&d.kind==='gun').online=false;const incomplete=buildResult(lost);assert.equal(incomplete.outcomeComplete,false);assert.equal(incomplete.winner,null);
  const stillPlaying=structuredClone(stopped);stillPlaying.devices.find(d=>d.id===1&&d.kind==='gun').playing=1;const uncertain=buildResult(stillPlaying);assert.equal(uncertain.outcomeComplete,false);assert.equal(uncertain.winner,null);assert.equal(uncertain.players.find(d=>d.id===1).score,null);
  stillPlaying.devices.find(d=>d.id===1&&d.kind==='gun').playing=null;assert.equal(buildResult(stillPlaying).outcomeComplete,false);
  const shotsLost=structuredClone(stopped);shotsLost.devices.find(d=>d.id===1&&d.kind==='gun').shotsKnown=false;const partial=buildResult(shotsLost);assert.equal(partial.outcomeComplete,true);assert.equal(partial.statsComplete,false);assert.ok(partial.winner);assert.ok(resultHighlights(partial).every(h=>h.name));
});
test('winner aggregates sides, keeps SOLO players separate and never resolves ties by arbitrary ID',()=>{
  assert.deepEqual(resultWinner([{id:1,team:1,lives:0},{id:2,team:2,lives:1},{id:3,team:2,lives:2}],'lives'),{kind:'team',id:2});
  assert.equal(resultWinner([{id:1,team:1,lives:1},{id:2,team:2,lives:4}],'lives'),null);
  assert.equal(resultWinner([{id:1,team:0,score:100},{id:2,team:0,score:100}],'score'),null);assert.equal(resultWinner([{id:1,team:1,score:null},{id:2,team:2,score:0}],'score'),null);
  const partial={id:'same',mode:'score',players:[{id:1,team:null,score:10,kills:null,deaths:null,shots:null,lives:null,alive:null,enabled:null}],outcomeComplete:false,statsComplete:false,winner:null};
  const merged=mergeResult(partial,{...partial,players:[{...partial.players[0],team:1}],outcomeComplete:true});assert.equal(merged.outcomeComplete,false);assert.equal(merged.winner,null);assert.equal(merged.players[0].team,null);
});
test('dead and paused rows retain team colour, unlike offline rows',()=>{
  const arena={names:DEFAULT_NAMES,teams:DEFAULT_TEAMS,rules:DEFAULT_RULES,defaults:DEFAULT_RULES,revisions:{names:1,teams:1,rules:1,defaults:1}},d={online:true,statusFresh:true,team:1,setupRevs:{teams:1},playing:true,alive:false};assert.match(gameRowStyle(d,arena),/#ff0000/);assert.match(gameRowStyle({...d,paused:true},arena),/#ff0000/);assert.equal(gameRowStyle({...d,online:false},arena),'');
});
