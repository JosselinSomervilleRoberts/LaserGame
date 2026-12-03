import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
function block(source,marker){const start=source.indexOf(marker);assert.ok(start>=0);let depth=0;for(let end=source.indexOf('{',start);end<source.length;++end){if(source[end]==='{')++depth;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}assert.fail(marker);}
test('gun ADC reads remain behind the Wi-Fi-safe blue-button sampler',()=>{
  const source=readFileSync(new URL('../gun/gun.ino',import.meta.url),'utf8');
  assert.equal((source.match(/analogRead\(/g)??[]).length,1);
  assert.match(source,/elapsed\(now,\s*sampledAt,\s*20\)/);
  assert.match(source,/state = blueButtonPressed\(\)/);
  assert.match(source,/Serial\.setRxBufferSize\(1024\)/);
});
test('direct OTA keeps serviced journal writes and never formats storage or streams images on Main',()=>{
  const console=readFileSync(new URL('../lib/LaserGame/console.h',import.meta.url),'utf8');
  const gun=readFileSync(new URL('../gun/gun.ino',import.meta.url),'utf8');
  assert.match(console,/setAutoFormat\(false\)/);assert.doesNotMatch(console,/LittleFS\.format|ImageCache|RelayImageResponse/);
  assert.doesNotMatch(console,/server\.on\("\/api\/(image|chunk|blob|dispatch|firmware)"/);
  assert.match(gun,/fieldConsole\.serviceHttpWrites\(\)/);
});
test('AP-host guns use station ESP-NOW identity and pairing keeps shot audio',()=>{
  const radio=readFileSync(new URL('../lib/LaserGame/radio.h',import.meta.url),'utf8');
  const gun=readFileSync(new URL('../gun/gun.ino',import.meta.url),'utf8');
  assert.match(radio,/isGun\(self\) \? ESP_NOW_ROLE_CONTROLLER : ESP_NOW_ROLE_COMBO/);
  const pairing=gun.slice(gun.indexOf('void shoot()'),gun.indexOf('  isReloading = false;',gun.indexOf('void shoot()')));
  assert.match(pairing,/queueSound41\(lasergame::SoundEvent41::Shot\)/);
  assert.match(pairing,/sendIr14\(irsend, lasergame::encodeIr14\(true, player, radio.channel\)\)/);
  assert.match(pairing,/sendIr14\(irsend, lasergame::encodeIr14\(false, player, teamId\)\)/);
  assert.doesNotMatch(gun,/irSequence41/);
  assert.doesNotMatch(pairing,/munitions -=/);
});
test('IR14 receiver uses only a fresh capture and preserves servicing before LED writes',()=>{
  const target=readFileSync(new URL('../plastron/plastron.ino',import.meta.url),'utf8');
  assert.match(target,/results = decode_results\{\};\s*const bool decoded = irrecv.decode\(&results\);/);
  assert.match(target,/decodeIrCapture44\(irrecv, results, shot, value, bool\(connection.state & \(1u << 16\)\),decoder\)/);
  assert.match(target,/IRrecv irrecv\(kRecvPin, 40, 15, true\)/);
  assert.doesNotMatch(block(target,'void handleIr('),/irrecv\.resume\(\)/); // Saved-buffer decode already rearms; don't clear the next IRQ capture.
  assert.match(block(target,'lasergame::AckCode41 applyTargetTest411('),/if\(changed\)[\s\S]*irrecv\.resume\(\)/); // A deliberate mode transition discards captures from the previous mode.
});
test('LCD connection labels use each target link independently without weakening kit readiness',()=>{
  const gun=readFileSync(new URL('../gun/gun.ino',import.meta.url),'utf8');
  assert.match(gun,/view.frontOnline = connection.peers\[0\].online/);
  assert.match(gun,/view.backOnline = connection.peers\[1\].online/);
  assert.match(gun,/const bool frontReady = connection.peers\[0\].online && connection.peers\[0\].committed/);
  assert.match(gun,/const bool backReady = connection.peers\[1\].online && connection.peers\[1\].committed/);
});
test('4.2 removes return helpers and leaves retired EEPROM bytes untouched',()=>{
  const gun=readFileSync(new URL('../gun/gun.ino',import.meta.url),'utf8');
  const adapter=readFileSync(new URL('../gun/runtime41.h',import.meta.url),'utf8')+readFileSync(new URL('../gun/runtime42.h',import.meta.url),'utf8');
  const validation=readFileSync(new URL('../lib/LaserGame/game_validation.h',import.meta.url),'utf8');
  assert.doesNotMatch(gun+adapter,/EEPROM\.write\(\s*(194|200)\s*,|baseReturnAllowed|baseReturnIndex|r_viesMax/);
  assert.doesNotMatch(validation,/baseReturnAllowed|baseReturnIndex/);
  assert.match(gun,/constexpr uint8_t kAliveValue42 = 1/);
});
test('factory identity capture reads OTP once before logical setup, not a configured interface MAC',()=>{
  const radio=readFileSync(new URL('../lib/LaserGame/radio.h',import.meta.url),'utf8');
  const metadata=readFileSync(new URL('../lib/LaserGame/hardware_metadata42.h',import.meta.url),'utf8');
  assert.ok(radio.indexOf('if(!factoryCaptured)')<radio.indexOf('wifi_set_macaddr(STATION_IF'));
  assert.match(radio,/factoryCaptured=true/);
  assert.match(radio,/factoryMacFromOtp49\(READ_PERI_REG/);
  assert.match(metadata,/isGun\(candidate\)\|\|isTarget\(candidate\)/);
});
