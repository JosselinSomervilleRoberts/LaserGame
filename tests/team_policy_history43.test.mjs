import {test} from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import {tmpdir} from 'node:os';
import {GameHistory,validateResult,resultWinner as storedWinner} from '../scripts/game-history.mjs';
import {buildResult,mergeResult,resultWinner} from '../web/history.mjs';
import {DEFAULT_NAMES,DEFAULT_RULES,DEFAULT_TEAMS} from '../web/arena.mjs';

const players=()=>[
  {id:1,name:'MICHAEL',team:0,score:300,kills:3,deaths:0,shots:10,lives:2,alive:true,enabled:true},
  {id:2,name:'PAM',team:0,score:100,kills:1,deaths:0,shots:10,lives:1,alive:true,enabled:true},
  {id:3,name:'JIM',team:1,score:250,kills:3,deaths:1,shots:10,lives:0,alive:false,enabled:true}
];
function record(version=1){
  const teamPolicy=version>=2?'all-teams':'zero-is-solo';
  return {version,...(version>=2?{teamPolicy}:{}),id:version>=2?'new-team-policy-'+version:'legacy-team-policy',match:7,mode:'score',demo:false,
    startedAt:null,endedAt:'2026-11-30T12:00:00.000Z',outcomeComplete:true,statsComplete:true,rules:{...DEFAULT_RULES},
    teams:DEFAULT_TEAMS.slice(0,version===3?16:8).map((team,id)=>({...team,...(id===0?{name:version>=2?'PINK':'SOLO',color:version>=2?'#ef60a6':'#8d8d94'}:{})})),
    players:players(),winner:storedWinner(players(),'score',true,teamPolicy)};
}
test('team zero is a real side only under the explicit new team policy',()=>{
  assert.deepEqual(resultWinner(players(),'score'),{kind:'player',id:1});
  assert.deepEqual(resultWinner(players(),'score','all-teams'),{kind:'team',id:0});
  assert.equal(resultWinner(players(),'lives'),null);
  assert.deepEqual(resultWinner(players(),'lives','all-teams'),{kind:'team',id:0});
  assert.deepEqual(storedWinner(players(),'score',true,'all-teams'),{kind:'team',id:0});
  assert.equal(resultWinner([{...players()[0],team:null}],'score','all-teams'),null);
});
test('history accepts legacy and new records without inferring policy from labels or colours',()=>{
  assert.deepEqual(validateResult(record(1)).winner,{kind:'player',id:1});
  assert.deepEqual(validateResult(record(2)).winner,{kind:'team',id:0});
  assert.deepEqual(validateResult(record(3)).winner,{kind:'team',id:0});
  const legacyPink=record(1);legacyPink.teams[0].name='PINK';legacyPink.teams[0].color='#ef60a6';
  assert.deepEqual(validateResult(legacyPink).winner,{kind:'player',id:1});
  for(const value of [{...record(1),teamPolicy:'all-teams'},{...record(2),teamPolicy:undefined},{...record(2),teamPolicy:'zero-is-solo'},{...record(2),winner:{kind:'player',id:1}}])
    assert.throws(()=>validateResult(value),{code:'INVALID_HISTORY'});
});
test('a mixed history file preserves old winners and profiles and rejects same-ID policy reuse',async t=>{
  const directory=await fs.mkdtemp(tmpdir()+'/lasergame-policy-history-');t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  const history=new GameHistory({path:directory+'/games.json'}),legacy=record(1),modern=record(2),expanded=record(3);
  await history.append(legacy);await history.append(modern);await history.append(expanded);
  const data=await new GameHistory({path:directory+'/games.json'}).read();
  assert.equal(data.version,1);assert.equal(data.games.length,3);
  assert.deepEqual(data.games.find(game=>game.id===legacy.id),validateResult(legacy));
  assert.equal(data.games.find(game=>game.id===legacy.id).teams[0].name,'SOLO');
  assert.equal(data.games.find(game=>game.id===modern.id).teamPolicy,'all-teams');
  assert.equal(data.games.find(game=>game.id===modern.id).teams.length,8);
  assert.equal(data.games.find(game=>game.id===expanded.id).teams.length,16);
  await assert.rejects(history.append({...modern,id:legacy.id}),{code:'INVALID_HISTORY'});
  assert.deepEqual(mergeResult(legacy,{...modern,id:legacy.id}),legacy);
});
test('terminal result creation uses descriptor policy and never guesses from the current arena',()=>{
  const snapshot={match:7,demo:false,arena:{names:DEFAULT_NAMES,teams:DEFAULT_TEAMS,rules:DEFAULT_RULES,defaults:DEFAULT_RULES,
    revisions:{names:1,teams:1,rules:1,defaults:1},teamPolicy:'all-teams'},
    meta:{descriptorKnown:true,gameId:'0100000100000001',gameEnded:true,participantMask:7,mode:'score',teamPolicy:'all-teams'},
    devices:players().map(player=>({...player,kind:'gun',match:7,playing:false,online:true,statusFresh:true,scoreFresh:true,shotsKnown:true}))};
  const modern=buildResult(snapshot);assert.equal(modern.version,3);assert.equal(modern.teamPolicy,'all-teams');
  assert.deepEqual(modern.winner,{kind:'team',id:0});
  snapshot.meta.teamPolicy='zero-is-solo';assert.equal(buildResult(snapshot),null);
  snapshot.arena.teamPolicy='zero-is-solo';assert.equal(buildResult(snapshot),null); // Current fifteen-slot profile is not an old end profile.
  snapshot.arena.names=DEFAULT_NAMES.slice(0,9);snapshot.arena.teams=DEFAULT_TEAMS.slice(0,8);assert.equal(buildResult(snapshot).version,1);
  assert.deepEqual(buildResult(snapshot).winner,{kind:'player',id:1});
  snapshot.meta.teamPolicy=null;assert.equal(buildResult(snapshot),null);
});
