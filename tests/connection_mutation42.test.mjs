import {test} from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import {tmpdir} from 'node:os';
import {AutoConnection} from '../scripts/auto-connection.mjs';
import {createPreviewServer} from '../scripts/preview.mjs';
import {GameHistory,validateResult} from '../scripts/game-history.mjs';
import {namedCommand,decodeCommand,CONTROL_MIME} from '../web/control-wire.mjs';

const deferred=t=>{
  let resolve,reject;
  const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});
  if(t)t.after(()=>resolve());
  return {promise,resolve,reject};
};
async function until(check){
  for(let step=0;step<100;++step){if(check())return;await Promise.resolve();}
  assert.fail('Expected asynchronous fixture state was not reached');
}
const commandBytes=()=>namedCommand('player',{version:4,mainPlayer:1,mainTerm:7,player:1,action:'stop',match:9,requestId:22});
const snapshot=(extra={})=>({demo:false,protocol:5,hostPlayer:1,mainPlayer:1,mainTerm:7,
  mainReady:true,controlVersion:4,firmware:'4.8',arena:{teamPolicy:'all-teams',names:Array(15).fill('PLAYER'),teams:Array(16).fill({})},devices:[],...extra});

// Run the real HTTP request listener against in-memory request/response objects.
// No listening socket, Wi-Fi request, serial process, firmware or real game is used.
function preview(t,{requestDevice}={}){
  const opened=[],writes=[],calls=[],handles=[];
  let updaterStarts=0;
  const updater={active:()=>false,status:()=>({state:'idle'}),close(){},
    async start(){updaterStarts++;return {state:'queued'};}};
  const ports=async()=>[{port:'A',connectionKey:'plug-A'},{port:'B',connectionKey:'plug-B'}];
  const server=createPreviewServer({listPorts:ports,usbRecords:{ports},
    privatePassword:()=>'',discover:async()=>[],gunJoined:()=>false,ota:{close(){}},
    makeUpdater:()=>updater,openUsb:(port)=>{
      opened.push(port);
      const handle={port,closed:false,close(){this.closed=true;},async request(path,options={}){
        calls.push({port,path});
        if(path==='/api/command')writes.push({port,command:decodeCommand(options.body)});
        if(requestDevice){const result=await requestDevice({port,path,options});if(result)return result;}
        if(path==='/api/devices')return {status:200,text:JSON.stringify(snapshot())};
        if(path==='/api/command')return {status:202,text:JSON.stringify({queued:true,version:4,
          requestId:decodeCommand(options.body).requestId,status:202,code:0,revision:1})};
        if(path==='/api/session')return {status:202,text:'{"queued":true}'};
        assert.fail('Unexpected fake hardware request '+path);
      }};
      handles.push(handle);return handle;
    }});
  t.after(()=>{server.emit('close');for(const handle of handles)handle.close();});
  const handler=server.listeners('request')[0];
  async function exchange(path,{method='POST',body='',headers={},chunks}={}){
    const response={status:null,body:null,headers:{},setHeader(key,value){this.headers[key]=value;},
      writeHead(status,extra={}){this.status=status;Object.assign(this.headers,extra);},
      end(value=''){this.body=Buffer.isBuffer(value)?value.toString():String(value);}};
    const request={url:path,method,headers:{'x-lasergame-control':'1','content-type':'application/json',...headers},
      destroy(error){throw error;},async *[Symbol.asyncIterator](){
        if(chunks){yield* chunks;return;}
        if(body.length)yield Buffer.from(body);
      }};
    await handler(request,response);
    return response;
  }
  const connect=port=>exchange('/api/connect',{body:JSON.stringify({transport:'usb',port,
    password:'test-private-key',confirmReset:true})});
  return {exchange,connect,opened,writes,calls,handles,get updaterStarts(){return updaterStarts;}};
}

test('a slow packed body reserves the source before awaiting bytes; switching cannot send it to another arena',{timeout:30000},async t=>{
  const fixture=preview(t);assert.equal((await fixture.connect('A')).status,200);
  const bytes=commandBytes(),remaining=deferred(t),bodyStarted=deferred(t);
  async function* chunks(){bodyStarted.resolve();yield Buffer.from(bytes.slice(0,8));await remaining.promise;yield Buffer.from(bytes.slice(8));}
  const pending=fixture.exchange('/api/command',{headers:{'content-type':CONTROL_MIME},chunks:chunks()});
  try{
    await bodyStarted.promise;
    const refused=await fixture.connect('B');assert.equal(refused.status,409);
    assert.equal(JSON.parse(refused.body).error.code,'COMMAND_PENDING');
    assert.deepEqual(fixture.opened,['A']);assert.equal(fixture.writes.length,0);
  }finally{remaining.resolve();}
  const reply=await pending;assert.equal(reply.status,202);
  assert.deepEqual(fixture.writes.map(write=>write.port),['A']);
  assert.equal(fixture.writes[0].command.requestId,22);
});

test('firmware dispatch cannot start while an accepted packed command awaits its reply',{timeout:30000},async t=>{
  const arrived=deferred(t),finish=deferred(t);
  const fixture=preview(t,{requestDevice:async({path})=>{
    if(path==='/api/command'){arrived.resolve();await finish.promise;}
  }});
  assert.equal((await fixture.connect('A')).status,200);
  const command=fixture.exchange('/api/command',{body:commandBytes(),headers:{'content-type':CONTROL_MIME}});
  try{
    await arrived.promise;
    const refused=await fixture.exchange('/api/ota/fleet',{body:'{"keys":["gun:1]}'});
    assert.ok(refused.status>=400);assert.equal(JSON.parse(refused.body).error.code,'COMMAND_PENDING');
    assert.equal(fixture.updaterStarts,0);assert.deepEqual(fixture.opened,['A']);
    const disconnected=await fixture.exchange('/api/disconnect');assert.equal(disconnected.status,409);
  }finally{finish.resolve();}
  assert.equal((await command).status,202);assert.equal(fixture.writes.length,1);
});

test('aborted or unauthorized command bodies send nothing and do not retain the source lock',{timeout:30000},async t=>{
  const fixture=preview(t);assert.equal((await fixture.connect('A')).status,200);
  const unauthorized=await fixture.exchange('/api/command',{body:commandBytes(),
    headers:{'content-type':CONTROL_MIME,'x-lasergame-control':undefined}});
  assert.equal(unauthorized.status,403);assert.equal(fixture.writes.length,0);
  async function* aborted(){yield Buffer.from(commandBytes().slice(0,8));throw Object.assign(new Error('Client aborted'),{code:'CLIENT_ABORT'});}
  const response=await fixture.exchange('/api/command',{headers:{'content-type':CONTROL_MIME},chunks:aborted()});
  assert.ok(response.status>=400);assert.equal(fixture.writes.length,0);
  assert.equal((await fixture.connect('B')).status,200);assert.deepEqual(fixture.opened,['A','B']);
  const exports=JSON.stringify([
    JSON.parse((await fixture.exchange('/api/source',{method:'GET'})).body),
    JSON.parse((await fixture.exchange('/api/debug/bundle',{method:'GET'})).body)]);
  assert.ok(!exports.includes('test-private-key'));assert.ok(!exports.includes('password'));
});

test('caller authority rejects stale intent and held command bodies never upgrade it to a changed Main',{timeout:30000},async t=>{
  let term=7,applied=0;
  const fixture=preview(t,{requestDevice:async({path,options})=>{
    if(path==='/api/devices')return {status:200,text:JSON.stringify(snapshot({mainTerm:term}))};
    if(path==='/api/command'){
      if(decodeCommand(options.body).mainTerm!==term)return {status:409,text:'{"error":{"code":"SOURCE_CHANGED"}}'};
      ++applied;
    }
    return null;
  }});
  assert.equal((await fixture.connect('A')).status,200);
  const stale=namedCommand('player',{version:4,mainPlayer:1,mainTerm:6,player:1,action:'stop',match:9});
  const rejected=await fixture.exchange('/api/command',{body:stale,headers:{'content-type':CONTROL_MIME}});
  assert.equal(JSON.parse(rejected.body).error.code,'SOURCE_CHANGED');assert.equal(fixture.writes.length,0);
  const gate=deferred(t),started=deferred(t),bytes=commandBytes();
  async function* chunks(){yield Buffer.from(bytes.slice(0,8));started.resolve();await gate.promise;yield Buffer.from(bytes.slice(8));}
  const pending=fixture.exchange('/api/command',{headers:{'content-type':CONTROL_MIME},chunks:chunks()});
  await started.promise;term=8;assert.equal((await fixture.exchange('/api/devices',{method:'GET'})).status,503);gate.resolve();
  const response=await pending;assert.equal(response.status,409);assert.equal(JSON.parse(response.body).error.code,'SOURCE_CHANGED');
  assert.equal(applied,0);assert.equal(fixture.writes.length,1);assert.equal(fixture.writes[0].command.mainTerm,7);
  assert.equal((await fixture.exchange('/api/devices',{method:'GET'})).status,200);
  const again=await fixture.exchange('/api/command',{body:bytes,headers:{'content-type':CONTROL_MIME}});
  assert.equal(JSON.parse(again.body).error.code,'SOURCE_CHANGED');assert.equal(fixture.writes.length,1);
});

test('USB requires explicit reset consent; cancelled discovery cannot later claim Main or promote its source',{timeout:30000},async t=>{
  const gate=deferred(t),readStarted=deferred(t);
  const fixture=preview(t,{requestDevice:async({path})=>{
    if(path==='/api/devices'){readStarted.resolve();await gate.promise;
      return {status:200,text:JSON.stringify(snapshot({mainPlayer:9}))};}
  }});
  const noConsent=await fixture.exchange('/api/connect',{body:JSON.stringify({transport:'usb',port:'A',password:'test-private-key'})});
  assert.ok(noConsent.status>=400);assert.equal(JSON.parse(noConsent.body).error.code,'USB_RESET_CONFIRMATION');
  assert.deepEqual(fixture.opened,[]);
  const pending=fixture.connect('A');await readStarted.promise;
  assert.equal((await fixture.exchange('/api/disconnect')).status,200);gate.resolve();
  const late=await pending;assert.ok(late.status>=400);assert.equal(JSON.parse(late.body).error.code,'CONNECTION_CANCELLED');
  assert.equal(fixture.calls.filter(call=>call.path==='/api/session').length,0);
  assert.ok(fixture.handles[0].closed);
  const source=JSON.parse((await fixture.exchange('/api/source',{method:'GET'})).body);
  assert.equal(source.connected,false);assert.equal(source.route,null);
});

function autoFixture(){
  const timers=[],gates=[];let opens=0,route=null;
  const auto=new AutoConnection({ports:async()=>[{port:'mock',connectionKey:'plug1'}],
    connect:async(candidate,current)=>{opens++;const gate=deferred();gates.push(gate);await gate.promise;
      if(!current())throw Object.assign(new Error('Cancelled selection'),{code:'CONNECTION_CANCELLED'});
      route={kind:'usb',port:candidate.port};},
    discover:async()=>[],getRoute:()=>route,healthy:()=>!!route,disconnect:()=>{route=null;},
    setTimer:(callback,ms)=>{const timer={callback,ms,unref(){},cancelled:false};timers.push(timer);return timer;},
    clearTimer:timer=>{if(timer)timer.cancelled=true;}});
  return {auto,timers,gates,get opens(){return opens;},get route(){return route;}};
}

test('a timed-out USB attempt stays latched after a late failure; only explicit Refresh permits another open',{timeout:30000},async()=>{
  const fixture=autoFixture(),{auto}=fixture;
  auto.configure({mode:'usb',confirmReset:true});await until(()=>fixture.opens===1);
  const first=auto.pending;fixture.timers.find(timer=>timer.ms===20000&&!timer.cancelled).callback();await first;
  assert.equal(auto.snapshot().error.code,'CONNECTION_TIMEOUT');
  assert.ok(auto.failedUsb.has('mock:plug1'));
  fixture.gates[0].reject(new Error('USB failure arrived after deadline'));await until(()=>auto.pending===null);
  auto.kick();await auto.pending;
  assert.equal(fixture.opens,1);assert.equal(fixture.route,null);assert.ok(auto.failedUsb.has('mock:plug1'));
  auto.refresh();await until(()=>fixture.opens===2);const refreshed=auto.pending;fixture.gates[1].resolve();await refreshed;
  assert.equal(auto.snapshot().status,'connected');assert.ok(!auto.failedUsb.has('mock:plug1'));auto.stop();
});

test('cancelled USB selection cannot publish a late route or clear its reset latch',{timeout:30000},async()=>{
  const fixture=autoFixture(),{auto}=fixture;
  auto.configure({mode:'usb',confirmReset:true});await until(()=>fixture.opens===1);
  const pending=auto.pending;auto.stop();fixture.gates[0].resolve();await pending;
  assert.equal(fixture.route,null);assert.equal(auto.snapshot().status,'idle');
  assert.equal(fixture.opens,1);assert.ok(auto.failedUsb.has('mock:plug1'));
});

function result(){
  return {version:1,id:'0100000001000001',match:5,mode:'score',demo:false,
    startedAt:'2026-11-30T11:00:00.000Z',endedAt:'2026-11-30T12:00:00.000Z',
    outcomeComplete:true,statsComplete:false,
    rules:{mode:'score',respawnMs:8000,reloadMs:2000,fireIntervalMs:120,ammoMax:40,lives:255,minutes:20,
      lights:true,friendlyFire:true,ammoUnlimited:false,killFront:100,killBack:100,deathFront:-50,deathBack:-50},
    teams:Array.from({length:8},(_,id)=>({id,name:'TEAM'+id,color:'#abcdef',lightsOff:false})),
    players:[{id:1,name:'MICHAEL',team:1,score:100,kills:2,deaths:1,shots:null,lives:255,alive:true,enabled:true},
      {id:2,name:'PAM',team:2,score:0,kills:1,deaths:2,shots:12,lives:255,alive:false,enabled:true}],
    winner:{kind:'team',id:1}};
}
async function historyFixture(t){
  const directory=await fs.mkdtemp(tmpdir()+'/lasergame-mutation42-');
  t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  return new GameHistory({path:directory+'/games.json'});
}
const participantMask=players=>players.reduce((mask,player)=>mask|(1<<(player.id-1)),0);

test('history enrichment fills nulls without rewriting captured profiles, dates, affiliations or known measurements',{timeout:30000},async t=>{
  const history=await historyFixture(t),original=result();await history.append(original);
  const incoming=structuredClone(original);incoming.statsComplete=true;
  incoming.players[0]={...incoming.players[0],name:'OTHER',score:999,kills:9,deaths:8,shots:10,lives:0,alive:false,enabled:false};
  incoming.players[1]={...incoming.players[1],team:3,score:77,kills:7,deaths:6,shots:13,lives:0,alive:true,enabled:false};
  incoming.teams[1]={...incoming.teams[1],name:'NEW',color:'#123456',lightsOff:true};
  incoming.rules.killFront=777;incoming.rules.ammoMax=99;
  incoming.startedAt='2026-12-01T11:00:00.000Z';incoming.endedAt='2026-12-01T12:00:00.000Z';
  incoming.password='never-export';incoming.rules.password='never-export';
  const enriched=await history.append(incoming);assert.equal(enriched.saved,true);
  const expected=validateResult(original);expected.statsComplete=true;expected.players[0].shots=10;
  assert.deepEqual(enriched.game,expected);assert.equal(participantMask(enriched.game.players),3);
  assert.ok(!JSON.stringify(await history.read()).includes('never-export'));
  assert.equal((await history.append(incoming)).saved,false);
  assert.equal((await history.read()).games.length,1);
});

test('history accepts truthful unknown-to-known results but rejects changed participant masks, false winners and completeness regression',{timeout:30000},async t=>{
  const history=await historyFixture(t),partial=result();partial.outcomeComplete=false;
  for(const key of ['team','score','kills','deaths','shots','lives','alive','enabled'])partial.players[0][key]=null;
  partial.winner=null;await history.append(partial);
  const complete=result();complete.statsComplete=true;complete.players[0].shots=10;
  const saved=await history.append(complete);assert.equal(saved.saved,true);assert.deepEqual(saved.game,validateResult(complete));
  await assert.rejects(history.append(partial),{code:'INVALID_HISTORY'});
  for(const change of [value=>value.players.pop(),value=>value.players[1].id=3,
    value=>value.players.push({...value.players[1],id:3,team:3,score:-1})]){
    const bad=structuredClone(complete);change(bad);await assert.rejects(history.append(bad),{code:'INVALID_HISTORY'});
  }
  const falseWinner=structuredClone(complete);falseWinner.winner.id=2;
  await assert.rejects(history.append(falseWinner),{code:'INVALID_HISTORY'});
  const unknown=structuredClone(complete);unknown.players[0].score=null;
  await assert.rejects(history.append(unknown),{code:'INVALID_HISTORY'});
  const stored=await history.read();assert.equal(stored.games.length,1);assert.equal(participantMask(stored.games[0].players),3);
  assert.deepEqual(stored.games[0],validateResult(complete));
});

test('history remains bounded and rejects an oversized result before writing it',{timeout:30000},async t=>{
  const history=await historyFixture(t),base=result();
  const oversized={...base,password:'x'.repeat(65536)};
  await assert.rejects(history.append(oversized),{code:'INVALID_HISTORY'});
  assert.deepEqual(await history.read(),{version:1,games:[]});
  for(let serial=1;serial<=201;++serial){const next=structuredClone(base);
    next.id=(0x0100000001000000n+BigInt(serial)).toString(16).padStart(16,'0');
    next.match=serial;next.endedAt=new Date(Date.parse(base.endedAt)+serial*1000).toISOString();await history.append(next);}
  const stored=await history.read();assert.equal(stored.games.length,200);assert.equal(stored.games[0].match,201);
  assert.equal(stored.games.at(-1).match,2);assert.ok(Buffer.byteLength(JSON.stringify(stored))<=5*1024*1024);
});
