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
test('actual target unsafe path accepts one pulse, failed decodes, overflow and repeats, not empty/stale captures',()=>{
  const source=readFileSync('plastron/plastron.ino','utf8');mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_unsafe_ir46','-'],{input:`
#include <cassert>
#include "connection.h"
#include "hits.h"
using namespace lasergame;
constexpr uint16_t kStartOffset=1;
struct decode_results{uint16_t* rawbuf=nullptr;uint16_t rawlen=0;bool overflow=false,repeat=false;};decode_results results;
uint16_t pulses[2]={0,1};bool available=false,decoded=false;unsigned resumes=0;
struct IRrecv{bool decode(decode_results* r){if(!available)return false;r->rawbuf=pulses;r->rawlen=2;r->overflow=true;r->repeat=true;return decoded;}void resume(){resumes++;available=false;}}irrecv;
namespace lasergame{bool decodeIrCapture44(IRrecv&,const decode_results&,Shot&,uint32_t&,bool){return false;}}
struct{void tune(uint8_t){}}radio;
TargetConnection connection;HitDelivery hitDelivery;bool hadHit=false;uint32_t lastHit=0;
${body(source,'void handleIr(')}
int main(){connection.online=true;connection.match=42;connection.state=targetState(0,true,true,true,true,0,false,true);available=true;handleIr(1000);
 assert(hitDelivery.pending&&hitDelivery.unsafe&&hitDelivery.value==1&&hitDelivery.match==42&&resumes==1);
 Outbox out;hitDelivery.tick(gunMac(1),out,1000);assert(out.count==1&&out.items[0].packet.idMessage==UnsafeHit46&&out.items[0].packet.session()==42);
 hitDelivery.acknowledge(1,hitDelivery.sequence);handleIr(1001);assert(!hitDelivery.pending); // No fresh capture, no stale replay.
 available=true;handleIr(1599);assert(!hitDelivery.pending);available=true;handleIr(1600);assert(hitDelivery.pending);hitDelivery.acknowledge(1,hitDelivery.sequence);
 connection.state&=~(1u<<17);available=true;handleIr(2300);assert(!hitDelivery.pending); // Normal mode still rejects this malformed capture.
 connection.state|=1u<<17;connection.match=0;available=true;handleIr(3000);assert(!hitDelivery.pending);
 connection.match=42;connection.online=false;available=true;handleIr(3700);assert(!hitDelivery.pending);
}
`});execFileSync('.build/test_unsafe_ir46');
});
