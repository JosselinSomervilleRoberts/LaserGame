import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
test('quiet budget derives from unchanged heartbeats, one kit summary, atomic stats/clock and routed health',()=>{
  const gun=readFileSync('gun/gun.ino','utf8'),target=readFileSync('plastron/plastron.ino','utf8');
  const periods=(source,count,lowPower=false,playing=true)=>source.match(new RegExp('periods\\['+count+'\\]\\s*=\\s*\\{([^}]+)\\}'))[1].split(',').map(value=>{
    const clock=value.trim().match(/^uint16_t\(started\?(\d+):(\d+)\)$/);if(clock)return Number(clock[playing?1:2]);
    const timing=value.trim().match(/^uint16_t\((?:fieldConsole\.)?power410\.on\?(\d+):(\d+)\)$|^(\d+)$/);
    assert.ok(timing,'Unknown cadence expression: '+value);
    return Number(timing[3]??timing[lowPower?1:2]);
  });
  const gp=periods(gun,3),tp=periods(target,9);
  assert.deepEqual(gp,[750,10000,1000]);assert.deepEqual(tp,[750,10000,30000,0,250,250,250,250,250]);
  assert.deepEqual(periods(gun,3,true),[3000,30000,1000]);
  assert.deepEqual(periods(target,9,true),[3000,30000,30000,0,250,250,250,250,250]);
  const heartbeat=4*60000/500,summary=60000/gp[0],clock=60000/gp[2],stats=60000/2000;
  const health=60000/gp[1]+4*60000/tp[1]; // Two target unicasts and their two gun relays.
  const targetModeReports=2*60000/tp[2],gunModeReports=60000/periods(gun,3,false,false)[2];
  assert.equal(heartbeat+summary+clock+stats+health+targetModeReports,684);
  assert.equal(4*60000/1000+summary+stats+health+60000/5000+targetModeReports+gunModeReports,398);
  assert.equal(tp[3],0);
  assert.match(target,/if\(reportingThroughGun47\(\)\)radio\.sendReport\(connection\.gun,report\)/);
  assert.match(target,/reportingToken47!=connection\.preparedToken/);
  assert.match(target,/!throughGun&&!changedStatus/);
  assert.match(gun,/publishKit47\(liveStatus,detailValue,actionLeft,now\)/);
});
