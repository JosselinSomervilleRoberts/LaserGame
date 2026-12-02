import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
function compile(name,cpp){mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/'+name,'-'],{input:cpp});return execFileSync('.build/'+name,{encoding:'utf8'});}
test('steady kit traffic halves without weakening finalized ACKs, state changes or reboot recovery',()=>{
  const source=readFileSync('tests/test_protocol.cpp','utf8');
  const arena=source.slice(source.indexOf('struct Arena {'),source.indexOf('static void protocolTests()'))
    .replace('uint32_t now = 100;','uint32_t now = 100;unsigned frames=0,types[256]={};')
    .replace('if (message.packet.idMessage == dropId) continue;','++frames;++types[message.packet.idMessage];if (message.packet.idMessage == dropId) continue;');
  const out=compile('test_efficient_kit',`
#include <cassert>
#include <cstdio>
#include <cstring>
#include <vector>
#include "connection.h"
using namespace lasergame;
#define CHECK(value) assert(value)
Mac targetMac(uint8_t id){Mac m=gunMac(1);m.bytes[4]=0x50;m.bytes[5]=id;return m;}
${arena}
int main(){
 Arena stable;stable.pair();stable.frames=0;memset(stable.types,0,sizeof(stable.types));stable.run(300);
 assert(stable.gun.ready()&&stable.front.online&&stable.back.online);
 assert(stable.frames<=150&&stable.types[PairCommit]==0); // Idle heartbeat/state now share one exchange.
 printf("30s steady link/state/handoff: %u frames\\n",stable.frames);
 Arena burst;burst.pair();burst.run(10,Ping);assert(burst.gun.ready());burst.run(15);assert(burst.gun.ready()&&burst.front.online&&burst.back.online);
 stable.gun.state=targetState(128,true,false,true,false,3);stable.gun.match=9;stable.step();
 assert(stable.front.state==stable.gun.state&&stable.back.state==stable.gun.state&&stable.back.match==9);
 Arena loss;loss.pair();loss.gun.state=targetState(160,true,false,false,false);loss.run(10,State);
 assert(loss.front.state!=loss.gun.state);loss.run(20);assert(loss.front.state==loss.gun.state&&loss.gun.ready());
 Arena ack;ack.dropBackFinalEcho=true;ack.beginPair();ack.run(120);assert(!ack.gun.ready());
 ack.dropBackFinalEcho=false;ack.run(20);assert(ack.gun.ready());
 Arena reboot;reboot.pair();uint8_t record[24];reboot.back.encodePairRecord(record);
 TargetConnection back;back.position=2;back.baseHue=64;back.sibling=targetMac(1);assert(back.restorePairRecord(record,reboot.now));reboot.back=back;
 reboot.dropBackFinalEcho=true;reboot.run(25);assert(!reboot.gun.ready());
 reboot.dropBackFinalEcho=false;reboot.run(20);assert(reboot.gun.ready());
 GunConnection gun;gun.restore(0,targetMac(1));gun.restore(1,targetMac(2));gun.restoreCommitToken(reboot.gun.commitToken);reboot.gun=gun;reboot.run(40);assert(reboot.gun.ready());
}
`);
  assert.match(out,/30s steady link\/state\/handoff: \d+ frames/);
  assert.match(readFileSync('gun/runtime41.h','utf8'),/colorDelivery47\.next\(/);
});
test('native idle timer closes an unsendable queued connection even when the response poll cannot run',{skip:!existsSync('.pio/libdeps/gun/ESPAsyncTCP/src/ESPAsyncTCP.cpp')},()=>{
  const tcp=readFileSync('.pio/libdeps/gun/ESPAsyncTCP/src/ESPAsyncTCP.cpp','utf8');
  const start=tcp.indexOf('void AsyncClient::_poll(');assert.ok(start>=0);
  const brace=tcp.indexOf('{',start);let depth=0,finish=brace;
  for(;finish<tcp.length;finish++){if(tcp[finish]==='{')depth++;if(tcp[finish]==='}'&&!--depth){finish++;break;}}
  const body=tcp.slice(start,finish).replace('void AsyncClient::_poll','void _poll');
  compile('test_native_idle',`
#include <cassert>
#include <memory>
#include "power_policy.h"
uint32_t now=0;uint32_t millis(){return now;}struct tcp_pcb{};constexpr int ERR_OK=0;
#define ASYNC_TCP_DEBUG(...)
struct ACErrorTracker{void setCloseError(int){}};
struct AsyncClient{bool _close_pcb=false,_pcb_busy=false,noDelay=false;uint32_t _ack_timeout=5000,_pcb_sent_at=0,_rx_since_timeout=0,_rx_last_packet=0;unsigned closed=0,called=0;
 void (*_timeout_cb)(void*,AsyncClient*,uint32_t)=nullptr;void* _timeout_cb_arg=nullptr;
 void (*_poll_cb)(void*,AsyncClient*)=[](void*,AsyncClient* c){if(c->canSend())++c->called;};void* _poll_cb_arg=nullptr;
 bool canSend()const{return false;}void _close(){++closed;}void setNoDelay(bool value){noDelay=value;}void setRxTimeout(uint32_t value){_rx_since_timeout=value;}
 ${body}
};
int main(){auto errors=std::make_shared<ACErrorTracker>();AsyncClient old;now=60000;old._poll(errors,nullptr);assert(!old.closed&&!old.called);
 AsyncClient bounded;lasergame::boundApiClient(&bounded);assert(bounded._rx_since_timeout==15&&bounded.noDelay);now=14999;bounded._poll(errors,nullptr);assert(!bounded.closed);now=15000;bounded._poll(errors,nullptr);assert(bounded.closed==1&&!bounded.called);
 AsyncClient active;lasergame::boundApiClient(&active);for(now=0;now<60000;now+=1000){active._rx_last_packet=now;active._poll(errors,nullptr);assert(!active.closed);} // ACKs refresh this field in the actual SDK.
 AsyncClient wrap;lasergame::boundApiClient(&wrap);wrap._rx_last_packet=UINT32_MAX-1000;now=13998;wrap._poll(errors,nullptr);assert(!wrap.closed);now=13999;wrap._poll(errors,nullptr);assert(wrap.closed==1);
}
`);
  assert.match(tcp.slice(tcp.indexOf('void AsyncClient::_sent('),tcp.indexOf('void AsyncClient::_recv(')),/_rx_last_packet = millis\(\)/);
});
