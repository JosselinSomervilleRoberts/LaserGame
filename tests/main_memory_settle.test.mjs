import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FleetUpdater} from '../scripts/fleet-updater.mjs';

function fixture({alwaysLow=false,changedScope=false}={}){
  let clock=0,reads=0,snapshots=0;const calls=[];
  const initial={arena15V1:true,memory:{heap:8000,maxBlock:4000,monitorBytes:3200}};
  const u=new FleetUpdater({now:()=>clock,wait:async ms=>{clock+=ms;},request:async(_config,path,options)=>{
    assert.equal(options,undefined,'Memory recovery must not send a mutation');calls.push(path);
    if(path==='/api/devices'){++snapshots;return {status:200,text:JSON.stringify({hostPlayer:7,mainPlayer:7,mainTerm:31,lastFlashToken:42,
      relay:{state:5,token:42},devices:[{kind:'gun',id:7,online:true,statusFresh:true,firmwareCode:413}]})};}
    assert.equal(path,'/api/relay');++reads;
    return {status:200,text:JSON.stringify({mainPlayer:7,mainTerm:changedScope?32:31,lastFlashToken:42,
      relay:{state:5,token:42,sent:0,bytes:0,error:''},device:{kind:'gun',id:7,online:true,firmwareCode:413,lastFlashToken:42},
      memory:alwaysLow?initial.memory:{heap:14500,maxBlock:14000,monitorBytes:3200}})};
  }});
  u.job={hostPlayer:7,term:31};return {u,initial,calls,get clock(){return clock;},get reads(){return reads;},get snapshots(){return snapshots;}};
}
test('post-reboot RAM can settle while exact Main/token/firmware and full-feed proof stay mandatory',async()=>{
  const f=fixture();await f.u.verifiedMainSnapshot({kind:'gun',id:7,token:42},413,f.initial);
  assert.equal(f.reads,1);assert.equal(f.snapshots,2);assert.equal(f.u.job.waitReason,undefined);assert.equal(f.u.job.sourceFirmware,413);
});
test('persistent low RAM keeps the unchanged reserve and fails within thirty seconds without reprogramming',async()=>{
  const f=fixture({alwaysLow:true});await assert.rejects(f.u.verifiedMainSnapshot({kind:'gun',id:7,token:42},413,f.initial),{code:'MAIN_MEMORY_LOW'});
  assert.ok(f.clock<=30000&&f.reads<=60);assert.equal(f.u.job.waitReason,undefined);assert.equal(f.snapshots,1);
});
test('a changed Main during RAM settlement fails rather than upgrading the original intent',async()=>{
  const f=fixture({changedScope:true});await assert.rejects(f.u.verifiedMainSnapshot({kind:'gun',id:7,token:42},413,f.initial),{code:'SOURCE_CHANGED'});
  assert.equal(f.reads,1);assert.equal(f.u.job.waitReason,undefined);assert.equal(f.u.job.term,31);
});
