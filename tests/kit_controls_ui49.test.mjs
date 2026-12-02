import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createServer} from 'node:http';
import {namedCommand,decodeCommand,crc32} from '../web/control-wire.mjs';
import {createDemoSource} from '../web/demo.mjs';
import {targetKits,gunLabel} from '../web/model.mjs';
import {createPreviewServer} from '../scripts/preview.mjs';
import {decodeMonitor} from '../scripts/monitor-wire.mjs';

const source=readFileSync('web/app.js','utf8');
function block(name){const at=source.indexOf('function '+name+'(');assert.ok(at>=0,name);const start=source.lastIndexOf('async ',at)===at-6?at-6:at;let depth=0;const brace=source.indexOf('{',at);for(let end=brace;end<source.length;end++){if(source[end]==='{')depth++;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}assert.fail(name);}
const gun=(id,extra={})=>({kind:'gun',id,online:true,statusFresh:true,protocol:5,firmwareCode:409,kitControls49:true,playing:0,...extra});
const target=(id,sibling,extra={})=>({kind:'target',id,sibling,online:true,statusFresh:true,protocol:5,firmwareCode:409,kitControls49:true,...extra});
function context(extra={}){
  const elements=new Map(),calls=[];let clock=0;
  const c={devices:[gun(1),gun(2),target(5,6,{position:'Front'}),target(6,5,{position:'Back'})],meta:{mainPlayer:1,mainTerm:12,meta:{gameEnded:true}},generation:0,dataMode:'real',settingsPlayer:2,busy:false,targetKits,gunLabel,
    byId:id=>{if(!elements.has(id))elements.set(id,{disabled:false,textContent:'',style:{},value:''});return elements.get(id);},confirm:()=>true,render(){},loadSourceHint:async()=>{},AbortSignal,
    Date:{now:()=>clock},setTimeout:(resolve,delay)=>{clock+=delay;resolve();},Promise,sourceInfo:null,currentView:'scores',feedHealthy:true,canConfigure42:()=>true,
    requestPacked:async(kind,parameters)=>{calls.push({kind,parameters});return {status:200,revision:kind==='makeMain'?13:1};},...extra};
  vm.createContext(c);vm.runInContext(['maintenanceStopped','maintenanceFirmwareFloor','kitResetPlan','maintenanceScopeCurrent','mainFollowReport','updateKitMaintenanceAccess','resetKitStatus','resetAllKits','makeSelectedMain'].map(block).join('\n'),c);
  return {c,elements,calls,setClock:value=>{clock=value;}};
}
test('maintenance commands are LGC4-only, exact-scoped and validate target identity/hue/revision',()=>{
  const args={version:4,mainPlayer:4,mainTerm:12,requestId:123};
  const reset=decodeCommand(namedCommand('resetDevice',{...args,deviceKind:'target',deviceId:254,hue:240}));assert.equal(reset.operation,15);assert.equal(reset.target,0);assert.deepEqual([...reset.payload],[2,254,240]);assert.equal(reset.mainTerm,12);
  const main=decodeCommand(namedCommand('makeMain',{...args,player:15}));assert.equal(main.operation,16);assert.equal(main.target,15);assert.equal(main.payload.length,0);
  for(const invalid of [{version:3},{deviceKind:'gun',deviceId:16},{deviceId:0},{deviceId:255},{hue:1},{hue:256},{expectedRevision:1}])assert.throws(()=>namedCommand('resetDevice',{...args,deviceKind:'target',deviceId:5,hue:16,...invalid}));
  const bad=namedCommand('resetDevice',{...args,deviceKind:'target',deviceId:5,hue:16});bad[21]=3;new DataView(bad.buffer).setUint32(bad.length-4,crc32(bad.subarray(0,-4)),true);assert.throws(()=>decodeCommand(bad));
  for(const invalid of [{version:3},{player:0},{player:16},{expectedRevision:1}])assert.throws(()=>namedCommand('makeMain',{...args,player:2,...invalid}));
});
test('new kit capability uses only current record bit0 and requires a fresh Main',()=>{
  const fixture=name=>Buffer.from(readFileSync('tests/fixtures/'+name+'.hex','utf8').trim(),'hex'),seal=b=>b.writeUInt32LE(crc32(b.subarray(0,-4)),b.length-4);
  const bytes=fixture('monitor-v5-48-score-fresh-ended');bytes.writeUInt16LE(409,14);seal(bytes);
  const original=decodeMonitor(bytes),index=original.devices.findIndex(d=>d.kind==='gun'&&d.id===original.mainPlayer),at=168+index*96;
  assert.equal(original.kitControls49,undefined);bytes[at+3]=1;seal(bytes);const marked=decodeMonitor(bytes);assert.equal(marked.kitControls49,true);assert.equal(marked.devices[index].kitControls49,true);
  const invalid=Buffer.from(bytes);invalid[at+3]=2;seal(invalid);assert.throws(()=>decodeMonitor(invalid));
  const legacy=fixture('monitor-v4-40-score-fresh-ended');legacy[168+3]=1;seal(legacy);assert.throws(()=>decodeMonitor(legacy));
});
test('reset plan uses complete physical pairs, legal unique hues, and Main last without mutating reports',()=>{
  const {c}=context(),equipment=[gun(15),gun(2),target(42,7,{position:'Back'}),target(7,42,{position:'Front'}),target(5,6,{position:'Front'}),target(6,5,{position:'Back'})],before=structuredClone(equipment);
  const plan=Array.from(c.kitResetPlan(equipment,15));assert.deepEqual(equipment,before);assert.equal(plan.at(-1).deviceId,15);assert.equal(plan.at(-1).deviceKind,'gun');
  const hues=plan.filter(d=>d.deviceKind==='target');assert.equal(hues.find(d=>d.deviceId===5).hue,hues.find(d=>d.deviceId===6).hue);assert.equal(hues.find(d=>d.deviceId===7).hue,hues.find(d=>d.deviceId===42).hue);assert.notEqual(hues[0].hue,hues[2].hue);assert(plan.every(d=>d.hue%16===0&&d.hue<=240));
  for(const bad of [[gun(1),target(5,null)], [gun(1),target(5,6),target(6,7)], [gun(1),gun(1)], [gun(1,{kitControls49:false})], [gun(1,{playing:1})], [gun(1,{statusFresh:false})]])assert.throws(()=>c.kitResetPlan(bad,1));
});
test('a validated missing sibling is reported unreachable and never reset or invented online',async()=>{
  const h=context(),missing={kind:'target',id:21,online:false,statusFresh:false,position:null},equipment=[gun(1),target(5,6,{position:'Front'}),target(6,5,{position:'Back'}),target(22,21,{position:'Back'})];
  const before=structuredClone(equipment),plan=h.c.kitResetPlan(equipment,1);assert.deepEqual(equipment,before);assert.deepEqual(Array.from(plan.unreachable),[21]);assert(plan.some(d=>d.deviceId===22));assert(!plan.some(d=>d.deviceKind==='target'&&d.deviceId===21));
  const withOffline=h.c.kitResetPlan([...equipment,missing],1);assert.deepEqual(Array.from(withOffline.unreachable),[21]);
  let confirmation='';h.c.devices=equipment;h.c.confirm=text=>{confirmation=text;return true;};await h.c.resetAllKits();assert.match(confirmation,/Offline devices stay unchanged: T21/);assert(!h.calls.some(call=>call.parameters.deviceId===21));assert.match(h.c.byId('resetKitsStatus').textContent,/Unreachable unchanged: T21 \(no automatic reset on return\)/);
  h.c.devices.push(target(21,22,{position:'Front'}));assert.equal(h.calls.length,4);
});
test('reset confirmation cancels stale intent and never resets a device which joined later',async()=>{
  const canceled=context({confirm:()=>false});await canceled.c.resetAllKits();assert.equal(canceled.calls.length,0);
  const stale=context();stale.c.confirm=()=>{stale.c.generation++;return true;};await stale.c.resetAllKits();assert.equal(stale.calls.length,0);assert.match(stale.c.byId('resetKitsStatus').textContent,/nothing was reset/);
  const joined=context();joined.c.confirm=()=>{joined.c.devices.push(gun(3));return true;};await joined.c.resetAllKits();assert.equal(joined.calls.length,4);assert(!joined.calls.some(call=>call.parameters.deviceId===3));assert.equal(joined.calls.at(-1).parameters.deviceId,1);
});
test('reset stops on missing/ambiguous ACK, elapsed deadline, source change and late dropout without replay',async()=>{
  for(const variant of ['timeout','scope','deadline','dropout','game']){
    const h=context();if(variant==='game')h.c.meta.meta={descriptorKnown:true,gameId:'before',gameEnded:true};let posts=0;h.c.requestPacked=async(kind,parameters)=>{h.calls.push({kind,parameters});posts++;
      if(variant==='timeout'&&posts===2)throw new Error('Lost reply');
      if(variant==='scope'&&posts===1)h.c.meta.mainTerm++;
      if(variant==='deadline'&&posts===1)h.setClock(30000);
      if(variant==='dropout'&&posts===1)h.c.devices.find(d=>d.id===5).online=false;
      if(variant==='game'&&posts===1)h.c.meta.meta.gameId='after';
      return {status:200,revision:10};};
    await h.c.resetAllKits();assert.equal(posts,variant==='timeout'?2:1);assert.match(h.c.byId('resetKitsStatus').textContent,/Remaining were not retried/);assert.equal(h.c.busy,false);
  }
});
test('Main confirmation is scope-fenced, ambiguous gateway replies use read-only exact full-feed rediscovery',async()=>{
  const cancel=context({confirm:()=>false});await cancel.c.makeSelectedMain();assert.equal(cancel.calls.length,0);
  const stale=context();stale.c.confirm=()=>{stale.c.meta.mainTerm++;return true;};await stale.c.makeSelectedMain();assert.equal(stale.calls.length,0);
  const h=context();const requests=[];h.c.requestPacked=async(kind,parameters)=>{h.calls.push({kind,parameters});throw Object.assign(new Error('Route changed'),{status:502,code:'SOURCE_CHANGED'});};
  h.c.fetch=async(path,options)=>{requests.push({path,options});if(path==='/api/follow-main')return {ok:true};return {ok:true,json:async()=>({hostPlayer:2,mainPlayer:2,mainTerm:13,mainReady:true,controlVersion:4,kitControls49:true,arena:{teamPolicy:'all-teams'},devices:[gun(2)]})};};
  await h.c.makeSelectedMain();assert.equal(h.calls.length,1);assert.equal(h.calls[0].kind,'makeMain');assert.deepEqual(requests.map(r=>r.path),['/api/follow-main','/api/devices']);assert.match(h.c.byId('makeMainStatus').textContent,/is Main/);assert.equal(h.c.meta.mainTerm,13);
  const rejected=context();rejected.c.requestPacked=async()=>{throw Object.assign(new Error('Busy'),{status:409});};rejected.c.fetch=()=>assert.fail('Explicit rejection must not rediscover');await rejected.c.makeSelectedMain();assert.match(rejected.c.byId('makeMainStatus').textContent,/not confirmed/);
});
test('Main recovery rejects unrelated generation or an identity-only reply, and never replays the command',async()=>{
  for(const change of [{mainTerm:14},{hostPlayer:3},{mainReady:false},{kitControls49:false}]){
    const h=context();let reads=0;h.c.fetch=async path=>path==='/api/follow-main'?{ok:true}:{ok:true,json:async()=>{reads++;return {hostPlayer:2,mainPlayer:2,mainTerm:13,mainReady:true,controlVersion:4,kitControls49:true,arena:{teamPolicy:'all-teams'},devices:[gun(2)],...change};}};
    await h.c.makeSelectedMain();assert.equal(h.calls.length,1);assert.equal(h.c.meta.mainPlayer,1);assert.match(h.c.byId('makeMainStatus').textContent,/unconfirmed/);assert(reads>=1);
  }
});
test('Main recovery keeps the exact stable game ID, explicit terminal state and historical team policy',()=>{
  const {c}=context(),scope={mainTerm:12,gameId:'040000000c000009',gameEnded:true,teamPolicy:'all-teams'},snapshot={hostPlayer:2,mainPlayer:2,mainTerm:13,mainReady:true,controlVersion:4,kitControls49:true,arena:{teamPolicy:'all-teams'},meta:{descriptorKnown:true,gameId:scope.gameId,gameEnded:true,teamPolicy:'all-teams'}};
  assert.equal(c.mainFollowReport(scope,2,snapshot),true);
  for(const change of [{descriptorKnown:false},{gameId:'old'},{gameEnded:false},{teamPolicy:'zero-is-solo'}])assert.equal(c.mainFollowReport(scope,2,{...snapshot,meta:{...snapshot.meta,...change}}),false);
});
test('Gun Wi-Fi retains its API host while Main changes; Home Wi-Fi requires the selected Main host',()=>{
  const {c}=context(),scope={mainTerm:12,routeKind:'gun',hostPlayer:1},snapshot={hostPlayer:1,mainPlayer:8,mainTerm:13,mainReady:true,controlVersion:4,kitControls49:true,arena:{teamPolicy:'all-teams'}};
  assert.equal(c.mainFollowReport(scope,8,snapshot),true);assert.equal(c.mainFollowReport({...scope,routeKind:'home'},8,snapshot),false);
  assert.equal(c.mainFollowReport({...scope,routeKind:'usb'},8,snapshot),true);
});
test('Demo reset and Main selection preserve historical descriptor and competitive counters',()=>{
  const demo=createDemoSource();demo.control('stop');const before=demo.snapshot();
  const reset=demo.command(namedCommand('resetDevice',{version:4,mainPlayer:1,mainTerm:1,deviceKind:'target',deviceId:19,hue:16}));assert.equal(reset.status,200);const after=demo.snapshot();const target=after.devices.find(d=>d.kind==='target'&&d.id===19);assert.equal(target.gun,0);assert.equal(target.sibling,42);assert.equal(target.hue,16);assert.equal(after.kitControls49,true);
  const main=demo.command(namedCommand('makeMain',{version:4,mainPlayer:1,mainTerm:1,player:2}));assert.equal(main.revision,2);const followed=demo.snapshot();assert.equal(followed.mainPlayer,2);assert.deepEqual(followed.meta,before.meta);for(const gun of followed.devices.filter(d=>d.kind==='gun')){const old=before.devices.find(d=>d.kind==='gun'&&d.id===gun.id);for(const key of ['score','kills','deaths','shots'])assert.equal(gun[key],old[key]);}
});
test('team dropdown color is in its surface, with no absolute marker overlapping text',()=>{
  const html=readFileSync('web/index.html','utf8'),css=readFileSync('web/style.css','utf8');assert.doesNotMatch(html,/id="colorPreview"/);assert.match(css,/#teamChoice\{padding-inline:12px/);assert.match(source,/choice\.style\.backgroundColor=team\?\.color\?rgbaTint\(team\.color,\.22\)/);
});
test('Reset all kits is a contextual header action with no idle status chatter',()=>{
  const html=readFileSync('web/index.html','utf8'),heading=html.match(/<div class="heading-actions">([^]*?)<div class="header-tools">/)?.[1];assert.match(heading,/id="resetKits"/);assert.doesNotMatch(html,/id="kitMaintenance"/);assert.match(html,/<div id="resetKitsStatus"[^>]*hidden><\/div>/);
  const h=context();h.c.meta.kitControls49=false;h.c.updateKitMaintenanceAccess();assert.equal(h.c.byId('resetKits').disabled,true);assert.equal(h.c.byId('resetKits').title,'Update connected firmware to enable kit reset');assert.equal(h.c.byId('resetKitsStatus').textContent,'');assert.equal(h.c.byId('resetKitsStatus').hidden,true);
  h.c.meta.kitControls49=true;h.c.devices[2].sibling=null;h.c.devices[3].sibling=null;h.c.updateKitMaintenanceAccess();assert.equal(h.c.byId('resetKits').title,'Waiting for equipment reports');assert.equal(h.c.byId('resetKitsStatus').textContent,'');
  h.c.resetKitStatus('Online reset confirmed: G1');assert.equal(h.c.byId('resetKitsStatus').hidden,false);h.c.currentView='guide';h.c.updateKitMaintenanceAccess();assert.equal(h.c.byId('resetKits').hidden,true);assert.equal(h.c.byId('resetKitsStatus').hidden,true);
});

async function listen(t,server){await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>{server.closeAllConnections();return new Promise(resolve=>server.close(resolve));});return 'http://127.0.0.1:'+server.address().port;}
const post=(origin,path,body)=>fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json','X-LaserGame-Control':'1'},body:JSON.stringify(body)});
test('local follow-main discovers only the selected exact generation and sends no equipment mutations',async t=>{
  const calls=[];const snapshot=(host,term)=>{const d=createDemoSource().snapshot();return {...d,demo:false,hostPlayer:host,mainPlayer:host,mainTerm:term,firmware:'4.9'};};
  const upstream=async(host,term)=>listen(t,createServer((request,response)=>{calls.push({method:request.method,path:request.url,host});if(request.url==='/api/monitor'){response.writeHead(404);response.end();return;}response.setHeader('Content-Type','application/json');response.end(JSON.stringify(snapshot(host,term)));}));
  const old=await upstream(4,12),wanted=await upstream(3,13),wrong=await upstream(2,13);
  const preview=await listen(t,createPreviewServer({allowLoopback:true,listPorts:async()=>[],gunJoined:()=>false,discover:async()=>[{player:4,origin:old},{player:2,origin:wrong},{player:3,origin:wanted}]}));
  assert.equal((await post(preview,'/api/connect',{transport:'wifi',origin:old})).status,200);
  assert.equal((await post(preview,'/api/follow-main',{previousMain:4,previousTerm:12,mainPlayer:3,mainTerm:13})).status,200);
  let source;for(let i=0;i<30;i++){source=await(await fetch(preview+'/api/source')).json();if(source.route?.hostPlayer===3)break;await new Promise(resolve=>setTimeout(resolve,10));}
  assert.equal(source.route?.hostPlayer,3);assert.equal(source.route.origin,wanted);assert(!calls.some(call=>call.host===2));assert(calls.every(call=>call.method==='GET'));
  const before=calls.length;assert.equal((await post(preview,'/api/follow-main',{previousMain:4,previousTerm:12,mainPlayer:2,mainTerm:13})).status,409);assert.equal(calls.length,before);
});
