import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DEFAULT_NAMES,DEFAULT_TEAMS,DEFAULT_RULES,kitReady42,startReadinessReason} from '../web/arena.mjs';

const fixture=()=>{
  const arena={teamPolicy:'all-teams',names:[...DEFAULT_NAMES],teams:structuredClone(DEFAULT_TEAMS),rules:{...DEFAULT_RULES},defaults:{...DEFAULT_RULES},revisions:{names:1,teams:1,rules:1,defaults:1}};
  const pairs=[[1,[1,2]],[2,[5,6]],[3,[3,4]],[4,[7,8]],[5,[9,10]],[7,[19,20]],[8,[21,22]],[9,[23,24]]];
  const guns=pairs.map(([id])=>({kind:'gun',id,protocol:5,firmwareCode:422,online:true,statusFresh:true,lowPower:false,disabled:false,teamConfirmed:true,team:0,hasSavedKit:true,setupRevs:{...arena.revisions},front:1,back:1}));
  const targets=pairs.flatMap(([owner,ids])=>ids.map((id,index)=>({kind:'target',id,gun:owner,position:index?'Back':'Front',protocol:5,firmwareCode:417,online:true,statusFresh:true,finalized:true,linked:1,lowPower:false})));
  return {controlVersion:4,mainPlayer:1,mainTerm:7,mainReady:true,arena,devices:[...guns,...targets]};
};
const player=(data,id=1)=>data.devices.find(d=>d.kind==='gun'&&d.id===id);
const reason=(data,id=1)=>startReadinessReason(player(data,id),data.devices,data);
const expectBlocked=(data,expected,id=1)=>{
  assert.equal(kitReady42(player(data,id),data.devices,data),false);
  assert.equal(reason(data,id),expected);
};

test('Start reasons use canonical readiness and independent compatibility floors, never matching releases',()=>{
  const data=fixture(),before=structuredClone(data);
  for(const gun of data.devices.filter(d=>d.kind==='gun')){
    assert.equal(kitReady42(gun,data.devices,data),true);assert.equal(startReadinessReason(gun,data.devices,data),'');
  }
  assert.deepEqual(data,before);
  player(data,2).firmwareCode=412;
  data.devices.filter(d=>d.kind==='target'&&d.gun===2).forEach(d=>d.firmwareCode=412);
  assert.equal(reason(data,2),'');
  // Explanatory labels must not invent new admission requirements.
  player(data,2).controlReady=false;player(data,2).hasSavedKit=null;data.mainReady=false;
  assert.equal(kitReady42(player(data,2),data.devices,data),true);assert.equal(reason(data,2),'');
});

test('a decoded monitor fixture reports ready through the same canonical predicate',()=>{
  const data=JSON.parse(readFileSync(new URL('./fixtures/monitor-v5-48-score-fresh-ended.json',import.meta.url),'utf8'));
  for(const device of data.devices){device.lowPower=false;if(device.kind==='gun'){device.disabled=false;device.firmwareCode=422;}else device.firmwareCode=417;}
  const main=player(data,data.mainPlayer);
  assert.equal(kitReady42(main,data.devices,data),true);assert.equal(startReadinessReason(main,data.devices,data),'');
});

test('six missing targets leave saved-kit players unavailable without guessing identities or losing other ready players',()=>{
  const data=fixture(),missing=new Set([3,4,19,20,21,22]);
  data.devices=data.devices.filter(d=>d.kind!=='target'||!missing.has(d.id));
  for(const id of [3,7,8]){player(data,id).front=player(data,id).back=0;expectBlocked(data,'Targets missing',id);assert.equal(player(data,id).hasSavedKit,true);}
  assert.equal(data.devices.length,18);
  assert.deepEqual(data.devices.filter(d=>d.kind==='gun'&&reason(data,d.id)==='').map(d=>d.id),[1,2,4,5,9]);
  assert.ok(data.devices.every(d=>d.kind!=='target'||!missing.has(d.id)));
});

test('readiness explanations distinguish missing, stale, sleeping and unknown-power target reports',()=>{
  for(const [field,value,expected] of [['online',false,'Front offline'],['statusFresh',false,'Front offline'],['lowPower',true,'Front low power'],['lowPower',null,'Front power unknown'],['finalized',false,'Pairing incomplete'],['linked',0,'Pairing incomplete'],['firmwareCode',411,'Needs update'],['firmwareCode',null,'Firmware unknown']]){
    const data=fixture();data.devices.find(d=>d.kind==='target'&&d.gun===1&&d.position==='Front')[field]=value;expectBlocked(data,expected);
  }
  for(const position of ['Front','Back']){const data=fixture();data.devices=data.devices.filter(d=>!(d.kind==='target'&&d.gun===1&&d.position===position));expectBlocked(data,position+' missing');}
  const data=fixture();player(data).front=0;expectBlocked(data,'Front missing');
  player(data).front=1;player(data).back=0;expectBlocked(data,'Back missing');
});

test('short reasons cover player, settings, Main and frame availability without changing eligibility',()=>{
  for(const [field,value,expected] of [['online',false,'Offline'],['statusFresh',false,'Offline'],['lowPower',true,'Main low power'],['lowPower',null,'Main power unknown'],['disabled',true,'Disabled'],['teamConfirmed',false,'Choose team'],['setupRevs',{},'Sync settings'],['firmwareCode',400,'Needs update'],['firmwareCode',null,'Firmware unknown'],['protocol',4,'Needs update'],['usbUploading',true,'Updating'],['usbUnavailableTarget',true,'Updating']]){
    const data=fixture();player(data)[field]=value;expectBlocked(data,expected);
  }
  for(const [field,value,expected] of [['lowPower',true,'Low power'],['lowPower',null,'Power unknown']]){const data=fixture();player(data,2)[field]=value;expectBlocked(data,expected,2);}
  const oldGun=fixture();player(oldGun,2).firmwareCode=411;expectBlocked(oldGun,'Needs update',2);
  const offline=fixture();player(offline).online=false;expectBlocked(offline,'Main offline',2);
  const frame=fixture();frame.controlVersion=0;expectBlocked(frame,'Needs update');
});

test('legacy frame acceptance and qualifying duplicate reports stay unchanged',()=>{
  const data=fixture();data.controlVersion=2;
  for(const d of data.devices){d.firmwareCode=402;delete d.lowPower;}
  assert.equal(reason(data),'');
  const current=fixture(),front=current.devices.find(d=>d.kind==='target'&&d.gun===1&&d.position==='Front');
  current.devices.unshift({...front,online:false,statusFresh:false,lowPower:true});
  assert.equal(kitReady42(player(current),current.devices,current),true);assert.equal(reason(current),'');
});
