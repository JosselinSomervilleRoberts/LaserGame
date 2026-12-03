import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {FleetUpdater} from '../scripts/fleet-updater.mjs';
import {ConnectionError} from '../scripts/real-source.mjs';

const board=(kind,id,firmwareCode)=>({kind,id,firmwareCode,online:true,statusFresh:true,playing:false,protocol:5,updateReady:true,sharedUpdateReady:true,controlReady:true});
const digest=bytes=>createHash('md5').update(bytes).digest('hex');

function harness({repair=false,retention='exact',guard=true,relayTransform=r=>r,beforeRelayTransform=r=>r,snapshotTransform=d=>d,hookError=false,missingRelay=false,fullBusy=false,lostDispatchReply=false}={}){
  const buffers={gun:Buffer.alloc(4096,233),target:Buffer.alloc(4096,77)};buffers.target[0]=233;
  const expected=Object.fromEntries(Object.entries(buffers).map(([kind,bytes])=>[kind,{size:bytes.length,md5:digest(bytes)}]));
  const devices=[board('gun',5,repair?403:402),board('gun',2,402),board('target',9,402),board('target',10,402)];
  const events=[],posts=[],waits=[];let term=11,token=100,lastFlashToken=repair?88:0;
  let relay={token:repair?88:0,state:repair?4:0,sent:0,bytes:0,error:null},receiver=repair?{kind:'gun',id:5,online:true,firmwareCode:403,lastFlashToken:88}:null;
  let upload=null,offset=0,mainUpdated=false,cachedImages={gun:null,target:null};
  const request=async(config,path,options)=>{
    assert.equal(config.origin,undefined,'The captured adapter must own the route');
    if(!options){
      events.push({path,kind:'get'});
      if(path==='/api/relay'){
        if(missingRelay&&!mainUpdated)return {status:404,text:'{}'};
        const report={mainPlayer:5,mainTerm:term,lastFlashToken,relay,device:receiver,binaryCache:mainUpdated||repair,
          ...(mainUpdated?{dispatchImageGuard:guard,cachedImages}:{}),
          cache:{receiving:upload!==null,initializing:false,total:upload?.size??4096,received:offset,error:''}};
        return {status:200,text:JSON.stringify((mainUpdated?relayTransform:beforeRelayTransform)(structuredClone(report)))};
      }
      assert.equal(path,'/api/devices');
      assert.equal(upload,null,'No full snapshot while caching');
      assert.ok(![1,2,3].includes(relay.state),'No full snapshot while programming');
      assert.ok(!repair||mainUpdated,'Main repair must not depend on the broken full feed');
      if(mainUpdated&&fullBusy)return {status:503,text:'{}'};
      const data={hostPlayer:5,mainPlayer:5,mainTerm:term,lastFlashToken,devices,relay};
      return {status:200,text:JSON.stringify(mainUpdated?snapshotTransform(structuredClone(data)):data)};
    }
    assert.equal(config.password,'private-test-password','Captured authentication must not drift');
    const fields=path==='/api/blob'?null:Object.fromEntries(new URLSearchParams(options.body));
    posts.push({path,fields});events.push({path,kind:'post',fields});
    if(path==='/api/image'){
      if(fields.kind){
        upload={kind:fields.kind,size:Number(fields.size),md5:fields.md5};offset=0;
        assert.deepEqual({size:upload.size,md5:upload.md5},expected[upload.kind]);
      }else if(fields.action==='finish'){
        assert.equal(offset,upload.size);cachedImages[upload.kind]={size:upload.size,md5:upload.md5};upload=null;
      }else assert.equal(fields.action,'abort');
      return {status:200,text:'{}'};
    }
    if(path==='/api/chunk'||path==='/api/blob'){
      const bytes=path==='/api/blob'?options.body:Buffer.from(fields.data,'hex');
      const at=path==='/api/blob'?Number(options.headers['X-LaserGame-Offset']):Number(fields.offset);
      assert.equal(at,offset);assert.deepEqual(bytes,Buffer.from(upload.kind==='gun'?Array(bytes.length).fill(233):[...Array(bytes.length)].map((_,i)=>at+i===0?233:77)));
      offset+=bytes.length;return {status:200,text:JSON.stringify({received:offset})};
    }
    assert.equal(path,'/api/dispatch');assert.equal(upload,null);
    const kind=fields.kind,id=Number(fields.id);
    if(mainUpdated&&guard){assert.equal(fields.md5,expected[kind].md5);assert.equal(Number(fields.size),expected[kind].size);}
    else {assert.equal(fields.md5,undefined);assert.equal(fields.size,undefined);}
    assert.equal(fields.recovery,undefined,'Main repair must not use receiver recovery');
    ++token;relay={token,state:5,sent:4096,bytes:4096,error:null};
    receiver={kind,id,online:true,firmwareCode:403,lastFlashToken:token};
    devices.find(d=>d.kind===kind&&d.id===id).firmwareCode=403;
    if(kind==='gun'&&id===5){
      mainUpdated=true;lastFlashToken=token;if(!repair)++term;
      if(retention==='missing')cachedImages.gun=null;
      else if(retention==='wrong-size')cachedImages.gun.size++;
      else if(retention==='wrong-digest')cachedImages.gun.md5='0'.repeat(32);
    }
    if(lostDispatchReply)throw new ConnectionError('TIMEOUT','The dispatch reply was lost');
    return {status:202,text:JSON.stringify({token,kind,id})};
  };
  const updater=new FleetUpdater({request,image:kind=>({path:kind,firmwareCode:403}),read:kind=>buffers[kind],
    wait:async ms=>{waits.push(ms);},binary:()=>true,onVerifiedMain:async data=>{
      assert.equal(data.hostPlayer,5);assert.equal(data.mainPlayer,5);assert.equal(data.mainTerm,repair?11:12);
      assert.equal(data.lastFlashToken,101);events.push({kind:'verified-main'});
      if(hookError)throw new Error('Dashboard source proof rejected');
    }});
  return {updater,events,posts,waits,buffers,devices,expected};
}
async function finish(updater){for(let i=0;i<500&&updater.active();++i)await new Promise(resolve=>setImmediate(resolve));assert.equal(updater.active(),false);}
const start=async(h,keys=['target:9','gun:2','gun:5'])=>{await h.updater.start({confirmed:true,keys,password:'private-test-password'});await finish(h.updater);};
const dispatches=h=>h.posts.filter(p=>p.path==='/api/dispatch').map(p=>p.fields.kind+':'+p.fields.id);
const caches=h=>h.posts.filter(p=>p.path==='/api/image'&&p.fields.kind).map(p=>p.fields.kind);

test('one selection bootstraps Main, verifies its full feed, then updates only the original receivers',async()=>{
  const h=harness();await start(h);
  assert.equal(h.updater.status().state,'complete');assert.equal(h.updater.status().term,12);
  assert.deepEqual(dispatches(h),['gun:5','target:9','gun:2']);assert.deepEqual(caches(h),['gun','target']);
  const hook=h.events.findIndex(e=>e.kind==='verified-main');
  assert.ok(hook>0);assert.equal(h.events[hook-1].path,'/api/devices');
  assert.ok(h.events.findIndex(e=>e.fields?.kind==='target'&&e.path==='/api/image')>hook);
  assert.equal(h.events.filter(e=>e.kind==='verified-main').length,1);
  assert.equal(h.updater.status().devices[0].state,'complete');
  assert.equal(h.updater.status().phase,'receivers');assert.deepEqual(h.waits.filter(ms=>ms===45000),[45000]);
  assert.ok(!h.events.some(e=>/usb|reset|open/i.test(e.path??'')),'Self-update must never reopen or reset USB');
});
test('OTA lifecycle bootstrap requires its exact Main capability before continuing receivers',async()=>{
  for(const verified of [false,true]){
    const h=harness({relayTransform:r=>({...r,...(verified?{otaLifecycleV1:true}:{})})});
    h.updater.image=kind=>({path:kind,firmwareCode:403,otaLifecycleV1:kind==='gun'});
    await start(h);assert.equal(h.updater.status().otaLifecycleRequired,true);
    assert.equal(h.updater.status().state,verified?'complete':'failed');
    assert.deepEqual(dispatches(h),verified?['gun:5','target:9','gun:2']:['gun:5']);
  }
});
test('bootstrap tolerates only local Main radio-proof loss while retaining fresh HTTP recovery and remote proof gates',async()=>{
  const h=harness();h.devices[0].controlReady=false;await start(h);
  assert.equal(h.updater.status().state,'complete');assert.deepEqual(dispatches(h),['gun:5','target:9','gun:2']);
  assert.equal(h.devices[0].controlReady,false,'Self update must not invent a radio acknowledgement');
  assert.ok(!h.posts.some(p=>p.path==='/api/reconcile'));assert.equal(h.events.filter(e=>e.kind==='verified-main').length,1);
  const stale=harness({snapshotTransform:d=>{d.devices[0].online=false;return d;}});stale.devices[0].controlReady=false;await start(stale);
  assert.equal(stale.updater.status().state,'failed');assert.deepEqual(dispatches(stale),['gun:5']);
});
test('an older Main without small status bootstraps that endpoint in the same selected batch',async()=>{
  const h=harness({missingRelay:true});await start(h);
  assert.equal(h.updater.status().state,'complete');assert.deepEqual(dispatches(h),['gun:5','target:9','gun:2']);
});
test('retained gun cache requires an exact size and digest plus dispatch image binding',async()=>{
  for(const options of [{retention:'missing'},{retention:'wrong-size'},{retention:'wrong-digest'},{guard:false}]){
    const h=harness(options);await start(h);assert.equal(h.updater.status().state,'complete');
    assert.equal(caches(h).filter(kind=>kind==='gun').length,2,'Unknown or changed retained image must be recached');
  }
});
test('unverified Main authority, generation, token or firmware never reaches receiver dispatch',async()=>{
  for(const change of [r=>r.mainPlayer=2,r=>r.mainTerm=13,r=>r.relay.token=102,r=>r.lastFlashToken=0,r=>r.device.firmwareCode=404,r=>r.device.lastFlashToken=0,r=>r.relay.state=4]){
    const h=harness({relayTransform:r=>{change(r);return r;}});await start(h);
    assert.equal(h.updater.status().state,'failed');assert.deepEqual(dispatches(h),['gun:5']);
    assert.deepEqual(caches(h),['gun']);assert.equal(h.events.filter(e=>e.kind==='verified-main').length,0);
  }
});
test('fresh full Main proof is mandatory before source callback and receiver caching',async()=>{
  for(const change of [d=>d.hostPlayer=2,d=>d.mainPlayer=2,d=>d.mainTerm=13,d=>d.lastFlashToken=0,d=>d.relay.token=102,d=>d.devices[0].firmwareCode=402,d=>d.devices[0].online=false,d=>d.devices[0].statusFresh=false]){
    const h=harness({snapshotTransform:d=>{change(d);return d;}});await start(h);
    assert.equal(h.updater.status().state,'failed');assert.match(h.updater.status().error,/fresh matching full snapshot/);
    assert.deepEqual(dispatches(h),['gun:5']);assert.deepEqual(caches(h),['gun']);
    assert.equal(h.events.filter(e=>e.kind==='verified-main').length,0);
  }
});
test('missing or ineligible original receivers fail visibly without skipping or adding devices',async()=>{
  for(const change of [d=>d.devices=d.devices.filter(v=>v.kind!=='target'||v.id!==9),d=>d.devices.find(v=>v.kind==='target'&&v.id===9).online=false,d=>d.devices.find(v=>v.kind==='gun'&&v.id===2).controlReady=false]){
    const h=harness({snapshotTransform:d=>{change(d);return d;}});await start(h);
    assert.equal(h.updater.status().state,'failed');assert.deepEqual(dispatches(h),['gun:5']);
    assert.equal(h.updater.status().devices[0].state,'complete');assert.equal(h.updater.status().devices.length,3);
  }
});
test('Main-only bootstrap also restores its verified full dashboard source exactly once',async()=>{
  const h=harness();await start(h,['gun:5']);assert.equal(h.updater.status().state,'complete');
  assert.deepEqual(dispatches(h),['gun:5']);assert.equal(h.events.filter(e=>e.kind==='verified-main').length,1);
  assert.equal(h.updater.status().phase,'main');
});
test('source restoration failure halts the original batch after Main',async()=>{
  const h=harness({hookError:true});await start(h);assert.equal(h.updater.status().state,'failed');
  assert.match(h.updater.status().error,/Dashboard source proof rejected/);assert.deepEqual(dispatches(h),['gun:5']);
});
test('captured image bytes, selection and password cannot drift during bootstrap',async()=>{
  const h=harness(),input={confirmed:true,keys:['gun:5','target:9','gun:2'],password:'private-test-password'};
  await h.updater.start(input);input.password='changed';input.keys.splice(0,input.keys.length,'target:10');h.buffers.gun.fill(1);h.buffers.target.fill(1);
  await finish(h.updater);assert.equal(h.updater.status().state,'complete');assert.deepEqual(dispatches(h),['gun:5','target:9','gun:2']);
});
test('explicit low-memory repair identifies Main through small status and requires full proof after reboot',async()=>{
  const h=harness({repair:true});await h.updater.start({repairMain:true,expectedHostPlayer:5,confirmed:true,keys:['gun:5'],password:'private-test-password'});await finish(h.updater);
  assert.equal(h.updater.status().state,'complete');assert.deepEqual(dispatches(h),['gun:5']);
  assert.equal(h.events[0].path,'/api/relay');assert.equal(h.events.filter(e=>e.path==='/api/devices').length,1);
  assert.equal(h.events.filter(e=>e.kind==='verified-main').length,1);
});
test('Main repair cannot broaden selection, guess Main identity or recover another receiver',async()=>{
  for(const patch of [{expectedHostPlayer:2,keys:['gun:2']},{expectedHostPlayer:undefined},{keys:['gun:5','target:9']},{keys:['target:5']},{recoverGun:5}]){
    const h=harness({repair:true});await assert.rejects(h.updater.start({repairMain:true,expectedHostPlayer:5,confirmed:true,keys:['gun:5'],password:'private-test-password',...patch}));
    assert.equal(h.posts.length,0);
  }
});
test('small Main repair proof must be idle, online, modern and bound to its self token',async()=>{
  for(const change of [r=>r.mainPlayer=2,r=>r.device.kind='target',r=>r.device.online=false,r=>r.device.firmwareCode=402,r=>r.lastFlashToken=0,r=>r.device.lastFlashToken=89,r=>r.binaryCache=false,r=>r.cache.receiving=true,r=>r.cache.initializing=true,r=>r.cache.error='Storage failed',r=>r.relay.state=2]){
    const h=harness({repair:true,beforeRelayTransform:r=>{change(r);return r;}});
    await assert.rejects(h.updater.start({repairMain:true,expectedHostPlayer:5,confirmed:true,keys:['gun:5'],password:'private-test-password'}));
    assert.equal(h.posts.length,0);
  }
});
test('busy full feed after verified Main reboot halts receivers without claiming dashboard restoration',async()=>{
  const h=harness({fullBusy:true});await start(h);
  assert.equal(h.updater.status().state,'failed');assert.match(h.updater.status().error,/temporarily busy/);
  assert.deepEqual(dispatches(h),['gun:5']);assert.equal(h.events.filter(e=>e.kind==='verified-main').length,0);
  assert.equal(h.events.filter(e=>e.path==='/api/devices').length,7,'Initial, pre-dispatch and five bounded full-proof reads');
});
test('an ambiguous Main dispatch is never automatically repeated or followed by receiver updates',async()=>{
  const h=harness({lostDispatchReply:true});await start(h);
  assert.equal(h.updater.status().state,'failed');assert.deepEqual(dispatches(h),['gun:5']);
  assert.equal(h.events.filter(e=>e.kind==='verified-main').length,0);
});
test('Main full-fleet memory headroom is checked even when a small current feed succeeds',async()=>{
  for(const memory of [{heap:11509,maxBlock:8000,monitorBytes:800},{heap:20000,maxBlock:5253,monitorBytes:800}]){
    const h=harness({relayTransform:r=>({...r,memory})});await start(h);
    assert.equal(h.updater.status().state,'failed');assert.match(h.updater.status().error,/memory headroom/);
    assert.deepEqual(dispatches(h),['gun:5']);assert.equal(h.events.filter(e=>e.kind==='verified-main').length,0);
  }
  const h=harness({relayTransform:r=>({...r,memory:{heap:22000,maxBlock:16000,monitorBytes:800}})});await start(h);
  assert.equal(h.updater.status().state,'complete');
});
