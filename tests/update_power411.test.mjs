import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FleetUpdater} from '../scripts/fleet-updater.mjs';
import {decodeCommand} from '../web/control-wire.mjs';

const peer=(kind,id,firmwareCode=411)=>({kind,id,firmwareCode,online:true,statusFresh:true,protocol:5,playing:0,
 updateReady:true,sharedUpdateReady:true,controlReady:true,lowPower:false,testMode:false});
class Harness extends FleetUpdater{
 constructor({oldMain=false,missingReceiver=false,testing=false}={}){
  let clock=0;const bytes=Buffer.alloc(4096);bytes[0]=0xe9;
  super({image:kind=>({path:kind,bytes:4096,firmwareCode:411,metadataReconcile410:true,deviceTools411:true}),read:()=>bytes,
   wait:async ms=>{clock+=ms;},now:()=>clock,request:async()=>{throw new Error('Unbound fake request');}});
  this.events=[];this.failure=null;this.ambiguousPower=false;this.cleanupBusy=false;
  this.data={hostPlayer:7,mainPlayer:7,mainTerm:13,firmware:oldMain?'4.10':'4.11',controlVersion:4,testMode:testing,
   meta:{descriptorKnown:true,gameId:'070000000d000009',gameEnded:true},devices:[peer('gun',7,oldMain?410:411),peer(oldMain?'target':'gun',oldMain?3:9,oldMain?409:411)]};
  if(missingReceiver){this.data.devices[1].firmwareCode=0;this.data.devices[1].updateReady=false;this.data.devices[1].sharedUpdateReady=false;this.data.devices[1].controlReady=false;}
  this.data.devices.forEach(d=>d.testMode=testing);
  this.report={mainPlayer:7,mainTerm:13,lastFlashToken:1,device:null,relay:{token:0,state:0,sent:0,bytes:0,error:''},
   metadataReconcile410:true,deviceTools411:!oldMain,mainLease410:true,lowPowerControl410:true,arena15V1:true,scopedTelemetryV2:true};
  this.request=async(_config,path,options={})=>{
   if(path==='/api/devices')return {status:200,text:JSON.stringify(this.data)};
   if(path.startsWith('/api/relay'))return {status:200,text:JSON.stringify({...this.report,relay:{...this.report.relay,state:this.cleanupBusy?2:this.report.relay.state}})};
   if(path==='/api/command'){
    const c=decodeCommand(options.body),kind=c.operation===19?'test':'power',enabled=!!c.payload[c.payload.length-1];
    this.events.push(`${kind}:${enabled}:${c.payload.length===1?'all':c.payload[0]+':'+c.payload[1]}`);
    if(kind==='test'){this.data.testMode=enabled;this.data.devices.forEach(d=>d.testMode=enabled);}
    else for(const d of this.data.devices)if(d.firmwareCode>=410&&(c.payload.length===1||d.kind===(c.payload[0]===1?'gun':'target')&&d.id===c.payload[1]))d.lowPower=enabled;
    if(this.ambiguousPower&&kind==='power'&&enabled)throw new Error('Lost reply');
    return {status:200,text:JSON.stringify({version:4,requestId:c.requestId,status:200,code:0,revision:55})};
   }
   throw new Error('Unexpected request '+path);
  };
 }
 async capabilities(){return this.report;}
 async cacheImages(_password,images){if(images.length)this.events.push('cache:'+images.map(d=>d.kind).join(','));}
 async updateDevice(index){
  const device=this.job.devices[index];this.events.push('dispatch:'+device.kind+':'+device.id);
  this.job.index=index;this.job.state='uploading';device.state='uploading';device.token=index+11;
  if(this.failure===device.id){this.cleanupBusy=!!this.keepActiveOnFailure;throw new Error('Receiver failed');}
  const peer=this.data.devices.find(d=>d.kind===device.kind&&d.id===device.id);peer.firmwareCode=411;peer.lowPower=false;
  if(device.id===7){this.report.deviceTools411=true;this.data.firmware='4.11';for(const d of this.data.devices)if(!d.firmwareCode){d.firmwareCode=409;d.updateReady=d.sharedUpdateReady=d.controlReady=true;}}
  this.report.relay.state=5;device.state='complete';device.receiptVerified=true;
  return {report:this.report,data:structuredClone(this.data)};
 }
 async startAndFinish(keys){await this.start({keys,confirmed:true,password:'private-test-only'});for(let i=0;i<200&&this.active();i++)await new Promise(r=>setImmediate(r));assert.equal(this.active(),false);return this.status();}
}
test('large update stops testing, enters standby before dispatch and returns all supported boards to normal afterward',async()=>{
 const h=new Harness({testing:true}),job=await h.startAndFinish(['gun:7','gun:9']);assert.equal(job.state,'complete');
 assert.deepEqual(h.events,['test:false:all','power:true:all','cache:gun','dispatch:gun:9','power:true:1:9','dispatch:gun:7','power:true:1:7','power:false:all']);
 assert(h.data.devices.every(d=>d.lowPower===false&&!d.testMode));assert(job.devices.every(d=>d.receiptVerified));
});
test('old Main bootstraps before unknown receiver admission; older receivers are put in standby only after their upgrade',async()=>{
 const h=new Harness({oldMain:true,missingReceiver:true}),job=await h.startAndFinish(['gun:7','target:3']);assert.equal(job.state,'complete');
 const main=h.events.indexOf('dispatch:gun:7'),power=h.events.indexOf('power:true:all'),target=h.events.indexOf('dispatch:target:3');
 assert(main>=0&&power>main&&target>power);assert(h.events.includes('power:true:2:3'));assert.equal(h.events.at(-1),'power:false:all');
 assert.deepEqual(job.devices.map(d=>d.kind+':'+d.id),['gun:7','target:3']);
});
test('lost standby reply is never repeated and a separate normal-power cleanup restores reachable boards',async()=>{
 const h=new Harness();h.ambiguousPower=true;const job=await h.startAndFinish(['gun:7','gun:9']);assert.equal(job.state,'failed');
 assert.equal(h.events.filter(x=>x.startsWith('power:true')).length,1);assert(!h.events.some(x=>x.startsWith('dispatch:')));
 assert.equal(h.events.filter(x=>x==='power:false:all').length,1);
 assert(h.data.devices.every(d=>d.lowPower===false));
});
test('power cleanup never sends controls while a failed receiver flash is still active',async()=>{
 const h=new Harness();h.failure=9;h.keepActiveOnFailure=true;const job=await h.startAndFinish(['gun:7','gun:9']);assert.equal(job.state,'failed');
 assert.equal(job.errorCode,'UPDATE_POWER_UNCONFIRMED');assert.match(job.error,/still active/);assert(!h.events.includes('power:false:all'));
});
test('malformed power ACK version, revision or request never dispatches or repeats standby',async()=>{
 for(const mutate of [a=>a.version=3,a=>a.revision=0,a=>a.revision=0x1000000,a=>a.requestId++]){
  const h=new Harness(),request=h.request;
  h.request=async(config,path,options)=>{const response=await request(config,path,options);
   if(path==='/api/command'&&decodeCommand(options.body).payload.at(-1)===1){const ack=JSON.parse(response.text);mutate(ack);response.text=JSON.stringify(ack);}return response;};
  const job=await h.startAndFinish(['gun:7','gun:9']);assert.equal(job.state,'failed');
  assert.equal(h.events.filter(x=>x.startsWith('power:true')).length,1);assert(!h.events.some(x=>x.startsWith('dispatch:')));
 }
});
test('Main or game changes during standby stop the batch and prevent out-of-scope cleanup',async()=>{
 for(const mutate of [h=>h.data.mainTerm++,h=>h.data.meta.gameId='070000000d00000a',h=>h.data.meta.gameEnded=false]){
  const h=new Harness(),request=h.request;
  h.request=async(config,path,options)=>{const response=await request(config,path,options);if(path==='/api/command')mutate(h);return response;};
  const job=await h.startAndFinish(['gun:7','gun:9']);assert.equal(job.state,'failed');
  assert.deepEqual(h.events,['power:true:all']);assert.match(job.error,/changed/);
 }
});
