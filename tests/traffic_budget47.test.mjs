import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
test('quiet budget derives from unchanged heartbeats, one kit summary, atomic stats/clock and routed health',()=>{
  const gun=readFileSync('gun/gun.ino','utf8'),target=readFileSync('plastron/plastron.ino','utf8');
  const periods=(source,count,lowPower=false)=>source.match(new RegExp('periods\\['+count+'\\]\\s*=\\s*\\{([^}]+)\\}'))[1].split(',').map(value=>{
    const timing=value.trim().match(/^uint16_t\((?:fieldConsole\.)?power410\.on\?(\d+):(\d+)\)$|^(\d+)$/);
    assert.ok(timing,'Unknown cadence expression: '+value);
    return Number(timing[3]??timing[lowPower?1:2]);
  });
  const gp=periods(gun,3),tp=periods(target,9);
  assert.deepEqual(gp,[750,10000,1000]);assert.deepEqual(tp,[750,10000,0,0,250,250,250,250,250]);
  assert.deepEqual(periods(gun,3,true),[3000,30000,1000]);
  assert.deepEqual(periods(target,9,true),[3000,30000,0,0,250,250,250,250,250]);
  const heartbeat=4*60000/500,summary=60000/gp[0],clock=60000/gp[2],stats=60000/2000;
  const health=60000/gp[1]+4*60000/tp[1]; // Two target unicasts and their two gun relays.
  assert.equal(heartbeat+summary+clock+stats+health,680);
  assert.equal(4*60000/1000+summary+stats+health+60000/5000,392);
  assert.equal(tp[2]+tp[3],0);
  assert.match(target,/if\(reportingThroughGun47\(\)\)radio\.sendReport\(connection\.gun,report\)/);
  assert.match(target,/reportingToken47!=connection\.preparedToken/);
  assert.match(target,/!throughGun&&!changedStatus/);
  assert.match(gun,/publishKit47\(liveStatus,detailValue,actionLeft,now\)/);
});
