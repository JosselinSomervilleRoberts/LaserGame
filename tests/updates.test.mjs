import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canUpdate,planUpdates,updateStatus} from '../web/updates.mjs';
import {FleetUpdater} from '../scripts/fleet-updater.mjs';
const base={kind:'gun',id:5,online:true,playing:false,protocol:4,updateReady:true,sharedUpdateReady:true,age:0};
test('only active device gets a spinner; success and error details are explicit',()=>{
  assert.equal(updateStatus({state:'queued'},{}).icon,'queued');
  assert.equal(updateStatus({state:'uploading'},{upload:{state:'uploading',progress:43}}).label,'Uploading · 43%');
  assert.equal(updateStatus({state:'restarting'},{}).icon,'spinner');
  assert.equal(updateStatus({state:'complete'},{}).icon,'success');
  assert.deepEqual(updateStatus({state:'failed',error:'Connection lost'},{}),{label:'Failed',icon:'error',error:'Connection lost'});
});
test('fleet plan preserves host-last ordering and excludes legacy/offline boards',()=>{
  const devices=[base,{...base,id:2},{...base,kind:'target',id:5}];
  assert.deepEqual(planUpdates(devices,['gun:5','target:5','gun:2'],5),[{kind:'target',id:5},{kind:'gun',id:2},{kind:'gun',id:5}]);
  assert.equal(canUpdate({...base,sharedUpdateReady:false}),false);
  assert.throws(()=>planUpdates([{...base,playing:true}],['gun:5'],5));
  assert.throws(()=>planUpdates([{...base,online:false}],['gun:5'],5));
  assert.throws(()=>planUpdates(devices,['target:254'],5));
});
test('automatic updater uses shared addresses and advances only after upload/recovery',async()=>{
  const devices=[base,{...base,kind:'target',id:9}];let update=null;const uploads=[];
  const ota={image:()=>({}),status:()=>({state:'complete'}),start:async job=>{uploads.push(job);}};
  const request=async(config,path,options)=>{
    assert.equal(config.origin,'http://192.168.4.1');
    if(path==='/api/maintenance'){const body=new URLSearchParams(options.body),kind=body.get('kind'),id=Number(body.get('id'));update={token:99,kind,id,state:'accepted'};return {status:202,text:JSON.stringify({...update,shared:true,ip:kind==='gun'?'192.168.4.1':'192.168.4.20'})};}
    return {status:200,text:JSON.stringify({hostPlayer:5,devices,update})};
  };
  const updater=new FleetUpdater({ota,request,wait:async()=>{}});
  await updater.start({confirmed:true,keys:['gun:5','target:9'],password:'test-secret'});
  for(let i=0;i<50&&updater.active();i++)await new Promise(resolve=>setImmediate(resolve));
  assert.equal(updater.status().state,'complete');assert.deepEqual(uploads.map(d=>d.id),[9,5]);
  assert.equal(uploads[0].ip,'192.168.4.20');assert.ok(!JSON.stringify(updater.status()).includes('test-secret'));
});
test('a failed upload halts the queue without touching later devices',async()=>{
  let requests=0;
  const ota={image:()=>({}),status:()=>({state:'failed',error:'lost reply'}),start:async()=>{}};
  const request=async(config,path)=>path==='/api/maintenance'?(requests++,{status:202,text:JSON.stringify({kind:'target',id:9,token:99,shared:true,ip:'192.168.4.20'})}):{status:200,text:JSON.stringify({hostPlayer:5,devices:[base,{...base,kind:'target',id:9}],update:{token:99,state:'accepted'}})};
  const updater=new FleetUpdater({ota,request,wait:async()=>{}});
  await updater.start({confirmed:true,keys:['target:9','gun:5']});
  for(let i=0;i<30&&updater.active();i++)await new Promise(resolve=>setImmediate(resolve));
  assert.equal(updater.status().state,'failed');assert.equal(requests,1);assert.equal(updater.status().devices[1].state,'queued');
});
