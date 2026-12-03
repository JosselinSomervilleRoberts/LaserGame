import {test} from 'node:test';
import assert from 'node:assert/strict';
import {UpdateCoordinator} from '../scripts/update-coordinator.mjs';

const keys=['target:8','target:5','gun:7'];
const device=(kind,id)=>({kind,id,online:true,statusFresh:true,playing:0,protocol:5,firmwareCode:413,updateReady:true,sharedUpdateReady:true,controlReady:true});
const frame=()=>({hostPlayer:4,mainPlayer:4,mainTerm:12,meta:{descriptorKnown:true,gameId:'040000000c000009',gameEnded:true},devices:[device('gun',4),device('gun',7),device('target',5),device('target',8)]});
function harness(report=()=>frame()){
  let clock=0,reads=0;const calls=[];
  const updater=new UpdateCoordinator({now:()=>clock,wait:async ms=>{clock+=ms;},request:async(_config,path,options)=>{
    assert.equal(options,undefined,'Readiness must never send a mutation');assert.equal(path,'/api/devices');calls.push(path);
    const data=report(++reads,ms=>{clock=ms;});return data?.status?data:{status:200,text:JSON.stringify(data)};
  }});
  async function prepare(){const budget={deadline:updater.now()+30000,samples:0},data=await updater.readinessSnapshot(budget,keys);return updater.readyPlan(data,keys,{},budget);}
  return {updater,prepare,calls,get reads(){return reads;},get clock(){return clock;}};
}
test('direct planning waits for every selected capability/firmware report without shrinking or changing source data',async()=>{
  const original=frame();original.devices.find(d=>d.id===8).updateReady=false;original.devices.find(d=>d.kind==='target'&&d.id===5).firmwareCode=0;
  const before=structuredClone(original),h=harness(read=>{if(read===1)return original;const d=frame();if(read===2)d.devices.find(x=>x.kind==='target'&&x.id===5).firmwareCode=0;return d;});
  const {plan}=await h.prepare();assert.equal(h.reads,3);assert.equal(h.clock,1000);assert.deepEqual(plan.map(d=>d.kind+':'+d.id),['target:5','target:8','gun:7']);assert.deepEqual(original,before);
});
test('Main readiness repair waits read-only instead of replaying a synchronization mutation',async()=>{
  const h=harness(read=>{const d=frame();if(read===1)d.devices.find(x=>x.id===8).controlReady=false;return d;});
  await h.prepare();assert.equal(h.reads,2);assert.equal(h.clock,500);assert.ok(h.calls.every(path=>path==='/api/devices'));
});
test('sustained missing reports fail with named IDs after at most60 reads/30 seconds',async()=>{
  const h=harness(()=>{const d=frame();d.devices.find(x=>x.id===8).updateReady=false;return d;});
  await assert.rejects(h.prepare(),error=>error.code==='UPDATE_REPORTS_UNAVAILABLE'&&error.message.includes('Target 8')&&error.message.includes('No firmware was dispatched'));
  assert.equal(h.reads,60);assert.equal(h.clock,29500);
});
test('malformed, duplicate or out-of-range selections reject before any readiness read',async()=>{
  for(const selection of [null,[],['gun:0'],['gun:16'],['gun:07'],['target:255'],['target:0'],['target:05'],['gateway:1'],['gun:7','gun:7'],[7],['gun:7\n'],Array(1)]){
    const h=harness();await assert.rejects(h.updater.readyPlan(frame(),selection),{code:'INVALID_SELECTION'});assert.equal(h.reads,0);
  }
});
test('active descriptors and any online playing gun reject even when unselected',async()=>{
  for(const descriptor of [true,false]){
    const h=harness(()=>{const d=frame();if(descriptor)d.meta.gameEnded=false;else d.devices.push({...device('gun',9),playing:1});return d;});
    await assert.rejects(h.prepare(),{code:'UPDATE_GAME_ACTIVE'});assert.equal(h.reads,1);assert.equal(h.clock,0);
  }
});
test('host, Main, generation and known terminal-game changes halt the readiness wait',async()=>{
  for(const change of [d=>{d.hostPlayer=5;},d=>{d.mainPlayer=5;},d=>{d.mainTerm=13;},d=>{d.meta.gameId='040000000c000010';},d=>{d.meta.gameEnded=false;},d=>{d.meta.descriptorKnown=false;}]){
    const h=harness(read=>{const d=frame();d.devices.find(x=>x.id===8).updateReady=false;if(read===2)change(d);return d;});
    await assert.rejects(h.prepare(),{code:'SOURCE_CHANGED'});assert.equal(h.reads,2);assert.equal(h.clock,500);
  }
});
test('slow reads and frozen clocks cannot remove readiness bounds',async()=>{
  const slow=harness((read,advance)=>{const d=frame();if(read===1)d.devices.find(x=>x.id===8).updateReady=false;else advance(31000);return d;});
  await assert.rejects(slow.prepare(),{code:'UPDATE_REPORTS_UNAVAILABLE'});assert.equal(slow.reads,2);
  const frozen=harness(()=>{const d=frame();d.devices.find(x=>x.id===8).updateReady=false;return d;});frozen.updater.wait=async()=>{};
  await assert.rejects(frozen.prepare(),{code:'UPDATE_REPORTS_UNAVAILABLE'});assert.equal(frozen.reads,60);
});
test('temporary busy reads recover and persistent busy shares the same bounded budget',async()=>{
  const temporary=harness(read=>read<3?{status:503,text:'busy'}:frame());await temporary.prepare();assert.equal(temporary.reads,3);assert.equal(temporary.clock,1000);
  const busy=harness(()=>({status:503,text:'busy'}));await assert.rejects(busy.prepare(),{code:'UPDATE_REPORTS_UNAVAILABLE'});assert.equal(busy.reads,60);assert.equal(busy.clock,29500);
});
