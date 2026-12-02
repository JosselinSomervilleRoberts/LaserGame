import {test} from 'node:test';
import assert from 'node:assert/strict';
import {UsbRecords} from '../scripts/usb-records.mjs';
import {createPreviewServer} from '../scripts/preview.mjs';
import {withUsbStatus,ready,equipmentLamp,deviceState,playerSignals} from '../web/model.mjs';

const observation={port:'mock',kind:'target',id:17,position:'Front',firmwareCode:400,state:'connected'};
function fixture(){
  let listed=[{port:'mock',description:'CH340'}],inode=1,clock=1000;
  const records=new UsbRecords({listPorts:async()=>listed,stat:()=>({dev:2,ino:inode,rdev:3,ctimeMs:clock}),now:()=>clock});
  return {records,ports(value){listed=value;},plug(value){inode=value;},time(value){clock=value;}};
}
test('USB identity stays on its current plug, without serial IO or clock/ctime rebinding',async()=>{
  const f=fixture();assert.equal((await f.records.ports())[0].record,undefined);
  const saved=await f.records.record(observation);assert.equal(saved.connectionKey,'2:1:3');
  f.time(1100);assert.equal((await f.records.ports())[0].record.id,17);
  f.plug(2);assert.equal((await f.records.ports())[0].record,undefined);
  await f.records.record(observation);f.ports([]);assert.deepEqual(await f.records.ports(),[]);
  f.ports([{port:'mock'}]);assert.equal((await f.records.ports())[0].record,undefined);
});
test('USB observations reject absent ports, changed inspection keys and malformed metadata',async()=>{
  const f=fixture();
  for(const change of [{kind:'usb'},{id:0},{id:255},{id:'17'},{position:'Side'},{firmwareCode:null},{progress:101},{state:'playing'}])
    await assert.rejects(f.records.record({...observation,...change}),{code:'INVALID_USB_RECORD'});
  await assert.rejects(f.records.record({...observation,connectionKey:'old'}),{code:'USB_CHANGED'});
  f.ports([]);await assert.rejects(f.records.record(observation),{code:'USB_PORT_MISSING'});
});
test('uploading observations expire without claiming completion or RF presence',async()=>{
  const f=fixture();await f.records.record({...observation,state:'uploading',progress:43});
  let port=(await f.records.ports())[0];assert.equal(port.record.statusFresh,true);
  const original={kind:'target',id:17,online:false,position:'Front',protocol:5,statusFresh:false,gun:9,linked:0,finalized:true};
  const gun={kind:'gun',id:9,online:true,front:1,back:1,statusFresh:true,protocol:5};
  const shown=withUsbStatus([gun,original],[port],false,1001);
  assert.equal(shown[1].online,false);assert.equal(shown[1].usbConnected,true);assert.equal(shown[1].usbUploading,true);
  assert.equal(deviceState(shown[1]),'Updating');assert.equal(equipmentLamp(shown[1],true),'transfer');assert.equal(ready(shown[0]),false);
  assert.match(playerSignals(shown[0],shown)[1].label,/USB/);
  assert.equal(original.updating,undefined);assert.equal(gun.front,1);
  f.time(11000);port=(await f.records.ports())[0];assert.equal(port.record.statusFresh,false);
  assert.equal(withUsbStatus([original],[port],false,11000)[0].updating,undefined);
  assert.equal(withUsbStatus([original],[port],true,1001)[0].usbConnected,false);
});
test('a USB-only identity creates metadata, not a fabricated radio device',()=>{
  const port={connectionKey:'plug',record:{...observation,state:'connected',updatedAt:1000,statusFresh:true}};
  const d=withUsbStatus([],[port],false,1001)[0];
  assert.equal(d.id,17);assert.equal(d.online,false);assert.equal(d.seen,false);assert.equal(d.score,null);assert.equal(d.position,'Front');
  assert.deepEqual(withUsbStatus([], [{record:port.record}],false,1001),[]);
});
test('USB record endpoint requires control intent and never opens serial or changes source',async t=>{
  const f=fixture();let opened=0;
  const server=createPreviewServer({usbRecords:f.records,listPorts:async()=>[{port:'mock'}],openUsb:()=>{opened++;assert.fail('record must not open');}});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
  const url='http://127.0.0.1:'+server.address().port;
  const write=headers=>fetch(url+'/api/usb/record',{method:'POST',headers,body:JSON.stringify(observation)});
  assert.equal((await write({})).status,403);
  assert.equal((await write({'X-LaserGame-Control':'1'})).status,200);
  const ports=await(await fetch(url+'/api/ports')).json();assert.equal(ports.ports[0].record.id,17);
  const source=await(await fetch(url+'/api/source')).json();assert.equal(source.connected,false);assert.equal(opened,0);
});
