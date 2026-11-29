import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {OtaUploads,firmwareImage} from '../scripts/ota-source.mjs';
const image=()=>({path:'/safe/gun/firmware.bin',bytes:400000,sha256:'image-hash'});
const config={kind:'gun',id:5,ip:'192.168.4.1',password:'private-test-password',confirmed:true};
test('OTA cannot select initializers or arbitrary role paths',()=>{
  for(const kind of ['gun_init','plastron_init','../gun','esp32'])assert.throws(()=>firmwareImage(kind));
});
test('wrong identity or address stops OTA before a firmware process starts',async()=>{
  const ota=new OtaUploads({image,verify:async()=>{throw new Error('Wrong maintenance identity');},launch:()=>assert.fail('must not upload')});
  await assert.rejects(ota.start(config),/identity/);
  await assert.rejects(ota.start({...config,ip:'8.8.8.8'}),/address/);
  assert.equal(ota.status().state,'failed');
});
test('OTA needs both protocol acknowledgement and successful process exit',async()=>{
  let process,args,secret='';
  const launch=(command,arguments_)=>{args=arguments_;process=new EventEmitter();process.stdout=new PassThrough();process.stdin=new PassThrough();process.stdin.on('data',chunk=>secret+=chunk);process.kill=()=>process.emit('close',1);return process;};
  const ota=new OtaUploads({image,verify:async()=>{},launch});
  await ota.start(config);assert.ok(!args.join(' ').includes(config.password));assert.ok(secret.includes(config.password));
  process.stdout.write('{"progress":43}\n{"done":true}\n');assert.equal(ota.status().progress,43);
  process.emit('close',1);assert.equal(ota.status().state,'failed');
  await ota.start(config);process.stdout.write('{"done":true}\n');process.emit('close',0);
  assert.equal(ota.status().state,'complete');assert.ok(!JSON.stringify(ota.status()).includes(config.password));
});
