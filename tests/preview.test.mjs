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
test('demo match and update actions are local and require a stopped game',()=>{
  const demo=createDemoSource();assert.throws(()=>demo.maintenance('target',19));demo.control('stop');const result=demo.control('start');assert.ok(result.players.length>=2);assert.ok(demo.snapshot().devices.filter(d=>result.players.includes(d.id)&&d.kind==='gun').every(d=>d.score===0));demo.control('stop');assert.equal(demo.maintenance('target',19).state,'accepted');
});
