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
