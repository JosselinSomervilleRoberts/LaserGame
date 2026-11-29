import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createPreviewServer} from '../scripts/preview.mjs';
import {validateHost} from '../scripts/real-source.mjs';
import {createDemoSource} from '../web/demo.mjs';
async function listen(t,s){await new Promise(r=>s.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>s.close(r)));return 'http://127.0.0.1:'+s.address().port;}
const post=(url,data,headers={})=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json','X-LaserGame-Control':'1',...headers},body:JSON.stringify(data)});
test('website serves all assets independently of firmware',async t=>{const url=await listen(t,createPreviewServer());for(const path of ['/','/style.css','/app.js','/model.mjs','/demo.mjs'])assert.equal((await fetch(url+path)).status,200);});
test('real endpoint fails explicitly when no gun is configured',async t=>{const url=await listen(t,createPreviewServer());assert.equal((await fetch(url+'/api/devices')).status,503);const meta=await(await fetch(url+'/api/source')).json();assert.equal(meta.connected,false);assert.ok(!('password'in meta));});
test('source configuration rejects cross-origin simple forms',async t=>{const url=await listen(t,createPreviewServer());assert.equal((await post(url+'/api/connect',{url:'http://192.168.4.1',password:'test-password'},{'X-LaserGame-Control':'0'})).status,403);});
test('only private HTTP IPv4 hosts are accepted',()=>{for(const url of ['https://192.168.4.1','http://example.com','http://8.8.8.8','http://127.0.0.1','http://192.168.4.1:8080','http://user:pass@192.168.4.1','http://192.168.4.1/api'])assert.throws(()=>validateHost(url));assert.equal(validateHost('http://192.168.4.1'),'http://192.168.4.1');});
test('proxy verifies real data and forwards controls with authentication',async t=>{
  const requests=[];
  const upstream=await listen(t,createServer(async(req,res)=>{requests.push({path:req.url,auth:req.headers.authorization,header:req.headers['x-lasergame-control']});res.setHeader('Content-Type','application/json');res.end(req.url==='/api/devices'?JSON.stringify({demo:false,protocol:4,devices:[]}):JSON.stringify({queued:true}));}));
  const url=await listen(t,createPreviewServer({allowLoopback:true}));
  assert.equal((await post(url+'/api/connect',{url:upstream,password:'test-password'})).status,200);
  assert.equal((await(await fetch(url+'/api/devices')).json()).demo,false);
  const result=await fetch(url+'/api/control',{method:'POST',headers:{'X-LaserGame-Control':'1'},body:'player=1&action=stop'});assert.equal(result.status,200);
  assert.ok(requests.every(r=>r.auth==='Basic '+Buffer.from('admin:test-password').toString('base64')));assert.equal(requests.at(-1).header,'1');
  const info=await(await fetch(url+'/api/source')).json();assert.ok(!JSON.stringify(info).includes('test-password'));
});
test('proxy refuses a demo server as real hardware',async t=>{
  const upstream=await listen(t,createServer((req,res)=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify({demo:true,protocol:4,devices:[]}));}));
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
  const usb={port:'/dev/cu.usb-test',request:async(path,options)=>{requests.push({path,...options});return {status:200,text:JSON.stringify(path==='/api/devices'?{demo:false,protocol:4,devices:[]}:{queued:true})};},close:()=>closed++};
  const url=await listen(t,createPreviewServer({listPorts:async()=>[{port:usb.port}],openUsb:()=>usb}));
  assert.equal((await post(url+'/api/connect',{transport:'usb',port:usb.port,password:'test-password',confirmReset:true})).status,200);
  const info=await(await fetch(url+'/api/source')).json();assert.equal(info.transport,'usb');assert.equal(info.port,usb.port);assert.ok(!JSON.stringify(info).includes('test-password'));
  const response=await fetch(url+'/api/control',{method:'POST',headers:{'X-LaserGame-Control':'1'},body:'player=5&action=stop'});assert.equal(response.status,200);
  assert.equal(requests.at(-1).body,'player=5&action=stop');
  await post(url+'/api/disconnect',{});assert.equal(closed,1);assert.equal((await fetch(url+'/api/devices')).status,503);
});
test('USB simulated data cannot become the real source',async t=>{
  let closed=false;const usb={close:()=>closed=true,request:async()=>({status:200,text:JSON.stringify({demo:true,protocol:4,devices:[]})})};
  const url=await listen(t,createPreviewServer({listPorts:async()=>[{port:'mock'}],openUsb:()=>usb}));
  assert.equal((await post(url+'/api/connect',{transport:'usb',port:'mock',password:'test-password',confirmReset:true})).status,502);assert.equal(closed,true);
});
test('Wi-Fi mode needs no second password and sends no Authorization header',async t=>{
  const upstream=await listen(t,createServer((req,res)=>{assert.equal(req.headers.authorization,undefined);res.end(JSON.stringify({demo:false,protocol:4,devices:[]}));}));
  const url=await listen(t,createPreviewServer({allowLoopback:true}));
  assert.equal((await post(url+'/api/connect',{transport:'wifi',url:upstream})).status,200);
});
