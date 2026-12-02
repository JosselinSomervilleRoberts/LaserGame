import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_NAMES,DEFAULT_TEAMS,DEFAULT_RULES,validArena,colorSynced,gameRowStyle,kitReady42,gameValueKnown,gameStatsKnown,rankGamePlayers,teamStandings,matchClock,settingsConfirmed} from '../web/arena.mjs';
const arena={names:DEFAULT_NAMES,teams:DEFAULT_TEAMS,rules:DEFAULT_RULES,defaults:DEFAULT_RULES,revisions:{names:1,teams:1,rules:1,defaults:1}};
const gun={kind:'gun',id:1,protocol:5,firmwareCode:402,online:true,statusFresh:true,playing:1,alive:1,team:1,teamConfirmed:true,setupRevs:{names:1,teams:1,rules:1,defaults:1},front:1,back:1,match:10,score:100,kills:1,deaths:0,scoreFresh:true,remainingMs:60000,clockEpoch:1};
test('4.2 readiness requires every participant component and actual confirmed configuration',()=>{
  const targets=['Front','Back'].map((position,index)=>({kind:'target',id:17+index,gun:1,position,online:true,statusFresh:true,finalized:true,linked:1,firmwareCode:402}));const meta={mainPlayer:1,controlVersion:2,arena};
  assert.equal(validArena(arena),true);assert.equal(kitReady42(gun,[gun,...targets],meta),true);
  for(const change of [{firmwareCode:400},{teamConfirmed:null},{setupRevs:{names:1,teams:2,rules:1}},{online:false}])assert.equal(kitReady42({...gun,...change},[gun,...targets],meta),false);
  assert.equal(kitReady42(gun,[gun,{...targets[0],firmwareCode:400},targets[1]],meta),false);assert.equal(kitReady42(gun,[gun,...targets],{...meta,controlVersion:0}),false);
});
test('4.4 Main requires IR14 firmware on the gun and both targets, but does not retire 4.3 configuration',()=>{
  const current={...gun,firmwareCode:404},targets=['Front','Back'].map((position,index)=>({kind:'target',id:17+index,gun:1,position,online:true,statusFresh:true,finalized:true,linked:1,firmwareCode:404})),meta={mainPlayer:1,controlVersion:3,arena:{...arena,teamPolicy:'all-teams'}};
  assert.equal(kitReady42(current,[current,...targets],meta),true);
  for(let index=0;index<2;index++){const mixed=targets.map((target,i)=>i===index?{...target,firmwareCode:403}:target);assert.equal(kitReady42(current,[current,...mixed],meta),false);}
  const follower={...current,id:2,firmwareCode:403};assert.equal(kitReady42(follower,[current,follower,...targets.map(d=>({...d,gun:2}))],meta),false);
  const previous={...current,firmwareCode:403};assert.equal(kitReady42(previous,[previous,...targets.map(d=>({...d,firmwareCode:403}))],meta),true);
});
test('alive and dead rows retain actual RGB; offline and unsynced rows remain gray',()=>{
  assert.match(gameRowStyle(gun,arena),/--row-color:#ff0000/);
  assert.match(gameRowStyle({...gun,alive:0},arena),/--row-color:#ff0000/);
  for(const changes of [{online:false},{statusFresh:false},{setupRevs:{names:1,teams:2,rules:1}}])assert.equal(gameRowStyle({...gun,...changes},arena),'');
  assert.equal(colorSynced({...gun,setupRevs:{teams:2}},arena),false);
});
test('4.9 Main requires 4.9 on each participant and both targets while old lobby diagnostics remain readable',()=>{
  const current={...gun,firmwareCode:409},targets=['Front','Back'].map((position,index)=>({kind:'target',id:17+index,gun:1,position,online:true,statusFresh:true,finalized:true,linked:1,firmwareCode:409})),meta={mainPlayer:1,controlVersion:4,arena:{...arena,teamPolicy:'all-teams'}};
  assert.equal(kitReady42(current,[current,...targets],meta),true);
  for(let index=0;index<2;index++)assert.equal(kitReady42(current,[current,...targets.map((d,i)=>i===index?{...d,firmwareCode:408}:d)],meta),false);
  const follower={...current,id:2,firmwareCode:408};assert.equal(kitReady42(follower,[current,follower,...targets.map(d=>({...d,gun:2}))],meta),false);
  const previous={...current,firmwareCode:408};assert.equal(kitReady42(previous,[previous,...targets.map(d=>({...d,firmwareCode:408}))],meta),true);
});
test('team totals use current-match reported scores, never stale values or solo aggregation',()=>{
  const ds=[gun,{...gun,id:2,score:500,online:false},{...gun,id:3,team:2,score:80},{...gun,id:4,team:0,score:900},{...gun,id:5,team:3,match:9,score:1000}];
  const ranked=teamStandings(ds,arena,10);assert.deepEqual(ranked.map(d=>[d.id,d.score]),[[2,80],[1,null]]);assert.ok(!ranked.some(d=>d.id===0||d.id===3));
  assert.deepEqual(rankGamePlayers(ds,10).map(d=>d.id),[4,1,3,2]);
});
test('team zero aggregates only under explicit all-teams policy, never from its name or pink colour',()=>{
  const ds=[{...gun,team:0,score:100,lives:3},{...gun,id:2,team:0,score:200,lives:2}];assert.equal(teamStandings(ds,arena,10,'score').length,0);assert.equal(teamStandings(ds,arena,10,'score','zero-is-solo').length,0);const all=teamStandings(ds,arena,10,'score','all-teams');assert.equal(all.length,1);assert.equal(all[0].id,0);assert.equal(all[0].score,300);assert.equal(all[0].lives,5);
});
test('Lives ranks and team totals use fresh remaining lives, never points or offline elimination',()=>{
  const ds=[{...gun,id:1,lives:1,score:9999},{...gun,id:2,team:2,lives:5,score:0},{...gun,id:3,lives:9,score:99999,online:false},{...gun,id:4,team:3,lives:2,disabled:true},{...gun,id:5,team:4,lives:null,score:20000}];
  assert.deepEqual(rankGamePlayers(ds,10,'lives').map(d=>d.id),[2,4,1,3,5]);const totals=teamStandings(ds,arena,10,'lives');assert.deepEqual(totals.map(d=>[d.id,d.lives]),[[2,5],[3,2],[1,null],[4,null]]);assert.equal(gameValueKnown(ds[2],10,'lives'),false);assert.equal(gameValueKnown({...gun,lives:256},10,'lives'),false);
  const stats={...gun,score:null,scoreFresh:false,statsFresh:true,lives:3,shotsKnown:true,shots:4};assert.equal(gameStatsKnown(stats,10),true);assert.equal(gameValueKnown(stats,10,'lives'),true);assert.equal(gameValueKnown(stats,10,'score'),false);
});
test('clock display prefers the newest epoch so stale Main cannot undo an extension',()=>{
  const clock=matchClock([gun,{...gun,id:2,clockEpoch:2,remainingMs:360000}],{mainPlayer:1,match:10});assert.equal(clock.epoch,2);assert.equal(clock.remainingMs,360000);
});
test('revision confirmation requires matching values and every affected gun',()=>{
  const pending={kind:'rules',mainPlayer:1,mainTerm:7,revision:2,players:[1,2],rules:{...DEFAULT_RULES,reloadMs:5000}},meta={mainPlayer:1,mainTerm:7,arena:{...arena,rules:pending.rules,revisions:{...arena.revisions,rules:2}}};
  assert.equal(settingsConfirmed(pending,[{...gun,setupRevs:{rules:2}},{...gun,id:2,setupRevs:{rules:1}}],meta),false);
  assert.equal(settingsConfirmed(pending,[{...gun,setupRevs:{rules:2}},{...gun,id:2,setupRevs:{rules:2}}],meta),true);assert.equal(settingsConfirmed(pending,[gun],{...meta,mainTerm:8}),false);
});
test('control3 team confirmation uses its applied ticket plus captured catalogue, not ticket as catalogue revision',()=>{
  const pending={kind:'team',version:3,mainPlayer:1,mainTerm:7,player:1,team:0,revision:9,catalogueRevision:1},meta={mainPlayer:1,mainTerm:7,arena},state={...gun,team:0,adminRevision:8};assert.equal(settingsConfirmed(pending,[state],meta),false);assert.equal(settingsConfirmed(pending,[{...state,adminRevision:9}],meta),true);assert.equal(settingsConfirmed(pending,[{...state,adminRevision:9,setupRevs:{teams:2}}],meta),false);
});
