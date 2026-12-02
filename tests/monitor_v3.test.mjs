import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodeMonitor} from '../scripts/monitor-wire.mjs';
import {monitor3,seal} from './monitor_v3_fixture.mjs';
test('monitoring accepts the 80-ms IR14 fire floor instead of rejecting current 4.4 rules',()=>{
  const bytes=monitor3(),profile=bytes.length-4-248;new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).setUint16(profile+168+8,80,true);seal(bytes);assert.equal(decodeMonitor(bytes).arena.rules.fireIntervalMs,80);
});
test('4.2 sound opt-outs survive monitoring without changing legacy rule meaning',()=>{
  for(let flags=0;flags<128;flags++){
    const bytes=monitor3(),profile=bytes.length-4-248;bytes[profile+168+13]=flags;seal(bytes);
    const {rules}=decodeMonitor(bytes).arena;
    assert.equal(rules.holdToFire,!!(flags&8));assert.equal(rules.disableShootingSound,!!(flags&16));
    assert.equal(rules.disableKillConfirmationSound,!!(flags&32));
    assert.equal(rules.irCorrection,!!(flags&64));
  }
  const bad=monitor3();bad[bad.length-4-248+168+13]=128;seal(bad);assert.throws(()=>decodeMonitor(bad));
});
test('LGM3 max frame has stable game identity, actual SSIDs, defaults and no HP/base return',()=>{
  const bytes=monitor3(),data=decodeMonitor(bytes);assert.equal(bytes.length,4994);assert.equal(data.controlVersion,2);assert.equal(data.meta.gameId,'0900000001000001');assert.equal(data.meta.gameEnded,false);
  assert.equal(data.home.ssid,'H'.repeat(32));assert.equal(data.ap.ssid,'G'.repeat(32));assert.equal(data.arena.rules.mode,'score');assert.equal(data.arena.defaults.mode,'lives');assert.equal(data.arena.teams[1].lightsOff,true);
  const gun=data.devices[0];assert.equal(gun.shots,0xffffffff);assert.equal(gun.disabled,true);assert.equal(gun.enabled,false);assert.equal(gun.paused,true);assert.equal(gun.cheats,7);assert.equal(gun.respawnsUnlimited,true);
  assert.ok(!('health'in gun));assert.ok(!('usedBaseReturns'in gun));assert.ok(!('rules'in gun));assert.equal(gun.factoryMac,'F4:CF:32:01:02:01');
  assert.equal(data.devices[9].sibling,2);assert.equal(data.devices[9].position,'Front');assert.equal(data.devices[10].sibling,1);assert.equal(data.devices[10].position,'Back');
});
test('stale state and inexact shot counts never become alive, accuracy, or inferred factory identity',()=>{
  const data=decodeMonitor(monitor3(true));assert.equal(data.devices[0].alive,null);assert.equal(data.devices[0].playing,null);assert.equal(data.devices[0].shots,null);assert.equal(data.devices[0].respawns,null);
  assert.equal(data.devices[9].position,'Front');assert.equal(data.devices[9].linked,0);
  const bytes=monitor3(),v=new DataView(bytes.buffer),at=164+9*96;v.setUint16(at+4,v.getUint16(at+4,true)&~0x8000,true);bytes.fill(0,at+88,at+96);seal(bytes);
  const target=decodeMonitor(bytes).devices[9];assert.equal(target.factoryMac,null);assert.equal(target.position,'Back');assert.equal(target.sibling,null); // Explicit telemetry bit, not the numeric ID.
});
test('descriptor end is explicit and remains unknown when no descriptor was validated',()=>{
  const bytes=monitor3(),v=new DataView(bytes.buffer);bytes[143]=3;seal(bytes);assert.equal(decodeMonitor(bytes).meta.gameEnded,true);
  bytes[143]=0;v.setUint32(152,0,true);v.setUint32(156,0,true);v.setUint16(160,0,true);seal(bytes);const data=decodeMonitor(bytes);assert.equal(data.meta.gameId,null);assert.equal(data.meta.gameEnded,null);assert.equal(data.devices[0].respawns,null);
});
test('CRC, malformed reserved fields, sibling conflicts and impossible Lives fail closed',()=>{
  const corrupt=monitor3();corrupt[200]^=1;assert.throws(()=>decodeMonitor(corrupt));
  for(const [at,value] of [[143,4],[148,1],[151,1],[164+56,1],[164+10,8],[164+88,0xff],[164+9*96+94,1],[164+10*96+94,3]]){const bytes=monitor3();bytes[at]=value;seal(bytes);assert.throws(()=>decodeMonitor(bytes),'offset'+at);}
  const bytes=monitor3();bytes[142]=1;seal(bytes);assert.throws(()=>decodeMonitor(bytes),'remaining lives 256');
  assert.throws(()=>decodeMonitor(monitor3().subarray(0,4993)));
});
