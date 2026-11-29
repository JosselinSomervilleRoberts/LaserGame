import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createPreviewServer} from '../scripts/preview.mjs';

const snapshot=sample=>JSON.stringify({demo:false,protocol:5,hostPlayer:5,devices:[],sample});
const defer=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const post=(url,data)=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json','X-LaserGame-Control':'1'},body:JSON.stringify(data)});
async function listen(t,server){await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));return 'http://127.0.0.1:'+server.address().port;}

test('concurrent desktop polls share one upstream read and a short cache',async t=>{
  const gate=defer(),started=defer();let reads=0;
  const upstream=await listen(t,createServer(async(req,res)=>{
    const sample=++reads;if(sample===2){started.resolve();await gate.promise;}
    res.end(snapshot(sample));
  }));
  const local=await listen(t,createPreviewServer({allowLoopback:true}));
  assert.equal((await post(local+'/api/connect',{url:upstream})).status,200);
  const polls=Array.from({length:3},()=>fetch(local+'/api/devices'));
  await started.promise;assert.equal(reads,2);gate.resolve();
  for(const response of await Promise.all(polls))assert.equal((await response.json()).sample,2);
  assert.equal((await(await fetch(local+'/api/devices')).json()).sample,2);assert.equal(reads,2);
  await new Promise(r=>setTimeout(r,300));
  assert.equal((await(await fetch(local+'/api/devices')).json()).sample,3);assert.equal(reads,3);
});

test('a source change rejects its old in-flight poll and clears the cache',async t=>{
  const gate=defer(),started=defer();let firstReads=0;
  const first=await listen(t,createServer(async(req,res)=>{
    if(++firstReads===2){started.resolve();await gate.promise;}res.end(snapshot('first'));
  }));
  const second=await listen(t,createServer((req,res)=>res.end(snapshot('second'))));
  const local=await listen(t,createPreviewServer({allowLoopback:true}));
  await post(local+'/api/connect',{url:first});
  const old=fetch(local+'/api/devices');await started.promise;
  assert.equal((await post(local+'/api/connect',{url:second})).status,200);gate.resolve();
  const rejected=await old;assert.equal(rejected.status,502);assert.equal((await rejected.json()).error.code,'SOURCE_CHANGED');
  assert.equal((await(await fetch(local+'/api/devices')).json()).sample,'second');
  assert.equal((await post(local+'/api/connect',{url:first})).status,200);
  assert.equal((await(await fetch(local+'/api/devices')).json()).sample,'first');
});

test('controls are never coalesced and invalidate cached confirmation reads',async t=>{
  let reads=0,writes=0;
  const upstream=await listen(t,createServer((req,res)=>{
    if(req.method==='POST'){writes++;res.end('{"queued":true}');}else res.end(snapshot(++reads));
  }));
  const local=await listen(t,createPreviewServer({allowLoopback:true}));
  await post(local+'/api/connect',{url:upstream});
  await fetch(local+'/api/devices');assert.equal(reads,2);
  for(let i=0;i<2;i++)assert.equal((await post(local+'/api/control',{player:5,action:'stop'})).status,200);
  assert.equal(writes,2);assert.equal((await(await fetch(local+'/api/devices')).json()).sample,3);
});

test('Main programming refuses cached and already-started monitor results',async t=>{
  const gate=defer(),started=defer();let reads=0,active=false;
  const usb={port:'mock',request:async path=>{
    if(path==='/api/session')return {status:202,text:'{}'};
    if(++reads===2){started.resolve();await gate.promise;}
    return {status:200,text:snapshot(reads)};
  },close(){}};
  const job={state:'uploading',hostPlayer:5,index:0,devices:[{kind:'gun',id:5,state:'restarting'}]};
  const updater={active:()=>active,status:()=>active?job:{state:'idle'},start:async()=>{active=true;return job;},close(){}};
  const local=await listen(t,createPreviewServer({listPorts:async()=>[{port:'mock'}],openUsb:()=>usb,makeUpdater:()=>updater}));
  await post(local+'/api/connect',{transport:'usb',port:'mock',password:'test-password',confirmReset:true});
  const old=fetch(local+'/api/devices');await started.promise;
  await post(local+'/api/ota/fleet',{confirmed:true,keys:['gun:5']});gate.resolve();
  const paused=await old;assert.equal(paused.status,503);assert.equal((await paused.json()).error.code,'MAIN_UPDATING');
  const cached=await fetch(local+'/api/devices');assert.equal(cached.status,503);assert.equal((await cached.json()).error.code,'MAIN_UPDATING');assert.equal(reads,2);
  active=false;assert.equal((await(await fetch(local+'/api/devices')).json()).sample,3);
});

test('internal updater snapshots stay fresh and bypass desktop poll caching',async t=>{
  let reads=0,updaterRequest;
  const usb={port:'mock',request:async path=>path==='/api/session'?{status:202,text:'{}'}:{status:200,text:snapshot(++reads)},close(){}};
  const updater={active:()=>false,status:()=>({state:'idle'}),start:async()=>{
    const first=await updaterRequest({},'/api/devices'),second=await updaterRequest({},'/api/devices');
    return {samples:[JSON.parse(first.text).sample,JSON.parse(second.text).sample]};
  },close(){}};
  const local=await listen(t,createPreviewServer({listPorts:async()=>[{port:'mock'}],openUsb:()=>usb,makeUpdater:options=>{updaterRequest=options.request;return updater;}}));
  await post(local+'/api/connect',{transport:'usb',port:'mock',password:'test-password',confirmReset:true});
  await fetch(local+'/api/devices');assert.equal(reads,2);
  const result=await post(local+'/api/ota/fleet',{confirmed:true,keys:['gun:5']});
  assert.deepEqual((await result.json()).samples,[3,4]);
});

test('known closed USB sources cannot reuse a cached online result',async t=>{
  const usb={port:'mock',closed:false,request:async path=>({status:path==='/api/session'?202:200,text:snapshot('live')}),close(){this.closed=true;}};
  const local=await listen(t,createPreviewServer({listPorts:async()=>[{port:'mock'}],openUsb:()=>usb}));
  await post(local+'/api/connect',{transport:'usb',port:'mock',password:'test-password',confirmReset:true});
  assert.equal((await fetch(local+'/api/devices')).status,200);usb.closed=true;
  const result=await fetch(local+'/api/devices');assert.equal(result.status,502);assert.equal((await result.json()).error.code,'USB_DISCONNECTED');
});
