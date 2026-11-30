import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
test('gun ADC reads remain behind the Wi-Fi-safe blue-button sampler',()=>{
  const source=readFileSync(new URL('../gun/gun.ino',import.meta.url),'utf8');
  assert.equal((source.match(/analogRead\(/g)??[]).length,1);
  assert.match(source,/elapsed\(now,\s*sampledAt,\s*20\)/);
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
  assert.match(pairing,/encodeShot\(player,\s*0,\s*role,\s*teamId,\s*radio.channel,\s*irSequence41\+\+\s*&\s*15\)/);
  assert.doesNotMatch(pairing,/munitions -=/);
});
test('4.2 removes return helpers and leaves retired EEPROM bytes untouched',()=>{
  const gun=readFileSync(new URL('../gun/gun.ino',import.meta.url),'utf8');
  const adapter=readFileSync(new URL('../gun/runtime41.h',import.meta.url),'utf8')+readFileSync(new URL('../gun/runtime42.h',import.meta.url),'utf8');
  const validation=readFileSync(new URL('../lib/LaserGame/game_validation.h',import.meta.url),'utf8');
  assert.doesNotMatch(gun+adapter,/EEPROM\.write\(\s*(194|200)\s*,|baseReturnAllowed|baseReturnIndex|r_viesMax/);
  assert.doesNotMatch(validation,/baseReturnAllowed|baseReturnIndex/);
  assert.match(gun,/constexpr uint8_t kAliveValue42 = 1/);
});
test('factory identity capture is attempted before logical setup, never retried from a configured MAC',()=>{
  const radio=readFileSync(new URL('../lib/LaserGame/radio.h',import.meta.url),'utf8');
  assert.ok(radio.indexOf('if(!factoryCaptured)')<radio.indexOf('wifi_set_macaddr(STATION_IF'));
  assert.match(radio,/factoryCaptured=true/);
  assert.match(radio,/!isGun\(candidate\)&&!isTarget\(candidate\)/);
});
