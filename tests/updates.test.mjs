import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canUpdate,planUpdates,updateStatus} from '../web/updates.mjs';
import {FleetUpdater} from '../scripts/fleet-updater.mjs';
import {ConnectionError} from '../scripts/real-source.mjs';
import {broadcastAddresses} from '../scripts/discover.mjs';
const base={kind:'gun',id:5,online:true,playing:false,protocol:5,updateReady:true,sharedUpdateReady:true,age:0,firmwareCode:400};
test('only active device gets a spinner; success and errors are explicit',()=>{
  assert.equal(updateStatus({state:'queued'},{}).icon,'queued');
  assert.equal(updateStatus({state:'uploading'},{upload:{state:'uploading',progress:43}}).label,'Uploading · 43%');
  assert.equal(updateStatus({state:'restarting'},{}).icon,'spinner');
  assert.equal(updateStatus({state:'complete'},{}).icon,'success');
  assert.equal(updateStatus({state:'failed',error:'Lost'},{}).error,'Lost');
});
test('fleet plan keeps main last and excludes legacy/offline boards',()=>{
  const ds=[base,{...base,id:2},{...base,kind:'target',id:5}];
  assert.deepEqual(planUpdates(ds,['gun:5','target:5','gun:2'],5),[{kind:'target',id:5},{kind:'gun',id:2},{kind:'gun',id:5}]);
  assert.equal(canUpdate({...base,sharedUpdateReady:false}),false);
  assert.equal(canUpdate({...base,controlReady:false}),false);
  assert.equal(canUpdate({...base,controlReady:true}),true);
  assert.equal(canUpdate({...base,protocol:4}),false);
  assert.throws(()=>planUpdates([{...base,playing:true}],['gun:5'],5));
  assert.throws(()=>planUpdates([{...base,online:false}],['gun:5'],5));
});
function harness({badOffset=false,failTransfer=false,changedMain=false,lostChunkReply=false,unconfirmedChunk=false}={}){
  const devices=[base,{...base,kind:'target',id:9}],posts=[];
  let relay={token:0,state:0},offset=0,token=100,lastFlashToken=0;
  const request=async(config,path,options)=>{
    assert.equal(config.origin,undefined); // adapter owns the selected USB/LAN route
    if(!options)return {status:200,text:JSON.stringify({hostPlayer:5,mainPlayer:changedMain&&posts.length?2:5,mainTerm:11,devices,relay,lastFlashToken,cache:{receiving:true,error:'',total:4096,received:unconfirmedChunk?0:offset}})};
    const body=new URLSearchParams(options.body);posts.push({path,body});
    assert.ok(options.body.length<=256);
    if(path==='/api/image'){if(body.has('kind'))offset=0;return {status:200,text:'{}'};}
    if(path==='/api/chunk'){assert.equal(Number(body.get('offset')),offset);offset+=body.get('data').length/2;if(lostChunkReply&&offset===96)throw new ConnectionError('TIMEOUT','Reply lost');return {status:200,text:JSON.stringify({received:badOffset?offset+1:offset})};}
    if(path==='/api/dispatch'){
      token++;relay={token,state:failTransfer?4:5,error:failTransfer?'Flash failed':null};lastFlashToken=token;
      return {status:202,text:JSON.stringify({token,kind:body.get('kind'),id:Number(body.get('id'))})};
    }
    assert.fail(path);
  };
  const updater=new FleetUpdater({request,image:kind=>({path:kind}),read:()=>Buffer.alloc(4096,233),wait:async()=>{}});
  return {updater,posts};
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
  for(const [recoverGun,keys] of [[5,['gun:5']],[2,['target:2']],[2,['gun:2','target:9']],[10,['gun:10']],[2.5,['gun:2.5']]]) {
    const {updater,posts}=harness();
    await assert.rejects(updater.start({confirmed:true,keys,recoverGun,password:'test'}),/Recovery requires/);
    assert.equal(posts.length,0);
    assert.equal(updater.active(),false);
  }
});
test('discovery uses subnet broadcasts, not a hardcoded router address',()=>{
  assert.deepEqual(broadcastAddresses({en0:[{family:'IPv4',internal:false,address:'192.168.1.23',netmask:'255.255.255.0'}],lo:[{family:'IPv4',internal:true,address:'127.0.0.1',netmask:'255.0.0.0'}]}),['192.168.1.255']);
});
