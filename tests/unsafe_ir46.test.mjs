import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {DEFAULT_RULES} from '../web/arena.mjs';
import {rulesBytes,rulesFromBytes,validRules} from '../web/control-wire.mjs';
function body(source,marker){const at=source.indexOf(marker);assert.ok(at>=0);let n=0;for(let end=source.indexOf('{',at);end<source.length;end++){if(source[end]==='{')n++;if(source[end]==='}'&&!--n)return source.slice(at,end+1);}assert.fail('Missing body');}
test('unsafe mode is an explicit Lives-only packed flag; old presets remain safe',()=>{
  const r={...DEFAULT_RULES,mode:'lives',minutes:0,lives:5,unsafeIr:true};const wire=rulesBytes(r);assert.equal(wire[13]&128,128);assert.equal(rulesFromBytes(wire).unsafeIr,true);assert.equal(validRules({...r,mode:'score',minutes:20}),false);assert.equal(rulesFromBytes(rulesBytes(DEFAULT_RULES)).unsafeIr,false);
});
test('4.9 IR profiles occupy only byte15, roundtrip, and never enable unsafe implicitly',()=>{
  const standard=rulesBytes(DEFAULT_RULES);assert.equal(standard[15],0);assert.equal('irDecoder' in rulesFromBytes(standard),false);
  for(const mode of [1,2,3]){
    const r=mode===3?{...DEFAULT_RULES,mode:'lives',minutes:0,lives:5,unsafeIr:true,irDecoder:mode}:{...DEFAULT_RULES,irDecoder:mode};
    const wire=rulesBytes(r);assert.equal(wire.length,32);assert.equal(wire[15],mode);assert.deepEqual(rulesFromBytes(wire),r);
    if(mode!==3){wire[15]=0;assert.deepEqual(wire,standard);}
  }
  for(const irDecoder of [-1,4,255,1.5,'1',null])assert.equal(validRules({...DEFAULT_RULES,irDecoder}),false);
  assert.equal(validRules({...DEFAULT_RULES,irDecoder:3}),false);
  assert.equal(validRules({...DEFAULT_RULES,mode:'lives',minutes:0,lives:5,irDecoder:3}),false);
});
test('actual unsafe path rejects pulse noise and accepts only fresh shot-shaped frames with owner/match and rate bounds',()=>{
  const source=readFileSync('plastron/plastron.ino','utf8'),reader=readFileSync('lib/LaserGame/ir_receiver.h','utf8');mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_unsafe_ir46','-'],{input:`
#include <cassert>
#include "connection.h"
#include "hits.h"
#include "ir14.h"
#include "test_mode411.h"
using namespace lasergame;
constexpr uint16_t kStartOffset=1,kRawTick=2,kNecHdrMark=8960,kNecHdrSpace=4480,kNecBitMark=560,kNecOneSpace=1680,kNecZeroSpace=560;
struct decode_results{uint16_t* rawbuf=nullptr;uint16_t rawlen=0;bool overflow=false,repeat=false;};decode_results results;
uint16_t pulses[33]={};uint16_t length=32;bool available=false,decoded=false,overflow=false,repeat=false,collectingNext=false;unsigned resumes=0;
struct IRrecv{uint8_t getTolerance(){return 35;}bool matchMark(uint16_t ticks,uint32_t wanted,uint8_t,uint16_t){return ticks*2>=wanted*65/100&&ticks*2<=wanted*135/100;}bool matchSpace(uint16_t ticks,uint32_t wanted,uint8_t t,uint16_t d){return matchMark(ticks,wanted,t,d);}bool decode(decode_results* r){if(!available)return false;r->rawbuf=pulses;r->rawlen=length;r->overflow=overflow;r->repeat=repeat;resume();collectingNext=true;return decoded;}void resume(){resumes++;available=false;collectingNext=false;}}irrecv;
namespace lasergame{
 ${body(reader,'inline bool readIrFrame49(')}
 ${body(reader,'inline bool unsafeIrShape49(')}
 ${body(reader,'class UnsafeIrConfirm49')};
 bool decodeIrCapture44(IRrecv&,const decode_results&,Shot&,uint32_t&,bool,uint8_t){return false;}
}
struct{void tune(uint8_t){}}radio;
TargetConnection connection;HitDelivery hitDelivery;UnsafeIrConfirm49 unsafeConfirm49;bool hadHit=false;uint32_t lastHit=0;
TestModeRuntime411 test411;
bool targetTestMode411(){return false;}void handleTestIr411(uint32_t){assert(false);}
${body(source,'void handleIr(')}
int main(){connection.gun=gunMac(1);connection.preparedToken=7;connection.online=true;connection.match=42;connection.state=targetState(0,true,true,true,true,0,false,true);
 pulses[1]=4480;pulses[2]=2240;const uint16_t frame=encodeIr14(false,2,7)^1; // Corrupt CRC, real shot envelope.
 for(uint8_t bit=0;bit<14;++bit){pulses[3+bit*2]=280;pulses[4+bit*2]=(frame&(1u<<(13-bit)))?840:280;}pulses[31]=280;pulses[32]=12000;
 length=2;available=true;handleIr(1000);assert(!hitDelivery.pending);length=32;repeat=true;available=true;handleIr(1000);assert(!hitDelivery.pending);repeat=false;
 overflow=true;available=true;handleIr(1000);assert(!hitDelivery.pending);overflow=false;
 available=true;handleIr(1000);assert(hitDelivery.pending&&hitDelivery.unsafe&&hitDelivery.value==1&&hitDelivery.match==42&&collectingNext);
 Outbox out;hitDelivery.tick(gunMac(1),out,1000);assert(out.count==1&&out.items[0].packet.idMessage==UnsafeHit46&&out.items[0].packet.session()==42);
 hitDelivery.acknowledge(1,hitDelivery.sequence);const unsigned armed=resumes;handleIr(1001);assert(!hitDelivery.pending&&resumes==armed&&collectingNext); // No fresh capture, no stale replay or extra rearm.
 available=true;handleIr(1599);assert(!hitDelivery.pending);available=true;handleIr(1600);assert(hitDelivery.pending);hitDelivery.acknowledge(1,hitDelivery.sequence);
 connection.state&=~(1u<<17);available=true;handleIr(2300);assert(!hitDelivery.pending); // Normal mode still rejects this malformed capture.
 connection.state|=1u<<17;connection.match=0;available=true;handleIr(3000);assert(!hitDelivery.pending);
 connection.match=42;connection.online=false;available=true;handleIr(3700);assert(!hitDelivery.pending);
 connection.online=true;connection.state=targetState(0,true,true,true,true,0,false,true,3);available=true;handleIr(4000);assert(!hitDelivery.pending);
 handleIr(4050);assert(!hitDelivery.pending);available=true;handleIr(4120);assert(hitDelivery.pending);
}
`});execFileSync('.build/test_unsafe_ir46');
});
