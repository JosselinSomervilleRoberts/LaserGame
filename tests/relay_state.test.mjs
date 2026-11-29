import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const source=readFileSync(new URL('../lib/LaserGame/console.h',import.meta.url),'utf8');
function blockAt(marker){
  const start=source.indexOf(marker);assert.ok(start>=0,'Missing production marker '+marker);
  const brace=source.indexOf('{',start);let depth=0;
  for(let end=brace;end<source.length;end++){
    if(source[end]==='{')depth++;
    if(source[end]==='}'&&!--depth)return source.slice(start,end+1);
  }
  assert.fail('Unclosed production block');
}
function compileRun(name,body){
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});
  const root=fileURLToPath(new URL('../',import.meta.url));
  const binary=fileURLToPath(new URL('../.build/'+name,import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-I'+root+'lib/LaserGame','-o',binary,'-'],{input:body});
  execFileSync(binary);
}

test('actual relay receipt/timeout logic keeps terminal jobs terminal and requires the bound transfer',()=>{
  const service=blockAt('void serviceRelay(');
  const receipt=blockAt('if(event.packet.idMessage==FlashResult');
  compileRun('test_relay_state',`
#include <cassert>
#include <cstring>
#include <initializer_list>
#include "fleet.h"
using namespace lasergame;
struct Received {Mac from;Packet packet;};
struct Context {
  Fleet fleet;Mac relayDevice=gunMac(2);uint32_t relayToken=0x123416,relayAt=100;
  uint8_t relayState=1;const char* relayError="";
  ${service}
  void receipt(const Received& event){${receipt}}
};
int main(){
  Context context;context.fleet.receive(gunMac(2),Packet(Telemetry,0),100);
  auto* device=context.fleet.find(gunMac(2));assert(device);device->firmware=400;
  const Received good={gunMac(2),Packet(FlashResult,context.relayToken)};
  for(uint8_t terminal:{uint8_t(4),uint8_t(5)}){
    context.relayState=terminal;context.receipt(good);
    assert(context.relayState==terminal);context.serviceRelay(900000);assert(context.relayState==terminal);
  }
  // A periodic old receipt before this job starts transferring cannot confirm it.
  context.relayState=1;context.receipt(good);assert(context.relayState==1);
  context.relayState=2;
  context.receipt({gunMac(3),Packet(FlashResult,context.relayToken)});assert(context.relayState==2);
  context.receipt({gunMac(2),Packet(FlashResult,context.relayToken+1)});assert(context.relayState==2);
  Packet oldVersion(FlashResult,context.relayToken);oldVersion.reserved[0]=4;
  context.receipt({gunMac(2),oldVersion});assert(context.relayState==2);
  context.receipt({gunMac(2),Packet(FlashResult,0)});assert(context.relayState==2);
  context.receipt(good);assert(context.relayState==3);
  device->lastSeen=200;context.serviceRelay(200);assert(context.relayState==5);
  // Missing or outdated firmware does not earn success; state 3 must time out too.
  context.relayState=3;device->firmware=399;context.serviceRelay(300);assert(context.relayState==3);
  context.serviceRelay(180099);assert(context.relayState==3);
  context.serviceRelay(180100);assert(context.relayState==4&&std::strlen(context.relayError)>0);
  context.receipt(good);assert(context.relayState==4);
  for(uint8_t active:{uint8_t(1),uint8_t(2),uint8_t(3)}){
    context.relayState=active;context.relayAt=UINT32_MAX-999;
    context.serviceRelay(179000);assert(context.relayState==4);
  }
}
`);
});

test('actual dispatch nonce selection cannot reuse the receiver or self-flash token',()=>{
  const dispatch=source.indexOf('ApiResult dispatchAction(');
  const start=source.indexOf('uint32_t token;',dispatch),end=source.indexOf('const uint32_t record',start);
  assert.ok(dispatch>=0&&start>dispatch&&end>start);
  const select=source.slice(start,end);
  compileRun('test_relay_nonce',`
#include <cassert>
#include <initializer_list>
#include <vector>
#include "fleet.h"
using namespace lasergame;
std::vector<uint32_t> values;size_t next=0;uint32_t previousSelf=0;
uint32_t os_random(){assert(next<values.size());return values[next++];}
uint32_t lastFlashResult(){return previousSelf;}
uint32_t pick(const Device* device,const Mac& target,const Mac& host,uint8_t address){${select}return token;}
int main(){
  Device device;device.lastFlashToken=0x123416;
  values={0x123400,0x555500};next=0;previousSelf=0;
  assert(pick(&device,gunMac(2),gunMac(5),22)==0x555516&&next==2);
  device.lastFlashToken=0x111101;previousSelf=0x222201;values={0x111100,0x222200,0x333300};next=0;
  assert(pick(&device,gunMac(5),gunMac(5),1)==0x333301&&next==3);
  values={0x444400};next=0;
  assert(pick(nullptr,gunMac(9),gunMac(5),51)==0x444433&&next==1);
}
`);
});
