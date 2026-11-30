import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
test('gun ADC reads remain behind the Wi-Fi-safe blue-button sampler',()=>{
  const source=readFileSync(new URL('../gun/gun.ino',import.meta.url),'utf8');
  assert.equal((source.match(/analogRead\(/g)??[]).length,1);
  assert.match(source,/elapsed\(now,sampledAt,20\)/);
  assert.match(source,/state = blueButtonPressed\(\)/);
  assert.match(source,/Serial\.setRxBufferSize\(1024\)/);
});
test('flash cache initialization runs in the serviced loop, not a TCP callback',()=>{
  const cache=readFileSync(new URL('../lib/LaserGame/image_cache.h',import.meta.url),'utf8');
  const gun=readFileSync(new URL('../gun/gun.ino',import.meta.url),'utf8');
  assert.match(cache,/void service\(\)/);assert.doesNotMatch(cache,/\byield\(\)/);
  assert.match(gun,/fieldConsole\.cache\.service\(\)/);
  assert.match(gun,/fieldConsole\.serviceHttpWrites\(\)/);
});
test('AP-host guns use station ESP-NOW identity and pairing keeps shot audio',()=>{
  const radio=readFileSync(new URL('../lib/LaserGame/radio.h',import.meta.url),'utf8');
  const gun=readFileSync(new URL('../gun/gun.ino',import.meta.url),'utf8');
  assert.match(radio,/isGun\(self\) \? ESP_NOW_ROLE_CONTROLLER : ESP_NOW_ROLE_COMBO/);
  const pairing=gun.slice(gun.indexOf('void shoot()'),gun.indexOf('  isReloading = false;',gun.indexOf('void shoot()')));
  assert.match(pairing,/queueSound41\(lasergame::SoundEvent41::Shot\)/);
  assert.match(pairing,/encodeShot\(player,0,role,teamId,radio.channel,irSequence41\+\+&15\)/);
  assert.doesNotMatch(pairing,/munitions -=/);
});
