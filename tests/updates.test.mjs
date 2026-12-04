import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canUpdate,planUpdates,updateStatus,activeUpdateDevices,updateMonitoringPaused,updateAvailability} from '../web/updates.mjs';
import {broadcastAddresses} from '../scripts/discover.mjs';
const base={kind:'gun',id:5,online:true,playing:false,protocol:5,updateReady:true,sharedUpdateReady:true,age:0,firmwareCode:413};
test('missing update observations never claim current equipment is disabled or requires USB',()=>{
  assert.equal(updateAvailability({...base,kind:'target',id:17,firmwareCode:413,updateReady:false}),'Awaiting update capability');
  for(const firmwareCode of [0,null,undefined])assert.equal(updateAvailability({...base,firmwareCode,updateReady:false}),'Awaiting firmware report');
  assert.equal(updateAvailability({...base,statusFresh:false,updateReady:false}),'Awaiting status report');
  assert.equal(updateAvailability({...base,sharedUpdateReady:false}),'Awaiting home update capability');
  assert.equal(updateAvailability({...base,firmwareCode:399,updateReady:false}),'USB installation required');
  assert.equal(updateAvailability(base),'Ready');
  assert.equal(canUpdate({...base,updateReady:false}),false);
});
test('only active device gets a spinner; success and errors are explicit',()=>{
  assert.equal(updateStatus({state:'queued'},{}).icon,'queued');
  assert.equal(updateStatus({state:'uploading'},{upload:{state:'uploading',progress:43}}).label,'Uploading · 43%');
  assert.equal(updateStatus({state:'restarting'},{}).icon,'spinner');
  assert.deepEqual(updateStatus({state:'verifying'},{upload:{state:'uploading',progress:100}}),{label:'Verifying',icon:'spinner',error:''});
  assert.equal(updateStatus({state:'complete'},{}).icon,'success');
  assert.equal(updateStatus({state:'failed',error:'Lost'},{}).error,'Lost');
});
test('parallel home percentages are device-local, bounded and never borrowed from legacy upload state',()=>{
  const job={transport:'home',upload:{state:'uploading',progress:99}};
  assert.equal(updateStatus({state:'uploading',progress:12},job).label,'Uploading · 12%');
  assert.equal(updateStatus({state:'uploading',progress:67.9},job).label,'Uploading · 67%');
  for(const [progress,expected]of [[-1,0],[0,0],[100,100],[120,100]])
    assert.equal(updateStatus({state:'uploading',progress},job).label,'Uploading · '+expected+'%');
  for(const progress of [undefined,null,NaN,Infinity,'43'])assert.equal(updateStatus({state:'uploading',progress},job).label,'Uploading');
  for(const state of ['queued','waiting','verifying','complete','failed'])assert.doesNotMatch(updateStatus({state,progress:43},job).label,/%/);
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
test('discovery uses subnet broadcasts, not a hardcoded router address',()=>{
  assert.deepEqual(broadcastAddresses({en0:[{family:'IPv4',internal:false,address:'192.168.1.23',netmask:'255.255.255.0'}],lo:[{family:'IPv4',internal:true,address:'127.0.0.1',netmask:'255.0.0.0'}]}),['192.168.1.255']);
});
