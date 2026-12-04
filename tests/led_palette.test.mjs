import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {DEFAULT_TEAMS,playerTeam,gameRowStyle} from '../web/arena.mjs';
import {createDemoSource} from '../web/demo.mjs';
import {decodeMonitor} from '../scripts/monitor-wire.mjs';
import {checkDashboardAssets} from '../scripts/check-dashboard-assets.mjs';
test('all sixteen current LED choices are full-strength, unique and match the shared firmware palette',()=>{
  assert.deepEqual(DEFAULT_TEAMS.map(team=>team.id),Array.from({length:16},(_,i)=>i));
  assert.equal(new Set(DEFAULT_TEAMS.map(team=>team.color)).size,16);
  for(const team of DEFAULT_TEAMS){
    const channels=team.color.slice(1).match(/../g).map(value=>parseInt(value,16));
    assert.equal(Math.max(...channels),255,team.name);
    assert.equal(team.lightsOff,false);
  }
  assert.ok(!DEFAULT_TEAMS.some(team=>['BROWN','OLIVE','MAROON','NAVY'].includes(team.name)));
  mkdirSync('.build',{recursive:true});
  const binary='.build/test_led_palette_web_features';
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o',binary,'-'],{input:`
#include <cassert>
#include <cstring>
#include "led_palette.h"
int main(){
${DEFAULT_TEAMS.map(team=>`assert(lasergame::ledTeamColor(${team.id})==0x${team.color.slice(1)}u&&!strcmp(lasergame::ledTeamName(${team.id}),"${team.name}"));`).join('\n')}
}
`});
  execFileSync(binary);
  assert.deepEqual(createDemoSource().snapshot().arena.teams,DEFAULT_TEAMS);
  assert.ok(checkDashboardAssets().includes('/arena.mjs')); // The APK uses this exact web module.
});
test('new swatches never recolour an existing reported or historical catalogue',()=>{
  const old=Buffer.from(readFileSync('tests/fixtures/monitor-v4-40-score-fresh-ended.hex','utf8').replace(/\s/g,''),'hex');
  const expected=JSON.parse(readFileSync('tests/fixtures/monitor-v4-40-score-fresh-ended.json','utf8'));
  const data=decodeMonitor(old);
  assert.deepEqual(data.arena.teams,expected.arena.teams);
  assert.equal(data.arena.teams[0].color,'#ef60a6');
  assert.equal(data.arena.teams[5].color,'#800080');
  const player={id:1,team:0,online:true,statusFresh:true,setupRevs:{teams:data.arena.revisions.teams}};
  assert.equal(playerTeam(player,data.arena).color,'#ef60a6');
  assert.match(gameRowStyle(player,data.arena),/--row-color:#ef60a6/);
  const custom=structuredClone(data.arena);custom.teams[0].name='CUSTOM';custom.teams[0].color='#123456';
  assert.equal(playerTeam(player,custom).color,'#123456');
  assert.match(gameRowStyle(player,custom),/--row-color:#123456/);
});
