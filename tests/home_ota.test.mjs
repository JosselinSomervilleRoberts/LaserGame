import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync} from 'node:fs';
import {Writable} from 'node:stream';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {HomeOtaServer,homeInterface} from '../scripts/home-ota-server.mjs';
import {HomeFleetUpdater} from '../scripts/home-fleet-updater.mjs';
import {UpdateCoordinator} from '../scripts/update-coordinator.mjs';
import {ConnectionError} from '../scripts/real-source.mjs';
import {GAMEPLAY_MINIMUM} from '../web/arena.mjs';

test('home OTA keeps exact 24-byte records, bounded slots, role releases and wrap-safe non-replayed jobs',()=>{
  mkdirSync('.build',{recursive:true});const out='.build/test_home_ota';
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-Wno-misleading-indentation','-pedantic','-Ilib/LaserGame','-o',out,'-'],{input:`
#include "home_ota.h"
#include <cassert>
using namespace lasergame;
int main(){
 static_assert(sizeof(RadioReport)==24,"radio grew");static_assert(sizeof(HomeOtaJobs)<160,"job RAM grew");
 assert(kFirmwareCode==kGunFirmwareCode&&kMinimumGunFirmware==412&&kMinimumTargetFirmware==412);
 FormFields fields;
 assert(parseForm("kind=gun&id=9&token=100&job=192,168,1,8,8767,600000,413&scope=9,7",fields)&&homeOtaFields(fields));
 assert(!fields.add("extra","1"));
 assert(parseForm("action=cancel&token=100",fields)&&homeOtaFields(fields));
 assert(fields.add("kind","gun")&&!homeOtaFields(fields));
 assert(parseForm("action=restart&token=100",fields)&&!homeOtaFields(fields));
 assert(parseForm("kind=gun&id=9&token=100&job=192,168,1,8,8767,600000,413&extra=9,7",fields)&&!homeOtaFields(fields));
 RadioReport r;r.packet=Packet(kHomeOta,100);r.packet.term=7;
 assert(parseHomeOtaSpec("192,168,1,8,8767,600000,413",r));assert(r.size()==24);
 uint8_t bytes[24];r.bytes(bytes);RadioReport decoded;assert(decodeReport(bytes,24,decoded));assert(!decodeReport(bytes,12,decoded));
 assert(!parseHomeOtaSpec("192,168,4,8,8767,600000,413",r));
 assert(!parseHomeOtaSpec("8,8,8,8,8767,600000,413",r));
 assert(!parseHomeOtaSpec("192,168,1,8,0,600000,413",r));
 assert(!parseHomeOtaSpec("192,168,1,8,8767,900001,413",r));
 assert(!parseHomeOtaSpec("192,168,1,8,8767,600000,413,1",r));
 assert(!parseHomeOtaSpec("192,168,1,8,8767,600000,42949672960",r));
 assert(parseHomeOtaSpec("192,168,1,8,8767,600000,413",r));
 HomeOtaJobs jobs;const uint32_t at=UINT32_MAX-100;
 assert(jobs.add(gunMac(2),r,at));assert(!jobs.add(gunMac(2),r,at));
 for(uint8_t i=3;i<=4;++i){r.packet.value=100+i;assert(jobs.add(gunMac(i),r,at));}
 r.packet.value=105;assert(!jobs.add(gunMac(5),r,at));assert(jobs.busy());
 auto* job=jobs.find(100);jobs.recovered(*job,412,100,true);assert(job->busy());
 jobs.recovered(*job,413,99,true);assert(job->busy());jobs.recovered(*job,413,100,false);assert(job->busy());
 job->attempts=1;assert(!jobs.cancel(100));jobs.recovered(*job,413,100,true);assert(job->state==5);
 assert(!jobs.next(at+180000));assert(!jobs.busy());
 r.packet.value=106;assert(jobs.add(gunMac(5),r,200));jobs.interrupted();assert(!jobs.busy()&&!jobs.next(500));
 HomeOtaJobs quick;
 for(uint32_t token=200;token<203;++token){
   r.packet.value=token;assert(quick.add(gunMac(uint8_t(token-199)),r,at));
   quick.recovered(*quick.find(token),413,token,true);
 }
 for(uint32_t token=200;token<203;++token)assert(quick.find(token)&&quick.find(token)->state==5);
 for(uint32_t token=203;token<206;++token){
   r.packet.value=token;assert(quick.add(gunMac(uint8_t(token-199)),r,100));
   quick.recovered(*quick.find(token),413,token,true);
 }
 for(uint32_t token=203;token<206;++token)assert(quick.find(token)&&quick.find(token)->state==5);
}
`});execFileSync(out);
});

const authorization='Basic '+Buffer.from('admin:private-test').toString('base64');
function fixture(){const server=new HomeOtaServer();server.server={};server.address='192.168.1.8';server.netmask='255.255.255.0';server.authorization=Buffer.from(authorization);
  const bytes=Buffer.alloc(8192,42),image={bytes,md5:createHash('md5').update(bytes).digest('hex'),firmwareCode:413};
  server.add({kind:'target',id:21,token:123,main:9,term:7},image);return {server,image};}
async function request(server,url,{auth=authorization,remote='192.168.1.21',method='GET'}={}){
  const chunks=[];let status,headers;const res=new Writable({write(chunk,_enc,done){chunks.push(Buffer.from(chunk));done();}});
  res.writeHead=(code,h)=>{status=code;headers=h;};
  const finished=once(res,'finish');server.serve({url,method,headers:{authorization:auth},socket:{remoteAddress:remote,setTimeout(){}}},res);await finished;
  return {status,headers,body:Buffer.concat(chunks)};
}
const path='/ota/123/target/21?main=9&term=7';
test('direct server authenticates jobs and returns immutable role/digest/length without claiming a flash',async()=>{
  const {server,image}=fixture();const manifest=await request(server,path+'&manifest=1');assert.equal(manifest.status,200);assert.equal(manifest.body.toString(),image.md5);
  const reply=await request(server,path);assert.equal(reply.status,200);assert.deepEqual(reply.body,image.bytes);assert.equal(reply.headers['x-MD5'],image.md5);assert.equal(reply.headers['Content-Length'],8192);
  assert.equal(server.jobs.get(123).state,'verifying');assert.equal((await request(server,path)).status,409);
});
test('direct server rejects wrong password, identity, authority, subnet, arbitrary paths and image swaps',async()=>{
  const {server}=fixture();
  for(const [url,options,status] of [[path,{auth:''},401],[path,{auth:authorization+'x'},401],[path,{remote:'192.168.2.3'},403],
    [path.replace('target/21','gun/21'),{},409],[path.replace('term=7','term=8'),{},409],[path.replace('main=9','main=8'),{},409],
    ['/etc/passwd',{},404],[path+'&url=http://evil',{},409],[path+'&manifest=2',{},400],[path,{method:'POST'},404]])assert.equal((await request(server,url,options)).status,status);
  assert.throws(()=>server.add({token:124},{bytes:Buffer.alloc(20),md5:'bad'}),/digest changed/);
});
test('a prematurely disconnected image fails only its captured job and cannot be downloaded twice',async()=>{
  const {server,image}=fixture();server.add({kind:'target',id:22,token:124,main:9,term:7},image);
  const res=new Writable({write(_chunk,_enc,done){this.destroy();done();}});res.writeHead=()=>{};
  const closed=once(res,'close');server.serve({url:path,method:'GET',headers:{authorization},socket:{remoteAddress:'192.168.1.21',setTimeout(){}}},res);await closed;
  assert.equal(server.jobs.get(123).state,'failed');assert.equal(server.jobs.get(124).state,'waiting');
  assert.equal((await request(server,path)).status,409);
});
test('home route uses only an existing same-subnet interface and never arena/loopback',()=>{
  const interfaces={en0:[{family:'IPv4',address:'192.168.1.8',netmask:'255.255.255.0',internal:false}]};
  assert.equal(homeInterface('192.168.1.9',interfaces).address,'192.168.1.8');
  assert.throws(()=>homeInterface('192.168.2.9',interfaces));assert.throws(()=>homeInterface('192.168.4.1',interfaces));assert.throws(()=>homeInterface('127.0.0.1',interfaces));
});
test('parallel image progress counts response callbacks, not read-ahead, headers or another receiver',async()=>{
  const {server,image}=fixture();server.add({kind:'target',id:22,token:124,main:9,term:7},image);
  const response=()=>{const pending=[],pieces=[];const res=new Writable({highWaterMark:1024,write(chunk,_encoding,done){pieces.push(Buffer.from(chunk));pending.push(done);}});res.writeHead=()=>{};return {res,pending,pieces};};
  const first=response(),second=response(),finished=once(first.res,'finish');
  const serve=(output,url)=>server.serve({url,method:'GET',headers:{authorization},socket:{remoteAddress:'192.168.1.21',setTimeout(){}}},output.res);
  const turn=()=>new Promise(resolve=>setImmediate(resolve));
  serve(first,path);serve(second,path.replace('123/target/21','124/target/22'));await turn();
  assert.equal(server.jobs.get(123).sent,0);assert.equal(server.jobs.get(124).sent,0);
  assert.equal(first.pending.length,1);assert.equal(second.pending.length,1);
  first.pending.shift()();await turn();
  assert.equal(server.jobs.get(123).sent,1024);assert.equal(server.jobs.get(124).sent,0);
  assert.equal(server.jobs.get(123).state,'uploading');
  while(!first.res.writableFinished){assert.equal(first.pending.length,1);first.pending.shift()();await turn();}
  await finished;assert.equal(server.jobs.get(123).sent,image.bytes.length);assert.equal(server.jobs.get(123).state,'verifying');
  assert.deepEqual(Buffer.concat(first.pieces),image.bytes);
  second.pending.shift()();await turn();assert.equal(server.jobs.get(124).sent,1024);
  const closed=once(second.res,'close');second.res.destroy();await closed;
  assert.equal(server.jobs.get(124).state,'failed');assert.equal(server.jobs.get(124).sent,1024);
  assert.equal(server.jobs.get(123).state,'verifying');assert.equal((await request(server,path.replace('123/target/21','124/target/22'))).status,409);
});
test('home coordinator exposes partial image percentage without claiming reboot or build success',async()=>{
  const u=new HomeFleetUpdater(),device={kind:'target',id:1,state:'waiting'},image={bytes:Buffer.alloc(8192),firmwareCode:415},transfer={state:'uploading',sent:2048};
  const seen=[];u.homeStatus=async()=>{seen.push(device.progress);if(seen.length===3)return {state:5,online:true,firmwareCode:415,lastFlashToken:123};return {state:2,online:true,firmwareCode:413,lastFlashToken:1};};
  device.token=123;u.wait=async()=>{transfer.sent+=2048;};
  await u.waitHome(device,image,transfer);assert.deepEqual(seen,[25,50,75]);assert.equal(device.state,'verifying');
});
test('image server evaluates its interface provider before selecting the real LAN binding',async()=>{
  let called=false;const server=new HomeOtaServer({interfaces:()=>{called=true;return {};}});
  await assert.rejects(server.start('192.168.1.99','private-test'),{code:'HOME_OTA_NETWORK'});
  assert.equal(called,true);assert.equal(server.server,null);
});
test('console and firmware share independent compatibility floors rather than release labels',()=>{
  const header=readFileSync(new URL('../lib/LaserGame/version.h',import.meta.url),'utf8');
  assert.equal(Number(/kMinimumGunFirmware=(\d+)/.exec(header)[1]),GAMEPLAY_MINIMUM.gun);
  assert.equal(Number(/kMinimumTargetFirmware=(\d+)/.exec(header)[1]),GAMEPLAY_MINIMUM.target);
});
test('home Stop is batch-scoped and never closes an already dispatched image server',async()=>{
  const updater=new HomeFleetUpdater();updater.job={transport:'home',jobId:10,state:'uploading',hostPlayer:9,term:7,devices:[]};
  await assert.rejects(updater.stop({expectedHostPlayer:9,expectedMainTerm:7,expectedJobId:11}),/different batch/);
  await updater.stop({expectedHostPlayer:9,expectedMainTerm:7,expectedJobId:10});assert.equal(updater.stopRequested,true);assert.equal(updater.job.state,'uploading');
});

function updaterFixture({lostReply=false,failedId=0,testMode=false,migrated=true}={}){
  const bytes=Buffer.alloc(4096,42);bytes[0]=0xe9;const md5=createHash('md5').update(bytes).digest('hex'),sha256=createHash('sha256').update(bytes).digest('hex');
  const devices=[{kind:'gun',id:9},...[1,2,3,4].map(id=>({kind:'target',id}))].map(d=>({...d,online:true,statusFresh:true,protocol:5,firmwareCode:migrated?413:412,updateReady:true,sharedUpdateReady:true,controlReady:true,lastFlashToken:1,playing:0}));
  const records=new Map(),calls=[],requests=[],image=kind=>({kind,path:kind,bytes:bytes.length,firmwareCode:413,md5,sha256,homeOtaV1:true,buildIdentity:true});
  const snapshot=()=>({hostPlayer:9,mainPlayer:9,mainTerm:7,testMode,home:{connected:true,ip:'192.168.1.99'},devices:devices.map(d=>({...d,lastFlashToken:[...records.values()].find(r=>r.kind===d.kind&&r.id===d.id)?.token??1})),lastFlashToken:[...records.values()].find(r=>r.kind==='gun')?.token??1});
  const homeServer={jobs:new Map(),closed:false,async start(){return {address:'192.168.1.8',port:8767};},add(job,selected){const t={job,image:selected,state:'waiting',sent:0};this.jobs.set(job.token,t);return t;},async close(){this.closed=true;}};
  const u=new HomeFleetUpdater({homeServer,image,read:()=>bytes,request:async(_config,path,options={})=>{
    requests.push({path,options});
    if(path==='/api/devices')return {status:200,text:JSON.stringify(snapshot())};
    if(path==='/api/ota')return {status:200,text:JSON.stringify({mainPlayer:9,mainTerm:7,homeOtaV1:true,lastFlashToken:snapshot().lastFlashToken,
      relay:{token:0,state:0,sent:0,bytes:0,error:''},device:{kind:'gun',id:9,online:true,firmwareCode:413,lastFlashToken:snapshot().lastFlashToken},
      runningImage:{size:bytes.length,md5},memory:{heap:16000,maxBlock:15000,monitorBytes:4000}})};
    if(path==='/api/home'){
      const fields=new URLSearchParams(options.body),token=Number(fields.get('token')),id=Number(fields.get('id')),kind=fields.get('kind');
      calls.push({kind,id,token});const r={mainPlayer:9,mainTerm:7,token,id,kind,state:id===failedId?4:5,online:true,firmwareCode:413,lastFlashToken:token};records.set(token,r);
      if(lostReply)throw new ConnectionError('TIMEOUT','Lost dispatch receipt');return {status:202,text:JSON.stringify({...r,state:1})};
    }
    if(path.startsWith('/api/home?t='))return {status:200,text:JSON.stringify(records.get(Number(path.split('=')[1])))};
    if(path==='/api/relay?scope=1')return {status:200,text:JSON.stringify({mainPlayer:9,mainTerm:7})};
    throw new Error('Unexpected '+path);
  }});
  u.persistHome=async()=>{};u.selectedBuilds=async(_scope,_password,plan)=>({builds:plan.map(d=>({...d,firmwareCode:413,fingerprint:'0000000000000000'}))});u.probeBuilds=async(_scope,_password,ids,target=0)=>({builds:ids.map(id=>({kind:target?'target':'gun',id,firmwareCode:413,fingerprint:md5.slice(0,16)}))});
  return {u,calls,requests,homeServer,snapshot};
}
test('only home coordinator requests close connections while retaining options and callable binding',async()=>{
  const headers=Object.freeze({connection:'keep-alive',CONNECTION:'keep-alive','X-Probe':'nonce'});
  const config={mainPlayer:9,mainTerm:7},signal=new AbortController().signal,options={headers,method:'POST',body:'scope=9%2C7',signal};
  let seen,updater;updater=new HomeFleetUpdater({request:function(...args){assert.equal(this,updater);seen=args;return Promise.resolve({status:200});}});
  await updater.request(config,'/api/home',options);
  assert.equal(seen[0],config);assert.equal(seen[1],'/api/home');assert.equal(seen[2].body,options.body);assert.equal(seen[2].signal,signal);
  assert.deepEqual(seen[2].headers,{'X-Probe':'nonce',Connection:'close'});assert.equal(headers.connection,'keep-alive');
  const owner={};const bound=new HomeFleetUpdater({request:function(_config,_path,readOptions){assert.equal(this,owner);assert.equal(readOptions.headers.Connection,'close');}.bind(owner)});
  for(const path of ['/api/ota','/api/relay?scope=1','/api/builds?nonce=42&target=1','/api/home?t=123','/api/devices'])await bound.request(config,path);
  const ordinary=new UpdateCoordinator({request:function(_config,_path,readOptions){assert.equal(readOptions,undefined);}});
  await ordinary.request(config,'/api/devices');
});
async function finish(u){const end=Date.now()+3000;while(u.active()&&Date.now()<end)await new Promise(r=>setTimeout(r,2));assert.equal(u.active(),false,u.job?.error);}
test('home waves bound concurrency to three, verify each build and keep Main last',async()=>{
  const {u,calls,homeServer}=updaterFixture();let running=0,maximum=0;
  const wait=u.waitHome.bind(u);u.waitHome=async(...args)=>{running++;maximum=Math.max(maximum,running);try{await new Promise(r=>setTimeout(r,15));await wait(...args);}finally{running--;}};
  await u.start({transport:'home',confirmed:true,password:'private-test',expectedHostPlayer:9,expectedMainTerm:7,keys:['gun:9','target:1','target:2','target:3','target:4']});await finish(u);
  assert.equal(u.job.state,'complete',u.job.error);assert.equal(maximum,3);assert.deepEqual(calls.map(c=>c.id),[1,2,3,4,9]);assert.equal(homeServer.closed,true);
});
test('retry requires a fresh running-build identity and never resends an unavailable proof',async()=>{
  const {u,calls}=updaterFixture();
  u.job={jobId:10,state:'failed',transport:'home',hostPlayer:9,term:7,devices:[{kind:'target',id:1,state:'failed'}]};
  u.probeBuilds=async()=>({builds:[{kind:'target',id:1,firmwareCode:413,fingerprint:null}]});
  await assert.rejects(u.start({transport:'home',confirmed:true,password:'private-test',expectedHostPlayer:9,expectedMainTerm:7,keys:['target:1'],retryJobId:10}),{code:'BUILD_RECOVERY_UNVERIFIED'});
  assert.equal(calls.length,0);assert.equal(u.job.state,'failed');
});
test('a retry from an obsolete job cannot replace the current captured outcome',async()=>{
  const {u,calls}=updaterFixture();u.job={jobId:11,state:'failed',transport:'home',hostPlayer:9,term:7,devices:[{kind:'target',id:1,state:'failed'}]};
  await assert.rejects(u.start({transport:'home',confirmed:true,password:'private-test',expectedHostPlayer:9,expectedMainTerm:7,keys:['target:1'],retryJobId:10}),{code:'SOURCE_CHANGED'});
  assert.equal(calls.length,0);assert.equal(u.job.jobId,11);
});
test('a busy initial status read is bounded and retried without repeating any dispatch',async()=>{
  const {u,calls}=updaterFixture();const request=u.request;let busy=2;u.wait=async()=>{};
  u.request=(config,path,options)=>path==='/api/ota'&&busy-->0?Promise.resolve({status:503,text:''}):request(config,path,options);
  await u.start({transport:'home',confirmed:true,password:'private-test',expectedHostPlayer:9,expectedMainTerm:7,keys:['target:1']});await finish(u);
  assert.equal(u.job.state,'complete',u.job.error);assert.equal(calls.length,1);
});
test('a lost home dispatch reply is never resent; its exact journal/reboot/build proof can recover',async()=>{
  const {u,calls,requests}=updaterFixture({lostReply:true});await u.start({transport:'home',confirmed:true,password:'private-test',expectedHostPlayer:9,expectedMainTerm:7,keys:['target:1']});await finish(u);
  assert.equal(calls.length,1);assert.equal(u.job.state,'complete',u.job.error);assert.equal(u.job.devices[0].dispatchUnknown,true);
  assert.ok(requests.every(r=>r.options.headers.Connection==='close'));
  const posts=requests.filter(r=>r.options.method==='POST');assert.equal(posts.length,1);assert.equal(new URLSearchParams(posts[0].options.body).get('scope'),'9,7');
});
test('an explicit untouched RAM rejection may wait and repeat only after verifying the same Main',async()=>{
  const {u,calls}=updaterFixture();const request=u.request;let posts=0,scopes=0;u.wait=async()=>{};
  u.request=async(config,path,options)=>{
    if(path==='/api/home'&&++posts===1)return {status:503,text:JSON.stringify({error:{message:'Home dispatch memory busy; receiver untouched'},memory:{heap:12000,required:12422,largeSnapshot:false}})};
    if(path==='/api/ota'&&posts)++scopes;
    return request(config,path,options);
  };
  await u.start({transport:'home',confirmed:true,password:'private-test',expectedHostPlayer:9,expectedMainTerm:7,keys:['target:1']});await finish(u);
  assert.equal(u.job.state,'complete',u.job.error);assert.equal(posts,2);assert.equal(scopes,1);assert.equal(calls.length,1);
});
test('a lost reply after a RAM rejection remains unknown and is not treated as the earlier rejection',async()=>{
  const {u,calls}=updaterFixture();const request=u.request;let posts=0;u.wait=async()=>{};
  u.request=async(config,path,options)=>{
    if(path==='/api/home'){
      if(++posts===1)return {status:503,text:JSON.stringify({error:{message:'Home dispatch memory busy; receiver untouched'},memory:{heap:12000,required:12422,largeSnapshot:false}})};
      await request(config,path,options);throw new ConnectionError('TIMEOUT','Lost accepted reply');
    }
    return request(config,path,options);
  };
  await u.start({transport:'home',confirmed:true,password:'private-test',expectedHostPlayer:9,expectedMainTerm:7,keys:['target:1']});await finish(u);
  assert.equal(u.job.state,'complete',u.job.error);assert.equal(posts,2);assert.equal(calls.length,1);assert.equal(u.job.devices[0].dispatchUnknown,true);
});
test('a missing post-reboot build gets one fresh identity attempt without another image dispatch',async()=>{
  const {u,calls}=updaterFixture();const probe=u.probeBuilds;let attempts=0;u.wait=async()=>{};
  u.probeBuilds=(...args)=>++attempts===1?Promise.resolve({builds:[{kind:'target',id:1,firmwareCode:413,fingerprint:null}]}):probe(...args);
  await u.start({transport:'home',confirmed:true,password:'private-test',expectedHostPlayer:9,expectedMainTerm:7,keys:['target:1']});await finish(u);
  assert.equal(u.job.state,'complete',u.job.error);assert.equal(attempts,2);assert.equal(calls.length,1);
});
test('a different installed build fails immediately rather than retrying or reflashing',async()=>{
  const {u,calls}=updaterFixture();let attempts=0;u.probeBuilds=async()=>{++attempts;return {builds:[{kind:'target',id:1,firmwareCode:413,fingerprint:'0123456789abcdef'}]};};
  await u.start({transport:'home',confirmed:true,password:'private-test',expectedHostPlayer:9,expectedMainTerm:7,keys:['target:1']});await finish(u);
  assert.equal(u.job.state,'failed');assert.match(u.job.error,/differs/);assert.equal(attempts,1);assert.equal(calls.length,1);
});
test('a missing dispatch record remains unknown for its bound without closing the server or repeating the POST',async()=>{
  const {u,calls,homeServer}=updaterFixture({lostReply:true});let clock=0;
  const request=u.request;u.now=()=>clock;u.wait=async()=>{assert.equal(homeServer.closed,false);clock+=180000;};
  u.request=async(config,path,options)=>path.startsWith('/api/home?t=')?{status:200,text:JSON.stringify({mainPlayer:9,mainTerm:7,token:Number(path.split('=')[1]),state:0,id:0,kind:'target'})}:request(config,path,options);
  await u.start({transport:'home',confirmed:true,password:'private-test',expectedHostPlayer:9,expectedMainTerm:7,keys:['target:1']});await finish(u);
  assert.equal(calls.length,1);assert.equal(u.job.state,'failed');assert.match(u.job.error,/No exact post-reboot proof/);assert.equal(homeServer.closed,true);
});
test('one receiver failure settles its wave, continues other waves and updates Main last without replay',async()=>{
  const {u,calls}=updaterFixture({failedId:2});await u.start({transport:'home',confirmed:true,password:'private-test',expectedHostPlayer:9,expectedMainTerm:7,keys:['target:1','target:2','target:3','target:4','gun:9']});await finish(u);
  assert.equal(u.job.state,'failed');assert.deepEqual(calls.map(c=>c.id),[1,2,3,4,9]);
  assert.equal(u.job.devices.find(d=>d.id===2).state,'failed');
  for(const id of [1,3,4,9])assert.equal(u.job.devices.find(d=>d.id===id).state,'complete');
  assert.equal(calls.filter(d=>d.id===2).length,1);assert.match(u.job.error,/1 device update.*not confirmed/);
});
test('a missing current-target reply gets one fresh probe, then skips without dispatch when it matches',async()=>{
  const {u,calls}=updaterFixture(),probe=u.probeBuilds,counts=new Map();u.selectedBuilds=UpdateCoordinator.prototype.selectedBuilds.bind(u);
  u.probeBuilds=async(...args)=>{const result=await probe(...args),target=args[3];counts.set(target,(counts.get(target)??0)+1);
    if(target===1&&counts.get(target)===1)result.builds[0].fingerprint=null;return result;};
  await u.start({transport:'home',confirmed:true,password:'private-test',expectedHostPlayer:9,expectedMainTerm:7,keys:['target:1','target:2','gun:9']});await finish(u);
  assert.equal(u.job.state,'complete');assert.equal(counts.get(1),2);assert.equal(counts.get(2),1);assert.equal(calls.length,0);
  assert.ok(u.job.devices.every(d=>d.state==='skipped'));
});
test('persistently unknown current builds never reflash across repeated launches, while a changed peer still updates',async()=>{
  const {u,calls}=updaterFixture(),probe=u.probeBuilds;u.selectedBuilds=UpdateCoordinator.prototype.selectedBuilds.bind(u);
  u.probeBuilds=async(...args)=>{const result=await probe(...args);if(args[3]===1)result.builds[0].fingerprint=null;if(args[3]===3)result.builds[0].fingerprint='0000000000000000';return result;};
  // The changed build at the same release remains a legitimate explicit update.
  const verify=u.waitHome.bind(u);u.waitHome=async(...args)=>{await verify(...args);u.probeBuilds=async(...a)=>{const r=await probe(...a);if(a[3]===1)r.builds[0].fingerprint=null;return r;};};
  await u.start({transport:'home',confirmed:true,password:'private-test',expectedHostPlayer:9,expectedMainTerm:7,keys:['target:1','target:2','target:3','gun:9']});await finish(u);
  assert.equal(u.job.state,'failed');assert.deepEqual(calls.map(d=>d.id),[3]);assert.equal(u.job.devices.find(d=>d.id===1).state,'failed');assert.match(u.job.devices.find(d=>d.id===1).error,/not resent/);
  assert.equal(u.job.devices.find(d=>d.id===3).state,'complete');
  await u.start({transport:'home',confirmed:true,password:'private-test',expectedHostPlayer:9,expectedMainTerm:7,keys:['target:1','target:2']});await finish(u);
  assert.equal(u.job.state,'failed');assert.deepEqual(calls.map(d=>d.id),[3]);assert.equal(u.job.devices.find(d=>d.id===2).state,'skipped');
});
test('a missing current-gun fingerprint is replaced by the fresh retry rather than leaving the old null first',async()=>{
  const {u,calls}=updaterFixture(),probe=u.probeBuilds;u.selectedBuilds=UpdateCoordinator.prototype.selectedBuilds.bind(u);let count=0;
  u.probeBuilds=async(...args)=>{const r=await probe(...args);if(++count===1)r.builds[0].fingerprint=null;return r;};
  await u.start({transport:'home',confirmed:true,password:'private-test',expectedHostPlayer:9,expectedMainTerm:7,keys:['gun:9']});await finish(u);
  assert.equal(count,2);assert.equal(u.job.state,'complete');assert.equal(u.job.devices[0].state,'skipped');assert.equal(calls.length,0);
});
test('an explicitly rejected receiver does not skip the rest of its wave',async()=>{
  const {u,calls}=updaterFixture();const request=u.request;let rejected=0;
  u.request=async(c,path,options)=>path==='/api/home'&&new URLSearchParams(options.body).get('id')==='2'?(++rejected,{status:409,text:'Receiver busy'}):request(c,path,options);
  await u.start({transport:'home',confirmed:true,password:'private-test',expectedHostPlayer:9,expectedMainTerm:7,keys:['target:1','target:2','target:3','target:4','gun:9']});await finish(u);
  assert.equal(rejected,1);assert.deepEqual(calls.map(d=>d.id),[1,3,4,9]);assert.equal(u.job.state,'failed');
  assert.equal(u.job.devices.find(d=>d.id===2).state,'failed');for(const id of [1,3,4,9])assert.equal(u.job.devices.find(d=>d.id===id).state,'complete');
});
test('a build-proof failure is isolated and never resends that device firmware',async()=>{
  const {u,calls}=updaterFixture(),probe=u.probeBuilds;
  u.probeBuilds=async(...args)=>{const result=await probe(...args);if(args[3]===1)result.builds[0].fingerprint='0000000000000000';return result;};
  await u.start({transport:'home',confirmed:true,password:'private-test',expectedHostPlayer:9,expectedMainTerm:7,keys:['target:1','target:2','target:3','target:4','gun:9']});await finish(u);
  assert.equal(u.job.state,'failed');assert.deepEqual(calls.map(d=>d.id),[1,2,3,4,9]);assert.equal(u.job.devices.find(d=>d.id===1).state,'failed');
  for(const id of [2,3,4,9])assert.equal(u.job.devices.find(d=>d.id===id).state,'complete');
});
test('a global source change still cancels later dispatches after settling accepted pulls',async()=>{
  const {u,calls,homeServer}=updaterFixture(),dispatch=u.dispatchHome.bind(u);
  u.dispatchHome=async(device,...args)=>{if(device.id===2)throw new ConnectionError('SOURCE_CHANGED','Main changed');return dispatch(device,...args);};
  await u.start({transport:'home',confirmed:true,password:'private-test',expectedHostPlayer:9,expectedMainTerm:7,keys:['target:1','target:2','target:3','target:4','gun:9']});await finish(u);
  assert.deepEqual(calls.map(d=>d.id),[1]);assert.equal(u.job.state,'failed');assert.match(u.job.error,/Main changed/);
  for(const id of [3,4,9])assert.equal(u.job.devices.find(d=>d.id===id).state,'cancelled');assert.equal(homeServer.closed,true);
});
test('Stop during a wave verifies accepted devices but cancels untouched ones without replay',async()=>{
  const {u,calls}=updaterFixture(),dispatch=u.dispatchHome.bind(u);
  u.dispatchHome=async(...args)=>{const transfer=await dispatch(...args);u.stopRequested=true;return transfer;};
  await u.start({transport:'home',confirmed:true,password:'private-test',expectedHostPlayer:9,expectedMainTerm:7,keys:['target:1','target:2','target:3','target:4','gun:9']});await finish(u);
  assert.deepEqual(calls.map(d=>d.id),[1]);assert.equal(u.job.state,'cancelled');assert.equal(u.job.devices.find(d=>d.id===1).state,'complete');
  for(const id of [2,3,4,9])assert.equal(u.job.devices.find(d=>d.id===id).state,'cancelled');
});
test('failed job proofs cannot release an active pull or close its image server early',async()=>{
  const {u,homeServer}=updaterFixture({failedId:1});let draining=0;
  u.waitHome=async(device,_image,transfer)=>{transfer.state='uploading';throw new ConnectionError('HOME_OTA_FAILED','Failed job proof');};
  u.wait=async()=>{assert.equal(homeServer.closed,false);for(const transfer of homeServer.jobs.values())if(transfer.state==='uploading'){transfer.state='failed';++draining;}};
  await u.start({transport:'home',confirmed:true,password:'private-test',expectedHostPlayer:9,expectedMainTerm:7,keys:['target:1','target:2']});await finish(u);
  assert.equal(u.job.state,'failed');assert.equal(draining,2);assert.equal(homeServer.closed,true);
});
test('direct preflight rejects stale Main scope and active testing before opening a server/dispatch',async()=>{
  const {u,calls,homeServer}=updaterFixture();await assert.rejects(u.start({transport:'home',confirmed:true,password:'private-test',expectedHostPlayer:9,expectedMainTerm:8,keys:['target:1']}),{code:'SOURCE_CHANGED'});
  assert.equal(calls.length,0);assert.equal(homeServer.jobs.size,0);
  const testing=updaterFixture({testMode:true});await assert.rejects(testing.u.start({transport:'home',confirmed:true,password:'private-test',expectedHostPlayer:9,expectedMainTerm:7,keys:['target:1']}),/Stop independent testing/);
  assert.equal(testing.calls.length,0);
  const old=updaterFixture({migrated:false});await assert.rejects(old.u.start({transport:'home',confirmed:true,password:'private-test',expectedHostPlayer:9,expectedMainTerm:7,keys:['target:1']}),/checked USB installation first/);
  assert.equal(old.calls.length,0);assert.equal(old.homeServer.jobs.size,0);
});
