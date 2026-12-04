import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer as httpServer} from 'node:http';
import {createPreviewServer} from '../scripts/preview.mjs';
const createServer=handler=>httpServer((request,response)=>{if(request.url==='/api/monitor'){response.writeHead(404);response.end('Not found');return;}return handler(request,response);});

const snapshot=sample=>JSON.stringify({demo:false,protocol:5,hostPlayer:5,devices:[],sample});
const defer=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const post=(url,data)=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json','X-LaserGame-Control':'1'},body:JSON.stringify(data)});
async function listen(t,server){await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));return 'http://127.0.0.1:'+server.address().port;}

test('concurrent desktop polls share one upstream read and a short cache',async t=>{
  const gate=defer(),started=defer();let reads=0,clock=0;
  const upstream=await listen(t,createServer(async(req,res)=>{
    const sample=++reads;if(sample===2){started.resolve();await gate.promise;}
    res.end(snapshot(sample));
  }));
  const local=await listen(t,createPreviewServer({allowLoopback:true,now:()=>clock}));
  assert.equal((await post(local+'/api/connect',{url:upstream})).status,200);
  const polls=Array.from({length:3},()=>fetch(local+'/api/devices'));
  await started.promise;assert.equal(reads,2);gate.resolve();
  for(const response of await Promise.all(polls))assert.equal((await response.json()).sample,2);
  assert.equal((await(await fetch(local+'/api/devices')).json()).sample,2);assert.equal(reads,2);
  clock=750;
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

test('eligibility preparation pauses ordinary polls even when the previous job is complete',async t=>{
  const gate=defer(),started=defer();let reads=0,updaterRequest;
  const upstream=await listen(t,createServer(async(req,res)=>{
    const sample=++reads;if(sample===3){started.resolve();await gate.promise;}
    res.end(snapshot(sample));
  }));
  const updater={starting:false,active(){return this.starting;},status:()=>({state:'complete'}),
    async start(){this.starting=true;try{return await updaterRequest({},'/api/devices');}finally{this.starting=false;}},close(){}};
  const local=await listen(t,createPreviewServer({allowLoopback:true,makeUpdater:options=>{updaterRequest=options.request;return updater;}}));
  await post(local+'/api/connect',{url:upstream});
  await fetch(local+'/api/devices');assert.equal(reads,2);
  const preparing=post(local+'/api/ota/fleet',{confirmed:true,keys:['gun:5']});await started.promise;
  const poll=await fetch(local+'/api/devices');assert.equal(poll.status,503);
  assert.equal((await poll.json()).error.code,'UPDATE_PREPARING');assert.equal(reads,3);
  gate.resolve();assert.equal((await preparing).status,202);
});

test('known closed USB sources cannot reuse a cached online result',async t=>{
  const usb={port:'mock',closed:false,request:async path=>({status:path==='/api/session'?202:200,text:snapshot('live')}),close(){this.closed=true;}};
  const local=await listen(t,createPreviewServer({listPorts:async()=>[{port:'mock'}],openUsb:()=>usb}));
  await post(local+'/api/connect',{transport:'usb',port:'mock',password:'test-password',confirmReset:true});
  assert.equal((await fetch(local+'/api/devices')).status,200);usb.closed=true;
  const result=await fetch(local+'/api/devices');assert.equal(result.status,502);assert.equal((await result.json()).error.code,'USB_DISCONNECTED');
});

test('four staggered tabs make at most one desktop snapshot per 750 ms',async t=>{
  let reads=0,clock=0;
  const upstream=await listen(t,createServer((req,res)=>res.end(snapshot(++reads))));
  const local=await listen(t,createPreviewServer({allowLoopback:true,now:()=>clock}));
  await post(local+'/api/connect',{url:upstream});
  for(let second=0;second<3;second++)for(const offset of [0,250,500,750]){
    clock=second*1000+offset;
    const response=await fetch(local+'/api/devices');
    assert.equal((await response.json()).sample,2+Math.floor(clock/750));
  }
  assert.equal(reads,5); // one connect + four snapshots, instead of twelve
});

test('cached snapshots retain real elapsed report age and never invent unknown ages',async t=>{
  let clock=0;
  const gun={kind:'gun',id:5,mac:'32:32:32:32:32:05',online:true,statusFresh:true,scoreFresh:true,age:3.6,score:100};
  const target={kind:'target',id:18,mac:'32:32:32:32:50:12',online:false,age:null,score:null};
  const report=JSON.stringify({demo:false,protocol:5,hostPlayer:5,devices:[gun,target]});
  const upstream=await listen(t,createServer((req,res)=>res.end(report)));
  const local=await listen(t,createPreviewServer({allowLoopback:true,now:()=>clock}));
  await post(local+'/api/connect',{url:upstream});
  const first=await(await fetch(local+'/api/devices')).json();assert.equal(first.devices[0].age,3.6);
  clock=250;let cached=await(await fetch(local+'/api/devices')).json();assert.equal(cached.devices[0].age,3.85);assert.equal(cached.devices[0].online,true);
  clock=500;cached=await(await fetch(local+'/api/devices')).json();assert.equal(cached.devices[0].age,4.1);
  assert.equal(cached.devices[0].online,false);assert.equal(cached.devices[0].statusFresh,false);assert.equal(cached.devices[0].scoreFresh,false);assert.equal(cached.devices[0].score,100);
  assert.equal(cached.devices[1].age,null);assert.equal(cached.devices[1].score,null);assert.equal(first.devices[0].age,3.6);
});

test('cached standby presence uses Main ten-second expiry without extending normal, unknown or score freshness',async t=>{
  let clock=0;
  const target=(id,age,lowPower)=>({kind:'target',id,mac:'32:32:32:32:50:'+id.toString(16).padStart(2,'0'),online:true,statusFresh:true,scoreFresh:true,age,lowPower});
  const peers=[target(1,3.6,true),target(2,9.6,true),target(3,3.6,false),target(4,3.6,null)];
  const upstream=await listen(t,createServer((req,res)=>res.end(JSON.stringify({demo:false,protocol:5,hostPlayer:5,devices:peers}))));
  const local=await listen(t,createPreviewServer({allowLoopback:true,now:()=>clock}));await post(local+'/api/connect',{url:upstream});
  const original=await(await fetch(local+'/api/devices')).json();clock=500;
  const cached=await(await fetch(local+'/api/devices')).json();
  assert.equal(cached.devices[0].age,4.1);assert.equal(cached.devices[0].online,true);assert.equal(cached.devices[0].statusFresh,true);
  assert.equal(cached.devices[1].age,10.1);assert.equal(cached.devices[1].online,false);assert.equal(cached.devices[1].statusFresh,false);
  for(const device of cached.devices.slice(2)){assert.equal(device.online,false);assert.equal(device.statusFresh,false);}
  assert.ok(cached.devices.every(d=>d.scoreFresh===false));assert.equal(original.devices[0].age,3.6);
});
test('busy reads are briefly coalesced as errors, never as stale online snapshots',async t=>{
  let clock=0,reads=0;
  const upstream=await listen(t,createServer((req,res)=>{
    if(++reads===2){res.writeHead(503);res.end('{}');}else res.end(snapshot(reads));
  }));
  const local=await listen(t,createPreviewServer({allowLoopback:true,now:()=>clock}));
  await post(local+'/api/connect',{url:upstream});
  for(const at of [0,250,500,749]){
    clock=at;const response=await fetch(local+'/api/devices');
    assert.equal(response.status,502);assert.equal((await response.json()).error.code,'HOST_BUSY');
  }
  assert.equal(reads,2);clock=750;
  assert.equal((await(await fetch(local+'/api/devices')).json()).sample,3);assert.equal(reads,3);
});

test('post-control polls drain the invalidated body before a fresh read and reject old state',async t=>{
  const gate=defer(),started=defer(),arrived=defer();let reads=0,writes=0,monitorRequests=0;
  const usb={port:'mock',request:async path=>{
    if(path==='/api/session')return {status:202,text:'{}'};
    if(path==='/api/control'){writes++;return {status:202,text:'{"queued":true}'};}
    const sample=++reads;if(sample===2){started.resolve();await gate.promise;}
    return {status:200,text:snapshot(sample)};
  },close(){}};
  const server=createPreviewServer({listPorts:async()=>[{port:'mock'}],openUsb:()=>usb});
  server.on('request',req=>{if(req.url==='/api/devices'&&++monitorRequests===2)arrived.resolve();});
  const local=await listen(t,server);
  await post(local+'/api/connect',{transport:'usb',port:'mock',password:'test-password',confirmReset:true});
  const old=fetch(local+'/api/devices');await started.promise;
  assert.equal((await post(local+'/api/control',{player:5,action:'stop'})).status,202);
  const fresh=fetch(local+'/api/devices');await arrived.promise;
  try{assert.equal(reads,2);}finally{gate.resolve();}
  const rejected=await old;assert.equal(rejected.status,502);assert.equal((await rejected.json()).error.code,'SOURCE_CHANGED');
  assert.equal((await(await fresh).json()).sample,3);assert.equal(writes,1);assert.equal(reads,3);
  assert.equal((await(await fetch(local+'/api/devices')).json()).sample,3);assert.equal(reads,3);
});

test('closing one tab does not cancel the shared read needed by another tab',async t=>{
  const gate=defer(),started=defer(),arrived=defer();let reads=0,monitorRequests=0;
  const usb={port:'mock',request:async path=>{
    if(path==='/api/session')return {status:202,text:'{}'};
    const sample=++reads;if(sample===2){started.resolve();await gate.promise;}
    return {status:200,text:snapshot(sample)};
  },close(){}};
  const server=createPreviewServer({listPorts:async()=>[{port:'mock'}],openUsb:()=>usb});
  server.on('request',req=>{if(req.url==='/api/devices'&&++monitorRequests===2)arrived.resolve();});
  const local=await listen(t,server);
  await post(local+'/api/connect',{transport:'usb',port:'mock',password:'test-password',confirmReset:true});
  const controller=new AbortController(),first=fetch(local+'/api/devices',{signal:controller.signal});
  await started.promise;const second=fetch(local+'/api/devices');await arrived.promise;
  controller.abort();await assert.rejects(first,error=>error.name==='AbortError');gate.resolve();
  assert.equal((await(await second).json()).sample,2);assert.equal(reads,2);
  assert.equal((await(await fetch(local+'/api/devices')).json()).sample,2);assert.equal(reads,2);
});
test('receiver streaming suppresses cached and in-flight large monitoring reads',async t=>{
  const gate=defer(),started=defer();let reads=0,active=false;
  const usb={port:'mock',request:async path=>{
    if(path==='/api/session')return {status:202,text:'{}'};
    const sample=++reads;if(sample===2){started.resolve();await gate.promise;}
    return {status:200,text:snapshot(sample)};
  },close(){}};
  const job={state:'uploading',hostPlayer:5,index:0,devices:[{kind:'target',id:17,state:'uploading'}]};
  const updater={active:()=>active,status:()=>active?job:{state:'idle'},start:async()=>{active=true;return job;},close(){}};
  const local=await listen(t,createPreviewServer({listPorts:async()=>[{port:'mock'}],openUsb:()=>usb,makeUpdater:()=>updater}));
  await post(local+'/api/connect',{transport:'usb',port:'mock',password:'test-password',confirmReset:true});
  const old=fetch(local+'/api/devices');await started.promise;
  await post(local+'/api/ota/fleet',{confirmed:true,keys:['target:17']});gate.resolve();
  const paused=await old;assert.equal(paused.status,503);assert.equal((await paused.json()).error.code,'RECEIVER_UPDATING');
  const next=await fetch(local+'/api/devices');assert.equal(next.status,503);assert.equal((await next.json()).error.code,'RECEIVER_UPDATING');assert.equal(reads,2);
  job.devices[0].state='verifying';assert.equal((await fetch(local+'/api/devices')).status,503);assert.equal(reads,2);
  job.devices[0].state='restarting';assert.equal((await fetch(local+'/api/devices')).status,503);assert.equal(reads,2);
  active=false;assert.equal((await(await fetch(local+'/api/devices')).json()).sample,3);
});
