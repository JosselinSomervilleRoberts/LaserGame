import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {FleetUpdater} from '../scripts/fleet-updater.mjs';
import {decodeBuilds,BUILDS_MIME} from '../scripts/build-wire.mjs';
import {requestHost} from '../scripts/real-source.mjs';
const image=Buffer.alloc(4096,233),md5=createHash('md5').update(image).digest('hex'),tag=md5.slice(0,16);
function frame(nonce=7){const b=Buffer.alloc(52);b.write('LGB');b[3]=1;b[4]=b[5]=2;b[6]=2;b.writeUInt32LE(7,8);b.writeUInt16LE(nonce,12);
  for(const [i,id] of [2,3].entries()){const at=16+i*16;b[at]=1;b[at+1]=id;b.writeUInt16LE(403,at+2);b.writeUInt32LE(i?0xffffffff:0,at+4);if(!i)Buffer.from(tag,'hex').copy(b,at+8);}
  let crc=0xffffffff;for(const x of b.subarray(0,-4)){crc^=x;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}b.writeUInt32LE(~crc>>>0,b.length-4);return b;
}
test('build wire retains nonce, CRC and unknown identities without changing LGM4',()=>{
  const d=decodeBuilds(frame());assert.equal(d.requestId,7);assert.equal(d.builds[0].fingerprint,tag);assert.equal(d.builds[1].fingerprint,null);
  for(const mutate of [b=>b[14]=1,b=>b[6]=10,b=>b[8]=0,b=>b[25]^=1]){const b=frame();mutate(b);assert.throws(()=>decodeBuilds(b));}
  assert.throws(()=>decodeBuilds(frame().subarray(0,-1)));
});
function harness({current=true,wrongNonce=false,wrongScope=false,running=true,buildSupport=true,loseFirstBuild=false,wrongInstalled=false,storageReady=true,initError='',journalError=false,memoryFirst=false,memoryAlways=false}={}){
  let token=90,updated=false,lostNonce=0,mounted=storageReady,initializing=false,receiving=false,offset=0,cached=false,dispatches=0;const posts=[],gets=[];
  const board=id=>({kind:'gun',id,online:true,statusFresh:true,protocol:5,firmwareCode:403,updateReady:true,sharedUpdateReady:true,controlReady:true,playing:false});
  const devices=[board(2),board(3)];
  const report=()=>({mainPlayer:2,mainTerm:7,lastFlashToken:90,binaryCache:true,buildIdentity:buildSupport,buildNonce:5,dispatchImageGuard:true,runningImageRelay:running,runningImage:running?{size:image.length,md5}:null,cachedImages:{gun:cached?{size:image.length,md5}:null,target:storageReady?{size:image.length,md5}:null},cache:{receiving,initializing,received:offset,total:receiving||cached?image.length:0,error:initError},relay:{token,state:5,sent:0,bytes:0,error:''},device:{kind:'gun',id:updated?3:2,online:true,firmwareCode:403,lastFlashToken:token}});
  const updater=new FleetUpdater({binary:()=>true,wait:async()=>{},image:()=>({path:'gun',firmwareCode:403,buildIdentity:true}),read:()=>image,request:async(config,path,options)=>{
    if(!options){gets.push(path);if(path==='/api/devices')return {status:200,text:JSON.stringify({hostPlayer:2,mainPlayer:2,mainTerm:7,lastFlashToken:90,devices,relay:report().relay})};
      if(path==='/api/relay'){if(initializing&&!initError){mounted=true;initializing=false;receiving=true;}return {status:200,text:JSON.stringify(report())};}
      assert.ok(path.startsWith('/api/builds?nonce='));assert.equal(config.password,'test-password');const nonce=Number(new URLSearchParams(path.split('?')[1]).get('nonce'));
      if(updated&&loseFirstBuild&&!lostNonce)lostNonce=nonce;
      return {status:200,text:JSON.stringify({hostPlayer:2,mainPlayer:2,mainTerm:wrongScope?8:7,requestId:wrongNonce?nonce+1:nonce,builds:devices.map(d=>{const known=d.id===2||current||updated&&nonce!==lostNonce;return {kind:'gun',id:d.id,firmwareCode:403,fingerprint:known?(updated&&d.id===3&&wrongInstalled?'0123456789abcdef':tag):null,ageMs:known?0:null};})})};
    }
    posts.push({path,body:options.body});assert.equal(config.password,'test-password');
    if(path==='/api/blob'){assert.ok(mounted&&receiving);assert.equal(Number(options.headers['X-LaserGame-Offset']),offset);assert.ok(Buffer.isBuffer(options.body));offset+=options.body.length;return {status:200,text:JSON.stringify({received:offset})};}
    const fields=new URLSearchParams(options.body);
    if(path==='/api/image'){
      if(fields.has('kind')){assert.equal(fields.get('kind'),'gun');assert.equal(Number(fields.get('size')),image.length);assert.equal(fields.get('md5'),md5);initializing=!mounted;receiving=mounted;return {status:200,text:JSON.stringify({initializing})};}
      if(fields.get('action')==='abort'){initializing=receiving=false;return {status:200,text:'{}'};}
      assert.equal(fields.get('action'),'finish');assert.equal(offset,image.length);assert.ok(mounted);receiving=false;cached=true;return {status:200,text:'{"cached":true}'};
    }
    assert.equal(path,'/api/dispatch');assert.equal(fields.get('id'),'3');assert.equal(fields.get('md5'),md5);dispatches++;
    if(memoryAlways||memoryFirst&&dispatches===1)return {status:503,text:'{"error":{"message":"Relay memory busy; wait for status response"}}'};
    if(!mounted||journalError)return {status:503,text:'{"error":{"message":"Cannot journal update job"}}'};
    token=101;updated=true;return {status:202,text:JSON.stringify({kind:'gun',id:3,token})};
  }});
  return {updater,posts,gets};
}
async function finish(u){for(let i=0;i<300&&u.active();i++)await new Promise(r=>setImmediate(r));assert.equal(u.active(),false);}
test('matching current Main and receiver are skipped before any image or dispatch write',async()=>{
  const h=harness();await h.updater.start({keys:['gun:2','gun:3'],confirmed:true,password:'test-password'});await finish(h.updater);
  assert.equal(h.updater.status().state,'complete');assert.deepEqual(h.updater.status().devices.map(d=>d.state),['skipped','skipped']);assert.deepEqual(h.posts,[]);
});
test('same version without matching build is updated from Main running flash, not recopied or reflashing Main',async()=>{
  const h=harness({current:false});await h.updater.start({keys:['gun:2','gun:3'],confirmed:true,password:'test-password'});await finish(h.updater);
  assert.equal(h.updater.status().state,'complete');assert.equal(h.posts.length,1);assert.equal(h.updater.status().cache.source,'running');assert.equal(h.updater.status().cache.copiedBytes,0);
});
test('a first-time Main prepares update storage before reusing its running image or dispatching',async()=>{
  const h=harness({current:false,storageReady:false});await h.updater.start({keys:['gun:3'],confirmed:true,password:'test-password'});await finish(h.updater);
  assert.equal(h.updater.status().state,'complete',h.updater.status().error);
  assert.deepEqual(h.posts.map(p=>p.path),['/api/image',...Array(4).fill('/api/blob'),'/api/image','/api/dispatch']);
  assert.equal(h.updater.status().cache.copiedBytes,image.length);
  assert.equal(h.posts.filter(p=>p.path==='/api/dispatch').length,1);
});
test('unknown nonempty Main storage stops before receiver dispatch without a blind format or replay',async()=>{
  const message='Cache storage is not blank; recover files before initializing';
  const h=harness({current:false,storageReady:false,initError:message});await h.updater.start({keys:['gun:3'],confirmed:true,password:'test-password'});await finish(h.updater);
  assert.equal(h.updater.status().state,'failed');assert.match(h.updater.status().error,/not blank/);
  assert.deepEqual(h.posts.map(p=>p.path),['/api/image','/api/image']);
  assert.equal(new URLSearchParams(h.posts[1].body).get('action'),'abort');
});
test('journal failures name Main flash storage, never keep a stale RAM-wait label or retry dispatch',async()=>{
  for(const memoryFirst of [false,true]){
    const h=harness({current:false,journalError:true,memoryFirst});await h.updater.start({keys:['gun:3'],confirmed:true,password:'test-password'});await finish(h.updater);
    const job=h.updater.status();assert.equal(job.state,'failed');assert.equal(job.errorCode,'UPDATE_STORAGE_UNAVAILABLE');
    assert.match(job.error,/Main Gun 2.*flash storage/);assert.match(job.error,/Gun 3 was not dispatched/);assert.match(job.error,/not a RAM error/);
    assert.equal(job.devices[0].error,job.error);assert.equal(job.waitReason,undefined);
    assert.equal(h.posts.filter(p=>p.path==='/api/dispatch').length,memoryFirst?2:1);
  }
});
test('real RAM contention remains bounded and distinct from flash-storage failure',async()=>{
  const h=harness({current:false,memoryAlways:true});await h.updater.start({keys:['gun:3'],confirmed:true,password:'test-password'});await finish(h.updater);
  const job=h.updater.status();assert.equal(job.state,'failed');assert.equal(job.errorCode,'UPDATE_MEMORY_BUSY');
  assert.match(job.error,/Main Gun 2.*update RAM/);assert.match(job.error,/No receiver was dispatched/);
  assert.equal(job.waitReason,undefined);assert.equal(h.posts.filter(p=>p.path==='/api/dispatch').length,60);
});
test('restoring an old journal failure improves its message without changing the captured outcome or issuing requests',()=>{
  const previous={state:'failed',hostPlayer:4,term:12,index:0,error:'Cannot journal update job',waitReason:'Waiting for Main RAM/status response',devices:[{kind:'gun',id:5,state:'failed',error:'Cannot journal update job'}]};
  const updater=new FleetUpdater({initialJob:previous,request:()=>assert.fail('Restoration must not send requests')});
  assert.equal(updater.active(),false);assert.equal(updater.job.errorCode,'UPDATE_STORAGE_UNAVAILABLE');
  assert.match(updater.job.error,/Main Gun 4.*flash storage/);assert.match(updater.job.error,/Gun 5 was not dispatched/);
  assert.equal(updater.job.waitReason,undefined);assert.equal(previous.error,'Cannot journal update job');
});
test('wrong nonce/scope preflight cannot create an active job or write firmware',async()=>{
  for(const options of [{wrongNonce:true},{wrongScope:true}]){const h=harness(options);await assert.rejects(h.updater.start({keys:['gun:2'],confirmed:true,password:'test-password'}));assert.equal(h.updater.active(),false);assert.equal(h.posts.length,0);}
});
test('a reboot-invalidated build probe retries identity once, without resending firmware',async()=>{
  const h=harness({current:false,loseFirstBuild:true});await h.updater.start({keys:['gun:3'],confirmed:true,password:'test-password'});await finish(h.updater);
  assert.equal(h.updater.status().state,'complete');assert.equal(h.posts.length,1);
  assert.ok(new Set(h.gets.filter(p=>p.includes('?nonce='))).size>=3);
});
test('a genuinely wrong installed build fails verification without retrying the write',async()=>{
  const h=harness({current:false,wrongInstalled:true});await h.updater.start({keys:['gun:3'],confirmed:true,password:'test-password'});await finish(h.updater);
  assert.equal(h.updater.status().state,'failed');assert.equal(h.updater.status().failedPhase,'verifying');assert.equal(h.posts.length,1);assert.match(h.updater.status().error,/Installed build differs/);
});
test('normal batches reuse verified retained cache, without pretending an image was transferred',async()=>{
  const h=harness();h.updater.job={hostPlayer:2,term:7,devices:[{kind:'gun',id:3,state:'queued'}],state:'caching'};h.updater.updateDevice=async i=>{h.updater.job.devices[i].state='complete';};
  h.updater.request=async(config,path)=>{assert.equal(path,'/api/relay');return {status:200,text:JSON.stringify({mainPlayer:2,mainTerm:7,lastFlashToken:0,relay:{token:0,state:0,sent:0,bytes:0,error:''},device:null,binaryCache:true,dispatchImageGuard:true,cache:{receiving:false,initializing:false,received:0,total:0,error:''},cachedImages:{gun:{size:image.length,md5},target:null}})};};
  await h.updater.run('test-password',[{kind:'gun',bytes:image,md5,firmwareCode:403}]);assert.equal(h.updater.status().state,'complete');assert.equal(h.updater.status().cache.source,'cache');assert.equal(h.updater.status().cache.copiedBytes,0);
});
test('native cache requests use exact binary length and complete bounded responses',async t=>{
  const server=createServer((req,res)=>{const chunks=[];req.on('data',b=>chunks.push(b));req.on('end',()=>{assert.equal(req.headers['content-length'],'1024');assert.equal(req.headers['accept-encoding'],undefined);assert.equal(req.headers['connection'],'close');assert.ok(req.headers.authorization);assert.equal(Buffer.concat(chunks).length,1024);res.end('{"received":1024}');});});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
  const r=await requestHost({origin:'http://127.0.0.1:'+server.address().port,password:'test-password'},'/api/blob',{method:'POST',body:Buffer.alloc(1024),headers:{'Content-Type':'application/octet-stream'}});assert.equal(r.status,200);assert.equal(JSON.parse(r.text).received,1024);
});
