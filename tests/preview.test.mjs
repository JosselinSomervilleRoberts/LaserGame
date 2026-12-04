import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer as httpServer} from 'node:http';
import {createPreviewServer,waitForUsbMain} from '../scripts/preview.mjs';
import {validateHost} from '../scripts/real-source.mjs';
import {createDemoSource} from '../web/demo.mjs';
import {namedCommand,CONTROL_MIME} from '../web/control-wire.mjs';
const createServer=handler=>httpServer((request,response)=>{if(request.url==='/api/monitor'){response.writeHead(404);response.end('Not found');return;}return handler(request,response);});
async function listen(t,s){await new Promise(r=>s.listen(0,'127.0.0.1',r));t.after(()=>{s.closeAllConnections();return new Promise(r=>s.close(r));});return 'http://127.0.0.1:'+s.address().port;}
const post=(url,data,headers={})=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json','X-LaserGame-Control':'1',...headers},body:JSON.stringify(data)});
test('LCD icon modules are served locally so the dashboard can start without a CDN',async t=>{
  const url=await listen(t,createPreviewServer());for(const path of ['/lcd-icons.mjs','/lcd-icon-view.mjs']){const response=await fetch(url+path);assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/javascript/);assert.match(await response.text(),/export /);}
});
test('USB waits for discovery on the same handle and promotes exactly once',async t=>{
  const calls=[];let reads=0;
  const usb={request:async(path,options)=>{calls.push({path,...options});if(path==='/api/session')return {status:202,text:'{}'};return {status:200,text:JSON.stringify({demo:false,protocol:5,hostPlayer:5,devices:[],mainReady:++reads>=2})};},close(){}};
  const url=await listen(t,createPreviewServer({listPorts:async()=>[{port:'mock'}],openUsb:()=>usb}));
  assert.equal((await post(url+'/api/connect',{transport:'usb',port:'mock',password:'test-password',confirmReset:true})).status,200);
  assert.deepEqual(calls.map(call=>call.path),['/api/devices','/api/devices','/api/session']);
  assert.equal(calls.filter(call=>call.method==='POST').length,1);
});
test('USB readiness timeout is read-only and bounded to fifteen seconds',async()=>{
  let clock=0,reads=0;
  const initial={demo:false,protocol:5,hostPlayer:5,devices:[],mainReady:false};
  const usb={request:async(path,options)=>{assert.equal(path,'/api/devices');assert.equal(options.method,'GET');reads++;return {status:200,text:JSON.stringify(initial)};}};
  await assert.rejects(waitForUsbMain(usb,initial,{now:()=>clock,wait:async ms=>{clock+=ms;}}),{code:'MAIN_DISCOVERY_TIMEOUT'});
  assert.equal(clock,15000);assert.equal(reads,59);
});
test('cancelled or changed USB discovery never claims Main',async()=>{
  const initial={demo:false,protocol:5,hostPlayer:5,devices:[],mainReady:false};let active=true,reads=0;
  await assert.rejects(waitForUsbMain({request:async()=>{reads++;assert.fail('cancelled discovery must not read');}},initial,{active:()=>active,wait:async()=>{active=false;}}),{code:'CONNECTION_CANCELLED'});assert.equal(reads,0);
  await assert.rejects(waitForUsbMain({request:async()=>({status:200,text:JSON.stringify({...initial,hostPlayer:6,mainReady:true})})},initial,{wait:async()=>{}}),{code:'SOURCE_CHANGED'});
});
test('website serves all assets independently of firmware',async t=>{const url=await listen(t,createPreviewServer());for(const path of ['/','/style.css','/app.js','/model.mjs','/demo.mjs'])assert.equal((await fetch(url+path)).status,200);});
test('real endpoint fails explicitly when no gun is configured',async t=>{const url=await listen(t,createPreviewServer());assert.equal((await fetch(url+'/api/devices')).status,503);const meta=await(await fetch(url+'/api/source')).json();assert.equal(meta.connected,false);assert.ok(!('password'in meta));});
test('source reports only whether an OTA credential is configured, never its contents',async t=>{
  for(const password of ['','private-ota-test']){
    const url=await listen(t,createPreviewServer({privatePassword:()=>password})),reply=await fetch(url+'/api/source'),text=await reply.text(),data=JSON.parse(text);
    assert.equal(data.otaPasswordConfigured,!!password);if(password)assert.equal(text.includes(password),false);assert.equal('password'in data,false);
  }
});
test('source configuration rejects cross-origin simple forms',async t=>{const url=await listen(t,createPreviewServer());assert.equal((await post(url+'/api/connect',{url:'http://192.168.4.1',password:'test-password'},{'X-LaserGame-Control':'0'})).status,403);});
test('only private HTTP IPv4 hosts are accepted',()=>{for(const url of ['https://192.168.4.1','http://example.com','http://8.8.8.8','http://127.0.0.1','http://192.168.4.1:8080','http://user:pass@192.168.4.1','http://192.168.4.1/api'])assert.throws(()=>validateHost(url));assert.equal(validateHost('http://192.168.4.1'),'http://192.168.4.1');});
test('proxy verifies real data and forwards controls with authentication',async t=>{
  const requests=[];
  const upstream=await listen(t,createServer(async(req,res)=>{requests.push({path:req.url,auth:req.headers.authorization,header:req.headers['x-lasergame-control']});res.setHeader('Content-Type','application/json');res.end(req.url==='/api/devices'?JSON.stringify({demo:false,protocol:5,devices:[]}):JSON.stringify({queued:true}));}));
  const url=await listen(t,createPreviewServer({allowLoopback:true}));
  assert.equal((await post(url+'/api/connect',{url:upstream,password:'test-password'})).status,200);
  assert.equal((await(await fetch(url+'/api/devices')).json()).demo,false);
  const result=await fetch(url+'/api/control',{method:'POST',headers:{'X-LaserGame-Control':'1'},body:'player=1&action=stop'});assert.equal(result.status,200);
  assert.ok(requests.every(r=>r.auth==='Basic '+Buffer.from('admin:test-password').toString('base64')));assert.equal(requests.at(-1).header,'1');
  const info=await(await fetch(url+'/api/source')).json();assert.ok(!JSON.stringify(info).includes('test-password'));
});
test('proxy refuses a demo server as real hardware',async t=>{
  const upstream=await listen(t,createServer((req,res)=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify({demo:true,protocol:5,devices:[]}));}));
  const url=await listen(t,createPreviewServer({allowLoopback:true}));
  assert.equal((await post(url+'/api/connect',{url:upstream,password:'test-password'})).status,502);assert.equal((await fetch(url+'/api/devices')).status,503);
});
test('wrong passwords produce a specific safe error instead of a generic failure',async t=>{
  const upstream=await listen(t,createServer((req,res)=>{res.writeHead(401);res.end('Unauthorized');}));
  const url=await listen(t,createPreviewServer({allowLoopback:true}));
  const response=await post(url+'/api/connect',{url:upstream,password:'wrong-password'});
  const data=await response.json();assert.equal(response.status,502);assert.equal(data.error.code,'AUTH_FAILED');assert.match(data.error.message,/password/);assert.ok(!JSON.stringify(data).includes('wrong-password'));
});
test('missing API routes identify outdated firmware',async t=>{
  const upstream=await listen(t,createServer((req,res)=>{res.writeHead(404);res.end('Not found');}));
  const url=await listen(t,createPreviewServer({allowLoopback:true}));
  const response=await post(url+'/api/connect',{url:upstream,password:'test-password'});assert.equal((await response.json()).error.code,'API_NOT_FOUND');
});
test('demo match and update actions are local and require a stopped game',()=>{
  const demo=createDemoSource();assert.throws(()=>demo.maintenance('target',19));demo.control('stop');const result=demo.control('start');assert.ok(result.players.length>=2);assert.ok(demo.snapshot().devices.filter(d=>result.players.includes(d.id)&&d.kind==='gun').every(d=>d.score===0));demo.control('stop');assert.equal(demo.maintenance('target',19).state,'accepted');
});
test('USB ports can be listed without opening or resetting hardware',async t=>{
  const url=await listen(t,createPreviewServer({listPorts:async()=>[{port:'/dev/cu.usb-test',description:'CH340'}],openUsb:()=>assert.fail('must not open hardware')}));
  assert.equal((await(await fetch(url+'/api/ports')).json()).ports[0].port,'/dev/cu.usb-test');
});
test('USB connection requires explicit reset consent and an enumerated port',async t=>{
  const url=await listen(t,createPreviewServer({listPorts:async()=>[{port:'/dev/cu.usb-test'}],openUsb:()=>assert.fail('must not open hardware')}));
  const config={transport:'usb',port:'/dev/cu.usb-test',password:'test-password'};
  assert.equal((await(await post(url+'/api/connect',config)).json()).error.code,'USB_RESET_CONFIRMATION');
  assert.equal((await(await post(url+'/api/connect',{...config,confirmReset:true,port:'/dev/unlisted'})).json()).error.code,'USB_PORT_MISSING');
});
test('USB forwards the same API controls and closes on disconnect',async t=>{
  const requests=[];let closed=0;
  const usb={port:'/dev/cu.usb-test',request:async(path,options)=>{requests.push({path,...options});return {status:path==='/api/session'?202:200,text:JSON.stringify(path==='/api/devices'?{demo:false,protocol:5,devices:[]}:{queued:true})};},close:()=>closed++};
  const url=await listen(t,createPreviewServer({listPorts:async()=>[{port:usb.port}],openUsb:()=>usb}));
  assert.equal((await post(url+'/api/connect',{transport:'usb',port:usb.port,password:'test-password',confirmReset:true})).status,200);
  assert.equal(requests.at(-1).path,'/api/session');assert.equal(requests.at(-1).body,'action=main');
  const info=await(await fetch(url+'/api/source')).json();assert.equal(info.transport,'usb');assert.equal(info.port,usb.port);assert.ok(!JSON.stringify(info).includes('test-password'));
  const response=await fetch(url+'/api/control',{method:'POST',headers:{'X-LaserGame-Control':'1'},body:'player=5&action=stop'});assert.equal(response.status,200);
  assert.equal(requests.at(-1).body,'player=5&action=stop');
  await post(url+'/api/disconnect',{});assert.equal(closed,1);assert.equal((await fetch(url+'/api/devices')).status,503);
});
test('USB simulated data cannot become the real source',async t=>{
  let closed=false;const usb={close:()=>closed=true,request:async()=>({status:200,text:JSON.stringify({demo:true,protocol:5,devices:[]})})};
  const url=await listen(t,createPreviewServer({listPorts:async()=>[{port:'mock'}],openUsb:()=>usb}));
  assert.equal((await post(url+'/api/connect',{transport:'usb',port:'mock',password:'test-password',confirmReset:true})).status,502);assert.equal(closed,true);
});
test('Wi-Fi mode needs no second password and sends no Authorization header',async t=>{
  const upstream=await listen(t,createServer((req,res)=>{assert.equal(req.headers.authorization,undefined);res.end(JSON.stringify({demo:false,protocol:5,devices:[]}));}));
  const url=await listen(t,createPreviewServer({allowLoopback:true}));
  assert.equal((await post(url+'/api/connect',{transport:'wifi',url:upstream})).status,200);
});
test('Main self-update pauses monitor IO and locks connection changes',async t=>{
  let active=false,reads=0,closed=0;
  const job={state:'uploading',index:0,hostPlayer:5,devices:[{kind:'gun',id:5,state:'restarting'}]};
  const usb={port:'mock',request:async(path)=>{reads++;return {status:path==='/api/session'?202:200,text:JSON.stringify({demo:false,protocol:5,hostPlayer:5,devices:[]})};},close:()=>closed++};
  const updater={active:()=>active,status:()=>active?job:{state:'idle'},start:async()=>{active=true;return job;},close(){}};
  const url=await listen(t,createPreviewServer({listPorts:async()=>[{port:'mock'}],openUsb:()=>usb,makeUpdater:()=>updater}));
  assert.equal((await post(url+'/api/connect',{transport:'usb',port:'mock',password:'test-password',confirmReset:true})).status,200);
  const before=reads;
  assert.equal((await post(url+'/api/ota/fleet',{confirmed:true,keys:['gun:5']})).status,202);
  const unavailable=await fetch(url+'/api/devices');assert.equal(unavailable.status,503);assert.equal((await unavailable.json()).error.code,'MAIN_UPDATING');assert.equal(reads,before);
  for(const path of ['/api/disconnect','/api/connect','/api/control'])assert.equal((await post(url+path,{})).status,409);
  assert.equal(closed,0);
});
test('parallel waves and completed-receiver transitions never resume ordinary monitoring mid-batch',async t=>{
  let active=false,reads=0;
  const job={state:'power-on',index:0,hostPlayer:5,devices:[{kind:'target',id:17,state:'complete'}]};
  const usb={port:'mock',request:async path=>{++reads;return {status:path==='/api/session'?202:200,text:JSON.stringify({demo:false,protocol:5,hostPlayer:5,devices:[]})};},close(){}};
  const updater={active:()=>active,status:()=>job,start:async()=>{active=true;return job;},close(){}};
  const url=await listen(t,createPreviewServer({listPorts:async()=>[{port:'mock'}],openUsb:()=>usb,makeUpdater:()=>updater}));
  await post(url+'/api/connect',{transport:'usb',port:'mock',password:'test-password',confirmReset:true});
  await post(url+'/api/ota/fleet',{confirmed:true,keys:['target:17']});const before=reads;
  for(const state of ['preparing','uploading','verifying']){
    job.state=state;
    for(let client=0;client<3;++client){const reply=await fetch(url+'/api/devices');assert.equal(reply.status,503);assert.equal((await reply.json()).error.code,'RECEIVER_UPDATING');}
    assert.equal(reads,before,'Ordinary monitor clients must not compete with update-owned reads');
  }
  active=false;job.state='complete';assert.equal((await fetch(url+'/api/devices')).status,200);assert.equal(reads,before+1);
});
test('a bounded power command holds the route and excludes normal monitoring until its reply',async t=>{
  let clock=0,reads=0,release;
  const data={demo:false,protocol:5,controlVersion:4,firmware:'4.12',hostPlayer:5,mainPlayer:5,mainTerm:7,mainReady:true,
    arena:{teamPolicy:'all-teams',names:Array(15).fill('PLAYER'),teams:Array(16).fill({})},devices:[]};
  const usb={port:'mock',close(){},request:async path=>{
    if(path==='/api/command')return new Promise(resolve=>{release=()=>resolve({status:200,text:JSON.stringify({version:4,status:200,code:0,requestId:73,revision:71})});});
    ++reads;return {status:200,text:JSON.stringify(data)};
  }};
  const url=await listen(t,createPreviewServer({now:()=>clock,listPorts:async()=>[{port:'mock'}],openUsb:()=>usb}));
  await post(url+'/api/connect',{transport:'usb',port:'mock',password:'test-password',confirmReset:true});
  const before=reads,command=namedCommand('lowPower',{version:4,mainPlayer:5,mainTerm:7,enabled:true,requestId:73});
  const pending=fetch(url+'/api/command',{method:'POST',headers:{'X-LaserGame-Control':'1','Content-Type':CONTROL_MIME},body:command});
  for(let n=0;n<100&&!release;++n)await new Promise(resolve=>setImmediate(resolve));assert.ok(release);
  clock=6000;assert.equal((await(await fetch(url+'/api/source')).json()).status,'connected');
  const blocked=await fetch(url+'/api/devices');assert.equal(blocked.status,503);assert.equal((await blocked.json()).error.code,'BUSY');assert.equal(reads,before);
  release();assert.equal((await pending).status,200);assert.equal((await fetch(url+'/api/devices')).status,200);assert.equal(reads,before+1);
});
test('cancelled USB discovery never sends a Main promotion',async t=>{
  let discover,started;const observed=[],ready=new Promise(resolve=>started=resolve);
  const usb={request:async(path)=>{observed.push(path);started();return new Promise(resolve=>discover=resolve);},close(){}};
  const url=await listen(t,createPreviewServer({listPorts:async()=>[{port:'mock'}],openUsb:()=>usb}));
  const connection=post(url+'/api/connect',{transport:'usb',port:'mock',password:'test-password',confirmReset:true});
  await ready;await post(url+'/api/disconnect',{});
  discover({status:200,text:JSON.stringify({demo:false,protocol:5,hostPlayer:5,devices:[]})});
  assert.equal((await connection).status,502);assert.deepEqual(observed,['/api/devices']);
});
