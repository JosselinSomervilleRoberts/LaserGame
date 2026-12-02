import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
function compile(name,input){mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/'+name,'-'],{input});execFileSync('.build/'+name);}
function block(source,marker){const start=source.indexOf(marker);assert(start>=0);let depth=0;for(let end=source.indexOf('{',start);end<source.length;++end){if(source[end]==='{')++depth;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}throw new Error(marker);}
test('low-power receipts survive reboot, reject corrupted/stale intent and retain exact duplicate proofs',()=>{
 compile('test_low_power_receipt410',`
#include <cassert>
#include <cstring>
#include <initializer_list>
#include "kit_control49.h"
using namespace lasergame;
int main(){
 uint8_t bytes[kPowerRecordBytes410]={};LowPowerState410 state;assert(state.decode(bytes)&&state.valid&&!state.on&&!state.ticket);
 memset(bytes,255,sizeof(bytes));assert(state.decode(bytes)&&!state.on);
 Packet p(kLowPowerCommand410,(123u<<8)|1);p.term=13;p.inSession(kLowPowerScope410);bool duplicate=true;
 assert(lowPowerShape410(p)&&state.check(7,p,duplicate)==AckOk41&&!duplicate);
 state.main=7;state.generation=13;state.ticket=123;state.on=true;state.encode(bytes);
 LowPowerState410 rebooted;assert(rebooted.decode(bytes)&&rebooted.on&&rebooted.value()==p.value);
 assert(rebooted.check(7,p,duplicate)==AckOk41&&duplicate);
 auto stale=p;stale.term=12;assert(rebooted.check(7,stale,duplicate)==AckConflict41&&!duplicate);
 stale=p;stale.value=(122u<<8)|1;assert(rebooted.check(7,stale,duplicate)==AckConflict41);
 stale=p;stale.value=(123u<<8);assert(rebooted.check(7,stale,duplicate)==AckConflict41&&!duplicate);
 stale=p;stale.value=1u<<8;assert(rebooted.check(8,stale,duplicate)==AckOk41&&!duplicate&&rebooted.check(6,stale,duplicate)==AckConflict41);
 stale.term=14;assert(rebooted.check(1,stale,duplicate)==AckOk41);
 for(size_t i=0;i<sizeof(bytes);++i){uint8_t bad[kPowerRecordBytes410];memcpy(bad,bytes,sizeof(bad));bad[i]^=1;LowPowerState410 invalid;assert(!invalid.decode(bad)&&invalid.on&&!invalid.valid&&invalid.check(7,p,duplicate)==AckStorage41);}
 for(uint8_t code=0;code<=AckUpgrade41;++code){const auto ack=lowPowerAck410(p,AckCode41(code));assert(ack.value==p.value&&ack.term==p.term&&ack.session()==code&&ack.idMessage==kLowPowerAck410);}
 for(uint32_t value:{0u,2u,0x100u|2u}){stale=p;stale.value=value;assert(!lowPowerShape410(stale));}
 Packet report(kLowPowerReport410,0);report.term=13;report.inSession(kLowPowerScope410);assert(lowPowerShape410(report,false)&&!lowPowerShape410(report));
}
`);
});
test('low-power heartbeat stays linked with reduced traffic; mismatched power echoes cannot prove readiness',()=>{
 const source=readFileSync('tests/test_protocol.cpp','utf8');
 const arena=source.slice(source.indexOf('struct Arena {'),source.indexOf('static void protocolTests()'))
  .replace('uint32_t now = 100;','uint32_t now = 100;unsigned frames=0;')
  .replace('if (message.packet.idMessage == dropId) continue;','++frames;if (message.packet.idMessage == dropId) continue;');
 compile('test_low_power_links410',`
#include <cassert>
#include <cstring>
#include <vector>
#include "connection.h"
using namespace lasergame;
#define CHECK(value) assert(value)
Mac targetMac(uint8_t id){Mac m=gunMac(1);m.bytes[4]=0x50;m.bytes[5]=id;return m;}
${arena}
int main(){
 Arena normal;normal.pair();normal.frames=0;normal.run(300);const unsigned baseline=normal.frames;assert(normal.gun.ready());
 Arena quiet;quiet.pair();quiet.gun.lowPower=quiet.front.lowPower=quiet.back.lowPower=true;quiet.gun.state|=kLowPowerStateBit410;quiet.frames=0;quiet.run(300);
 assert(quiet.gun.ready()&&quiet.front.online&&quiet.back.online&&quiet.frames<baseline);
 assert((quiet.front.state&kLowPowerStateBit410)&&(quiet.back.state&kLowPowerStateBit410));
 assert(!quiet.front.readyToPair(quiet.now)&&!quiet.back.readyToPair(quiet.now));
 quiet.gun.peers[0].challenge=123;quiet.gun.peers[0].challengeStarted=quiet.now;quiet.gun.peers[0].validated=true;
 Packet pong(Pong,123);pong.term=(quiet.gun.state&~kLowPowerStateBit410)|kPingStateMarker;pong.inSession(quiet.gun.match);
 quiet.gun.receive(targetMac(1),pong,quiet.now);assert(!quiet.gun.peers[0].online&&!quiet.gun.peers[0].stateEchoed);
 Arena wrap;wrap.now=UINT32_MAX-5000;wrap.pair();wrap.gun.lowPower=wrap.front.lowPower=wrap.back.lowPower=true;wrap.gun.state|=kLowPowerStateBit410;wrap.run(300);assert(wrap.gun.ready()&&wrap.front.online&&wrap.back.online);
}
`);
});
test('actual gun power helper commits Main, power receipt and revision before hardware; failure cannot ACK success',()=>{
 const runtime=readFileSync('gun/runtime41.h','utf8');
 compile('test_gun_power410',`
#include <cassert>
#include <cstring>
#include <array>
#include "kit_control49.h"
#include "connection.h"
#include "runtime_state42.h"
using namespace lasergame;
uint32_t millis(){return 10000;}
struct {std::array<uint8_t,1152> data;void write(size_t i,uint8_t v){assert(i<data.size());data[i]=v;}uint8_t read(size_t i){return data[i];}uint8_t* getDataPtr(){return data.data();}size_t length(){return data.size();}}EEPROM;
std::array<uint8_t,1152> persisted;bool okay=true;int commits=0,hardware=0;
namespace lasergame{bool commitStorage(){++commits;if(!okay)return false;MainRole r;LowPowerState410 p;assert(restoreMain(r,EEPROM.getDataPtr()+232)&&p.decode(EEPROM.getDataPtr()+kGunPowerOffset410));assert(r.id==p.main&&r.generation==p.generation);persisted=EEPROM.data;return true;}}
struct {MainRole role;GameDescriptor42 descriptor42;LowPowerState410 power410;uint32_t powerExpected410=0;}fieldConsole;
GunConnection connection;RuntimeState42 game42;bool started=false;
void gunPowerHardware410(){assert(commits&&okay);++hardware;connection.lowPower=fieldConsole.power410.on;}
${block(runtime,'lasergame::AckCode41 applyGunPower410(')}
void reset(){EEPROM.data.fill(0);const auto self=gunMac(9);memcpy(EEPROM.getDataPtr(),self.bytes,6);EEPROM.data[30]=9;MainRole old;old.id=4;old.generation=12;encodeMain(old,EEPROM.getDataPtr()+232);persisted=EEPROM.data;
 fieldConsole.role.id=7;fieldConsole.role.generation=13;fieldConsole.role.dirty=true;fieldConsole.descriptor42=GameDescriptor42();fieldConsole.power410=LowPowerState410();connection=GunConnection();game42=RuntimeState42();game42.localRevision=100;game42.shots=1337;game42.shotsKnown=false;started=false;commits=hardware=0;okay=true;}
int main(){Packet p(kLowPowerCommand410,(123u<<8)|1);p.term=13;p.inSession(kLowPowerScope410);
 reset();const auto identity=persisted;assert(applyGunPower410(p)==AckOk41&&commits==1&&hardware==1&&connection.lowPower&&!fieldConsole.role.dirty&&game42.localRevision==123);
 assert(!memcmp(persisted.data(),identity.data(),6)&&persisted[30]==9&&game42.shots==1337&&!game42.shotsKnown);for(size_t i=201;i<229;++i)assert(persisted[i]==identity[i]);
 const auto stable=persisted;assert(applyGunPower410(p)==AckOk41&&commits==1&&hardware==1&&persisted==stable);
 reset();const auto before=persisted;okay=false;assert(applyGunPower410(p)==AckStorage41&&commits==1&&!hardware&&fieldConsole.role.dirty&&persisted==before&&!fieldConsole.power410.on);
 LowPowerState410 rebooted;assert(rebooted.decode(persisted.data()+kGunPowerOffset410)&&!rebooted.on);
 reset();started=true;assert(applyGunPower410(p)==AckBusy41&&!commits);started=false;connection.pairRequested=true;assert(applyGunPower410(p)==AckBusy41&&!commits);
 reset();EEPROM.data[kGunPowerOffset410]=19;assert(applyGunPower410(p)==AckStorage41&&!commits&&!hardware);
 reset();fieldConsole.descriptor42.id=(uint64_t(7)<<56)|(uint64_t(13)<<24)|1;fieldConsole.descriptor42.match=1;fieldConsole.descriptor42.participants=1;assert(applyGunPower410(p)==AckBusy41&&!commits);
}
`);
 const console=readFileSync('lib/LaserGame/console.h','utf8'),gun=readFileSync('gun/gun.ino','utf8'),target=readFileSync('plastron/plastron.ino','utf8');
 assert.match(runtime,/power410\.on&&c\.operation==TestSound41/);
 assert.match(console,/powerPending410&\(uint64_t\(1\)<<uint8_t\(device-fleet\.devices\)\)/);
 assert.match(gun,/if\(fieldConsole\.power410\.on\)/);assert.match(target,/irrecv\.disableIRIn\(\)/);
});
