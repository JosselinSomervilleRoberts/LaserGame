import {test} from 'node:test';
import assert from 'node:assert/strict';
import {HomeFleetUpdater} from '../scripts/home-fleet-updater.mjs';

function fixture({alwaysLow=false,changedScope=false}={}){
  let clock=0,reads=0,snapshots=0;const calls=[];
  const image={firmwareCode:416,md5:'a'.repeat(32),bytes:Buffer.alloc(4096)};
  const main={kind:'gun',id:7,token:42};
  const u=new HomeFleetUpdater({now:()=>clock,wait:async ms=>{clock+=ms;},request:async(_config,path,options)=>{
    assert.deepEqual(options,{headers:{Connection:'close'}},'Memory recovery must only close its read socket, never send a mutation');calls.push(path);
    if(path==='/api/home?t=42')return {status:200,text:JSON.stringify({mainPlayer:7,mainTerm:31,kind:'gun',id:7,token:42,state:5,online:true,firmwareCode:416,lastFlashToken:42})};
    if(path==='/api/devices'){++snapshots;return {status:200,text:JSON.stringify({hostPlayer:7,mainPlayer:7,mainTerm:31,lastFlashToken:42,devices:[{kind:'gun',id:7,online:true,statusFresh:true,firmwareCode:416}]})};}
    assert.equal(path,'/api/ota');++reads;
    return {status:200,text:JSON.stringify({mainPlayer:7,mainTerm:changedScope?32:31,lastFlashToken:42,homeOtaV1:true,
      runningImage:{size:4096,md5:image.md5},memory:alwaysLow||reads===1?{heap:8000,maxBlock:4000,monitorBytes:3200}:{heap:14500,maxBlock:14000,monitorBytes:3200}})};
  }});
  u.job={hostPlayer:7,term:31};return {u,main,image,calls,get clock(){return clock;},get reads(){return reads;},get snapshots(){return snapshots;}};
}
test('post-reboot RAM can settle while exact Main/token/image and full-feed proof stay mandatory',async()=>{
  const f=fixture();await f.u.verifyMainRecovery(f.main,f.image);
  assert.equal(f.reads,2);assert.equal(f.snapshots,2);assert.equal(f.u.job.waitReason,undefined);assert.equal(f.main.mainMemoryAfter.heap,14500);
});
test('persistent low RAM keeps the unchanged reserve and fails within thirty seconds without reprogramming',async()=>{
  const f=fixture({alwaysLow:true});await assert.rejects(f.u.verifyMainRecovery(f.main,f.image),{code:'MAIN_MEMORY_LOW'});
  assert.ok(f.clock<=30000&&f.reads<=60);assert.equal(f.u.job.waitReason,undefined);assert.equal(f.snapshots,f.reads);
});
test('a changed Main during RAM settlement fails rather than upgrading the original intent',async()=>{
  const f=fixture({changedScope:true});await assert.rejects(f.u.verifyMainRecovery(f.main,f.image),{code:'SOURCE_CHANGED'});
  assert.equal(f.reads,1);assert.equal(f.u.job.waitReason,undefined);assert.equal(f.u.job.term,31);
});
