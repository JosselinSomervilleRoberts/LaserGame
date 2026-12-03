import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canUpdate,planUpdates,updateStatus,activeUpdateDevices,updateMonitoringPaused,updateAvailability} from '../web/updates.mjs';
import {FleetUpdater} from '../scripts/fleet-updater.mjs';
import {ConnectionError} from '../scripts/real-source.mjs';
import {broadcastAddresses} from '../scripts/discover.mjs';
const base={kind:'gun',id:5,online:true,playing:false,protocol:5,updateReady:true,sharedUpdateReady:true,age:0,firmwareCode:400};
test('dispatch RAM rejections retain exact measurements without treating them as success',async()=>{
  const memory={heap:11000,required:12422,largeSnapshot:false};let calls=0;
  const updater=new FleetUpdater({request:async()=>{++calls;return {status:503,text:JSON.stringify({error:{message:'Relay memory busy; wait for status response'},memory})};}});
  await assert.rejects(updater.post('/api/dispatch',{kind:'target',id:17},'test'),error=>{
    assert.equal(error.status,503);assert.deepEqual(error.memory,memory);return true;
  });assert.equal(calls,1);
});
test('missing update observations never claim current equipment is disabled or requires USB',()=>{
  assert.equal(updateAvailability({...base,kind:'target',id:17,firmwareCode:412,updateReady:false}),'Awaiting update capability');
  for(const firmwareCode of [0,null,undefined])assert.equal(updateAvailability({...base,firmwareCode,updateReady:false}),'Awaiting firmware report');
  assert.equal(updateAvailability({...base,statusFresh:false,updateReady:false}),'Awaiting status report');
  assert.equal(updateAvailability({...base,sharedUpdateReady:false}),'Awaiting relay capability');
  assert.equal(updateAvailability({...base,firmwareCode:399,updateReady:false}),'USB installation required');
  assert.equal(updateAvailability(base),'Ready');
  assert.equal(canUpdate({...base,updateReady:false}),false);
});
test('power/cleanup and completed-receiver transitions retain a fresh paused topology',()=>{
  for(const state of ['stopping-test','power-on','power-off','uploading','verifying']){
    const job={state,hostPlayer:9,devices:[{kind:'target',id:17,state:'complete'}]};
    assert.equal(updateMonitoringPaused(job,1000,'UPDATE_PREPARING',1001),true);
    assert.equal(updateMonitoringPaused(job,1000,'UPDATE_PREPARING',11000),false);
  }
});
test('only active device gets a spinner; success and errors are explicit',()=>{
  assert.equal(updateStatus({state:'queued'},{}).icon,'queued');
  assert.equal(updateStatus({state:'uploading'},{upload:{state:'uploading',progress:43}}).label,'Uploading · 43%');
  assert.equal(updateStatus({state:'restarting'},{}).icon,'spinner');
  assert.deepEqual(updateStatus({state:'verifying'},{upload:{state:'uploading',progress:100}}),{label:'Verifying',icon:'spinner',error:''});
  assert.equal(updateStatus({state:'complete'},{}).icon,'success');
  assert.equal(updateStatus({state:'failed',error:'Lost'},{}).error,'Lost');
});
test('explicit stop cancels only the bound batch before dispatch, clear retains outcome and permits a new job',async()=>{
  const {updater}=harness();updater.job={state:'waiting',hostPlayer:5,term:11,jobId:17,index:0,devices:[{kind:'target',id:9,state:'preparing'}]};
  await assert.rejects(updater.stop({expectedHostPlayer:5,expectedMainTerm:11,expectedJobId:18}),{code:'SOURCE_CHANGED'});assert.equal(updater.stopRequested,false);
  await updater.stop({expectedHostPlayer:5,expectedMainTerm:11,expectedJobId:17});assert.equal(updater.stopRequested,true);await updater.run('test',[]);assert.equal(updater.status().state,'cancelled');assert.equal(updater.active(),false);
  const cleared=updater.clearFailures();assert.equal(cleared.state,'idle');assert.equal(cleared.lastOutcome.devices[0].state,'cancelled');
});
test('dispatch waits for explicit command or memory contention, but never retries a lost dispatch reply',async()=>{
  for(const rejection of ['command','memory','unrelated','ambiguous']){
    let posts=0,token=0;const updater=new FleetUpdater({wait:async()=>{},request:async(config,path,options)=>{
      if(path==='/api/dispatch'){posts++;if(posts===1){if(rejection==='ambiguous')throw new ConnectionError('TIMEOUT','Lost reply');return {status:rejection==='command'?409:503,text:JSON.stringify({error:{message:rejection==='command'?'Command pending':rejection==='memory'?'Relay memory busy; wait for status response':'Other failure'}})};}token=42;return {status:202,text:'{"kind":"target","id":9,"token":42}'};}
      assert.equal(path,'/api/relay');return {status:200,text:JSON.stringify({mainPlayer:5,mainTerm:11,lastFlashToken:0,relay:{token,state:token?5:0,sent:token?4096:0,bytes:token?4096:0,error:null},device:token?{kind:'target',id:9,online:true,firmwareCode:400,lastFlashToken:42}:null})};
    }});updater.job={hostPlayer:5,term:11,sourceFirmware:400,devices:[{kind:'target',id:9}],index:0};
    const update=updater.updateDevice(0,'test',[{kind:'target',firmwareCode:400,bytes:Buffer.alloc(4096),md5:'0'.repeat(32)}]);
    if(rejection==='ambiguous'){await assert.rejects(update,{code:'TIMEOUT'});assert.equal(posts,1);}else if(rejection==='unrelated'){await assert.rejects(update);assert.equal(posts,1);}else{await update;assert.equal(posts,2);assert.equal(updater.job.devices[0].state,'complete');}
  }
});
test('memory retries use compact scope only after Main advertises it; partial or changed scope cannot dispatch again',async()=>{
  for(const variant of ['valid','wrong-main','unadvertised','changed-after-busy','missing-after-busy','active-after-busy']){
    const paths=[];let posts=0,token=0;const updater=new FleetUpdater({wait:async()=>{},request:async(config,path)=>{
      paths.push(path);
      if(path==='/api/dispatch'){if(++posts===1)return {status:503,text:'{"error":{"message":"Relay memory busy; wait for status response"}}'};token=42;return {status:202,text:'{"kind":"target","id":9,"token":42}'};}
      assert.equal(path,'/api/relay?scope=1');
      return {status:200,text:JSON.stringify({dispatchMemory49:variant!=='unadvertised'&&!(posts&&variant==='missing-after-busy'),mainPlayer:variant==='wrong-main'?4:5,mainTerm:posts&&variant==='changed-after-busy'?12:11,lastFlashToken:0,
        relay:{token,state:posts&&variant==='active-after-busy'?1:token?5:0,sent:token?4096:0,bytes:token?4096:0,error:null},device:token?{kind:'target',id:9,online:true,firmwareCode:400,lastFlashToken:42}:null})};
    }});
    updater.dispatchMemory49=true;updater.job={hostPlayer:5,term:11,sourceFirmware:400,devices:[{kind:'target',id:9}],index:0};
    const task=updater.updateDevice(0,'test',[{kind:'target',firmwareCode:400,bytes:Buffer.alloc(4096),md5:'0'.repeat(32)}]);
    if(variant==='valid'){await task;assert.equal(posts,2);assert.equal(updater.job.devices[0].state,'complete');}
    else{await assert.rejects(task);assert.equal(posts,variant.endsWith('after-busy')?1:0);}
  }
});
test('sustained memory contention exhausts one bounded wait without touching a receiver',async()=>{
  let clock=0,posts=0,reads=0;
  const updater=new FleetUpdater({now:()=>clock,wait:async ms=>{clock+=ms;},request:async(config,path)=>{
    if(path==='/api/dispatch'){++posts;return {status:503,text:'{"error":{"message":"Relay memory busy; wait for status response"}}'};}
    assert.equal(path,reads?'/api/relay?scope=1':'/api/relay');++reads;
    return {status:200,text:JSON.stringify({dispatchMemory49:true,mainPlayer:5,mainTerm:11,lastFlashToken:0,relay:{token:0,state:0,sent:0,bytes:0,error:null},device:null})};
  }});
  updater.dispatchMemory49=true;updater.job={hostPlayer:5,term:11,sourceFirmware:400,devices:[{kind:'target',id:9}],index:0};
  updater.cacheImages=async()=>{};
  await updater.run('test',[{kind:'target',firmwareCode:400,bytes:Buffer.alloc(4096),md5:'0'.repeat(32)}]);
  assert.equal(updater.job.state,'failed');assert.equal(updater.job.errorCode,'UPDATE_MEMORY_BUSY');
  assert.equal(clock,29500);assert.equal(posts,60);assert.equal(reads,61);assert.equal(updater.job.devices[0].token,undefined);
});
test('only fresh active fleet devices have an updating overlay',()=>{
  const active={kind:'target',id:17,state:'uploading'};
  for(const state of ['preparing','uploading','verifying','restarting'])assert.deepEqual(activeUpdateDevices({state,devices:[{...active,state}]},1000,1001),[{...active,state}]);
  for(const state of ['idle','caching','complete','failed'])assert.deepEqual(activeUpdateDevices({state,devices:[active]},1000,1001),[]);
  for(const state of ['queued','complete','failed','simulated'])assert.deepEqual(activeUpdateDevices({state:'uploading',devices:[{...active,state}]},1000,1001),[]);
  assert.deepEqual(activeUpdateDevices({state:'uploading',devices:[active]},1000,10999),[active]);
  for(const [received,now] of [[1000,11000],[null,1001],[1000,999],[1000,NaN]])assert.deepEqual(activeUpdateDevices({state:'uploading',devices:[active]},received,now),[]);
  const malformed=[{...active,kind:'usb'},{...active,id:0},{...active,id:255},{...active,id:'17'},{...active,kind:'gun',id:16}];
  assert.deepEqual(activeUpdateDevices({state:'uploading',devices:malformed},1000,1001),[]);
  assert.deepEqual(activeUpdateDevices({state:'uploading',devices:null},1000,1001),[]);
});
test('local Main update eligibility never fabricates radio proof or relaxes remote/online/image capability checks',()=>{
  const main={...base,controlReady:false},remote={...base,id:2,controlReady:false},target={...base,kind:'target',id:5,controlReady:false};
  assert.throws(()=>planUpdates([main],['gun:5'],5));
  assert.deepEqual(planUpdates([main],['gun:5'],5,{allowLocalMain:true}),[{kind:'gun',id:5}]);
  assert.equal(main.controlReady,false);
  for(const d of [remote,target,{...main,online:false},{...main,statusFresh:false},{...main,updateReady:false},{...main,sharedUpdateReady:false}])
    assert.throws(()=>planUpdates([d],[d.kind+':'+d.id],5,{allowLocalMain:true}));
});
test('cache reception and Main commit pause monitoring only for a fresh matching batch',()=>{
  const cache={state:'caching',hostPlayer:9,devices:[{kind:'gun',id:9,state:'queued'}]};
  assert.deepEqual(activeUpdateDevices(cache,1000,1001),[{kind:'gun',id:9,state:'caching'}]);
  assert.equal(updateMonitoringPaused(cache,1000,'CACHE_RECEIVING',1001),true);
  const main={state:'uploading',hostPlayer:9,devices:[{kind:'gun',id:9,state:'restarting'}]};
  assert.equal(updateMonitoringPaused(main,1000,'MAIN_UPDATING',1001),true);
  assert.equal(updateMonitoringPaused(main,1000,'NETWORK_UNREACHABLE',1001),false);
  assert.equal(updateMonitoringPaused({...main,devices:[{kind:'target',id:18,state:'uploading'}]},1000,'MAIN_UPDATING',1001),false);
  assert.equal(updateMonitoringPaused({state:'verifying',hostPlayer:9,devices:[{kind:'target',id:18,state:'verifying'}]},1000,'RECEIVER_UPDATING',1001),true);
  for(const state of ['complete','failed','idle'])assert.equal(updateMonitoringPaused({...cache,state},1000,'CACHE_RECEIVING',1001),false);
  assert.equal(updateMonitoringPaused(cache,1000,'CACHE_RECEIVING',11000),false);
  assert.equal(updateMonitoringPaused({...cache,hostPlayer:16},1000,'CACHE_RECEIVING',1001),false);
});
test('fleet plan keeps main last and excludes legacy/offline boards',()=>{
  const ds=[base,{...base,id:2},{...base,kind:'target',id:5}];
  assert.deepEqual(planUpdates(ds,['gun:5','target:5','gun:2'],5),[{kind:'target',id:5},{kind:'gun',id:2},{kind:'gun',id:5}]);
  assert.deepEqual(planUpdates(ds,['gun:5','target:5','gun:2'],5,{mainFirst:true}),[{kind:'gun',id:5},{kind:'target',id:5},{kind:'gun',id:2}]);
  assert.equal(canUpdate({...base,sharedUpdateReady:false}),false);
  assert.equal(canUpdate({...base,controlReady:false}),true); // Authenticated sync is update preflight, not a disabled button.
  assert.equal(canUpdate({...base,controlReady:true}),true);
  assert.equal(canUpdate({...base,protocol:4}),false);
  assert.throws(()=>planUpdates([{...base,playing:true}],['gun:5'],5));
  assert.throws(()=>planUpdates([{...base,online:false}],['gun:5'],5));
});
function harness({badOffset=false,failTransfer=false,changedMain=false,lostChunkReply=false,unconfirmedChunk=false,relayMissing=false,relayTransform=report=>report,relaySteps=[],binaryCache=false,binaryTransport=false}={}){
  const devices=[base,{...base,kind:'target',id:9}],posts=[],gets=[];
  let relay={token:0,state:0,sent:0,bytes:0,error:null},offset=0,token=100,lastFlashToken=0,receiver=null;
  const request=async(config,path,options)=>{
    assert.equal(config.origin,undefined); // adapter owns the selected USB/LAN route
    if(!options){
      gets.push(path);
      if(path==='/api/relay'){
        if(relayMissing===true||relayMissing==='before-dispatch'&&token===100)return {status:404,text:'{}'};
        const step=token>100?relaySteps.shift():null;if(step)relay={...relay,...step};
        return {status:200,text:JSON.stringify(relayTransform({mainPlayer:changedMain&&posts.length?2:5,mainTerm:11,relay,lastFlashToken,device:step?.device===null?null:receiver,...(binaryCache?{binaryCache:true,cache:{receiving:true,initializing:false,total:4096,received:offset,error:''}}:{})}))};
      }
      assert.equal(path,'/api/devices');
      assert.ok(![1,2,3].includes(relay.state),'large snapshots are forbidden while streaming');
      return {status:200,text:JSON.stringify({hostPlayer:5,mainPlayer:changedMain&&posts.length?2:5,mainTerm:11,devices,relay,lastFlashToken,cache:{receiving:true,error:'',total:4096,received:unconfirmedChunk?0:offset}})};
    }
    if(path==='/api/blob'){
      assert(Buffer.isBuffer(options.body)&&options.body.length<=1024);
      assert.equal(options.headers['Content-Type'],'application/octet-stream');
      assert.equal(Number(options.headers['X-LaserGame-Offset']),offset);
      posts.push({path,bytes:options.body.length});offset+=options.body.length;
      return {status:200,text:JSON.stringify({received:offset})};
    }
    const body=new URLSearchParams(options.body);posts.push({path,body});
    assert.ok(options.body.length<=256);
    if(path==='/api/image'){if(body.has('kind'))offset=0;return {status:200,text:'{}'};}
    if(path==='/api/chunk'){assert.equal(Number(body.get('offset')),offset);offset+=body.get('data').length/2;if(lostChunkReply&&offset===96)throw new ConnectionError('TIMEOUT','Reply lost');return {status:200,text:JSON.stringify({received:badOffset?offset+1:offset})};}
    if(path==='/api/dispatch'){
      token++;relay={token,state:failTransfer?4:5,sent:4096,bytes:4096,error:failTransfer?'Flash failed':null};
      receiver={kind:body.get('kind'),id:Number(body.get('id')),online:true,firmwareCode:400,lastFlashToken:token};
      if(receiver.kind==='gun'&&receiver.id===5)lastFlashToken=token;
      return {status:202,text:JSON.stringify({token,kind:body.get('kind'),id:Number(body.get('id'))})};
    }
    assert.fail(path);
  };
  const updater=new FleetUpdater({request,image:kind=>({path:kind}),read:()=>Buffer.alloc(4096,233),wait:async()=>{},binary:()=>binaryTransport});
  return {updater,posts,gets,devices};
}
async function settle(updater){for(let i=0;i<500&&updater.active();i++)await new Promise(r=>setImmediate(r));}
test('relay caches both images once, dispatches through main and verifies recovery',async()=>{
  const {updater,posts}=harness();
  await updater.start({confirmed:true,keys:['gun:5','target:9'],password:'test-secret'});await settle(updater);
  assert.equal(updater.status().state,'complete');
  assert.deepEqual(posts.filter(p=>p.path==='/api/dispatch').map(p=>Number(p.body.get('id'))),[9,5]);
  assert.equal(posts.filter(p=>p.path==='/api/image'&&p.body.has('kind')).length,2);
  assert.equal(updater.status().cache.progress,100);
  assert.ok(!JSON.stringify(updater.status()).includes('test-secret'));
});
test('bad cache offset stops before any receiver update',async()=>{
  const {updater,posts}=harness({badOffset:true});
  await updater.start({confirmed:true,keys:['target:9'],password:'test'});await settle(updater);
  assert.equal(updater.status().state,'failed');assert.equal(posts.filter(p=>p.path==='/api/dispatch').length,0);
});
test('a lost chunk reply is resolved by exact committed offset, never retransmission',async()=>{
  const {updater,posts}=harness({lostChunkReply:true});
  await updater.start({confirmed:true,keys:['target:9'],password:'test'});await settle(updater);
  assert.equal(updater.status().state,'complete');
  assert.equal(posts.filter(p=>p.path==='/api/chunk'&&p.body.get('offset')==='0').length,1);
});
test('unconfirmed or changed-Main chunk outcomes stop without retransmission',async()=>{
  for(const options of [{unconfirmedChunk:true},{changedMain:true}]) {
    const {updater,posts}=harness({lostChunkReply:true,...options});
    await updater.start({confirmed:true,keys:['target:9'],password:'test'});await settle(updater);
    assert.equal(updater.status().state,'failed');
    assert.equal(posts.filter(p=>p.path==='/api/dispatch').length,0);
    assert.equal(posts.filter(p=>p.path==='/api/chunk'&&p.body.get('offset')==='0').length,1);
  }
});
test('failed transfer halts queue; later devices remain queued',async()=>{
  const {updater,posts}=harness({failTransfer:true});
  await updater.start({confirmed:true,keys:['target:9','gun:5'],password:'test'});await settle(updater);
  assert.equal(updater.status().state,'failed');assert.equal(posts.filter(p=>p.path==='/api/dispatch').length,1);
  assert.equal(updater.status().devices[1].state,'queued');
});
test('main changes halt before programming devices',async()=>{
  const {updater,posts}=harness({changedMain:true});
  await updater.start({confirmed:true,keys:['target:9'],password:'test'});await settle(updater);
  assert.equal(updater.status().state,'failed');assert.equal(posts.filter(p=>p.path==='/api/dispatch').length,0);
});
test('explicit recovery is bound to exactly one other gun and stays authenticated',async()=>{
  const {updater,posts}=harness();
  await updater.start({confirmed:true,keys:['gun:2'],recoverGun:2,password:'test'});
  await settle(updater);
  const dispatch=posts.filter(p=>p.path==='/api/dispatch');
  assert.equal(dispatch.length,1);
  assert.equal(dispatch[0].body.get('kind'),'gun');
  assert.equal(dispatch[0].body.get('id'),'2');
  assert.equal(dispatch[0].body.get('recovery'),'1');
});
test('recovery cannot bypass selection for Main, targets or multiple devices',async()=>{
  for(const [recoverGun,keys] of [[5,['gun:5']],[2,['target:2']],[2,['gun:2','target:9']],[16,['gun:16']],[2.5,['gun:2.5']]]) {
    const {updater,posts}=harness();
    await assert.rejects(updater.start({confirmed:true,keys,recoverGun,password:'test'}),/Recovery requires/);
    assert.equal(posts.length,0);
    assert.equal(updater.active(),false);
  }
});
test('discovery uses subnet broadcasts, not a hardcoded router address',()=>{
  assert.deepEqual(broadcastAddresses({en0:[{family:'IPv4',internal:false,address:'192.168.1.23',netmask:'255.255.255.0'}],lo:[{family:'IPv4',internal:true,address:'127.0.0.1',netmask:'255.0.0.0'}]}),['192.168.1.255']);
});
test('receiver streaming and reboot verification use only the tiny relay endpoint',async()=>{
  const {updater,gets}=harness({relaySteps:[{state:2,sent:3317,device:null},{state:3,sent:4096,device:null},{state:5,sent:4096}]});
  await updater.start({confirmed:true,keys:['target:9'],password:'test'});await settle(updater);
  assert.equal(updater.status().state,'complete');
  assert.deepEqual(gets,['/api/devices','/api/relay','/api/relay','/api/relay','/api/relay','/api/relay']);
});
test('the real updater enters verification at exact byte completion, before reboot confirmation',async()=>{
  const {updater}=harness({relaySteps:[{state:2,sent:4096,device:null},{state:3,sent:4096,device:null},{state:5,sent:4096}]});
  const states=[];
  updater.wait=async()=>{if(updater.status().devices?.[0]?.token)states.push(updater.status().devices[0].state);};
  await updater.start({confirmed:true,keys:['target:9'],password:'test'});await settle(updater);
  assert.equal(updater.status().state,'complete');
  assert.deepEqual(states,['uploading','verifying','restarting']);
});
test('older Main must expose tiny status before dispatching any receiver',async()=>{
  const {updater,gets,posts}=harness({relayMissing:true});
  await updater.start({confirmed:true,keys:['target:9'],password:'test'});await settle(updater);
  assert.equal(updater.status().state,'failed');assert.match(updater.status().error,/Update Main firmware first/);
  assert.equal(posts.filter(p=>p.path==='/api/dispatch').length,0);
  assert.deepEqual(gets,['/api/devices','/api/relay']);
});
test('only Main self-update bootstraps tiny status, without a large polling fallback',async()=>{
  const {updater,gets,posts}=harness({relayMissing:'before-dispatch'});
  await updater.start({confirmed:true,keys:['gun:5'],password:'test'});await settle(updater);
  assert.equal(updater.status().state,'complete');assert.equal(posts.filter(p=>p.path==='/api/dispatch').length,1);
  assert.deepEqual(gets,['/api/devices','/api/relay','/api/devices','/api/relay','/api/devices']);
  const old=harness({relayMissing:true});await old.updater.start({confirmed:true,keys:['gun:5'],password:'test'});await settle(old.updater);
  assert.equal(old.updater.status().state,'failed');assert.match(old.updater.status().error,/Update Main firmware first/);
  assert.deepEqual(old.gets,['/api/devices','/api/relay','/api/devices','/api/relay']);
});
test('wrong Main, relay token, receiver identity or malformed progress halts the queue',async()=>{
  const changes=[r=>({...r,mainTerm:12}),r=>({...r,relay:{...r.relay,token:r.relay.token+1}}),r=>({...r,device:{...r.device,id:16}}),r=>({...r,device:{...r.device,kind:'gun'}}),r=>({...r,relay:{...r.relay,sent:5000}})];
  for(const change of changes){
    const {updater,posts,gets}=harness({relayTransform:r=>r.device?change(r):r});
    await updater.start({confirmed:true,keys:['target:9','gun:5'],password:'test'});await settle(updater);
    assert.equal(updater.status().state,'failed');assert.equal(posts.filter(p=>p.path==='/api/dispatch').length,1);
    assert.deepEqual(gets,['/api/devices','/api/relay','/api/relay','/api/relay']);
  }
});
test('completion requires receiver firmware, online presence and its exact reboot token',async()=>{
  for(const change of [d=>({...d,firmwareCode:303}),d=>({...d,online:false}),d=>({...d,lastFlashToken:0}),()=>null]){
    const {updater,gets}=harness({relayTransform:r=>r.device?{...r,device:change(r.device)}:r});
    await updater.start({confirmed:true,keys:['target:9'],password:'test'});await settle(updater);
    assert.equal(updater.status().state,'failed');assert.match(updater.status().error,/No verified firmware recovery/);
    assert.equal(gets.filter(path=>path==='/api/devices').length,1);
  }
  const {updater}=harness({relayTransform:r=>({...r,lastFlashToken:0})});
  await updater.start({confirmed:true,keys:['gun:5'],password:'test'});await settle(updater);
  assert.equal(updater.status().state,'failed');
});
test('paused topology is cloned from initial reports and never presented as fresh',async()=>{
  const {updater,devices}=harness();await updater.start({confirmed:true,keys:['target:9'],password:'test'});await settle(updater);
  assert.equal(updater.status().lastKnownDevices.length,2);
  for(const d of updater.status().lastKnownDevices){assert.equal(d.online,false);assert.equal(d.statusFresh,false);assert.equal(d.scoreFresh,false);}
  assert.equal(devices[0].online,true);devices[0].front=1;assert.equal(updater.status().lastKnownDevices[0].front,undefined);
});
test('binary-capable Wi-Fi cache sends exact 1 KB bodies rather than hex requests',async()=>{
  const {updater,posts}=harness({binaryCache:true,binaryTransport:true});
  await updater.start({confirmed:true,keys:['target:9'],password:'test'});await settle(updater);
  assert.equal(updater.status().state,'complete');
  assert.deepEqual(posts.filter(p=>p.path==='/api/blob').map(p=>p.bytes),[1024,1024,1024,1024]);
  assert.equal(posts.filter(p=>p.path==='/api/chunk').length,0);
  assert.equal(updater.status().cache.chunkBytes,1024);
});
test('USB and an older Main keep bounded 96-byte hex caching',async()=>{
  for(const options of [{binaryCache:true,binaryTransport:false},{binaryCache:false,binaryTransport:true}]){
    const {updater,posts}=harness(options);
    await updater.start({confirmed:true,keys:['target:9'],password:'test'});await settle(updater);
    assert.equal(updater.status().state,'complete');assert.equal(posts.filter(p=>p.path==='/api/blob').length,0);
    assert.equal(updater.status().cache.chunkBytes,96);
  }
});
test('forty-device firmware selection remains bounded and updates Main last',async()=>{
  const {updater,devices,posts}=harness();
  devices.splice(0,devices.length,...Array.from({length:9},(_,i)=>({...base,id:i+1})),...Array.from({length:31},(_,i)=>({...base,kind:'target',id:i+1})));
  const keys=devices.map(d=>d.kind+':'+d.id);await updater.start({confirmed:true,keys,password:'test'});await settle(updater);
  assert.equal(updater.status().state,'complete');assert.equal(updater.status().devices.length,40);assert.equal(updater.status().lastKnownDevices.length,40);
  const dispatches=posts.filter(p=>p.path==='/api/dispatch');assert.equal(dispatches.length,40);assert.equal(dispatches.at(-1).body.get('kind'),'gun');assert.equal(dispatches.at(-1).body.get('id'),'5');
  const rejected=harness();await assert.rejects(rejected.updater.start({confirmed:true,keys:Array.from({length:49},(_,i)=>'target:'+(i+1)),password:'test'}),{code:'INVALID_SELECTION'});assert.equal(rejected.gets.length,0);assert.equal(rejected.posts.length,0);
});
