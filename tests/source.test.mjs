import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer as httpServer} from 'node:http';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {requestHost,validateSnapshot,snapshotPages,mergeSnapshotPage} from '../scripts/real-source.mjs';
import {UsbSource} from '../scripts/usb-source.mjs';
import {HomeFleetUpdater} from '../scripts/home-fleet-updater.mjs';
import {MONITOR_MIME} from '../scripts/monitor-wire.mjs';
const createServer=handler=>httpServer((request,response)=>{if(request.url==='/api/monitor'){response.writeHead(404);response.end('Not found');return;}return handler(request,response);});
const device=(kind,id)=>({kind,id,mac:'32:32:32:32:'+(kind==='gun'?'32':'50')+':'+id.toString(16).padStart(2,'0')});
const page=(index,devices,pages=2)=>({demo:false,protocol:5,controlVersion:4,firmware:'4.8',hostPlayer:5,mainPlayer:5,mainTerm:11,page:index,pages,devices});
test('private dispatch uses one minimal non-pooled request and never repeats a lost reply',async t=>{
  const calls=[],server=httpServer((request,response)=>{
    const chunks=[];request.on('data',chunk=>chunks.push(chunk));request.on('end',()=>{
      calls.push({path:request.url,headers:request.headers,body:Buffer.concat(chunks).toString()});
      if(calls.length===2){request.socket.destroy();return;}
      response.writeHead(202,{'Content-Type':'application/json'});response.end('{"token":123}');
    });
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{server.closeAllConnections();return new Promise(resolve=>server.close(resolve));});
  const config={origin:'http://127.0.0.1:'+server.address().port,password:'private-test'};
  assert.equal((await requestHost(config,'/api/home',{method:'POST',body:'token=123'})).status,202);
  await assert.rejects(requestHost(config,'/api/home',{method:'POST',body:'id=4'}),{code:'NETWORK_UNREACHABLE'});
  assert.deepEqual(calls.map(c=>c.path),['/api/home','/api/home']);
  for(const call of calls){
    assert.equal(call.headers.connection,'close');assert.equal(call.headers['x-lasergame-control'],'1');
    assert.equal(call.headers.authorization,'Basic '+Buffer.from('admin:private-test').toString('base64'));
    assert.equal(Number(call.headers['content-length']),Buffer.byteLength(call.body));
    for(const header of ['user-agent','accept-encoding','transfer-encoding'])assert.equal(call.headers[header],undefined);
  }
});
async function source(t,reply){const server=createServer((request,response)=>{response.setHeader('Content-Type','application/json');response.end(JSON.stringify(reply(request.url)));});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>{server.closeAllConnections();return new Promise(resolve=>server.close(resolve));});return {origin:'http://127.0.0.1:'+server.address().port};}
test('home coordinator closes negotiated compact reads and every fallback JSON page without changing normal UI pooling',async t=>{
  const seen=[];let compact=false;
  const bytes=Buffer.from(readFileSync(new URL('fixtures/monitor-v5-48-score-fresh-ended.hex',import.meta.url),'utf8').trim(),'hex');
  const server=httpServer((request,response)=>{
    seen.push({path:request.url,connection:request.headers.connection});
    if(request.url==='/api/monitor'){
      if(compact){response.writeHead(200,{'Content-Type':MONITOR_MIME});response.end(bytes);}
      else{response.writeHead(404);response.end('Not found');}return;
    }
    response.writeHead(200,{'Content-Type':'application/json'});
    response.end(JSON.stringify(request.url==='/api/devices'?page(0,[device('gun',5)]):page(1,[device('target',17)])));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{server.closeAllConnections();return new Promise(resolve=>server.close(resolve));});
  const config={origin:'http://127.0.0.1:'+server.address().port};
  const updater=new HomeFleetUpdater({request:(_ignored,path,options)=>requestHost(config,path,options)});
  assert.equal((await updater.snapshot()).devices.length,2);assert.equal((await updater.snapshot()).devices.length,2);
  assert.deepEqual(seen.map(r=>r.path),['/api/monitor','/api/devices','/api/devices/1','/api/devices','/api/devices/1']);
  assert.ok(seen.every(r=>r.connection==='close'));
  seen.length=0;compact=true;config.compactMonitor=true;await updater.snapshot();await updater.snapshot();
  assert.deepEqual(seen.map(r=>r.path),['/api/monitor','/api/monitor']);assert.ok(seen.every(r=>r.connection==='close'));
  seen.length=0;await requestHost({origin:config.origin},'/api/devices');assert.equal(seen[0].connection,'keep-alive');
});
test('snapshot pages assemble once and retain bounded device identities',async t=>{
  const seen=[];const config=await source(t,path=>{seen.push(path);return path==='/api/devices'?page(0,[device('gun',5)]):page(1,[device('target',17),device('target',18)]);});
  const result=await requestHost(config,'/api/devices');assert.deepEqual(JSON.parse(result.text).devices.map(d=>d.id),[5,17,18]);assert.deepEqual(seen,['/api/devices','/api/devices/1']);
});
test('wrong/repeated pages and changed Main fail closed',()=>{
  const first=page(0,[device('gun',5)]);
  for(const second of [page(0,[device('target',17)]),{...page(1,[]),mainTerm:12},{...page(1,[]),mainPlayer:1},{...page(1,[]),hostPlayer:1},{...page(1,[]),pages:3},page(1,[device('gun',5)])])assert.throws(()=>mergeSnapshotPage({...first,devices:[...first.devices]},second,1),{code:'SOURCE_CHANGED'});
});
test('malformed identities and page sizes are rejected',()=>{
  for(const d of [device('gun',16),device('target',255),{...device('gun',5),mac:'32:32:32:32:50:05'},device('other',1),{...device('gun',5),id:5.5}])assert.throws(()=>validateSnapshot(200,JSON.stringify(page(0,[d]))));
  for(const bad of [{...page(0,[]),pages:7},{...page(0,[]),page:1},{...page(0,[]),mainTerm:0}])assert.throws(()=>snapshotPages(bad));
  assert.throws(()=>mergeSnapshotPage(page(0,[]),page(1,Array.from({length:9},(_,i)=>device('target',i+1))),1),{code:'RESPONSE_TOO_LARGE'});
});
test('a valid identity cannot mask an oversized combined snapshot',async t=>{
  const devices=[...Array.from({length:9},(_,i)=>device('gun',i+1)),...Array.from({length:18},(_,i)=>device('target',i+1))].map(d=>({...d,extra:'x'.repeat(3000)}));
  const config=await source(t,path=>{const index=path==='/api/devices'?0:Number(path.split('/').at(-1));return page(index,devices.slice(index*8,index*8+8),4);});
  await assert.rejects(requestHost(config,'/api/devices'),{code:'RESPONSE_TOO_LARGE'});
});
test('dashboard launcher has valid shell syntax and opens Real without credentials',()=>{
  const path=fileURLToPath(new URL('../scripts/launch-console.sh',import.meta.url));execFileSync('sh',['-n',path]);
  const source=readFileSync(path,'utf8');assert.ok(source.includes('?source=real'));assert.ok(source.includes('console_ready'));assert.ok(source.includes('nohup node'));assert.ok(!source.includes('secrets.h'));
});
test('bounded six-page JSON inventory accepts forty-eight devices but rejects forty-nine',async t=>{
  const devices=[...Array.from({length:15},(_,i)=>device('gun',i+1)),...Array.from({length:33},(_,i)=>device('target',i+1))],calls=[];
  const config=await source(t,path=>{calls.push(path);const index=path==='/api/devices'?0:Number(path.split('/').at(-1));return page(index,devices.slice(index*8,index*8+8),6);});
  assert.deepEqual(JSON.parse((await requestHost(config,'/api/devices')).text).devices,devices);
  assert.deepEqual(calls,['/api/devices','/api/devices/1','/api/devices/2','/api/devices/3','/api/devices/4','/api/devices/5']);
  assert.throws(()=>validateSnapshot(200,JSON.stringify(page(0,[...devices,device('target',34)],6))),{code:'RESPONSE_TOO_LARGE'});
  assert.throws(()=>mergeSnapshotPage(page(0,devices,6),page(5,[device('target',34)],6),5),{code:'RESPONSE_TOO_LARGE'});
});
test('USB assembles all six pages on the same mocked handle without opening serial',async()=>{
  const devices=[...Array.from({length:15},(_,i)=>device('gun',i+1)),...Array.from({length:33},(_,i)=>device('target',i+1))],calls=[];
  const usb=Object.create(UsbSource.prototype);Object.assign(usb,{closed:false,nextId:0,password:'test-password',pending:new Map()});
  usb.process={kill(){},stdin:{write(line){const request=JSON.parse(line);calls.push(request.path);const index=request.path==='/api/devices'?0:Number(request.path.split('/').at(-1));queueMicrotask(()=>{const job=usb.pending.get(request.id);clearTimeout(job.timer);usb.pending.delete(request.id);job.resolve({id:request.id,status:request.path==='/api/monitor'?404:200,text:request.path==='/api/monitor'?'{}':JSON.stringify(page(index,devices.slice(index*8,index*8+8),6))});});}}};
  assert.deepEqual(JSON.parse((await usb.request('/api/devices')).text).devices,devices);assert.deepEqual(calls,['/api/monitor','/api/devices','/api/devices/1','/api/devices/2','/api/devices/3','/api/devices/4','/api/devices/5']);
});
test('legacy JSON remains forty-device/five-page data and cannot publish a forty-eight-device identity',async t=>{
  const devices=[...Array.from({length:9},(_,i)=>device('gun',i+1)),...Array.from({length:31},(_,i)=>device('target',i+1))];
  const legacy={...page(0,devices,5),controlVersion:3,firmware:'4.7'};
  assert.equal(snapshotPages({...legacy,devices:devices.slice(0,8)}),5);
  assert.throws(()=>snapshotPages({...legacy,devices:devices.slice(0,8),pages:6}),{code:'INVALID_RESPONSE'});
  assert.throws(()=>mergeSnapshotPage(legacy,{...page(4,[device('target',32)],5),controlVersion:3},4),{code:'RESPONSE_TOO_LARGE'});
  const seen=[],config=await source(t,path=>{seen.push(path);return {...page(0,devices.slice(0,8),6),controlVersion:3,firmware:'4.7'};});
  await assert.rejects(requestHost(config,'/api/devices'),{code:'INVALID_RESPONSE'});
  assert.deepEqual(seen,['/api/devices']);assert.equal(config.player,undefined);assert.equal(config.mainPlayer,undefined);
});
