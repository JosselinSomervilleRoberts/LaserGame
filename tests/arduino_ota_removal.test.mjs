import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('retired ArduinoOTA has no handlers, server, reboot timer or uploader',()=>{
  for(const path of ['gun/gun.ino','plastron/plastron.ino','lib/LaserGame/console.h']){
    const source=read(path);
    assert.doesNotMatch(source,/ArduinoOTA\.|EnterMaintenance|MaintenanceReply|maintenanceMode|maintenance\.begin|updateMode|updateTransition/);
  }
  for(const path of ['lib/LaserGame/maintenance.h','lib/LaserGame/update_mode.h','scripts/ota_upload.py'])
    assert.equal(existsSync(new URL('../'+path,import.meta.url)),false,path);
  assert.doesNotMatch(read('platformio.ini'),/ArduinoOTA/);
  assert.match(read('lib/LaserGame/protocol.h'),/80\/81.*retired.*never reuse/);
});

test('direct home OTA, low-power indication and guarded USB recovery stay available',()=>{
  for(const [path,role] of [['gun/gun.ino','gun'],['plastron/plastron.ino','target']]){
    const source=read(path);
    assert.match(source,/idMessage\s*==\s*lasergame::kHomeOta/);
    assert.match(source,new RegExp('homeReceiver\\.begin\\([^;]*"'+role+'"'));
  }
  const target=read('plastron/plastron.ino');
  assert.match(target,/hitDelivery\.acknowledge\(event\.packet\.value, event\.packet\.term\)/);
  assert.match(target,/colorReceipt\.accept\(event\.from,report,ack\)/);
  assert.match(target,/if\(testController\.state\.on\(\)\)continue;\s*connection\.receive/);
  assert.match(read('lib/LaserGame/home_receiver.h'),/blueUpdate\(\)\.stop\(\)/);
  assert.ok(existsSync(new URL('../scripts/flash_checked.py',import.meta.url)));
  const instructions=read('docs/maintenance.md');
  assert.match(instructions,/Every board below4\.13/);
  assert.match(instructions,/--expected-id ID/);
  assert.match(instructions,/No intermediate4\.13 image is needed/);
});
