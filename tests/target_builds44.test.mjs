import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdirSync} from 'node:fs';
import {FleetUpdater} from '../scripts/fleet-updater.mjs';
import {decodeBuilds} from '../scripts/build-wire.mjs';
import {crc32} from '../web/control-wire.mjs';
const image=Buffer.alloc(4096,233),md5=createHash('md5').update(image).digest('hex');
test('target build wire accepts target 254, distinguishes gun/target IDs and rejects malformed identities',()=>{
  const bytes=Buffer.alloc(36);bytes.write('LGB');bytes[3]=1;bytes[4]=bytes[5]=9;bytes[6]=1;bytes.writeUInt32LE(8,8);bytes.writeUInt16LE(7,12);
  bytes[16]=2;bytes[17]=254;bytes.writeUInt16LE(404,18);Buffer.from(md5.slice(0,16),'hex').copy(bytes,24);bytes.writeUInt32LE(crc32(bytes.subarray(0,-4)),32);
  assert.equal(decodeBuilds(bytes).builds[0].kind,'target');assert.equal(decodeBuilds(bytes).builds[0].id,254);
  for(const [at,value]of [[16,3],[17,0],[17,255]]){const bad=Buffer.from(bytes);bad[at]=value;bad.writeUInt32LE(crc32(bad.subarray(0,-4)),32);assert.throws(()=>decodeBuilds(bad));}
});
test('target reply must match the selected sender/nonce/version, expires across wrap and cannot refresh presence',()=>{
  mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-Ilib/LaserGame','-o','.build/test_target_build','-'],{input:`
#include <cassert>
#include "fleet.h"
using namespace lasergame;
int main(){Fleet f;Mac target=gunMac(1);target.bytes[4]=0x50;Mac wrong=target;wrong.bytes[5]=2;
 f.receive(target,Packet(Telemetry,0),1000);f.receive(target,Packet(Firmware,404),1000);f.buildTargetId=1;
 auto& b=f.targetBuild;b.pending=true;b.nonce=7;b.firmware=404;b.probeAt=1000;
 Packet reply(BuildIdentity,0x67452301);reply.term=0xefcdab89;reply.inSession(7);f.receive(wrong,reply,1100);assert(!b.fingerprint);
 reply.inSession(8);f.receive(target,reply,1100);assert(!b.fingerprint);reply.inSession(7);f.receive(target,reply,1100);assert(b.fingerprint&&!b.pending&&f.find(target)->lastSeen==1000);
 f.receive(target,Packet(Uptime,100),1200);f.receive(target,Packet(Uptime,1),1300);assert(!b.fingerprint);
 f.receive(target,Packet(Telemetry,0),UINT32_MAX-100);b.pending=true;b.nonce=9;b.firmware=404;b.probeAt=UINT32_MAX-100;
 reply.inSession(9);f.receive(target,reply,100);assert(b.fingerprint);f.receive(target,Packet(Firmware,405),200);assert(!b.fingerprint);
 b.pending=true;b.nonce=10;b.firmware=405;b.probeAt=200;reply.inSession(10);f.receive(target,reply,3200);assert(!b.fingerprint);
}`});execFileSync('.build/test_target_build');
});
function harness({current=true,unknown=false,wrongTarget=false,wrongNonce=false,older=false,support=true}={}){
  const posts=[],gets=[],devices=[{kind:'gun',id:9,firmwareCode:404},...([1,2].map(id=>({kind:'target',id,firmwareCode:older?403:404})))].map(d=>({...d,online:true,statusFresh:true,protocol:5,updateReady:true,sharedUpdateReady:true,controlReady:true,playing:false}));
  const report={mainPlayer:9,mainTerm:8,lastFlashToken:90,binaryCache:true,buildIdentity:true,targetBuildIdentity:support,buildNonce:5,dispatchImageGuard:true,runningImageRelay:true,runningImage:null,cachedImages:{gun:null,target:null},cache:{receiving:false,initializing:false,received:0,total:0,error:''},relay:{token:90,state:5,sent:0,bytes:0,error:''},device:{kind:'gun',id:9,online:true,firmwareCode:404,lastFlashToken:90}};
  const updater=new FleetUpdater({wait:async()=>{},image:()=>({path:'target',firmwareCode:404,buildIdentity:true}),read:()=>image,request:async(config,path,options)=>{
    if(options){posts.push(path);throw new Error('Unexpected firmware mutation');}gets.push(path);
    if(path==='/api/devices')return {status:200,text:JSON.stringify({hostPlayer:9,mainPlayer:9,mainTerm:8,devices})};
    if(path==='/api/relay')return {status:200,text:JSON.stringify(report)};
    const query=new URLSearchParams(path.split('?')[1]),nonce=Number(query.get('nonce')),id=Number(query.get('target'));assert.ok(id===1||id===2);assert.equal(config.password,'test-password');
    return {status:200,text:JSON.stringify({hostPlayer:9,mainPlayer:9,mainTerm:8,requestId:wrongNonce?nonce+1:nonce,builds:[{kind:'target',id:wrongTarget?id+1:id,firmwareCode:404,fingerprint:unknown?null:current?md5.slice(0,16):'0123456789abcdef',ageMs:unknown?null:0}]})};
  }});
  updater.run=async()=>{updater.job.state='complete';};return {updater,gets,posts};
}
test('exact current targets are only verified, with zero cache or dispatch writes',async()=>{
  const h=harness();await h.updater.start({keys:['target:1','target:2'],confirmed:true,password:'test-password'});
  assert.deepEqual(h.updater.status().devices.map(d=>d.state),['skipped','skipped']);assert.deepEqual(h.posts,[]);assert.equal(h.gets.filter(p=>p.includes('&target=')).length,2);
});
test('same target version without matching build is never skipped; an older version needs no probe timeout',async()=>{
  for(const options of [{current:false},{unknown:true},{older:true}]){const h=harness(options);await h.updater.start({keys:['target:1'],confirmed:true,password:'test-password'});assert.equal(h.updater.status().devices[0].state,'queued');if(options.older)assert.ok(!h.gets.some(p=>p.includes('/api/builds')));}
});
test('wrong target/nonce and an old Main stop preflight without silently adding Main or writing firmware',async()=>{
  for(const options of [{wrongTarget:true},{wrongNonce:true},{support:false}]){const h=harness(options);await assert.rejects(h.updater.start({keys:['target:1'],confirmed:true,password:'test-password'}));assert.equal(h.updater.active(),false);assert.deepEqual(h.posts,[]);}
});
