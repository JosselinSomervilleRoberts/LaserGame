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
 assert(!h.poll(false,true,false,start+6001)&&h.consumed());
 assert(!h.poll(false,false,true,start+6002)&&h.consumed());
 assert(!h.poll(false,false,false,start+6003)&&!h.consumed());
 assert(!h.poll(false,true,true,start+6004)&&!h.consumed());
}}
`);
});
test('physical wake journals only the gun, needs no Main reply and rejects stale sleep afterwards',()=>{
 const runtime=readFileSync('gun/runtime_services.h','utf8');
 compile('test_local_wake',`
#include <cassert>
#include <cstring>
#include "kit_control.h"
using namespace lasergame;
bool started=false,okay=true;unsigned commits=0,hardware=0;
uint32_t millis(){return 1000;}
struct Guard{bool failed=false;};namespace lasergame{Guard& storageGuard(){static Guard g;return g;}bool commitStorage(){++commits;storageGuard().failed=!okay;return okay;}}
struct{uint8_t bytes[1152]={};uint8_t read(size_t i){return bytes[i];}void write(size_t i,uint8_t v){bytes[i]=v;}uint8_t* getDataPtr(){return bytes;}size_t length(){return sizeof(bytes);}}EEPROM;
struct{bool pairing=false,pairRequested=false;}connection;
struct{uint32_t localRevision=150,globalRevision=200;bool encode(uint8_t*,size_t,uint32_t){return true;}}gameState;
struct{MainRole role;LowPowerState lowPowerState;uint32_t powerExpected=0;struct{bool ended=true;bool valid(){return false;}}gameDescriptor;}fieldConsole;
void gunPowerHardware(){++hardware;}
${block(runtime,'lasergame::AckCode applyGunPower(')}
${block(runtime,'lasergame::AckCode wakeGunFromButtons(')}
void setup(){storageGuard().failed=false;commits=hardware=0;fieldConsole.role.id=9;fieldConsole.role.generation=16;
 fieldConsole.lowPowerState.valid=true;fieldConsole.lowPowerState.main=9;fieldConsole.lowPowerState.generation=16;fieldConsole.lowPowerState.ticket=100;fieldConsole.lowPowerState.on=true;
 uint8_t receipt[20];fieldConsole.lowPowerState.encode(receipt);memcpy(EEPROM.bytes+kGunPowerOffset,receipt,20);
 memset(EEPROM.bytes+12,42,12);gameState.localRevision=150;gameState.globalRevision=200;}
int main(){setup();assert(wakeGunFromButtons()==AckOk&&commits==1&&hardware==1&&!fieldConsole.lowPowerState.on);
 assert(fieldConsole.lowPowerState.ticket==201&&gameState.localRevision==201&&fieldConsole.role.id==9&&fieldConsole.role.generation==16);
 for(unsigned i=12;i<24;++i)assert(EEPROM.bytes[i]==42);
 LowPowerState stored;assert(stored.decode(EEPROM.bytes+kGunPowerOffset)&&!stored.on);
 Packet old(kLowPowerCommand,(100u<<8)|1);old.term=16;old.inSession(kLowPowerScope);
 assert(applyGunPower(old)==AckConflict&&commits==1&&hardware==1);
 assert(wakeGunFromButtons()==AckOk&&commits==1);
 setup();okay=false;assert(wakeGunFromButtons()==AckStorage&&commits==1&&!hardware&&fieldConsole.lowPowerState.on);
 assert(wakeGunFromButtons()==AckStorage&&commits==1);
}
`);
 const gun=readFileSync('gun/gun.ino','utf8');
 assert.match(gun,/networkRoutes\.service\(radio, fieldConsole\.role,\s*fieldConsole\.lowPowerState\.on/); // Standby fixes the arena channel.
 const wake=block(gun,'bool handleWakeHold()');assert.match(wake,/blueButtonPressed\(\)/);assert.doesNotMatch(wake,/analogRead|radio\.send|requestPacked/);
});
function compile(name,input){mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/'+name,'-'],{input});execFileSync('.build/'+name);}
function block(source,marker){const start=source.indexOf(marker);assert(start>=0);let depth=0;for(let end=source.indexOf('{',start);end<source.length;++end){if(source[end]==='{')++depth;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}throw new Error(marker);}
test('applied local wake publishes its exact power receipt immediately and repairs a lost first report without flash writes',()=>{
 const runtime=readFileSync('gun/runtime_services.h','utf8');
 compile('test_local_wake_publisher',`
#include <cassert>
#include <vector>
#include "kit_control.h"
using namespace lasergame;
uint8_t addressSelf[6]={0x32,0x32,0x32,0x32,0x32,1};
struct Received{Mac from;Packet packet;};
struct{LowPowerState lowPowerState;MainRole role;unsigned observed=0;void observe(const Received& event,uint32_t){assert(event.from==gunMac(1));++observed;}}fieldConsole;
struct{std::vector<Packet> sent;void broadcast(const Packet& packet){sent.push_back(packet);}}radio;
${block(runtime,'void publishPower(')}
int main(){
 fieldConsole.role.id=3;fieldConsole.role.generation=46;
 auto& state=fieldConsole.lowPowerState;state.valid=true;state.main=3;state.generation=46;state.ticket=100;state.on=true;
 publishPower(1000);assert(radio.sent.size()==1&&radio.sent.back().value==((100u<<8)|1));
 state.on=false;state.ticket=101;publishPower(1001);
 assert(radio.sent.size()==2&&radio.sent.back().value==(101u<<8)&&radio.sent.back().term==46&&radio.sent.back().session()==(kLowPowerScope|3));
 // Drop that first broadcast at the receiver; unchanged serviced-loop calls
 // must not emit storms, and the existing three-second repair repeats Off.
 publishPower(1002);publishPower(4000);assert(radio.sent.size()==2);
 publishPower(4001);assert(radio.sent.size()==3&&radio.sent.back().value==(101u<<8));
 fieldConsole.role.id=9;fieldConsole.role.generation=47;
 publishPower(7001);assert(radio.sent.back().term==46&&radio.sent.back().session()==(kLowPowerScope|3));
 // Changing the observed Main cannot relabel a persisted old power receipt.
 state.main=9;state.generation=47;state.ticket=102;const uint32_t wrap=UINT32_MAX-1000;
 publishPower(wrap);const auto count=radio.sent.size();publishPower(wrap+2999);assert(radio.sent.size()==count);
 publishPower(wrap+3000);assert(radio.sent.size()==count+1&&radio.sent.back().value==(102u<<8)&&radio.sent.back().term==47);
 assert(fieldConsole.observed==radio.sent.size());
}
`);
});
test('sleeping paired targets report independently when a normal-power gun cannot relay their status',()=>{
 const source=readFileSync('plastron/plastron.ino','utf8');
 compile('test_target_standby_reporting410',`
#include <cassert>
#include "connection.h"
#include "test_mode.h"
lasergame::TargetConnection connection;lasergame::TestModeRuntime testController;
struct{bool on=false;}lowPowerState;uint32_t ownerScopeBoot=123;
struct{uint32_t observerBoot(uint8_t){return 123;}}metadataDelivery;
${block(source,'bool reportingThroughGun()')}
int main(){connection.online=connection.paired=true;connection.transactionPhase=3;connection.gun=lasergame::gunMac(7);
 assert(reportingThroughGun());lowPowerState.on=true;assert(!reportingThroughGun());
 lowPowerState.on=false;assert(reportingThroughGun());ownerScopeBoot=0;assert(!reportingThroughGun());
}
`);
 assert.match(source,/if\(!lowPowerState\.on&&lasergame::isGun\(connection\.gun\)&&connection\.online\)peer=/);
});
test('low-power receipts survive reboot, reject corrupted/stale intent and retain exact duplicate proofs',()=>{
 compile('test_low_power_receipt410',`
#include <cassert>
#include <cstring>
#include <initializer_list>
#include "kit_control.h"
using namespace lasergame;
int main(){
 uint8_t bytes[kPowerRecordBytes]={};LowPowerState state;assert(state.decode(bytes)&&state.valid&&!state.on&&!state.ticket);
 memset(bytes,255,sizeof(bytes));assert(state.decode(bytes)&&!state.on);
 Packet p(kLowPowerCommand,(123u<<8)|1);p.term=13;p.inSession(kLowPowerScope);bool duplicate=true;
 assert(lowPowerShape(p)&&state.check(7,p,duplicate)==AckOk&&!duplicate);
 state.main=7;state.generation=13;state.ticket=123;state.on=true;state.encode(bytes);
 LowPowerState rebooted;assert(rebooted.decode(bytes)&&rebooted.on&&rebooted.value()==p.value);
 assert(rebooted.check(7,p,duplicate)==AckOk&&duplicate);
 auto stale=p;stale.term=12;assert(rebooted.check(7,stale,duplicate)==AckConflict&&!duplicate);
 stale=p;stale.value=(122u<<8)|1;assert(rebooted.check(7,stale,duplicate)==AckConflict);
 stale=p;stale.value=(123u<<8);assert(rebooted.check(7,stale,duplicate)==AckConflict&&!duplicate);
 stale=p;stale.value=1u<<8;assert(rebooted.check(8,stale,duplicate)==AckOk&&!duplicate&&rebooted.check(6,stale,duplicate)==AckConflict);
 stale.term=14;assert(rebooted.check(1,stale,duplicate)==AckOk);
 for(size_t i=0;i<sizeof(bytes);++i){uint8_t bad[kPowerRecordBytes];memcpy(bad,bytes,sizeof(bad));bad[i]^=1;LowPowerState invalid;assert(!invalid.decode(bad)&&invalid.on&&!invalid.valid&&invalid.check(7,p,duplicate)==AckStorage);}
 for(uint8_t code=0;code<=AckUpgrade;++code){const auto ack=lowPowerAck(p,AckCode(code));assert(ack.value==p.value&&ack.term==p.term&&ack.session()==code&&ack.idMessage==kLowPowerAck);}
 for(uint32_t value:{0u,2u,0x100u|2u}){stale=p;stale.value=value;assert(!lowPowerShape(stale));}
 Packet report(kLowPowerReport,0);report.term=13;report.inSession(kLowPowerScope);assert(lowPowerShape(report,false)&&!lowPowerShape(report));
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
 Arena quiet;quiet.pair();quiet.gun.lowPower=quiet.front.lowPower=quiet.back.lowPower=true;quiet.gun.state|=kLowPowerStateBit;quiet.frames=0;quiet.run(300);
 assert(quiet.gun.finalized()&&!quiet.gun.ready()&&quiet.front.online&&quiet.back.online&&quiet.frames<baseline);
 assert((quiet.front.state&kLowPowerStateBit)&&(quiet.back.state&kLowPowerStateBit));
 assert(!quiet.front.readyToPair(quiet.now)&&!quiet.back.readyToPair(quiet.now));
 quiet.gun.peers[0].challenge=123;quiet.gun.peers[0].challengeStarted=quiet.now;quiet.gun.peers[0].validated=true;
 Packet pong(Pong,123);pong.term=(quiet.gun.state&~kLowPowerStateBit)|kPingStateMarker;pong.inSession(quiet.gun.match);
 quiet.gun.receive(targetMac(1),pong,quiet.now);assert(quiet.gun.peers[0].online&&quiet.gun.peers[0].stateEchoed&&!quiet.gun.ready());
 Arena single;single.pair();single.front.lowPower=true;single.run(100);
 assert(single.gun.linked()&&single.gun.finalized()&&!single.gun.ready()&&single.gun.peers[0].lowPower);
 single.gun.out.count=0;single.gun.ping(single.gun.peers[0],single.now);
 for(uint8_t i=0;i<single.gun.out.count;++i)assert(single.gun.out.items[i].packet.idMessage!=PairCommit);
 single.front.lowPower=false;single.run(30);assert(single.gun.ready()&&!single.gun.peers[0].lowPower);
 Arena wrap;wrap.now=UINT32_MAX-5000;wrap.pair();wrap.gun.lowPower=wrap.front.lowPower=wrap.back.lowPower=true;wrap.gun.state|=kLowPowerStateBit;wrap.run(300);assert(wrap.gun.finalized()&&!wrap.gun.ready()&&wrap.front.online&&wrap.back.online);
}
`);
});
test('actual gun power helper commits Main, power receipt and revision before hardware; failure cannot ACK success',()=>{
 const runtime=readFileSync('gun/runtime_services.h','utf8');
 compile('test_gun_power410',`
#include <cassert>
#include <cstring>
#include <array>
#include "kit_control.h"
#include "connection.h"
#include "runtime_state.h"
using namespace lasergame;
uint32_t millis(){return 10000;}
struct {std::array<uint8_t,1152> data;void write(size_t i,uint8_t v){assert(i<data.size());data[i]=v;}uint8_t read(size_t i){return data[i];}uint8_t* getDataPtr(){return data.data();}size_t length(){return data.size();}}EEPROM;
std::array<uint8_t,1152> persisted;bool okay=true;int commits=0,hardware=0;
namespace lasergame{bool commitStorage(){++commits;if(!okay)return false;MainRole r;LowPowerState p;assert(restoreMain(r,EEPROM.getDataPtr()+232)&&p.decode(EEPROM.getDataPtr()+kGunPowerOffset));assert(r.id==p.main&&r.generation==p.generation);persisted=EEPROM.data;return true;}}
struct {MainRole role;GameDescriptor gameDescriptor;LowPowerState lowPowerState;uint32_t powerExpected=0;}fieldConsole;
GunConnection connection;RuntimeState gameState;bool started=false;
void gunPowerHardware(){assert(commits&&okay);++hardware;connection.lowPower=fieldConsole.lowPowerState.on;}
${block(runtime,'lasergame::AckCode applyGunPower(')}
void reset(){EEPROM.data.fill(0);const auto self=gunMac(9);memcpy(EEPROM.getDataPtr(),self.bytes,6);EEPROM.data[30]=9;MainRole old;old.id=4;old.generation=12;encodeMain(old,EEPROM.getDataPtr()+232);persisted=EEPROM.data;
 fieldConsole.role.id=7;fieldConsole.role.generation=13;fieldConsole.role.dirty=true;fieldConsole.gameDescriptor=GameDescriptor();fieldConsole.lowPowerState=LowPowerState();connection=GunConnection();gameState=RuntimeState();gameState.localRevision=100;gameState.shots=1337;gameState.shotsKnown=false;started=false;commits=hardware=0;okay=true;}
int main(){Packet p(kLowPowerCommand,(123u<<8)|1);p.term=13;p.inSession(kLowPowerScope);
 reset();const auto identity=persisted;assert(applyGunPower(p)==AckOk&&commits==1&&hardware==1&&connection.lowPower&&!fieldConsole.role.dirty&&gameState.localRevision==123);
 assert(!memcmp(persisted.data(),identity.data(),6)&&persisted[30]==9&&gameState.shots==1337&&!gameState.shotsKnown);for(size_t i=201;i<229;++i)assert(persisted[i]==identity[i]);
 const auto stable=persisted;assert(applyGunPower(p)==AckOk&&commits==1&&hardware==1&&persisted==stable);
 reset();const auto before=persisted;okay=false;assert(applyGunPower(p)==AckStorage&&commits==1&&!hardware&&fieldConsole.role.dirty&&persisted==before&&!fieldConsole.lowPowerState.on);
 LowPowerState rebooted;assert(rebooted.decode(persisted.data()+kGunPowerOffset)&&!rebooted.on);
 reset();started=true;assert(applyGunPower(p)==AckBusy&&!commits);started=false;connection.pairRequested=true;assert(applyGunPower(p)==AckBusy&&!commits);
 reset();EEPROM.data[kGunPowerOffset]=19;assert(applyGunPower(p)==AckStorage&&!commits&&!hardware);
 reset();fieldConsole.gameDescriptor.id=(uint64_t(7)<<56)|(uint64_t(13)<<24)|1;fieldConsole.gameDescriptor.match=1;fieldConsole.gameDescriptor.participants=1;assert(applyGunPower(p)==AckBusy&&!commits);
}
`);
 const console=readFileSync('lib/LaserGame/console.h','utf8'),gun=readFileSync('gun/gun.ino','utf8'),target=readFileSync('plastron/plastron.ino','utf8');
 assert.match(runtime,/lowPowerState\.on&&c\.operation==TestSound/);
 assert.match(console,/powerPending&\(uint64_t\(1\)<<uint8_t\(device-fleet\.devices\)\)/);
 assert.match(gun,/if\(fieldConsole\.lowPowerState\.on\)/);assert.match(target,/irrecv\.disableIRIn\(\)/);
});

test('actual low-power gun stays visible, OTA blink overrides standby and failure restores it with LCD dark',()=>{
 const gun=readFileSync('gun/gun.ino','utf8'),runtime=readFileSync('gun/runtime_services.h','utf8'),policy=readFileSync('lib/LaserGame/power_policy.h','utf8');
 const start=policy.indexOf('class UpdateBlueTicker'),timer=policy.slice(start,policy.indexOf('#endif',start));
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
struct Power{bool on=false;};struct{Power lowPowerState;}fieldConsole;
struct{bool lowPower=false;}connection;struct{void clear(){}}soundQueue;struct{void block(){}}triggerGate;
struct{bool lit=true;void noBacklight(){lit=false;}void backlight(){lit=true;}}lcd;
struct{bool sleeping=false;void sleep(){sleeping=true;}void wakeUp(){sleeping=false;}void volume(int level){assert(level==22);}}myDFPlayer;
int volume=22;bool needRefreshAll=false;void serviceDisplay(){}
${block(runtime,'void gunPowerHardware(')}
${block(gun,'void gererAttenteDeConnexion(')}
int main(){
 lasergame::blueUpdate().start(led,100);assert(starts==1);tick();assert(blue);
 fieldConsole.lowPowerState.on=true;gunPowerHardware();assert(blue==HIGH&&!aim&&!lcd.lit&&myDFPlayer.sleeping&&connection.lowPower&&!tick&&stops==1);
 for(int i=0;i<100;i++){gererAttenteDeConnexion();assert(blue==HIGH&&!lcd.lit);}
 lasergame::blueUpdate().start(led,100);for(int i=0;i<100;i++){assert(starts==2&&!lcd.lit);tick();assert(blue==HIGH);tick();assert(blue==LOW);gererAttenteDeConnexion();assert(blue==LOW);}
 lasergame::blueUpdate().start(led,800);assert(starts==3&&!blue);tick();assert(blue);lasergame::blueUpdate().start(led,100);assert(starts==4&&!blue);
 lasergame::blueUpdate().stop();assert(blue==HIGH&&!tick&&!lcd.lit);
 fieldConsole.lowPowerState.on=false;gunPowerHardware();assert(blue==LOW&&lcd.lit&&!myDFPlayer.sleeping&&!connection.lowPower&&needRefreshAll);
 gererAttenteDeConnexion();assert(blue==LOW);lasergame::blueUpdate().start(led,100);assert(starts==5);tick();assert(blue==HIGH);tick();assert(blue==LOW);
}
`);
 assert.match(gun,/homeReceiver\.begin\([^;]*"gun",\s*player,\s*led,/);
 assert.doesNotMatch(gun,/maintenance\.begin/);
 const target=readFileSync('plastron/plastron.ino','utf8');
 assert.match(target,/if\(lowPowerState\.on\)/);
});
