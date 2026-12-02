import {test} from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {GameHistory,validateResult,resultWinner} from '../scripts/game-history.mjs';

function record() {
  const rules={mode:'score',respawnMs:8000,reloadMs:2000,fireIntervalMs:120,ammoMax:40,lives:255,minutes:20,
    lights:true,friendlyFire:true,ammoUnlimited:false,holdToFire:false,killFront:100,killBack:100,deathFront:-50,deathBack:-50};
  const players=[{id:1,name:'MICHAEL',team:1,score:100,kills:2,deaths:1,shots:10,lives:255,alive:true,enabled:true},
    {id:2,name:'PAM',team:2,score:0,kills:1,deaths:2,shots:12,lives:255,alive:false,enabled:true}];
  return {version:1,id:'0100000001000001',match:5,mode:'score',demo:false,startedAt:null,endedAt:'2026-11-30T12:00:00.000Z',
    outcomeComplete:true,statsComplete:true,rules,teams:Array.from({length:8},(_,id)=>({id,name:'TEAM'+id,color:'#abcdef',lightsOff:false})),players,winner:{kind:'team',id:1}};
}
test('Results preserve unknown shots without hiding a known winner; missing affiliation is not SOLO',()=>{
  const value=record();value.players[0].shots=null;value.statsComplete=false;assert.equal(validateResult(value).winner.id,1);
  value.players[0].team=null;assert.throws(()=>validateResult(value),{code:'INVALID_HISTORY'});
  value.outcomeComplete=false;value.winner=null;assert.equal(validateResult(value).players[0].team,null);
});
test('Lives needs exactly one surviving side, not an unequal sum at a manual stop',()=>{
  assert.equal(resultWinner([{id:1,team:1,lives:5},{id:2,team:2,lives:2}],'lives',true),null);
  assert.deepEqual(resultWinner([{id:1,team:1,lives:2},{id:2,team:1,lives:1},{id:3,team:2,lives:0}],'lives',true),{kind:'team',id:1});
  assert.equal(resultWinner([{id:1,team:1,lives:0},{id:2,team:2,lives:0}],'lives',true),null);
});
test('History strips arbitrary extras and rejects false completeness/winner/dates/demo',()=>{
  const value=record();value.password='never store';value.rules.password='also strip';
  assert.ok(!JSON.stringify(validateResult(value)).includes('password'));
  for(const mutate of [v=>v.demo=true,v=>v.players[0].score=null,v=>v.winner.id=2,v=>v.endedAt='1',v=>v.players.push({...v.players[0]})]){
    const bad=record();mutate(bad);assert.throws(()=>validateResult(bad),{code:'INVALID_HISTORY'});
  }
});
test('Atomic local history deduplicates IDs, upgrades incomplete data and rejects regression/corruption',async t=>{
  const root=await fs.mkdtemp(tmpdir()+'/lasergame-history-');t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const path=pathToFileURL(root+'/with spaces/games.json'),history=new GameHistory({path});assert.deepEqual(await history.read(),{version:1,games:[]});
  const partial=record();partial.outcomeComplete=false;partial.statsComplete=false;partial.players[0].score=null;partial.players[0].shots=null;partial.winner=null;
  assert.equal((await history.append(partial)).saved,true);assert.equal((await history.append(record())).saved,true);
  assert.equal((await history.append(record())).saved,false);assert.equal((await history.read()).games.length,1);
  await assert.rejects(history.append(partial),{code:'INVALID_HISTORY'});
  await fs.writeFile(path,'not JSON');await assert.rejects(history.read(),{code:'INVALID_HISTORY'});
  await assert.rejects(history.append(record()),{code:'INVALID_HISTORY'});assert.equal(await fs.readFile(path,'utf8'),'not JSON');
});
test('optional timelines round-trip locally, strip extras and cannot replace a frozen recording',async t=>{
  const root=await fs.mkdtemp(tmpdir()+'/lasergame-trends-');t.after(()=>fs.rm(root,{recursive:true,force:true}));const history=new GameHistory({path:pathToFileURL(root+'/games.json')}),value=record();
  await history.append(value);assert.equal((await history.read()).games[0].timeline,undefined);
  value.timeline={version:1,startedAt:'2026-11-30T11:59:58.000Z',stepMs:2000,players:[1,2],samples:[[0,[1,0,0,0,null,null],[2,0,0,0,0,null]],[2000,[1,100,2,1,10,null],[2,0,1,2,12,null]]],password:'never store'};
  assert.equal((await history.append(value)).saved,true);const saved=(await history.read()).games[0];assert.equal(saved.timeline.samples.length,2);assert.ok(!JSON.stringify(saved).includes('password'));
  value.timeline.samples[1][1][1]=500;assert.equal((await history.append(value)).saved,false);assert.equal((await history.read()).games[0].timeline.samples[1][1][1],100);
  value.timeline.samples[1][0]=0;await assert.rejects(history.append(value),{code:'INVALID_HISTORY'});assert.equal((await history.read()).games[0].timeline.samples[1][0],2000);
});
