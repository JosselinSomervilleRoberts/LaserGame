import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FleetUpdater} from '../scripts/fleet-updater.mjs';

const keys=['target:8','target:5','gun:7'];
const device=(kind,id)=>({kind,id,online:true,statusFresh:true,playing:0,protocol:5,firmwareCode:409,updateReady:true,sharedUpdateReady:true,controlReady:true});
const frame=()=>({hostPlayer:4,mainPlayer:4,mainTerm:12,meta:{descriptorKnown:true,gameId:'040000000c000009',gameEnded:true},devices:[device('gun',4),device('gun',7),device('target',5),device('target',8)]});
function harness(report=()=>frame()){
  let clock=0,reads=0,runs=0,images=0,imageReads=0;const writes=[];
  const updater=new FleetUpdater({now:()=>clock,wait:async ms=>{clock+=ms;},image:kind=>{++images;return {path:kind,firmwareCode:400};},read:()=>{++imageReads;return Buffer.alloc(4096,233);},request:async(config,path,options)=>{
    if(options){writes.push(path);assert.equal(path,'/api/reconcile');return {status:200,text:JSON.stringify({hostPlayer:4,mainTerm:12})};}
    if(path==='/api/relay')return {status:200,text:JSON.stringify({mainPlayer:4,mainTerm:12,lastFlashToken:0,relay:{token:0,state:0,sent:0,bytes:0,error:''},device:null,reconcileUpdates:true})};
    assert.equal(path,'/api/devices');++reads;const data=report(reads,ms=>{clock=ms;});return data?.status?data:{status:200,text:JSON.stringify(data)};
  }});
  updater.run=async()=>{++runs;updater.job.state='complete';};
  return {updater,writes,get reads(){return reads;},get runs(){return runs;},get images(){return images;},get imageReads(){return imageReads;},get clock(){return clock;}};
}
const input=()=>({confirmed:true,keys:[...keys],expectedHostPlayer:4,expectedMainTerm:12,password:'private-ready-test'});

test('initial update planning waits for all selected capability/firmware reports without shrinking selection or writing',async()=>{
  const original=frame();original.devices.find(d=>d.id===8).updateReady=false;original.devices.find(d=>d.kind==='target'&&d.id===5).firmwareCode=0;
  const before=structuredClone(original),h=harness(read=>{if(read===1)return original;const d=frame();if(read===2)d.devices.find(d=>d.kind==='target'&&d.id===5).firmwareCode=0;return d;});
  await h.updater.start(input());assert.equal(h.reads,3);assert.equal(h.clock,1000);assert.deepEqual(h.writes,[]);assert.equal(h.runs,1);
  assert.deepEqual(h.updater.job.devices.map(d=>d.kind+':'+d.id),['target:5','target:8','gun:7']);assert.deepEqual(original,before);assert.equal(h.updater.password,'');
});
test('report loss after one explicit synchronization waits read-only and never repeats the mutation',async()=>{
  const h=harness(read=>{const d=frame();const target=d.devices.find(x=>x.kind==='target'&&x.id===8);if(read===1)target.controlReady=false;if(read===2)target.sharedUpdateReady=false;return d;});
  await h.updater.start(input());assert.deepEqual(h.writes,['/api/reconcile']);assert.equal(h.reads,3);assert.equal(h.clock,750);assert.equal(h.runs,1);
});
test('sustained missing reports fail with named IDs and no dispatch after at most 60 reads/30 seconds',async()=>{
  const h=harness(()=>{const d=frame();d.devices.find(x=>x.id===8).updateReady=false;return d;});
  await assert.rejects(h.updater.start(input()),error=>error.code==='UPDATE_REPORTS_UNAVAILABLE'&&error.message.includes('Target 8')&&error.message.includes('No firmware was dispatched'));
  assert.equal(h.reads,60);assert.equal(h.clock,29500);assert.equal(h.runs,0);assert.equal(h.imageReads,0);assert.deepEqual(h.writes,[]);assert.equal(h.updater.job,null);assert.equal(h.updater.password,'');assert.equal(h.updater.active(),false);
});
test('malformed, duplicate or out-of-range selections reject before any snapshot',async()=>{
  for(const selection of [null,[],['gun:0'],['gun:16'],['gun:07'],['target:255'],['target:0'],['target:05'],['gateway:1'],['gun:7','gun:7'],[7],['gun:7\n'],Array(1)]){
    const h=harness();h.updater.password='old-private-value';await assert.rejects(h.updater.start({...input(),keys:selection}),{code:'INVALID_SELECTION'});
    assert.equal(h.reads,0);assert.equal(h.clock,0);assert.equal(h.images,0);assert.equal(h.updater.password,'');
  }
});
test('active descriptor or any online playing gun rejects immediately even when unselected',async()=>{
  for(const descriptor of [true,false]){
    const h=harness(()=>{const d=frame();if(descriptor)d.meta.gameEnded=false;else d.devices.push({...device('gun',9),playing:1});return d;});
    await assert.rejects(h.updater.start(input()),{code:'UPDATE_GAME_ACTIVE'});assert.equal(h.reads,1);assert.equal(h.clock,0);assert.deepEqual(h.writes,[]);assert.equal(h.images,0);assert.equal(h.updater.password,'');
  }
});
test('API host, Main, generation and known terminal-game changes halt the readiness wait without writes',async()=>{
  const changes=[d=>{d.hostPlayer=5;},d=>{d.mainPlayer=5;},d=>{d.mainTerm=13;},d=>{d.meta.gameId='040000000c000010';},d=>{d.meta.gameEnded=false;},d=>{d.meta.descriptorKnown=false;}];
  for(const change of changes){
    const h=harness(read=>{const d=frame();d.devices.find(x=>x.id===8).updateReady=false;if(read===2)change(d);return d;});
    await assert.rejects(h.updater.start(input()),{code:'SOURCE_CHANGED'});assert.equal(h.reads,2);assert.equal(h.clock,500);assert.equal(h.runs,0);assert.deepEqual(h.writes,[]);assert.equal(h.updater.password,'');
  }
});
test('the original known terminal game remains pinned across an explicit synchronization',async()=>{
  const h=harness(read=>{const d=frame();if(read===1)d.devices.find(x=>x.id===8).controlReady=false;else d.meta.gameId='040000000c000010';return d;});
  await assert.rejects(h.updater.start(input()),{code:'SOURCE_CHANGED'});assert.deepEqual(h.writes,['/api/reconcile']);assert.equal(h.reads,2);assert.equal(h.imageReads,0);assert.equal(h.runs,0);assert.equal(h.updater.job,null);assert.equal(h.updater.password,'');
});
test('deadline expiry after a slow read and a frozen clock both remain bounded before image preparation',async()=>{
  const slow=harness((read,advance)=>{const d=frame();if(read===1)d.devices.find(x=>x.id===8).updateReady=false;else advance(31000);return d;});
  await assert.rejects(slow.updater.start(input()),{code:'UPDATE_REPORTS_UNAVAILABLE'});assert.equal(slow.reads,2);assert.equal(slow.imageReads,0);assert.deepEqual(slow.writes,[]);
  const frozen=harness(()=>{const d=frame();d.devices.find(x=>x.id===8).updateReady=false;return d;});frozen.updater.wait=async()=>{};
  await assert.rejects(frozen.updater.start(input()),{code:'UPDATE_REPORTS_UNAVAILABLE'});assert.equal(frozen.reads,60);assert.equal(frozen.imageReads,0);
});
test('temporary busy reads reuse only snapshots and persistent busy also exhausts the same 60-read bound',async()=>{
  const temporary=harness(read=>read<3?{status:503,text:'busy'}:frame());await temporary.updater.start(input());assert.equal(temporary.reads,3);assert.equal(temporary.clock,1000);assert.deepEqual(temporary.writes,[]);
  const busy=harness(()=>({status:503,text:'busy'}));await assert.rejects(busy.updater.start(input()),{code:'UPDATE_REPORTS_UNAVAILABLE'});assert.equal(busy.reads,60);assert.equal(busy.clock,29500);assert.equal(busy.images,0);assert.equal(busy.updater.password,'');
});
