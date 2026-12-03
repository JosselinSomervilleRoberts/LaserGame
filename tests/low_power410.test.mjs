import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
test('two-second blue/black wake is wrap-safe, one-shot and consumes the hold until release',()=>{
 compile('test_wake_hold',`
#include <cassert>
#include <initializer_list>
#include "power_policy.h"
int main(){for(uint32_t start:{100u,UINT32_MAX-1000u}){
 lasergame::WakeHold h;assert(!h.poll(false,true,true,start)&&!h.consumed());
 assert(!h.poll(true,true,false,start)&&!h.consumed());assert(!h.poll(true,false,true,start)&&!h.consumed());
 assert(!h.poll(true,true,true,start)&&h.consumed());assert(!h.poll(true,true,true,start+1999));
 assert(h.poll(true,true,true,start+2000));assert(!h.poll(true,true,true,start+2001));
 assert(!h.poll(false,true,true,start+6000)&&h.consumed());
 assert(!h.poll(false,true,false,start+6001)&&!h.consumed());
 assert(!h.poll(false,true,true,start+6002)&&!h.consumed());
}}
`);
});
test('physical wake journals only the gun, needs no Main reply and rejects stale sleep afterwards',()=>{
 const runtime=readFileSync('gun/runtime41.h','utf8');
 compile('test_local_wake',`
#include <cassert>
#include <cstring>
#include "kit_control49.h"
using namespace lasergame;
bool started=false,okay=true;unsigned commits=0,hardware=0;
uint32_t millis(){return 1000;}
struct Guard{bool failed=false;};namespace lasergame{Guard& storageGuard(){static Guard g;return g;}bool commitStorage(){++commits;storageGuard().failed=!okay;return okay;}}
struct{uint8_t bytes[1152]={};uint8_t read(size_t i){return bytes[i];}void write(size_t i,uint8_t v){bytes[i]=v;}uint8_t* getDataPtr(){return bytes;}size_t length(){return sizeof(bytes);}}EEPROM;
struct{bool pairing=false,pairRequested=false;}connection;
struct{uint32_t localRevision=150,globalRevision=200;bool encode(uint8_t*,size_t,uint32_t){return true;}}game42;
struct{MainRole role;LowPowerState410 power410;uint32_t powerExpected410=0;struct{bool ended=true;bool valid(){return false;}}descriptor42;}fieldConsole;
void gunPowerHardware410(){++hardware;}
${block(runtime,'lasergame::AckCode41 applyGunPower410(')}
${block(runtime,'lasergame::AckCode41 wakeGunFromButtons(')}
void setup(){storageGuard().failed=false;commits=hardware=0;fieldConsole.role.id=9;fieldConsole.role.generation=16;
 fieldConsole.power410.valid=true;fieldConsole.power410.main=9;fieldConsole.power410.generation=16;fieldConsole.power410.ticket=100;fieldConsole.power410.on=true;
 uint8_t receipt[20];fieldConsole.power410.encode(receipt);memcpy(EEPROM.bytes+kGunPowerOffset410,receipt,20);
 memset(EEPROM.bytes+12,42,12);game42.localRevision=150;game42.globalRevision=200;}
int main(){setup();assert(wakeGunFromButtons()==AckOk41&&commits==1&&hardware==1&&!fieldConsole.power410.on);
 assert(fieldConsole.power410.ticket==201&&game42.localRevision==201&&fieldConsole.role.id==9&&fieldConsole.role.generation==16);
 for(unsigned i=12;i<24;++i)assert(EEPROM.bytes[i]==42);
 LowPowerState410 stored;assert(stored.decode(EEPROM.bytes+kGunPowerOffset410)&&!stored.on);
 Packet old(kLowPowerCommand410,(100u<<8)|1);old.term=16;old.inSession(kLowPowerScope410);
 assert(applyGunPower410(old)==AckConflict41&&commits==1&&hardware==1);
 assert(wakeGunFromButtons()==AckOk41&&commits==1);
 setup();okay=false;assert(wakeGunFromButtons()==AckStorage41&&commits==1&&!hardware&&fieldConsole.power410.on);
 assert(wakeGunFromButtons()==AckStorage41&&commits==1);
}
`);
 const gun=readFileSync('gun/gun.ino','utf8');
 assert.match(gun,/networkRoutes\.service\(radio, fieldConsole\.role,\s*started/); // Standby is idle, not an active round.
 const wake=block(gun,'bool handleWakeHold()');assert.match(wake,/blueButtonPressed\(\)/);assert.doesNotMatch(wake,/analogRead|radio\.send|requestPacked/);
});
function compile(name,input){mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/'+name,'-'],{input});execFileSync('.build/'+name);}
function block(source,marker){const start=source.indexOf(marker);assert(start>=0);let depth=0;for(let end=source.indexOf('{',start);end<source.length;++end){if(source[end]==='{')++depth;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}throw new Error(marker);}
test('sleeping paired targets report independently when a normal-power gun cannot relay their status',()=>{
 const source=readFileSync('plastron/plastron.ino','utf8');
 compile('test_target_standby_reporting410',`
#include <cassert>
#include "connection.h"
#include "test_mode411.h"
lasergame::TargetConnection connection;lasergame::TestModeRuntime411 test411;
struct{bool on=false;}power410;uint32_t ownerScopeBoot47=123;
struct{uint32_t observerBoot(uint8_t){return 123;}}metadataDelivery47;
${block(source,'bool reportingThroughGun47()')}
int main(){connection.online=connection.paired=true;connection.transactionPhase=3;connection.gun=lasergame::gunMac(7);
 assert(reportingThroughGun47());power410.on=true;assert(!reportingThroughGun47());
 power410.on=false;assert(reportingThroughGun47());ownerScopeBoot47=0;assert(!reportingThroughGun47());
}
`);
 assert.match(source,/if\(!power410\.on&&lasergame::isGun\(connection\.gun\)&&connection\.online\)peer=/);
});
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
test('sleeping targets stay connected but block play without repeated finalization',()=>{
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
 assert(quiet.gun.finalized()&&!quiet.gun.ready()&&quiet.front.online&&quiet.back.online&&quiet.frames<baseline);
 assert((quiet.front.state&kLowPowerStateBit410)&&(quiet.back.state&kLowPowerStateBit410));
 assert(!quiet.front.readyToPair(quiet.now)&&!quiet.back.readyToPair(quiet.now));
 quiet.gun.peers[0].challenge=123;quiet.gun.peers[0].challengeStarted=quiet.now;quiet.gun.peers[0].validated=true;
 Packet pong(Pong,123);pong.term=(quiet.gun.state&~kLowPowerStateBit410)|kPingStateMarker;pong.inSession(quiet.gun.match);
 quiet.gun.receive(targetMac(1),pong,quiet.now);assert(quiet.gun.peers[0].online&&quiet.gun.peers[0].stateEchoed&&!quiet.gun.ready());
 Arena single;single.pair();single.front.lowPower=true;single.run(100);
 assert(single.gun.linked()&&single.gun.finalized()&&!single.gun.ready()&&single.gun.peers[0].lowPower);
 single.gun.out.count=0;single.gun.ping(single.gun.peers[0],single.now);
 for(uint8_t i=0;i<single.gun.out.count;++i)assert(single.gun.out.items[i].packet.idMessage!=PairCommit);
 single.front.lowPower=false;single.run(30);assert(single.gun.ready()&&!single.gun.peers[0].lowPower);
 Arena wrap;wrap.now=UINT32_MAX-5000;wrap.pair();wrap.gun.lowPower=wrap.front.lowPower=wrap.back.lowPower=true;wrap.gun.state|=kLowPowerStateBit410;wrap.run(300);assert(wrap.gun.finalized()&&!wrap.gun.ready()&&wrap.front.online&&wrap.back.online);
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

test('actual low-power gun stays visible, OTA blink overrides standby and failure restores it with LCD dark',()=>{
 const gun=readFileSync('gun/gun.ino','utf8'),runtime=readFileSync('gun/runtime41.h','utf8'),policy=readFileSync('lib/LaserGame/power_policy.h','utf8');
 const start=policy.indexOf('class UpdateBlueTicker49'),timer=policy.slice(start,policy.indexOf('#endif',start));
 compile('test_low_power_blue410',`
#include <cassert>
#include <cstdint>
#include <functional>
#define LOW 0
#define HIGH 1
const int led=15,laser=14;int blue=0,aim=1,starts=0,stops=0;std::function<void()> tick;
void digitalWrite(int pin,int level){assert(pin==led||pin==laser);(pin==led?blue:aim)=level;}
struct Ticker{void attach_ms(uint16_t,std::function<void()> callback){tick=callback;++starts;}void detach(){tick=nullptr;++stops;}};
namespace lasergame{${timer}}
struct Power{bool on=false;};struct Cache{bool active=false,receiving=false;bool busy()const{return active;}};
struct{Power power410;Cache cache;uint32_t relayToken=0;uint8_t relayState=0;bool relaySelf=false;}fieldConsole;
struct{bool lowPower=false;}connection;struct{void clear(){}}soundQueue41;struct{void block(){}}triggerGate42;
struct{bool lit=true;void noBacklight(){lit=false;}void backlight(){lit=true;}}lcd;
struct{bool sleeping=false;void sleep(){sleeping=true;}void wakeUp(){sleeping=false;}void volume(int level){assert(level==22);}}myDFPlayer;
int volume=22;bool needRefreshAll=false;void serviceDisplay41(){}
${block(runtime,'void gunPowerHardware410(')}
${block(gun,'void gererAttenteDeConnexion(')}
${block(gun,'bool showTransferStatus(')}
int main(){
 lasergame::blueUpdate49().start(led,100);assert(starts==1);tick();assert(blue);
 fieldConsole.power410.on=true;gunPowerHardware410();assert(blue==HIGH&&!aim&&!lcd.lit&&myDFPlayer.sleeping&&connection.lowPower&&!tick&&stops==1);
 for(int i=0;i<100;i++){gererAttenteDeConnexion();assert(blue==HIGH);assert(!showTransferStatus());assert(blue==HIGH&&!lcd.lit);}
 fieldConsole.cache.active=fieldConsole.cache.receiving=true;for(int i=0;i<100;i++){assert(showTransferStatus());assert(starts==2&&!lcd.lit);tick();assert(blue==HIGH);tick();assert(blue==LOW);gererAttenteDeConnexion();assert(blue==LOW);}
 lasergame::blueUpdate49().start(led,800);assert(starts==3&&!blue);tick();assert(blue);lasergame::blueUpdate49().start(led,100);assert(starts==4&&!blue);
 lasergame::blueUpdate49().stop();assert(blue==HIGH&&!tick&&!lcd.lit);
 fieldConsole.cache.active=fieldConsole.cache.receiving=false;fieldConsole.power410.on=false;gunPowerHardware410();assert(blue==LOW&&lcd.lit&&!myDFPlayer.sleeping&&!connection.lowPower&&needRefreshAll);
 gererAttenteDeConnexion();assert(blue==LOW);fieldConsole.cache.active=fieldConsole.cache.receiving=true;assert(showTransferStatus()&&starts==5);tick();assert(blue==HIGH);tick();assert(blue==LOW);
}
`);
 assert.match(gun,/relayReceiver\.begin\([^;]*"gun", player, led,/);
 assert.match(gun,/maintenance\.begin\([^;]*radio\.channel,led\)/);
 const target=readFileSync('plastron/plastron.ino','utf8');
 assert.match(target,/if\(power410\.on\)/);
});
