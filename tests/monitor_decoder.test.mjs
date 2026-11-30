import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {decodeMonitor,MONITOR_MIME} from '../scripts/monitor-wire.mjs';
import {requestHost,readBoundedBytes} from '../scripts/real-source.mjs';

const fixture=name=>Buffer.from(readFileSync(new URL('./fixtures/monitor-v1-'+name+'.hex',import.meta.url),'utf8').replace(/\s/g,''),'hex');
const legacyExpected=data=>{data.meta={...data.meta,teamPolicy:'zero-is-solo'};if(data.arena)data.arena.teamPolicy='zero-is-solo';data.setup={known:false,busy:null,failed:null,errorCode:null,mask:null,requestId:null};return data;};
const expected=name=>legacyExpected(JSON.parse(readFileSync(new URL('./fixtures/monitor-v1-'+name+'.json',import.meta.url),'utf8')));
const fresh=fixture('fresh');
function small(){const bytes=Buffer.concat([fresh.subarray(0,136),fresh.subarray(136,192)]);bytes.writeUInt16LE(bytes.length,4);bytes[6]=1;bytes[7]=bytes[124]=bytes[125]=0;return bytes;}
function errors(relay,cache){const at=136+fresh[6]*56+fresh[7]*21,one=Buffer.from(relay),two=Buffer.from(cache),bytes=Buffer.concat([fresh.subarray(0,at),one,two]);bytes.writeUInt16LE(bytes.length,4);bytes[124]=one.length;bytes[125]=two.length;return bytes;}
async function serve(t,handler){const server=createServer(handler);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));return {origin:'http://127.0.0.1:'+server.address().port};}
const json=(response,value,status=200)=>{response.writeHead(status,{'Content-Type':'application/json'});response.end(JSON.stringify(value));};
const binary=(response,bytes=fresh,mime=MONITOR_MIME)=>{response.writeHead(200,{'Content-Type':mime});response.end(bytes);};

test('decoder matches actual C++ fresh/stale golden frames field for field',()=>{
  for(const name of ['fresh','stale','40-fresh','40-stale'])assert.deepEqual(decodeMonitor(fixture(name)),expected(name));
  const known=decodeMonitor(fresh).devices[0];assert.equal(known.score,-2147483648);assert.equal(known.rx,4294967295);assert.equal(known.remainingMs,4294967295);
  assert.equal(decodeMonitor(fixture('stale')).devices[0].age,4294967.295);
  const padded=Buffer.concat([Buffer.alloc(9),fresh,Buffer.alloc(7)]).subarray(9,9+fresh.length);
  assert.deepEqual(decodeMonitor(padded),expected('fresh'));assert.deepEqual(decodeMonitor(Uint8Array.from(fresh).buffer),expected('fresh'));
});
test('forty records fit the unchanged wire format while forty-one and oversized frames are rejected',()=>{
  const bytes=fixture('40-fresh');assert.equal(bytes.length,3050);assert.equal(decodeMonitor(bytes).devices.length,40);
  const overflow=Buffer.from(bytes);overflow[6]=41;assert.throws(()=>decodeMonitor(overflow),{code:'INVALID_RESPONSE'});
  assert.throws(()=>decodeMonitor(Buffer.concat([bytes,Buffer.of(0)])),{code:'INVALID_RESPONSE'});
});
test('unknown device measurements stay null, rules stay absent and target position is not invented',()=>{
  const bytes=small();bytes[136]=2;bytes[137]=254;bytes[138]=0;bytes.writeUInt16LE(0,140);bytes.writeUInt16LE(0,142);bytes.writeUInt32LE(0,152);
  const d=decodeMonitor(bytes).devices[0];
  assert.equal(d.protocol,0);assert.equal(d.firmwareCode,0);assert.equal(d.mac,'32:32:32:32:50:fe');
  for(const key of ['age','uptime','rx','drops','heap','gap','position','gun','paired','finalized'])assert.equal(d[key],null,key);
  assert.equal(d.hue,0);assert.equal(d.linked,0);assert.equal(d.rules,undefined);
  bytes[136]=1;bytes[137]=9;bytes[138]=255;bytes.writeUInt32LE(0x000010e0,152);
  const gun=decodeMonitor(bytes).devices[0];for(const key of ['remainingMs','ammo','respawns','score','kills','deaths'])assert.equal(gun[key],null,key);
  assert.equal(gun.lights,1);assert.equal(gun.front,0);assert.equal(gun.hue,224);assert.equal(gun.rules,undefined);assert.equal(gun.friendlyFire,undefined);
});
test('malformed binary identities, flags, lengths, telemetry and transfer ranges fail closed',()=>{
  const changes=[
    b=>b[0]=0,b=>b[3]=49,b=>b.writeUInt16LE(b.length-1,4),b=>b[6]=41,b=>b[7]=21,b=>b[124]=128,b=>b[125]=128,
    b=>b.writeUInt16LE(16,12),b=>b[116]=4,b=>b[95]=1,b=>b.writeUInt16LE(1,126),b=>b.writeUInt16LE(1,134),
    b=>b[8]=0,b=>b[8]=10,b=>b[9]=0,b=>b[9]=10,b=>b[10]=0,b=>b[10]=14,b=>b[11]=4,b=>b.writeUInt32LE(0,16),b=>b.writeUInt16LE(399,14),b=>b[23]=4,
    b=>b[94]=6,b=>b.writeUInt32LE(0x1000000,24),b=>b.writeUInt32LE(0x1000000,96),b=>b.writeUInt32LE(0x1000000,120),b=>b.writeUInt32LE(b.readUInt32LE(104)+1,100),b=>b.writeUInt32LE(1,112),
    b=>b.writeUInt32LE(0,120),b=>b[117]=3,b=>b[118]=10,b=>b[119]=0,b=>b[119]=6,
    b=>b[136]=0,b=>b[137]=0,b=>b[137]=10,b=>b[139]=1,b=>b[147]=1,b=>b.writeUInt16LE(0xffff,140),
    b=>b.writeUInt16LE(b.readUInt16LE(140)&~(1<<14),140),b=>b.writeUInt16LE(b.readUInt16LE(140)&~(1<<5),140),b=>b.writeUInt16LE(b.readUInt16LE(140)&~(1<<8),140),
    b=>b.writeUInt32LE(((b.readUInt32LE(152)&~0xff0000)|(51<<16))>>>0,152),
    b=>b[136+9*56+1]=255,b=>b.copy(b,192,136,192),
    b=>b.writeUInt32LE((b.readUInt32LE(136+9*56+16)|0x1000)>>>0,136+9*56+16),
    b=>b.writeUInt32LE((b.readUInt32LE(136+9*56+16)&~255)|1,136+9*56+16),
    b=>b.writeUInt32LE((b.readUInt32LE(136+9*56+16)&~0xff0000)|(10<<16),136+9*56+16),
    b=>b[136+32*56+20*21]=255
  ];
  for(const change of changes){const bytes=Buffer.from(fresh);change(bytes);assert.throws(()=>decodeMonitor(bytes),{code:'INVALID_RESPONSE'},String(change));}
  for(const bytes of [fresh.subarray(0,135),fresh.subarray(0,fresh.length-1),Buffer.concat([small(),Buffer.of(0)])])assert.throws(()=>decodeMonitor(bytes),{code:'INVALID_RESPONSE'});
});
test('UTF-8 error strings, raw diagnostic MACs and future header firmware retain exact values',()=>{
  const bytes=errors('café 🔵','缓存');bytes.set([0xa4,0xcf,0x12,0xe8,0,10],128);bytes.writeUInt16LE(401,14);
  const d=decodeMonitor(bytes);assert.equal(d.relay.error,'café 🔵');assert.equal(d.cache.error,'缓存');assert.equal(d.radioIdentity.station,'A4:CF:12:E8:00:0A');assert.equal(d.firmware,'4.1');
  const bad=errors('x','');bad[bad.length-1]=0xc2;assert.throws(()=>decodeMonitor(bad),{code:'INVALID_RESPONSE'});
});
test('bounded byte reader preserves chunks and releases/cancels response ownership',async()=>{
  const response=new Response(new ReadableStream({start(controller){for(let at=0;at<fresh.length;at+=7)controller.enqueue(fresh.subarray(at,at+7));controller.close();}}));
  assert.deepEqual(await readBoundedBytes(response),fresh);assert.equal(response.body.locked,false);
  let count=0,cancelled=false;const large=new Response(new ReadableStream({pull(controller){controller.enqueue(new Uint8Array(count++?1:65536));},cancel(){cancelled=true;}}));
  await assert.rejects(readBoundedBytes(large),{code:'RESPONSE_TOO_LARGE'});assert.equal(cancelled,true);assert.equal(large.body.locked,false);
});
test('validated paginated JSON enables one compact read and never redirects or repeats controls',async t=>{
  const calls=[];const config=await serve(t,async(request,response)=>{
    calls.push({path:request.url,method:request.method});
    if(request.url==='/api/monitor'){binary(response);return;}
    if(request.url==='/api/control'){let body='';for await(const chunk of request)body+=chunk;assert.equal(body,'player=1&action=stop');assert.equal(request.headers['x-lasergame-control'],'1');json(response,{queued:true},202);return;}
    const page=request.url==='/api/devices'?0:Number(request.url.split('/').at(-1));
    json(response,{...expected('fresh'),page,pages:4,events:page?[]:expected('fresh').events,devices:expected('fresh').devices.slice(page*8,page*8+8)});
  });
  config.compactMonitor=false;const first=JSON.parse((await requestHost(config,'/api/devices')).text);assert.equal(first.devices.length,32);assert.equal(config.compactMonitor,true);assert.equal(config.player,9);
  assert.deepEqual(JSON.parse((await requestHost(config,'/api/devices')).text),expected('fresh'));
  assert.equal((await requestHost(config,'/api/control',{method:'POST',body:'player=1&action=stop'})).status,202);
  assert.deepEqual(calls.map(c=>c.path),['/api/devices','/api/devices/1','/api/devices/2','/api/devices/3','/api/monitor','/api/control']);assert.equal(calls.at(-1).method,'POST');
});
test('legacy JSON without the capability stays JSON and invalid first JSON cannot enable compact mode',async t=>{
  const calls=[];const config=await serve(t,(request,response)=>{calls.push(request.url);if(request.url==='/api/monitor'){response.writeHead(404);response.end('Not found');return;}json(response,{demo:false,protocol:5,devices:[]});});
  await requestHost(config,'/api/devices');await requestHost(config,'/api/devices');assert.equal(config.compactMonitor,false);assert.deepEqual(calls,['/api/monitor','/api/devices','/api/devices']);
  const bad=await serve(t,(_,response)=>json(response,{compactMonitor:true,demo:false,protocol:4,devices:[]}));bad.compactMonitor=false;
  await assert.rejects(requestHost(bad,'/api/devices'),{code:'PROTOCOL_MISMATCH'});assert.equal(bad.compactMonitor,false);
});
test('only compact 404 permits one read-only JSON fallback and resets the preference',async t=>{
  const calls=[];const config=await serve(t,(request,response)=>{calls.push(request.url);if(request.url==='/api/monitor'){response.writeHead(404);response.end('Not found');}else json(response,expected('fresh'));});
  Object.assign(config,{compactMonitor:true,player:9});assert.deepEqual(JSON.parse((await requestHost(config,'/api/devices')).text),expected('fresh'));
  assert.equal(config.compactMonitor,false);assert.deepEqual(calls,['/api/monitor','/api/devices']);
});
test('wrong MIME, malformed binary and Main API errors never downgrade to JSON',async t=>{
  for(const mode of ['mime','magic','busy']){
    const calls=[];const config=await serve(t,(request,response)=>{calls.push(request.url);if(mode==='busy'){json(response,{error:{code:'RECEIVER_UPDATING',message:'Streaming receiver firmware'}},503);return;}const bytes=Buffer.from(fresh);if(mode==='magic')bytes[0]=0;binary(response,bytes,mode==='mime'?'application/json':MONITOR_MIME);});
    config.compactMonitor=true;await assert.rejects(requestHost(config,'/api/devices'),{code:mode==='busy'?'RECEIVER_UPDATING':'INVALID_RESPONSE'});assert.deepEqual(calls,['/api/monitor']);assert.equal(config.compactMonitor,true);
  }
});
test('compact host identity is fenced while a new Main generation is legitimate',async t=>{
  const bytes=Buffer.from(fresh);bytes[9]=8;bytes.writeUInt32LE(123,16);
  const config=await serve(t,(_,response)=>binary(response,bytes,' Application/vnd.lasergame.monitor ; version=1'));Object.assign(config,{compactMonitor:true,player:9});
  const data=JSON.parse((await requestHost(config,'/api/devices')).text);assert.equal(data.mainPlayer,8);assert.equal(data.mainTerm,123);
  config.player=8;await assert.rejects(requestHost(config,'/api/devices'),{code:'SOURCE_CHANGED'});
});
test('five JSON pages negotiate a forty-device compact frame without dropping records',async t=>{
  const calls=[],reference=expected('40-fresh');
  const config=await serve(t,(request,response)=>{
    calls.push(request.url);if(request.url==='/api/monitor'){binary(response,fixture('40-fresh'));return;}
    const page=request.url==='/api/devices'?0:Number(request.url.split('/').at(-1));json(response,{...reference,page,pages:5,devices:reference.devices.slice(page*8,page*8+8),events:page?[]:reference.events});
  });
  config.compactMonitor=false;assert.equal(JSON.parse((await requestHost(config,'/api/devices')).text).devices.length,40);
  assert.deepEqual(JSON.parse((await requestHost(config,'/api/devices')).text),reference);
  assert.deepEqual(calls,['/api/devices','/api/devices/1','/api/devices/2','/api/devices/3','/api/devices/4','/api/monitor']);
});
test('actual LGM2 C++ golden frames retain profile, actions, nullable state and clock epoch',()=>{
  for(const state of ['fresh','stale']){const hex=readFileSync(new URL('./fixtures/monitor-v2-40-'+state+'.hex',import.meta.url),'utf8').replace(/\s/g,''),reference=legacyExpected(JSON.parse(readFileSync(new URL('./fixtures/monitor-v2-40-'+state+'.json',import.meta.url),'utf8')));assert.deepEqual(decodeMonitor(Buffer.from(hex,'hex')),reference);}
  const bytes=Buffer.from(readFileSync(new URL('./fixtures/monitor-v2-40-fresh.hex',import.meta.url),'utf8').replace(/\s/g,''),'hex'),d=decodeMonitor(bytes);assert.equal(bytes.length,4062);assert.equal(d.controlVersion,1);assert.equal(d.devices[0].health,9);assert.equal(d.devices[0].ammoMax,99);assert.equal(d.devices[9].hasSavedKit,null);
  const profile=bytes.length-212,changes=[b=>b.writeUInt16LE(0,126),b=>b.writeUInt16LE(256,134),b=>b.writeUInt16LE(400,14),b=>b[136+58]=1,b=>b[136+58]=32,b=>b[136+57]=0,b=>b[profile+7]=88,b=>b[profile+72+11]=1,b=>b[profile+168+24]=1,b=>b[profile+168+10]=100,b=>b.writeUInt32LE(0,profile+200)];
  for(const change of changes){const bad=Buffer.from(bytes);change(bad);assert.throws(()=>decodeMonitor(bad),{code:'INVALID_RESPONSE'});}
});
