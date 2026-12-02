import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FleetUpdater} from '../scripts/fleet-updater.mjs';

test('memory-tier upgrade bootstraps only an explicitly selected Main and otherwise keeps Main last',async()=>{
  for(const supported of ['none','memory-only','failure-only','complete']){
    const devices=[{kind:'gun',id:9},{kind:'target',id:3}].map(d=>({...d,online:true,protocol:5,playing:false,firmwareCode:406,updateReady:true,sharedUpdateReady:true,controlReady:true}));
    const updater=new FleetUpdater({image:kind=>({path:kind,firmwareCode:406,buildIdentity:true}),read:()=>Buffer.alloc(4096,233)});
    updater.snapshot=async()=>({hostPlayer:9,mainPlayer:9,mainTerm:10,devices});
    updater.readRelay=async()=>({mainPlayer:9,mainTerm:10,buildIdentity:true,targetBuildIdentity:true,relayFirstBody:true,fleetMemoryV2:supported!=='none',relayFailureReport:supported==='complete'||supported==='failure-only',runtimeMemoryV3:supported==='complete'});
    updater.selectedBuilds=async()=>({builds:[]});
    updater.run=async()=>{updater.job.state='complete';}; // Preflight only: no device writes.
    const input={confirmed:true,password:'test-password',keys:['target:3']};
    if(supported!=='complete'){await assert.rejects(updater.start(input),{code:'BUILD_IDENTITY_REQUIRED'});assert.equal(updater.active(),false);}
    await updater.start({...input,keys:['target:3','gun:9']});
    assert.equal(updater.status().bootstrapMain,supported!=='complete');
    assert.deepEqual(updater.status().devices.map(d=>d.kind+':'+d.id),supported==='complete'?['target:3','gun:9']:['gun:9','target:3']);
  }
});
test('IR4.9 bootstrap never adds an unselected Main or infers support from version409',async()=>{
  for(const supported of [false,true]){
    const devices=[{kind:'gun',id:9},{kind:'target',id:3}].map(d=>({...d,online:true,protocol:5,playing:false,firmwareCode:409,updateReady:true,sharedUpdateReady:true,controlReady:true}));
    const updater=new FleetUpdater({image:kind=>({path:kind,firmwareCode:409,buildIdentity:true,irTiming49:true}),read:()=>Buffer.alloc(4096,233)});
    updater.snapshot=async()=>({hostPlayer:9,mainPlayer:9,mainTerm:10,devices});
    updater.readRelay=async()=>({mainPlayer:9,mainTerm:10,buildIdentity:true,targetBuildIdentity:true,relayFirstBody:true,fleetMemoryV2:true,relayFailureReport:true,runtimeMemoryV3:true,arena15V1:true,scopedTelemetryV2:true,irTiming49:supported});
    updater.selectedBuilds=async()=>({builds:[]});updater.run=async()=>{updater.job.state='complete';};
    const input={confirmed:true,password:'test-password',keys:['target:3']};
    if(!supported){await assert.rejects(updater.start(input),{code:'BUILD_IDENTITY_REQUIRED'});assert.equal(updater.active(),false);}
    await updater.start({...input,keys:['target:3','gun:9']});
    assert.equal(updater.status().bootstrapMain,!supported);
    assert.deepEqual(updater.status().devices.map(d=>d.kind+':'+d.id),supported?['target:3','gun:9']:['gun:9','target:3']);
  }
});
test('health-scope hotfix bootstraps only an explicitly selected Main, not a matching version label',async()=>{
  const devices=[{kind:'gun',id:9},{kind:'gun',id:1}].map(d=>({...d,online:true,protocol:5,playing:false,firmwareCode:409,updateReady:true,sharedUpdateReady:true,controlReady:true}));
  for(const supported of [false,true]){
    const updater=new FleetUpdater({image:kind=>({path:kind,firmwareCode:409,buildIdentity:true,healthScope49:true}),read:()=>Buffer.alloc(4096,233)});
    updater.snapshot=async()=>({hostPlayer:9,mainPlayer:9,mainTerm:10,devices});
    updater.readRelay=async()=>({mainPlayer:9,mainTerm:10,buildIdentity:true,targetBuildIdentity:true,relayFirstBody:true,fleetMemoryV2:true,relayFailureReport:true,runtimeMemoryV3:true,arena15V1:true,scopedTelemetryV2:true,healthScope49:supported});
    updater.selectedBuilds=async()=>({builds:[]});updater.run=async()=>{updater.job.state='complete';};
    const input={confirmed:true,password:'test-password',keys:['gun:1']};
    if(!supported)await assert.rejects(updater.start(input),{code:'BUILD_IDENTITY_REQUIRED'});
    await updater.start({...input,keys:['gun:1','gun:9']});assert.equal(updater.status().bootstrapMain,!supported);
    assert.deepEqual(updater.status().devices.map(d=>d.id),supported?[1,9]:[9,1]);
  }
});
test('target-only batches require the checked gun uploader tier without changing the target image or adding Main',async()=>{
  const devices=[{kind:'gun',id:9},{kind:'target',id:3}].map(d=>({...d,online:true,protocol:5,playing:false,firmwareCode:409,updateReady:true,sharedUpdateReady:true,controlReady:true}));
  for(const supported of [false,true]){
    const updater=new FleetUpdater({image:kind=>({path:kind,firmwareCode:409,buildIdentity:true,dispatchMemory49:kind==='gun'}),read:()=>Buffer.alloc(4096,233)});
    updater.snapshot=async()=>({hostPlayer:9,mainPlayer:9,mainTerm:10,devices});
    updater.readRelay=async()=>({mainPlayer:9,mainTerm:10,buildIdentity:true,targetBuildIdentity:true,relayFirstBody:true,fleetMemoryV2:true,relayFailureReport:true,runtimeMemoryV3:true,arena15V1:true,scopedTelemetryV2:true,dispatchMemory49:supported});
    updater.selectedBuilds=async()=>({builds:[]});updater.run=async()=>{updater.job.state='complete';};
    const input={confirmed:true,password:'test-password',keys:['target:3']};
    if(!supported){await assert.rejects(updater.start(input),{code:'BUILD_IDENTITY_REQUIRED'});assert.equal(updater.job,null);}
    else{await updater.start(input);assert.equal(updater.job.bootstrapMain,false);assert.equal(updater.job.dispatchMemory49Required,true);assert.deepEqual(updater.job.devices.map(d=>d.kind+':'+d.id),['target:3']);}
  }
});
test('selected 4.9 Main must recover its IR/health decoder proof before any receiver cache or dispatch',async()=>{
  for(const feature of ['irTiming49','healthScope49','dispatchMemory49','kitControls49'])for(const recovered of [false,true]){
    const devices=[{kind:'gun',id:9},{kind:'target',id:3}].map(d=>({...d,online:true,protocol:5,playing:false,firmwareCode:409,updateReady:true,sharedUpdateReady:true,controlReady:true}));
    const data={hostPlayer:9,mainPlayer:9,mainTerm:10,devices},report={mainPlayer:9,mainTerm:10,buildIdentity:true,targetBuildIdentity:true,relayFirstBody:true,fleetMemoryV2:true,relayFailureReport:true,runtimeMemoryV3:true,arena15V1:true,scopedTelemetryV2:true};
    const events=[],updater=new FleetUpdater({image:kind=>({path:kind,firmwareCode:409,buildIdentity:true,[feature]:true}),read:()=>Buffer.alloc(4096,233)});
    updater.snapshot=async()=>data;updater.readRelay=async()=>report;updater.capabilities=async()=>report;
    updater.selectedBuilds=async()=>({builds:[]});updater.cacheImages=async(password,images)=>{events.push(...images.map(i=>'cache:'+i.kind));};
    updater.updateDevice=async index=>{events.push('update:'+updater.job.devices[index].kind);updater.job.devices[index].state='complete';return {data,report:{...report,[feature]:recovered}};};
    await updater.start({confirmed:true,password:'test-password',keys:['target:3','gun:9']});
    for(let i=0;i<100&&updater.active();i++)await new Promise(resolve=>setImmediate(resolve));
    assert.equal(updater.status().state,recovered?'complete':'failed');
    if(!recovered){assert.equal(updater.status().errorCode,'MAIN_RECOVERY_UNVERIFIED');assert.deepEqual(events,['cache:gun','update:gun']);}
    else assert.deepEqual(events,['cache:gun','update:gun','cache:target','update:target']);
  }
});
