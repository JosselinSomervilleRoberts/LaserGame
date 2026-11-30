import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {nameValue,nameBytes,readNameField,colorValue,teamBytes,validRules,rulesBytes,rulesFromBytes,crc32,namedCommand,encodeCommand,decodeCommand,decodeAck} from '../web/control-wire.mjs';
import {DEFAULT_RULES} from '../web/arena.mjs';
test('names and RGB fields are exact and never silently truncated',()=>{
  assert.equal(nameValue('Michael'),'MICHAEL');assert.deepEqual(Array.from(nameBytes('PAM')),[80,65,77,0,0,0,0,0]);assert.equal(readNameField(nameBytes('CREED')),'CREED');
  for(const value of ['', '12345678','ß','PAM!','PAM\0'])assert.throws(()=>nameValue(value));
  const bad=nameBytes('PAM');bad[7]=1;assert.throws(()=>readNameField(bad));
  assert.equal(colorValue('#Aa00FF'),'#aa00ff');assert.deepEqual(Array.from(teamBytes('BLUE','#123456').slice(8)),[0x12,0x34,0x56,0]);
});
test('complete rule datasets keep ranges and reserved bytes, including signed points',()=>{
  const rules={...DEFAULT_RULES,respawnMs:600000,reloadMs:100,fireIntervalMs:5000,ammoMax:99,healthMax:9,hitFront:-32768,hitBack:32767};
  assert.equal(validRules(rules),true);assert.deepEqual(rulesFromBytes(rulesBytes(rules)),rules);assert.ok(rulesBytes(rules).slice(24).every(value=>value===0));
  for(const changes of [{respawnMs:600001},{reloadMs:99},{fireIntervalMs:79},{ammoMax:100},{healthMax:10},{hitFront:-32769},{lights:1}])assert.equal(validRules({...rules,...changes}),false);
  const bad=rulesBytes(rules);bad[31]=1;assert.throws(()=>rulesFromBytes(bad));
});
test('LGC/LGA bytes match the actual C++ codec and standard CRC32',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-Ilib/LaserGame','-o','.build/test_control_client','-'],{input:`
#include <cassert>
#include <cstdio>
#include "control_wire.h"
using namespace lasergame;
int main(){uint8_t payload[8]={'P','A','M',0,0,0,0,0},bytes[148]={};size_t n=encodeControl41(bytes,sizeof(bytes),0x12345678,RenamePlayer41,2,7,payload,8);for(size_t i=0;i<n;i++)printf("%02x",bytes[i]);puts("");uint8_t ack[20];encodeAck41(ack,0x12345678,202,AckOk41,8);for(auto value:ack)printf("%02x",value);puts("");}
`});
  const [command,ack]=execFileSync('.build/test_control_client',{encoding:'utf8'}).trim().split('\n');
  const bytes=namedCommand('name',{player:2,name:'PAM',expectedRevision:7,requestId:0x12345678});assert.equal(Buffer.from(bytes).toString('hex'),command);assert.equal(decodeCommand(bytes).expectedRevision,7);
  assert.deepEqual(decodeAck(Buffer.from(ack,'hex')),{queued:true,requestId:0x12345678,status:202,code:0,revision:8});
  assert.equal(crc32(new TextEncoder().encode('123456789')),0xcbf43926);
});
test('wrong CRC, zero request IDs, invalid operation shapes and bad ACK enums are rejected',()=>{
  const bytes=namedCommand('player',{player:1,action:'disconnect',match:4,requestId:5});bytes[16]^=1;assert.throws(()=>decodeCommand(bytes));
  assert.throws(()=>encodeCommand({operation:1,target:1,requestId:0,payload:nameBytes('PAM')}));assert.throws(()=>encodeCommand({operation:4,target:1,payload:rulesBytes(DEFAULT_RULES)}));
  const ack=new Uint8Array(20);ack.set([76,71,65,1]);const v=new DataView(ack.buffer);v.setUint32(4,1,true);v.setUint16(8,202,true);v.setUint16(10,9,true);v.setUint32(16,crc32(ack.slice(0,16)),true);assert.throws(()=>decodeAck(ack));
});
