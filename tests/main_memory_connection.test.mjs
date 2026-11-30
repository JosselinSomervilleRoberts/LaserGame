import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createPreviewServer} from '../scripts/preview.mjs';

async function listen(t,server){await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));return 'http://127.0.0.1:'+server.address().port;}
const post=(url,input)=>fetch(url,{method:'POST',headers:{'X-LaserGame-Control':'1','Content-Type':'application/json'},body:JSON.stringify(input)});
const report=()=>({binaryCache:true,cache:{receiving:false,initializing:false,total:0,received:0,error:''},
  mainPlayer:2,mainTerm:7,lastFlashToken:4679937,relay:{state:4,token:4679937,sent:0,bytes:0,error:'Old interrupted record'},
  device:{kind:'gun',id:2,online:true,firmwareCode:403,lastFlashToken:4679937}});
async function fixture(t,change=value=>value){
  let healthy=false,verifiedMain;
  const full=()=>({demo:false,protocol:5,controlVersion:3,firmware:'4.3',hostPlayer:2,mainPlayer:2,mainTerm:7,mainReady:true,
    arena:{teamPolicy:'all-teams'},home:{connected:true,ssid:'test-home'},devices:[{mac:'32:32:32:32:32:02',kind:'gun',id:2,online:true,statusFresh:true,firmwareCode:403}]});
  const outgoing=[],remote=await listen(t,createServer((request,response)=>{
    outgoing.push(request.url);
    if(request.url==='/api/relay'){response.writeHead(200,{'Content-Type':'application/json'});response.end(JSON.stringify(change(report())));}
    else if(healthy){if(request.url==='/api/monitor'){response.writeHead(404);response.end('Not found');}else{response.writeHead(200,{'Content-Type':'application/json'});response.end(JSON.stringify(full()));}}
    else{response.writeHead(503,{'Content-Type':'text/plain'});response.end('Host memory low');}
  }));
  let starts=0;const updater={active:()=>false,status:()=>({state:'idle'}),close(){},async start(){starts++;return {state:'queued'};}};
  const local=await listen(t,createPreviewServer({allowLoopback:true,listPorts:async()=>[],discover:async()=>[{player:2,main:2,origin:remote}],
    makeUpdater:options=>{verifiedMain=options.onVerifiedMain;return updater;},ota:{close(){}}}));
  await post(local+'/api/connect',{mode:'home',origin:remote});
  let source;for(let attempt=0;attempt<40;attempt++){
    source=await (await fetch(local+'/api/source')).json();if(['connected','error'].includes(source.status))break;
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  return {local,source,outgoing,full,verifiedMain,setHealthy:()=>{healthy=true;},get starts(){return starts;}};
}
test('a discovered Main with a blocked feed remains identity-proved and strictly repair-only',async t=>{
  const f=await fixture(t);assert.equal(f.source.status,'connected');assert.equal(f.source.route.hostPlayer,2);
  assert.equal(f.source.diagnosticOnly,true);assert.equal(f.source.monitoringError.code,'HOST_MEMORY_LOW');
  assert.ok(f.outgoing.includes('/api/monitor'));assert.ok(f.outgoing.includes('/api/relay'));
  const rejected=await post(f.local+'/api/ota/fleet',{confirmed:true,keys:['gun:3']});
  assert.equal(rejected.status,502);assert.equal(f.starts,0);
  const accepted=await post(f.local+'/api/ota/fleet',{confirmed:true,repairMain:true,expectedHostPlayer:2,keys:['gun:2']});
  assert.equal(accepted.status,202);assert.equal(f.starts,1);
});
test('exact verified Main recovery clears diagnostic-only state and restores monitoring without USB reopen',async t=>{
  const f=await fixture(t);
  await post(f.local+'/api/ota/fleet',{confirmed:true,repairMain:true,expectedHostPlayer:2,keys:['gun:2']});
  await assert.rejects(f.verifiedMain({...f.full(),hostPlayer:3}),error=>error.code==='SOURCE_CHANGED');
  assert.equal((await(await fetch(f.local+'/api/source')).json()).diagnosticOnly,true);
  f.setHealthy();await f.verifiedMain(f.full());
  const restored=await(await fetch(f.local+'/api/source')).json();
  assert.equal(restored.status,'connected');assert.equal(restored.diagnosticOnly,false);assert.equal(restored.monitoringError,null);
  assert.equal(restored.ssid,'test-home');assert.equal((await fetch(f.local+'/api/devices')).status,200);
});
test('wrong self identity, busy cache, old firmware and active streams cannot establish repair permission',async t=>{
  for(const mutate of [r=>r.device.id=3,r=>r.cache.receiving=true,r=>r.device.firmwareCode=402,r=>r.relay.state=2,r=>r.device.lastFlashToken=1]){
    const f=await fixture(t,r=>{mutate(r);return r;});assert.notEqual(f.source.status,'connected');assert.equal(f.source.diagnosticOnly,false);
    assert.equal(f.starts,0);
  }
});
