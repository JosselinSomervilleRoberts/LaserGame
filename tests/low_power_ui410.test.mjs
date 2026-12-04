import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {namedCommand,decodeCommand,crc32} from '../web/control-wire.mjs';
import {decodeMonitor} from '../scripts/monitor-wire.mjs';
import {kitReady42,lowPowerStartReason,DEFAULT_NAMES,DEFAULT_TEAMS,DEFAULT_RULES} from '../web/arena.mjs';
import {createDemoSource} from '../web/demo.mjs';

const source=readFileSync('web/app.js','utf8');
function block(name){const at=source.indexOf('function '+name+'(');assert.ok(at>=0,name);const start=source.lastIndexOf('async ',at)===at-6?at-6:at,brace=source.indexOf('{',at);let depth=0;for(let end=brace;end<source.length;end++){if(source[end]==='{')depth++;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}assert.fail(name);}
const gun=(id,extra={})=>({kind:'gun',id,online:true,statusFresh:true,protocol:5,firmwareCode:410,lowPower:false,teamConfirmed:true,setupRevs:{names:1,teams:1,rules:1,defaults:1},front:1,back:1,...extra});
const target=(id,position,extra={})=>({kind:'target',id,gun:2,position,online:true,statusFresh:true,firmwareCode:410,finalized:true,linked:1,lowPower:false,...extra});
const arena={teamPolicy:'all-teams',names:DEFAULT_NAMES,teams:DEFAULT_TEAMS,rules:DEFAULT_RULES,defaults:DEFAULT_RULES,revisions:{names:1,teams:1,rules:1,defaults:1}};
function setup(extra={}){
  const elements=new Map(),posts=[],reads=[];let clock=0;
  const c={devices:[gun(4),gun(2),target(1,'Front'),target(2,'Back')],meta:{hostPlayer:4,mainPlayer:4,mainTerm:12,lowPower:false,controlVersion:4,arena,meta:{descriptorKnown:true,gameId:'040000000c000009',gameEnded:true}},generation:0,dataMode:'real',busy:false,currentView:'scores',feedHealthy:true,canConfigure42:()=>true,AbortSignal,Promise,pending:null,pendingSetup:null,pendingUpdate:null,pendingSetting:null,pendingClock:null,connectionType:'wifi',powerSelection:{kind:null,id:0},icon:name=>'<svg data-icon="'+name+'"></svg>',
    Date:{now:()=>clock},setTimeout:(resolve,ms)=>{clock+=ms;resolve();},render(){},
    byId:id=>{if(!elements.has(id))elements.set(id,{disabled:false,textContent:'',hidden:false,setAttribute(){}});return elements.get(id);},
    requestPacked:async(kind,parameters)=>{posts.push({kind,parameters});return {status:200,revision:42};},...extra};
  c.fetch=async path=>{reads.push(path);const enabled=posts.at(-1)?.parameters.enabled;return {ok:true,json:async()=>({...c.meta,lowPower:enabled,devices:c.devices.map(d=>({...d,lowPower:enabled}))})};};
  vm.createContext(c);vm.runInContext(['maintenanceStopped','maintenanceScopeCurrent','powerLabel','deviceToolsReady','powerDeviceKeys','powerDevicesConfirmed','testModeActive','testModeNeedsStop','stopTestingBefore','fleetPowerState','updateLowPowerAccess','lowPowerStatus','toggleLowPower'].map(block).join('\n'),c);
  return {c,posts,reads,clock:()=>clock};
}
test('low-power command has one strict boolean byte, current scope, no target and zero revision',()=>{
  const base={version:4,mainPlayer:15,mainTerm:123,requestId:42};
  for(const enabled of [false,true]){const command=decodeCommand(namedCommand('lowPower',{...base,enabled}));assert.equal(command.operation,17);assert.equal(command.target,0);assert.deepEqual([...command.payload],[Number(enabled)]);assert.equal(command.mainTerm,123);}
  for(const changes of [{version:3},{enabled:1},{enabled:'true'},{expectedRevision:1}])assert.throws(()=>namedCommand('lowPower',{...base,enabled:true,...changes}));
  const bad=namedCommand('lowPower',{...base,enabled:true});bad[21]=2;new DataView(bad.buffer).setUint32(bad.length-4,crc32(bad.subarray(0,-4)),true);assert.throws(()=>decodeCommand(bad));
});
test('4.10 monitor reports known On/Off and leaves unknown, old, offline and stale power state null',()=>{
  const original=Buffer.from(readFileSync('tests/fixtures/monitor-v5-48-score-fresh-ended.hex','utf8').trim(),'hex'),bytes=Buffer.from(original),seal=b=>b.writeUInt32LE(crc32(b.subarray(0,-4)),b.length-4);bytes.writeUInt16LE(410,14);
  for(let index=0;index<bytes[6];index++){const at=168+index*96;bytes.writeUInt16LE(410,at+6);bytes[at+3]=4;}
  const main=bytes[9],index=main-1,at=168+index*96;seal(bytes);assert.equal(decodeMonitor(bytes).lowPower,false);bytes[at+3]=6;seal(bytes);assert.equal(decodeMonitor(bytes).lowPower,true);
  for(const mutation of [b=>{b[at+3]=2;},b=>{b.writeUInt16LE(409,at+6);},b=>{b.writeUInt16LE(b.readUInt16LE(at+4)&~1,at+4);},b=>{b.writeUInt16LE(b.readUInt16LE(at+4)&~2,at+4);}]){const changed=Buffer.from(bytes);mutation(changed);seal(changed);assert.equal(decodeMonitor(changed).lowPower,null);}
  const invalid=Buffer.from(bytes);invalid[at+3]=8;seal(invalid);assert.throws(()=>decodeMonitor(invalid));
  const old=Buffer.from(original);old.writeUInt16LE(409,14);old[at+3]=4;seal(old);assert.throws(()=>decodeMonitor(old));
  const firstTarget=168+15*96,unknown=Buffer.from(bytes);unknown.writeUInt16LE(0,firstTarget+6);unknown.writeUInt32LE(unknown.readUInt32LE(firstTarget+16)|4096,firstTarget+16);seal(unknown);assert.equal(decodeMonitor(unknown).devices[15].lowPower,null);
});
test('4.10 readiness requires full kits at410 and known Off on Main, gun and targets',()=>{
  const main=gun(4),player=gun(2),targets=[target(1,'Front'),target(2,'Back')],meta={mainPlayer:4,lowPower:false,controlVersion:4,arena};
  assert.equal(kitReady42(player,[main,player,...targets],meta),true);
  for(const change of [d=>{d[0].lowPower=true;},d=>{d[1].lowPower=true;},d=>{d[2].lowPower=true;},d=>{d[3].lowPower=null;},d=>{d[1].firmwareCode=409;}]){const devices=structuredClone([main,player,...targets]);change(devices);assert.equal(kitReady42(devices[1],devices,meta),false);}
  assert.equal(kitReady42(player,[main,player,...targets,target(9,'Front',{gun:3,lowPower:true})],meta),true);
  assert.equal(lowPowerStartReason([main,player,...targets],meta),'');assert.equal(lowPowerStartReason([{...main,lowPower:true},player,...targets],meta),'Low power is on');
  assert.equal(lowPowerStartReason([main,player,{...targets[0],lowPower:true},targets[1]],meta),'Turn low power off for selected kits');
  assert.equal(lowPowerStartReason([main,player,...targets,target(9,'Front',{gun:3,lowPower:true})],meta,[2]),'');
});
test('header power icon keeps explicit repair available for unknown Main/peer power without idle status chatter',()=>{
  const {c}=setup();c.updateLowPowerAccess();assert.match(c.byId('lowPowerButton').innerHTML,/data-icon="power"/);assert.equal(c.byId('lowPowerButton').disabled,false);assert.equal(c.byId('lowPowerStatus').hidden,true);
  c.meta.lowPower=true;for(const d of c.devices)d.lowPower=true;c.updateLowPowerAccess();assert.match(c.byId('lowPowerButton').innerHTML,/data-icon="sleep"/);c.meta.lowPower=false;c.devices[2].lowPower=null;c.updateLowPowerAccess();assert.equal(c.byId('lowPowerButton').disabled,false);
  c.meta.lowPower=null;c.updateLowPowerAccess();assert.equal(c.byId('lowPowerButton').disabled,false);assert.match(c.byId('lowPowerButton').title,/Power unknown/);c.meta.lowPower=false;
  c.devices[2].firmwareCode=409;c.updateLowPowerAccess();assert.match(c.byId('lowPowerButton').title,/Update/);assert.equal(c.byId('lowPowerStatus').textContent,'');
});
test('explicit power choice accepts one persisted application ACK then fresh exact mode reports before success',async()=>{
  const h=setup();await h.c.toggleLowPower(true);assert.equal(h.posts.length,1);assert.equal(h.posts[0].kind,'lowPower');assert.equal(h.posts[0].parameters.enabled,true);assert.equal(h.c.meta.lowPower,true);assert.match(h.c.byId('lowPowerStatus').textContent,/Low power confirmed/);assert.equal(h.c.busy,false);
  h.c.updateLowPowerAccess();await h.c.toggleLowPower(false);assert.equal(h.posts.length,2);assert.equal(h.posts[1].parameters.enabled,false);assert.equal(h.c.meta.lowPower,false);
});
test('unknown peer Off state can be repaired by one explicit Off command without locking the UI',async()=>{
  const h=setup();h.c.devices[2].lowPower=null;h.c.updateLowPowerAccess();assert.equal(h.c.byId('lowPowerButton').disabled,false);await h.c.toggleLowPower(false);assert.equal(h.posts.length,1);assert.equal(h.posts[0].parameters.enabled,false);assert(h.c.devices.every(d=>d.lowPower===false));
});
test('lost ACK, partial mode, missing selected board, game/source change and late generation never replay',async()=>{
  for(const variant of ['lost','partial','missing','generation','game','source']){
    const h=setup();h.c.requestPacked=async(kind,parameters)=>{h.posts.push({kind,parameters});if(variant==='lost')throw new Error('Lost reply');if(variant==='generation')h.c.meta.mainTerm++;if(variant==='game')h.c.meta.meta.gameId='different';if(variant==='source')h.c.generation++;return {status:200,revision:42};};
    if(['partial','missing'].includes(variant))h.c.fetch=async path=>{h.reads.push(path);return {ok:true,json:async()=>({...h.c.meta,lowPower:true,devices:h.c.devices.filter(d=>variant!=='missing'||d.id!==2||d.kind!=='gun').map((d,index)=>({...d,lowPower:variant==='partial'&&index===2?false:true}))})};};
    await h.c.toggleLowPower(true);assert.equal(h.posts.length,1);assert.match(h.c.byId('lowPowerStatus').textContent,/no command was repeated/);assert.equal(h.c.busy,false);assert(h.clock()<=5000);
  }
});
test('Low power remains in the header and Start selection cannot confirm sleeping kits',()=>{
  const html=readFileSync('web/index.html','utf8');assert.match(html,/<div class="heading-actions">[^]*id="lowPowerButton"/);assert.match(html,/id="startSelectionStatus"/);assert.match(source,/if\(action==='start'\)\{const reason=lowPowerStartReason/);assert.match(source,/byId\('confirmStart'\)\.disabled=!!error/);assert.match(source,/startSelectionError\(selection\)/);
});
test('Demo low power is explicit and prevents both global and individual Starts until Off',()=>{
  const demo=createDemoSource();demo.control('stop');const initial=demo.snapshot();assert.equal(initial.lowPower,false);
  demo.command(namedCommand('lowPower',{version:4,mainPlayer:1,mainTerm:1,enabled:true}));assert.equal(demo.snapshot().lowPower,true);assert.throws(()=>demo.control('start'),/Low power/);assert.throws(()=>demo.control('start',2),/Low power/);
  demo.command(namedCommand('lowPower',{version:4,mainPlayer:1,mainTerm:1,enabled:false}));assert.equal(demo.snapshot().lowPower,false);assert.doesNotThrow(()=>demo.control('start'));
});
