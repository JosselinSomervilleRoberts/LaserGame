import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {createPreviewServer} from '../scripts/preview.mjs';
import {UsbSource} from '../scripts/usb-source.mjs';
import {namedCommand,decodeCommand,CONTROL_MIME,ACK_MIME,crc32} from '../web/control-wire.mjs';
import {monitor3} from './monitor_v3_fixture.mjs';
import {monitor4,monitor5} from './monitor_v4_fixture.mjs';
import {decodeMonitor} from '../scripts/monitor-wire.mjs';
const monitor=Buffer.from(monitor3());
const modernMonitor=Buffer.from(monitor5()),modernData=decodeMonitor(modernMonitor),scope={version:4,mainPlayer:modernData.mainPlayer,mainTerm:modernData.mainTerm};
const post=(url,body,type=CONTROL_MIME)=>fetch(url,{method:'POST',headers:{'Content-Type':type,'X-LaserGame-Control':'1'},body});
async function listen(t,server){await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));return 'http://127.0.0.1:'+server.address().port;}
function ackBytes(id,status=202,code=0,revision=2){const bytes=new Uint8Array(20),v=new DataView(bytes.buffer);bytes.set([76,71,65,4]);v.setUint32(4,id,true);v.setUint16(8,status,true);v.setUint16(10,code,true);v.setUint32(12,revision,true);v.setUint32(16,crc32(bytes.slice(0,16)),true);return bytes;}
async function connected(t,handler){const remote=await listen(t,createServer(async(req,res)=>{if(req.url==='/api/monitor'){res.writeHead(200,{'Content-Type':'application/vnd.lasergame.monitor'});res.end(modernMonitor);return;}await handler(req,res);}));const local=await listen(t,createPreviewServer({allowLoopback:true}));assert.equal((await post(local+'/api/connect',JSON.stringify({url:remote}),'application/json')).status,200);return local;}
test('preview forwards exactly one bounded packed request and serves shared codecs',async t=>{
  let writes=0;const wanted=namedCommand('name',{...scope,player:2,name:'PAMELA',expectedRevision:1,requestId:123});
  const local=await connected(t,async(req,res)=>{writes++;assert.equal(req.url,'/api/command');assert.equal(req.headers['content-type'],CONTROL_MIME);const chunks=[];for await(const chunk of req)chunks.push(chunk);const bytes=Buffer.concat(chunks);assert.deepEqual(bytes,Buffer.from(wanted));const c=decodeCommand(bytes);res.writeHead(202,{'Content-Type':ACK_MIME});res.end(ackBytes(c.requestId));});
  const response=await post(local+'/api/command',wanted);assert.equal(response.status,202);assert.deepEqual(await response.json(),{version:4,queued:true,requestId:123,status:202,code:0,revision:2});assert.equal(writes,1);
  for(const path of ['/control-wire.mjs','/arena.mjs'])assert.equal((await fetch(local+path)).status,200);
});
test('invalid payload/MIME never reaches firmware and mismatched ACK is never retried',async t=>{
  let writes=0;const local=await connected(t,async(req,res)=>{writes++;const chunks=[];for await(const chunk of req)chunks.push(chunk);const c=decodeCommand(Buffer.concat(chunks));res.writeHead(202,{'Content-Type':ACK_MIME});res.end(ackBytes(c.requestId+1));});
  const good=namedCommand('player',{...scope,player:1,action:'stop',match:1,requestId:4}),bad=good.slice();bad[16]^=1;
  assert.equal((await post(local+'/api/command',bad)).status,400);assert.equal((await post(local+'/api/command',good,'text/plain')).status,400);assert.equal(writes,0);
  const reply=await post(local+'/api/command',good);assert.equal(reply.status,502);assert.equal((await reply.json()).error.code,'INVALID_RESPONSE');assert.equal(writes,1);
});
test('USB uses compact hex reads and command hex on the same mocked handle without opening serial',async()=>{
  const usb=Object.create(UsbSource.prototype),calls=[];Object.assign(usb,{closed:false,nextId:0,password:'test-password',pending:new Map()});
  usb.process={kill(){},stdin:{write(line){const r=JSON.parse(line);calls.push(r);queueMicrotask(()=>{const pending=usb.pending.get(r.id);clearTimeout(pending.timer);usb.pending.delete(r.id);if(r.path==='/api/monitor')pending.resolve({id:r.id,status:200,text:JSON.stringify({monitor:monitor.toString('hex')})});else{const c=decodeCommand(Buffer.from(r.body,'hex'));pending.resolve({id:r.id,status:202,text:JSON.stringify({request:c.requestId,status:202,code:0,revision:2})});}});}}};
  assert.equal(JSON.parse((await usb.request('/api/devices',{connect:true})).text).devices.length,40);assert.equal(JSON.parse((await usb.request('/api/devices')).text).controlVersion,2);
  const command=namedCommand('name',{player:2,name:'PAMELA',requestId:45,expectedRevision:1});const result=await usb.request('/api/command',{method:'POST',body:command});
  assert.equal(JSON.parse(result.text).requestId,45);assert.deepEqual(calls.map(r=>r.path),['/api/monitor','/api/monitor','/api/command']);assert.equal(calls[2].body,Buffer.from(command).toString('hex'));assert.equal(calls[0].connect,true);
});
test('USB malformed compact response fails without legacy JSON downgrade',async()=>{
  const usb=Object.create(UsbSource.prototype),calls=[];Object.assign(usb,{closed:false,nextId:0,password:'test-password',pending:new Map()});usb.process={kill(){},stdin:{write(line){const r=JSON.parse(line);calls.push(r.path);queueMicrotask(()=>{const pending=usb.pending.get(r.id);clearTimeout(pending.timer);usb.pending.delete(r.id);pending.resolve({id:r.id,status:200,text:'{"monitor":"nothex"}'});});}}};
  await assert.rejects(usb.request('/api/devices'),{code:'INVALID_RESPONSE'});assert.deepEqual(calls,['/api/monitor']);
});
