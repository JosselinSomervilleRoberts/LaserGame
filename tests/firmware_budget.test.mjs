import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {verifyFirmwareBudget} from '../scripts/firmware-budget.mjs';
const budget=JSON.parse(readFileSync(new URL('../config/firmware-budgets.json',import.meta.url))).environments.gun;
const image=Buffer.from('image'),elf=Buffer.from('elf'),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const report=()=>({version:1,environment:'gun',passed:true,budget,sha256:hash(image),elfSha256:hash(elf),flashBytes:image.length,ramBytes:56000,sections:{'.data':3000,'.rodata':10000,'.bss':43000}});
test('budget binds passing measurements to exact binary, ELF, role and current limits',()=>{
  assert.equal(verifyFirmwareBudget(report(),'gun',image,elf,budget).ramBytes,56000);
  for(const change of [undefined,{passed:false},{ramBytes:62984,sections:{'.data':2848,'.rodata':15536,'.bss':44600}},
    {sha256:hash(Buffer.from('other'))},{elfSha256:hash(Buffer.from('other'))},{environment:'plastron'},
    {budget:{...budget,ramBytes:81920}},{sections:{'.data':3000,'.rodata':10000,'.bss':43000,'.invented':0}},
    {sections:{'.data':3000,'.rodata':10000}},{sections:{'.data':3000,'.rodata':10000,'.bss':-43000}},
    {flashBytes:900001}])assert.throws(()=>verifyFirmwareBudget(change?{...report(),...change}:undefined,'gun',image,elf,budget),error=>error.code==='FIRMWARE_BUDGET');
  assert.throws(()=>verifyFirmwareBudget(report(),'gun',Buffer.from('different'),elf,budget));
  assert.throws(()=>verifyFirmwareBudget(report(),'gun',image,Buffer.from('different'),budget));
});
test('build and both normal upload paths enforce the same memory gate',()=>{
  assert.equal(budget.ramBytes,56*1024);assert.equal(budget.flashBytes,900000);
  const pio=readFileSync(new URL('../platformio.ini',import.meta.url),'utf8');assert.match(pio,/post:scripts\/check_firmware_budget\.py/);
  const hook=readFileSync(new URL('../scripts/check_firmware_budget.py',import.meta.url),'utf8');assert.match(hook,/AddPostAction\("buildprog"/);assert.match(hook,/AddPreAction\("upload"/);
  const usb=readFileSync(new URL('../scripts/flash_checked.py',import.meta.url),'utf8');assert.ok(usb.indexOf('verify_build(path, environment)')<usb.indexOf('connection.open()'));
});
test('gun constant error lines stay flash-backed with bounded, terminated LCD copies',()=>{
  const gun=readFileSync(new URL('../gun/gun.ino',import.meta.url),'utf8');
  assert.doesNotMatch(gun,/showError\("/);
  assert.match(gun,/char codeLine\[17\] = \{\}, textLine\[17\] = \{\}/);
  assert.match(gun,/strncpy_P\(codeLine, reinterpret_cast<PGM_P>\(code\), 16\)/);
  assert.match(gun,/strncpy_P\(textLine, reinterpret_cast<PGM_P>\(text\), 16\)/);
  assert.match(gun,/showError\(codeLine, textLine, unsafe\)/);
});
