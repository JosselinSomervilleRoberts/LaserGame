import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {namedCommand,decodeCommand,crc32} from '../web/control-wire.mjs';
import {decodeMonitor} from '../scripts/monitor-wire.mjs';
import {createDemoSource,fixtures} from '../web/demo.mjs';

const source=readFileSync('web/app.js','utf8');
function block(name){const at=source.indexOf('function '+name+'(');assert(at>=0,name);const start=source.slice(at-6,at)==='async '?at-6:at;let depth=0;for(let end=source.indexOf('{',at);end<source.length;end++){if(source[end]==='{')depth++;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}assert.fail(name);}

test('communication badges close manually or after15s without clearing outcomes or pending state',()=>{
  let now=0,nextTimer=0;const timers=new Map(),observers=new Map(),nodes=new Map();
  class Element{
    constructor(){this.textContent='';this.hidden=false;this.children=[];this.handlers={};this.classList={add(){}};}
    insertBefore(child){child.parentNode=this;this.children.push(child);}
    append(child){child.parentNode=this;this.children.push(child);}
    setAttribute(){}
    addEventListener(name,handler){this.handlers[name]=handler;}
  }
  const parent=new Element(),notice=new Element();notice.textContent='Selected equipment went offline';notice.parentNode=parent;parent.children.push(notice);nodes.set('resetKitsStatus',notice);
  const c={communicationBadges:new Map(),pending:{requestId:73},byId:id=>nodes.get(id),document:{body:parent,createElement:()=>new Element()},
    MutationObserver:class{constructor(callback){this.callback=callback;}observe(element){observers.set(element,this.callback);}},
    setTimeout:(callback,delay)=>{const id=++nextTimer;timers.set(id,{at:now+delay,callback});return id;},clearTimeout:id=>timers.delete(id)};
  vm.createContext(c);vm.runInContext(block('refreshCommunicationBadge')+'\n'+block('installCommunicationBadges'),c);c.installCommunicationBadges();
  const wrapper=notice.parentNode,close=wrapper.children[1],pending=c.pending;
  assert.equal(wrapper.hidden,false);assert.equal(wrapper.children[0],notice);assert.equal(close.type,'button');
  now=14999;for(const t of timers.values())if(t.at<=now)t.callback();assert.equal(wrapper.hidden,false);
  now=15000;for(const t of timers.values())if(t.at<=now)t.callback();assert.equal(wrapper.hidden,true);assert.equal(notice.textContent,'Selected equipment went offline');assert.equal(c.pending,pending);
  observers.get(notice)();assert.equal(wrapper.hidden,true,'Poll/render of same message cannot reopen an expired badge');
  notice.textContent='Low power off · all selected equipment confirmed';observers.get(notice)();assert.equal(wrapper.hidden,false);
  let stopped=false;close.handlers.click({stopPropagation(){stopped=true;}});assert(stopped);assert.equal(wrapper.hidden,true);assert.equal(notice.textContent,'Low power off · all selected equipment confirmed');
  observers.get(notice)();assert.equal(wrapper.hidden,true);
  c.refreshCommunicationBadge('resetKitsStatus',true);assert.equal(wrapper.hidden,false,'A new explicit action may show the same outcome again');
  notice.textContent='';observers.get(notice)();assert.equal(wrapper.hidden,true);assert.equal(c.pending,pending);
});

test('low-power Start blocking uses tooltip instead of persistent text and team swatches are2x8',()=>{
  const css=readFileSync('web/style.css','utf8');
  assert.match(source,/byId\('startBlockReason'\)\.textContent=activeDescriptor&&!playing\.length/);
  assert.match(source,/byId\('startBlockReason'\)\.hidden=!byId\('startBlockReason'\)\.textContent/);
  assert.match(source,/byId\('matchButton'\)\.title=resultPending\?'Final scores are settling':startPowerReason/);
  assert.match(css,/\.team-editor-row \.color-swatches\{grid-template-columns:repeat\(8,20px\);grid-template-rows:repeat\(2,20px\)/);
  assert.match(css,/\.communication-badge\[hidden\]\{display:none\}/);
  assert.match(css,/\.equipment-details\{display:grid;gap:4px;/,'Name/Main and long test status need separate rows in narrow cards');
});

test('device power, idle color and testing controls retain exact LGC4 authority and reject invalid shapes',()=>{
  const base={version:4,mainPlayer:15,mainTerm:123,requestId:73};
  for(const deviceKind of ['gun','target'])for(const enabled of [false,true]){
    const command=decodeCommand(namedCommand('lowPower',{...base,deviceKind,deviceId:deviceKind==='gun'?15:254,enabled}));
    assert.equal(command.operation,17);assert.equal(command.target,0);assert.deepEqual([...command.payload],[deviceKind==='gun'?1:2,deviceKind==='gun'?15:254,Number(enabled)]);assert.equal(command.mainTerm,123);
  }
  assert.deepEqual([...decodeCommand(namedCommand('lowPower',{...base,enabled:false})).payload],[0]);
  const color=decodeCommand(namedCommand('targetSetup',{...base,deviceId:254,hue:240}));assert.equal(color.operation,18);assert.deepEqual([...color.payload],[254,240]);
  const testing=decodeCommand(namedCommand('testMode',{...base,enabled:true}));assert.equal(testing.operation,19);assert.deepEqual([...testing.payload],[1]);
  for(const changes of [{deviceId:0},{deviceId:255},{deviceKind:'other'},{deviceKind:'gun',deviceId:16},{enabled:1},{expectedRevision:1},{version:3}])assert.throws(()=>namedCommand('lowPower',{...base,deviceKind:'target',deviceId:3,enabled:true,...changes}));
  for(const changes of [{deviceId:0},{hue:1},{hue:256},{deviceKind:'gun'},{expectedRevision:1},{version:3}])assert.throws(()=>namedCommand('targetSetup',{...base,deviceId:3,hue:16,...changes}));
  for(const changes of [{enabled:1},{expectedRevision:1},{version:3}])assert.throws(()=>namedCommand('testMode',{...base,enabled:true,...changes}));
  for(const [kind,parameters,offset,value]of [['lowPower',{deviceKind:'target',deviceId:3,enabled:true},23,2],['targetSetup',{deviceId:3,hue:16},22,17],['testMode',{enabled:true},21,2]]){
    const bytes=namedCommand(kind,{...base,...parameters});bytes[offset]=value;new DataView(bytes.buffer).setUint32(bytes.length-4,crc32(bytes.subarray(0,-4)),true);assert.throws(()=>decodeCommand(bytes));
  }
});

test('411 test mode and target idle hue are fresh known observations, not factory identity or old-frame defaults',()=>{
  const bytes=Buffer.from(readFileSync('tests/fixtures/monitor-v5-48-score-fresh-ended.hex','utf8').trim(),'hex');
  const seal=b=>b.writeUInt32LE(crc32(b.subarray(0,-4)),b.length-4);bytes.writeUInt16LE(411,14);
  for(let index=0;index<bytes[6];index++){const at=168+index*96;bytes.writeUInt16LE(411,at+6);bytes[at+3]=28;}
  const target=168+15*96;bytes.writeUInt32LE((bytes.readUInt32LE(target+16)|8192|16384|32768|(112<<24))>>>0,target+16);seal(bytes);
  const decoded=decodeMonitor(bytes);assert.equal(decoded.testMode,true);assert.equal(decoded.devices[0].testMode,true);assert.equal(decoded.devices[15].idleHue,112);assert.equal(decoded.devices[15].hue,224);assert.equal(decoded.devices[15].testDark,true);
  for(const mutate of [b=>b[target+3]=12,b=>b.writeUInt16LE(410,target+6),b=>b.writeUInt16LE(b.readUInt16LE(target+4)&~2,target+4)]){
    const changed=Buffer.from(bytes);mutate(changed);seal(changed);const d=decodeMonitor(changed).devices[15];assert.equal(d.testMode,null);assert.equal(d.testDark,null);
  }
  for(const mutate of [b=>b.writeUInt16LE(410,14),b=>b[target+3]=32,b=>b.writeUInt32LE(b.readUInt32LE(target+16)&~8192,target+16),b=>b.writeUInt32LE(b.readUInt32LE(target+16)&~32768,target+16),b=>b.writeUInt32LE((b.readUInt32LE(target+16)&0xffffff)|0x01000000,target+16)]){
    const changed=Buffer.from(bytes);mutate(changed);seal(changed);assert.throws(()=>decodeMonitor(changed));
  }
  const red=Buffer.from(bytes);red.writeUInt32LE(red.readUInt32LE(target+16)&0xffffff,target+16);seal(red);assert.equal(decodeMonitor(red).devices[15].idleHue,0);
});

function uiContext(extra={}){
  let clock=0;const elements=new Map(),calls=[];
  const gun=id=>({kind:'gun',id,online:true,statusFresh:true,protocol:5,firmwareCode:412,lowPower:false,testMode:false,playing:0,controlReady:true});
  const target=(id,owner,linked=true)=>({kind:'target',id,gun:owner,online:true,statusFresh:true,protocol:5,firmwareCode:411,lowPower:false,testMode:false,finalized:linked,linked:Number(linked),hue:224,idleHue:16});
  const c={devices:[gun(7),gun(9),target(1,9),target(2,9,false),target(3,8)],meta:{hostPlayer:7,mainPlayer:7,mainTerm:13,controlVersion:4,mainReady:true,lowPower:false,testMode:false,meta:{descriptorKnown:true,gameEnded:true,gameId:'old'}},generation:0,dataMode:'real',connectionType:'wifi',currentView:'scores',feedHealthy:true,busy:false,pending:null,pendingSetup:null,pendingUpdate:null,pendingSetting:null,pendingClock:null,powerSelection:{kind:null,id:0},targetSelection:3,targetHueDraft:64,
    AbortSignal,Promise,Date:{now:()=>clock},setTimeout:(resolve,ms)=>{clock+=ms;resolve();},render(){},put(id,html){c.byId(id).innerHTML=html;},esc:value=>String(value),icon:name=>'<svg data-icon="'+name+'"></svg>',gunLabel:id=>'Gun '+id,deviceState:d=>d.online?'Online':'Offline',teamColor:hue=>'hsl('+hue+' 50% 50%)',
    byId:id=>{if(!elements.has(id))elements.set(id,{disabled:false,textContent:'',innerHTML:'',hidden:false,attributes:{},setAttribute(k,v){this.attributes[k]=v;},showModal(){this.open=true;},close(){this.open=false;}});return elements.get(id);},...extra};
  c.requestPacked=async(kind,parameters)=>{calls.push({kind,parameters});if(kind==='lowPower'){for(const key of c.powerDeviceKeys(c.powerSelection))c.devices.find(d=>d.kind+':'+d.id===key).lowPower=parameters.enabled;if(c.powerSelection.kind===null||c.powerSelection.kind==='gun'&&c.powerSelection.id===7)c.meta.lowPower=parameters.enabled;}
    if(kind==='testMode'){c.meta.testMode=parameters.enabled;for(const d of c.devices){d.testMode=parameters.enabled;if(parameters.enabled)d.lowPower=false;}}
    if(kind==='targetSetup')c.devices.find(d=>d.kind==='target'&&d.id===parameters.deviceId).idleHue=parameters.hue;
    return {status:200,revision:73};};
  c.fetch=async()=>({ok:true,json:async()=>structuredClone({...c.meta,devices:c.devices})});
  vm.createContext(c);vm.runInContext(['maintenanceStopped','maintenanceScopeCurrent','powerLabel','deviceToolsReady','powerDeviceKeys','kitPowerState','equipmentPowerButton','powerDevicesConfirmed','fleetPowerState','updateLowPowerAccess','lowPowerStatus','togglePowerButton','toggleLowPower','testModeActive','testModeNeedsStop','setTestMode','stopTestingBefore','openTargetSetup','renderTargetDialog','saveTargetColor'].map(block).join('\n'),c);
  return {c,calls,elements,clock:()=>clock};
}

test('single player power changes only its fresh linked kit and does not stop other testing devices',async()=>{
  const h=uiContext();h.c.meta.testMode=true;for(const d of h.c.devices)d.testMode=true;
  h.c.powerSelection={kind:'kit',id:9};await h.c.toggleLowPower(true);
  assert.deepEqual(h.calls.map(c=>c.kind),['lowPower']);assert.equal(h.calls[0].parameters.deviceKind,'gun');assert.equal(h.calls[0].parameters.deviceId,9);
  assert.equal(h.c.devices.find(d=>d.kind==='gun'&&d.id===9).lowPower,true);assert.equal(h.c.devices.find(d=>d.kind==='target'&&d.id===1).lowPower,true);
  assert.equal(h.c.devices.find(d=>d.kind==='target'&&d.id===2).lowPower,false);assert.equal(h.c.meta.lowPower,false);assert.equal(h.c.meta.testMode,true);
});
test('power icons toggle directly for guns and targets; unknown state repairs to normal without a popup',async()=>{
 const h=uiContext();await h.c.togglePowerButton('gun',9);await h.c.togglePowerButton('gun',9);
 assert.deepEqual(h.calls.map(c=>c.parameters.enabled),[true,false]);
 assert(h.calls.every(c=>c.parameters.deviceKind==='gun-only'));assert.equal(h.c.devices.find(d=>d.kind==='target'&&d.id===1).lowPower,false);
 h.c.devices.find(d=>d.kind==='target'&&d.id===3).lowPower=null;await h.c.togglePowerButton('target',3);
 assert.equal(h.calls[2].parameters.enabled,false);assert.equal(h.calls[2].parameters.deviceKind,'target');
 assert(!source.includes('powerDialog')&&!readFileSync('web/index.html','utf8').includes('powerDialog'));
 assert.match(source,/signal\.label==='Gun'\?d:null/);
 assert.match(readFileSync('web/style.css','utf8'),/\.signal\{align-content:start\}/);
});

test('an orphan target can set color and repair unknown power without inventing sibling or changing factory hue',async()=>{
  const h=uiContext(),before=h.c.devices.find(d=>d.kind==='target'&&d.id===3);before.sibling=null;before.lowPower=null;h.c.meta.lowPower=null;
  h.c.openTargetSetup(3);h.c.targetHueDraft=64;h.c.renderTargetDialog();assert.equal(h.c.byId('saveTargetColor').disabled,false);await h.c.saveTargetColor();
  const target=h.c.devices.find(d=>d.kind==='target'&&d.id===3);assert.equal(target.idleHue,64);assert.equal(target.hue,224);assert.equal(target.sibling,null);assert.equal(target.gun,8);
  h.c.powerSelection={kind:'target',id:3};await h.c.toggleLowPower(false);assert.equal(h.c.devices.find(d=>d.kind==='target'&&d.id===3).lowPower,false);assert.equal(h.calls.length,2);
});

test('unknown or active test mode must stop with exact fresh reports before a following action; lost ACK never replays',async()=>{
  const h=uiContext();h.c.meta.testMode=null;for(const d of h.c.devices)d.testMode=null;await h.c.stopTestingBefore('Start');assert.deepEqual(h.calls.map(c=>c.kind),['testMode']);assert.equal(h.calls[0].parameters.enabled,false);
  const lost=uiContext();lost.c.meta.testMode=true;lost.c.requestPacked=async(kind,parameters)=>{lost.calls.push({kind,parameters});throw new Error('Lost reply');};await assert.rejects(lost.c.stopTestingBefore('reset'),/no further command was sent/);assert.equal(lost.calls.length,1);
  const changed=uiContext();changed.c.meta.testMode=true;changed.c.requestPacked=async(kind,parameters)=>{changed.calls.push({kind,parameters});changed.c.meta.mainTerm++;return {status:200,revision:1};};await assert.rejects(changed.c.stopTestingBefore('Start'));assert.equal(changed.calls.length,1);
});

test('finished update reports dismiss after15s without clearing job data, while active jobs remain visible',()=>{
  let callback;const elements=new Map(),c={otaJob:{jobId:73,state:'failed',error:'Receiver unavailable',devices:[{id:3,state:'failed'}]},finishedUpdateNotice:{key:'',closed:false,timer:null},isAndroid:false,setTimeout:fn=>{callback=fn;return 1;},clearTimeout(){},byId:id=>{if(!elements.has(id))elements.set(id,{hidden:false});return elements.get(id);}};
  vm.createContext(c);vm.runInContext(block('updateFinishedNotice'),c);const original=c.otaJob;c.updateFinishedNotice();assert.equal(c.byId('updateJobs').hidden,false);callback();assert.equal(c.byId('updateJobs').hidden,true);c.updateFinishedNotice();assert.equal(c.byId('updateJobs').hidden,true);assert.equal(c.otaJob,original);assert.equal(c.otaJob.error,'Receiver unavailable');
  c.updateFinishedNotice(true);assert.equal(c.byId('updateJobs').hidden,false);c.otaJob={jobId:74,state:'uploading'};c.updateFinishedNotice();assert.equal(c.byId('updateJobs').hidden,false);assert.equal(c.byId('closeUploadReport').hidden,true);
});

test('Demo independent test hits last2s, respect unsafe attribution and preserve competitive counters and factory configuration',()=>{
  let now=0;const devices=fixtures().filter(d=>d.online).map(d=>({...d,playing:0})),demo=createDemoSource({initialDevices:devices,now:()=>now});demo.control('stop');
  const command=(kind,parameters)=>demo.command(namedCommand(kind,{version:4,mainPlayer:1,mainTerm:1,...parameters})),before=demo.snapshot();command('testMode',{enabled:true});
  assert.equal(demo.snapshot().testMode,true);assert.equal(demo.testHit(19,1)?.confirmed,true);assert.equal(demo.testHit(19,1),null);assert.equal(demo.snapshot().devices.find(d=>d.id===19).testDark,true);now=2000;assert.equal(demo.snapshot().devices.find(d=>d.id===19).testDark,false);
  assert.equal(demo.testHit(19,null),null,'Unsafe attribution is not enabled by default');
  for(const prior of before.devices){const current=demo.snapshot().devices.find(d=>d.kind===prior.kind&&d.id===prior.id);for(const key of ['score','kills','deaths','shots','lives','ammo','hue','sibling','gun'])assert.equal(current[key],prior[key]);}
  command('targetSetup',{deviceId:19,hue:64});assert.equal(demo.snapshot().devices.find(d=>d.id===19).hue,16);assert.equal(demo.snapshot().devices.find(d=>d.id===19).idleHue,64);
  command('resetDevice',{deviceKind:'target',deviceId:19,hue:32});const reset=demo.snapshot();assert.equal(reset.testMode,false);assert.equal(reset.devices.find(d=>d.id===19).lowPower,false);assert.equal(reset.devices.find(d=>d.id===19).idleHue,32);
});
