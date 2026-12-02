import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FleetUpdater} from '../scripts/fleet-updater.mjs';
const device=(kind,id,extra={})=>({kind,id,online:true,statusFresh:true,protocol:5,firmwareCode:410,playing:0,updateReady:true,sharedUpdateReady:true,controlReady:true,...extra});
const frame=remote=>({hostPlayer:7,mainPlayer:7,mainTerm:13,meta:{descriptorKnown:true,gameId:'070000000d000001',gameEnded:true},devices:[device('gun',7),remote]});
const report=known=>({mainPlayer:7,mainTerm:13,buildIdentity:true,targetBuildIdentity:true,relayFirstBody:true,fleetMemoryV2:true,relayFailureReport:true,runtimeMemoryV3:true,arena15V1:true,scopedTelemetryV2:true,mainLease410:true,lowPowerControl410:true,metadataReconcile410:known,reconcileUpdates:true});
const image=kind=>({path:kind,firmwareCode:410,buildIdentity:true,metadataReconcile410:kind==='gun'});
const settle=async updater=>{for(let i=0;i<100&&updater.active();++i)await new Promise(resolve=>setImmediate(resolve));assert(!updater.active());};
test('old 410 Main bootstraps before stale or missing original receiver reports, never adds unselected Main',async()=>{
 for(const kind of ['gun','target'])for(const missing of [false,true]){
  const remote=device(kind,kind==='gun'?9:3,missing?{firmwareCode:0,updateReady:false,sharedUpdateReady:false,controlReady:false}:{controlReady:false});
  const data=frame(remote),events=[],updater=new FleetUpdater({image,read:()=>Buffer.alloc(4096,233)});
  updater.snapshot=async()=>structuredClone(data);updater.readRelay=async()=>report(false);updater.synchronizeUpdates=async()=>assert.fail('No reconciliation before bootstrap');updater.run=async()=>{events.push('run');updater.job.state='complete';};
  const key=kind+':'+remote.id;
  await assert.rejects(updater.start({confirmed:true,password:'test-password',keys:[key]}),{code:'BUILD_IDENTITY_REQUIRED'});assert.equal(updater.job,null);assert.deepEqual(events,[]);
  await updater.start({confirmed:true,password:'test-password',keys:[key,'gun:7']});
  assert.equal(updater.job.bootstrapMain,true);assert.equal(updater.job.deferReconcile410,true);assert.deepEqual(updater.job.devices.map(d=>d.kind+':'+d.id),['gun:7',key]);
  assert.deepEqual(data.devices[1],remote);assert.equal(updater.job.lastKnownDevices[1].firmwareCode,remote.firmwareCode);assert.deepEqual(events,['run']);
 }
});
test('verified Main must prove resync and restore exact receiver readiness before any receiver write',async()=>{
 for(const marker of [false,true])for(const missing of [false,true]){
  let data=frame(device('target',3,missing?{firmwareCode:0,updateReady:false,sharedUpdateReady:false,controlReady:false}:{controlReady:false})),current=report(false);const events=[];
  const updater=new FleetUpdater({image,read:()=>Buffer.alloc(4096,233)});updater.snapshot=async()=>structuredClone(data);updater.readRelay=async()=>current;updater.capabilities=async()=>current;
  updater.cacheImages=async(password,images)=>events.push(...images.map(i=>'cache:'+i.kind));updater.selectedBuilds=async()=>({builds:[]});
  updater.updateDevice=async index=>{const selected=updater.job.devices[index];events.push('update:'+selected.kind);selected.state='complete';if(selected.kind==='gun'){current=report(marker);data=frame(device('target',3,{controlReady:false}));}return {data:structuredClone(data),report:current};};
  updater.synchronizeUpdates=async(input,keys)=>{assert.equal(current.metadataReconcile410,true);assert.deepEqual(keys,['target:3']);events.push('sync:target:3');data=frame(device('target',3));return structuredClone(data);};
  await updater.start({confirmed:true,password:'test-password',keys:['target:3','gun:7']});await settle(updater);
  assert.equal(updater.job.state,marker?'complete':'failed');assert.deepEqual(events,marker?['cache:gun','update:gun','sync:target:3','cache:target','update:target']:['cache:gun','update:gun']);if(!marker)assert.equal(updater.job.errorCode,'MAIN_RECOVERY_UNVERIFIED');
 }
});
test('a newly arriving tier report cannot bypass receiver readiness already deferred to the Main bootstrap',async()=>{
 const data=frame(device('target',3,{firmwareCode:0,updateReady:false,sharedUpdateReady:false,controlReady:false}));let reads=0;
 const updater=new FleetUpdater({image,read:()=>Buffer.alloc(4096,233)});updater.snapshot=async()=>data;updater.readRelay=async()=>report(++reads>1);
 updater.synchronizeUpdates=async()=>assert.fail('Receiver readiness remains deferred');updater.run=async()=>{assert.equal(updater.job.bootstrapMain,true);assert.equal(updater.job.deferReconcile410,true);assert.equal(updater.job.devices[0].id,7);updater.job.state='complete';};
 await updater.start({confirmed:true,password:'test-password',keys:['target:3','gun:7']});assert.equal(updater.job.state,'complete');
});
test('post-bootstrap resync accepts only explicit same-Main renewal and never repeats a cancelled mutation',async()=>{
 for(const mode of ['renew','wrong-report','cancel']){
  let data=frame(device('target',3,{controlReady:false})),current=report(false);const events=[];
  const updater=new FleetUpdater({image,read:()=>Buffer.alloc(4096,233),wait:async()=>{if(mode==='cancel')updater.stopRequested=true;}});
  updater.snapshot=async()=>structuredClone(data);updater.readRelay=async()=>current;updater.capabilities=async()=>current;updater.selectedBuilds=async()=>({builds:[]});updater.cacheImages=async(password,images)=>events.push(...images.map(i=>'cache:'+i.kind));
  updater.updateDevice=async index=>{const d=updater.job.devices[index];events.push('update:'+d.kind);d.state='complete';if(d.kind==='gun')current=report(true);return {data:structuredClone(data),report:current};};
  updater.post=async(path,fields)=>{assert.equal(path,'/api/reconcile');assert.equal(fields.id,3);assert.equal(fields.term,13);events.push('reconcile');data=frame(device('target',3));data.mainTerm=14;current={...report(true),mainTerm:mode==='wrong-report'?15:14};return {hostPlayer:7,mainTerm:14};};
  await updater.start({confirmed:true,password:'test-password',keys:['target:3','gun:7']});await settle(updater);assert.equal(events.filter(e=>e==='reconcile').length,1);
  if(mode==='renew'){assert.equal(updater.job.state,'complete');assert.equal(updater.job.term,14);assert.deepEqual(events,['cache:gun','update:gun','reconcile','cache:target','update:target']);}
  else{assert.equal(updater.job.state,mode==='cancel'?'cancelled':'failed');assert.deepEqual(events,['cache:gun','update:gun','reconcile']);if(mode==='wrong-report')assert.equal(updater.job.errorCode,'SOURCE_CHANGED');}
 }
});
test('45/48-board fleets and saved outcomes fit the registry; 49 boards reject before preparation',async()=>{
 const boards=[...Array.from({length:15},(_,i)=>device('gun',i+1)),...Array.from({length:33},(_,i)=>device('target',i+1))];
 for(const size of [45,48]){
  const data={hostPlayer:15,mainPlayer:15,mainTerm:13,devices:boards.slice(0,size)},updater=new FleetUpdater({image,read:()=>Buffer.alloc(4096,233)});
  updater.snapshot=async()=>data;updater.readRelay=async()=>({...report(true),mainPlayer:15});updater.selectedBuilds=async()=>({builds:[]});updater.run=async()=>{updater.job.state='complete';};
  await updater.start({confirmed:true,password:'test-password',keys:data.devices.map(d=>d.kind+':'+d.id)});assert.equal(updater.job.devices.length,size);assert.deepEqual(updater.job.devices.at(-1),{kind:'gun',id:15,state:'queued'});assert.equal(new FleetUpdater({initialJob:updater.job}).status().devices.length,size);
 }
 const extra=[...boards,device('target',34)],bad=new FleetUpdater({image:()=>assert.fail('No image for invalid selection')});bad.snapshot=async()=>assert.fail('No reads for invalid selection');await assert.rejects(bad.start({confirmed:true,password:'test-password',keys:extra.map(d=>d.kind+':'+d.id)}),{code:'INVALID_SELECTION'});
 const read=new FleetUpdater({request:async()=>({status:200,text:JSON.stringify({hostPlayer:15,mainPlayer:15,mainTerm:13,devices:extra})})});await assert.rejects(read.snapshot(),{code:'INVALID_RESPONSE'});assert.equal(new FleetUpdater({initialJob:{state:'complete',devices:extra}}).job,null);
});
