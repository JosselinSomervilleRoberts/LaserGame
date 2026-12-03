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
  const receipt=blockAt('if (event.packet.idMessage == FlashResult');
  compileRun('test_relay_state',`
#include <cassert>
#define F(value) value
#include <cstring>
#include <initializer_list>
#include "fleet.h"
#include "commands.h"
using namespace lasergame;
struct Received{Mac from;Packet packet;uint8_t extra[12]={};Received()=default;Received(const Mac& m,const Packet& p):from(m),packet(p){}};
struct Context {
  Fleet fleet;Mac relayDevice=gunMac(2);uint32_t relayToken=0x123416,relayAt=100,relayPullAt=100,relayBytes=4096,relayTransferred=0;
  CommandQueue commands;struct{uint32_t generation=1;}role;
  uint8_t relayState=1;const char* relayError="";
  bool relaySelf=false;
  void setRelayError43(const char* value){relayError=value;}
  unsigned resultServices=0;uint32_t resultServiceAt=0,resultTokenAt=0,committedResult=0x112233;
  uint8_t resultStateAt=0;
  void serviceResult42(uint32_t now){++resultServices;resultServiceAt=now;resultTokenAt=relayToken;resultStateAt=relayState;}
  void serviceVerifiedSelfJob43(){}
  void serviceBuildProbes(uint32_t){}
  void serviceTestMode411(uint32_t){}
  void serviceHomeJobs(uint32_t){}
  ${blockAt('bool relayStreamCurrent(')}
  ${blockAt('void failRelayStream(')}
  int32_t relayFailureCode=0;
  ${service}
  void checkedService(uint32_t now){const unsigned before=resultServices;const uint8_t state=relayState;const uint32_t token=relayToken;
    serviceRelay(now);assert(resultServices==before+1&&resultServiceAt==now&&resultStateAt==state&&resultTokenAt==token&&committedResult==0x112233);}
  void receipt(const Received& event){${receipt}}
};
int main(){
  Context context;context.fleet.receive(gunMac(2),Packet(Telemetry,0),100);
  auto* device=context.fleet.find(gunMac(2));assert(device);device->firmware=400;
  const Received good={gunMac(2),Packet(FlashResult,context.relayToken)};
  for(uint8_t terminal:{uint8_t(4),uint8_t(5)}){
    context.relayState=terminal;context.receipt(good);
    assert(context.relayState==terminal);context.checkedService(900000);assert(context.relayState==terminal);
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
  device->lastSeen=200;context.checkedService(200);assert(context.relayState==5);
  // Missing or outdated firmware does not earn success; state 3 must time out too.
  context.relayState=3;device->firmware=399;context.checkedService(300);assert(context.relayState==3);
  context.checkedService(180099);assert(context.relayState==3);
  context.checkedService(180100);assert(context.relayState==4&&std::strlen(context.relayError)>0);
  context.receipt(good);assert(context.relayState==4);
  context.relayState=2;context.relayAt=context.relayPullAt=100;context.relayTransferred=0;
  context.checkedService(15099);assert(context.relayState==2);
  context.checkedService(15100);assert(context.relayState==4&&context.relayFailureCode==-201);
  context.relayState=2;context.relayPullAt=UINT32_MAX-999;
  context.checkedService(13999);assert(context.relayState==2);context.checkedService(14000);assert(context.relayState==4);
  context.relayState=2;context.relayAt=context.relayPullAt=100;context.relayTransferred=1;
  context.checkedService(15100);assert(context.relayState==2); // Never treat a partial flash as zero-byte waiting.
  context.failRelayStream(context.relayToken+1);assert(context.relayState==2);
  context.failRelayStream(context.relayToken);assert(context.relayState==4);
  context.relayState=2;context.relayTransferred=context.relayBytes;
  context.failRelayStream(context.relayToken);assert(context.relayState==2); // A full body still awaits its verified receipt.
  context.relayState=5;context.relayTransferred=0;context.failRelayStream(context.relayToken);assert(context.relayState==5);
  context.relayState=2;context.relaySelf=true;context.checkedService(15100);assert(context.relayState==2);
  context.relaySelf=false;
  for(uint8_t active:{uint8_t(1),uint8_t(2),uint8_t(3)}){
    context.relayState=active;context.relayAt=UINT32_MAX-999;
    context.checkedService(179000);assert(context.relayState==4);
  }
}
`);
  assert.ok(service.indexOf('serviceResult42(now)')<service.indexOf('if (relayToken'));
  assert.doesNotMatch(service,/EEPROM|LittleFS|\.format\(|ESP\.restart/);
});

test('actual dispatch nonce selection cannot reuse the receiver or self-flash token',()=>{
  const dispatch=source.indexOf('ApiResult dispatchAction(');
  const start=source.indexOf('uint32_t token;',dispatch),end=source.indexOf('const uint32_t record',start);
  assert.ok(dispatch>=0&&start>dispatch&&end>start);
  const select=source.slice(start,end);
  compileRun('test_relay_nonce',`
#include <cassert>
#define F(value) value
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
test('duplicate pairing echoes are coalesced without hiding a new transaction',()=>{
  const dedup=blockAt('if (event.packet.idMessage == KillCredit').replaceAll('return;','return true;');
  compileRun('test_pair_trace_dedup',`
#include <cassert>
#define F(value) value
#include "protocol.h"
using namespace lasergame;
struct Received{Mac from;Packet packet;uint8_t extra[12]={};Received()=default;Received(const Mac& m,const Packet& p):from(m),packet(p){}};
struct Event{Mac from;uint8_t id;uint32_t value;uint16_t match;uint32_t term;};
struct Context{Event events[20];uint8_t eventHead=1,eventCount=1;
 bool duplicate(const Received& event){${dedup}return false;}
};
int main(){
 Context c;const uint8_t frontBytes[]={50,50,50,50,80,17},backBytes[]={50,50,50,50,80,18};
 const Mac front(frontBytes),back(backBytes);
 c.events[0]={front,PairCommit,6,0,1234};Packet p(PairCommit,6);p.term=1234;
 assert(c.duplicate({front,p}));p.term=1235;assert(!c.duplicate({front,p}));
 p.term=1234;assert(!c.duplicate({back,p}));p.value=4;assert(!c.duplicate({front,p}));
}
`);
});
test('receiver failure reports are token-bound and cannot regress successful jobs',()=>{
  const failure=blockAt('if (event.packet.idMessage == FlashFailure');
  compileRun('test_relay_failure',`
#include <cassert>
#define F(value) value
#include "protocol.h"
using namespace lasergame;
struct Received{Mac from;Packet packet;uint8_t extra[12]={};Received()=default;Received(const Mac& m,const Packet& p):from(m),packet(p){}};
struct Context{Mac relayDevice=gunMac(2);uint32_t relayToken=123;uint8_t relayState=2;int32_t relayFailureCode=0;const char* relayError="";
 void setRelayError43(const char* value){relayError=value;}
 void receive(const Received& event){${failure}}
};
int main(){Context c;Packet p(FlashFailure,123);p.term=uint32_t(-11);
 c.receive({gunMac(3),p});assert(c.relayState==2);
 p.value=124;c.receive({gunMac(2),p});assert(c.relayState==2);
 p.value=123;c.receive({gunMac(2),p});assert(c.relayState==4&&c.relayFailureCode==-11);
 c.relayState=5;c.receive({gunMac(2),p});assert(c.relayState==5);
 c.relayState=2;p.reserved[0]=4;c.receive({gunMac(2),p});assert(c.relayState==2);
}
`);
});
