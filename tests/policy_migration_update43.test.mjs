import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FleetUpdater,confirmedPolicyMigration} from '../scripts/fleet-updater.mjs';

const job=()=>({hostPlayer:5,term:11,sourceFirmware:402,expectedMainFirmware:403,migrationPending:true});
const device=()=>({kind:'gun',id:5,token:101});
const report=()=>({mainPlayer:5,mainTerm:12,lastFlashToken:101,
  relay:{token:101,state:5,sent:4096,bytes:4096,error:null},
  device:{kind:'gun',id:5,online:true,firmwareCode:403,lastFlashToken:101}});
test('policy handoff requires the exact verified self-image, authority and token',()=>{
  assert.equal(confirmedPolicyMigration(report(),job(),device()),true);
  for(const mutate of [r=>r.mainPlayer=2,r=>r.mainTerm=13,r=>r.lastFlashToken=102,
    r=>r.relay.state=3,r=>r.relay.token=102,r=>r.device.id=2,r=>r.device.online=false,
    r=>r.device.firmwareCode=402,r=>r.device.firmwareCode=404,r=>r.device.lastFlashToken=102]){
    const value=report();mutate(value);assert.equal(confirmedPolicyMigration(value,job(),device()),false);
  }
  for(const changed of [{migrationPending:false},{sourceFirmware:403},{sourceFirmware:null},{term:0xffffffff}])
    assert.equal(confirmedPolicyMigration(report(),{...job(),...changed},device()),false);
  assert.equal(confirmedPolicyMigration(report(),job(),{kind:'target',id:5,token:101}),false);
});
test('relay verification adopts one migration generation only, and still rejects other changes',async()=>{
  let value=report();const updater=new FleetUpdater({request:async()=>({status:200,text:JSON.stringify(value)})});
  updater.job=job();assert.equal((await updater.relayReport(device())).mainTerm,12);
  assert.equal(updater.job.term,12);assert.equal(updater.job.migrationPending,false);assert.equal(updater.job.migrationFromTerm,11);
  value={...report(),mainTerm:13};await assert.rejects(updater.relayReport(device()),{code:'SOURCE_CHANGED'});
  assert.equal(updater.job.term,12);
  value={...report(),mainPlayer:2};await assert.rejects(updater.relayReport(device()),{code:'SOURCE_CHANGED'});
});
test('receiver-only policy selections require consent to include Main before any image writes',async()=>{
  const devices=[{kind:'gun',id:5,online:true,playing:false,protocol:5,updateReady:true,sharedUpdateReady:true,firmwareCode:402},
    {kind:'target',id:9,online:true,protocol:5,updateReady:true,sharedUpdateReady:true,firmwareCode:402}];
  let writes=0;const updater=new FleetUpdater({request:async(config,path,options)=>{
    if(options?.method==='POST'){writes++;assert.fail('No writes before bootstrap preflight');}
    return {status:200,text:JSON.stringify({hostPlayer:5,mainPlayer:5,mainTerm:11,devices})};
  },image:kind=>({path:kind,firmwareCode:403}),read:()=>Buffer.alloc(4096,233)});
  await assert.rejects(updater.start({confirmed:true,keys:['target:9'],password:'test'}),{code:'UPGRADE_MAIN_FIRST'});
  assert.equal(writes,0);assert.equal(updater.job,null);
});
