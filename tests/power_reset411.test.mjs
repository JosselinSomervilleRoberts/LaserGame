import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
function block(source,marker){const start=source.indexOf(marker);assert(start>=0,marker);let depth=0;for(let end=source.indexOf('{',start);end<source.length;++end){if(source[end]==='{')++depth;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}throw new Error(marker);}
function compile(name,input){mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/'+name,'-'],{input});execFileSync('.build/'+name);}
test('wake and colour receipts validate before staging and preserve newer power intent',()=>{
 compile('test_power_colour_receipt411',`
#include <cassert>
#include <cstring>
#include "kit_control49.h"
using namespace lasergame;
int main(){
 uint8_t power[20]={};assert(stagePowerOff411(power,7,13,55)==AckOk41);LowPowerState410 p;assert(p.decode(power)&&!p.on&&p.ticket==55&&p.main==7&&p.generation==13);
 p.on=true;p.ticket=56;p.encode(power);uint8_t old[20];memcpy(old,power,20);assert(stagePowerOff411(power,7,13,55)==AckConflict41&&!memcmp(old,power,20));
 power[0]^=1;assert(stagePowerOff411(power,7,13,57)==AckStorage41);memset(power,0,20);assert(stagePowerOff411(power,7,13,0)==AckInvalid41&&stagePowerOff411(power,7,13,0x1000000)==AckInvalid41);
 Packet report(kLowPowerReport410,55u<<8);report.term=13;report.inSession(kLowPowerScope410|7);assert(lowPowerShape410(report,false));assert((report.session()&15)==7);
 Packet command(kLowPowerCommand410,55u<<8);command.term=13;command.inSession(kLowPowerScope410|7);assert(!lowPowerShape410(command));
 uint8_t colour[20]={};TargetColourState411 c;assert(c.decode(colour));Packet colourCommand(kTargetColourCommand411,(77u<<8)|64);colourCommand.term=13;colourCommand.inSession(kTargetColourScope411);bool duplicate=false;
 assert(c.check(7,colourCommand,duplicate)==AckOk41&&!duplicate);c.main=7;c.generation=13;c.ticket=77;c.hue=64;c.encode(colour);
 TargetColourState411 loaded;assert(loaded.decode(colour)&&loaded.check(7,colourCommand,duplicate)==AckOk41&&duplicate);colourCommand.value=(76u<<8)|80;assert(loaded.check(7,colourCommand,duplicate)==AckConflict41);
 for(size_t i=0;i<20;i++){uint8_t bad[20];memcpy(bad,colour,20);bad[i]^=1;TargetColourState411 invalid;assert(!invalid.decode(bad));}
}
`);
});
test('actual target reset is one atomic wake/unpair checkpoint; old retries cannot undo newer power or colour',()=>{
 const target=readFileSync('plastron/plastron.ino','utf8');
 compile('test_target_reset_wake411',`
#include <cassert>
#include <cstring>
#include <array>
#include "kit_control49.h"
#include "test_mode411.h"
#include "connection.h"
#include "hits.h"
#include "report_delivery.h"
using namespace lasergame;
uint32_t millis(){return 10000;}
struct Received{Mac from;Packet packet;Received(Mac sender,Packet p):from(sender),packet(p){}};
struct{std::array<uint8_t,256> data;uint8_t read(size_t i){return data[i];}void write(size_t i,uint8_t v){data[i]=v;}}EEPROM;
std::array<uint8_t,256> persisted;bool okay=true;int commits=0,enabled=0,shown=0;
namespace lasergame{struct Guard{bool failed=false;};Guard& storageGuard(){static Guard g;return g;}bool commitStorage(){++commits;if(!okay)return false;persisted=EEPROM.data;return true;}}
MainRole mainRole;TargetConnection connection;LowPowerState410 power410;TestModeRuntime411 test411;TestHitDelivery411 testHit411;bool testHadHit411=true;
TargetColourState411 idleColour411;uint8_t resetIdleHue49=16;HitDelivery hitDelivery;struct{void reset(){}}unsafeConfirm49;bool deathAnimation=true,wasAlive=false,hasAppliedColor41=false;
uint32_t colorToken41=42,teamColor41=123;Mac colorOwner41;ColorReceipt47 colorReceipt47;uint8_t savedPairRecord[24];Mac savedGun;
struct{void enableIRIn(){++enabled;}}irrecv;void showLeds(uint32_t){++shown;}
Packet ack;struct{void send(const Mac&,const Packet& p){ack=p;}}radio;
void receive(const Packet& packet){const Received event(gunMac(7),packet);const uint32_t now=10000;for(int once=0;once<1;++once){
 ${block(target,'if(event.packet.idMessage==lasergame::kKitReset49)')}
 ${block(target,'if(event.packet.idMessage==lasergame::kTargetColourCommand411)')}
}}
void setup(){
 EEPROM.data.fill(0);const auto self=kitControlMac49(2,3),sibling=kitControlMac49(2,4);memcpy(EEPROM.data.data(),self.bytes,6);memcpy(EEPROM.data.data()+6,sibling.bytes,6);EEPROM.data[24]=1;EEPROM.data[25]=16;
 mainRole.id=7;mainRole.generation=13;mainRole.dirty=true;MainRole old=mainRole;old.generation=12;encodeMain(old,EEPROM.data.data()+232);
 connection=TargetConnection();connection.sibling=sibling;connection.position=1;connection.baseHue=16;connection.gun=gunMac(8);connection.paired=true;connection.transactionPhase=3;connection.preparedToken=123;connection.lowPower=true;connection.encodePairRecord(savedPairRecord);
 savedGun=connection.gun;memcpy(EEPROM.data.data()+12,savedGun.bytes,6);memcpy(EEPROM.data.data()+32,savedPairRecord,24);
 power410=LowPowerState410();power410.main=7;power410.generation=13;power410.ticket=50;power410.on=true;power410.encode(EEPROM.data.data()+kTargetPowerOffset410);
 TestModeState411 test;test.main=7;test.generation=13;test.ticket=51;test.flags=1;test.encode20(EEPROM.data.data()+kTargetTestOffset411);test411.apply(test);
 idleColour411=TargetColourState411();idleColour411.main=7;idleColour411.generation=13;idleColour411.ticket=52;idleColour411.hue=16;idleColour411.encode(EEPROM.data.data()+kTargetColourOffset411);
 persisted=EEPROM.data;commits=enabled=shown=0;okay=true;storageGuard().failed=false;
}
int main(){
 Packet reset(kKitReset49,(100u<<8)|64);reset.term=13;reset.inSession(kKitResetScope49);
 setup();const auto before=persisted;receive(reset);assert(ack.idMessage==kKitResetAck49&&ack.session()==AckOk41&&commits==1&&enabled==1&&shown==1);
 assert(!power410.on&&!test411.enabled()&&!test411.state.on()&&!connection.paired&&!connection.gun.valid()&&idleColour411.hue==64&&resetIdleHue49==64&&!mainRole.dirty);
 assert(!memcmp(before.data(),persisted.data(),12)&&persisted[24]==1&&persisted[25]==16);for(size_t i=12;i<18;i++)assert(!persisted[i]);
 LowPowerState410 lp;TestModeState411 tm;TargetResetFence49 kr;assert(lp.decode(persisted.data()+76)&&!lp.on&&lp.ticket==100&&tm.decode20(persisted.data()+96)&&!tm.on()&&tm.ticket==100&&kr.decode(persisted.data()+56)&&kr.ticket==100);
 // A late original reset may acknowledge its old receipt, but cannot erase a later power choice.
 power410.on=true;power410.ticket=101;power410.encode(EEPROM.data.data()+76);persisted=EEPROM.data;const auto newer=persisted;receive(reset);assert(ack.session()==AckOk41&&commits==1&&enabled==1&&persisted==newer&&power410.on);
 // Colour setup is independent of owner/sibling/power: it never disconnects or wakes.
 Packet colour(kTargetColourCommand411,(102u<<8)|80);colour.term=13;colour.inSession(kTargetColourScope411);receive(colour);assert(ack.idMessage==kTargetColourAck411&&ack.session()==AckOk41&&commits==2&&idleColour411.hue==80&&power410.on&&enabled==1);
 assert(!memcmp(persisted.data(),before.data(),12)&&persisted[25]==16);const auto stable=persisted;receive(colour);assert(commits==2&&persisted==stable);
 setup();const auto original=persisted;okay=false;receive(reset);assert(ack.session()==AckStorage41&&commits==1&&enabled==0&&shown==0&&persisted==original&&power410.on&&mainRole.dirty);
 setup();EEPROM.data[76]^=1;const auto corrupt=EEPROM.data;receive(reset);assert(ack.session()==AckStorage41&&!commits&&!enabled&&!shown&&EEPROM.data==corrupt);
}
`);
});
test('actual Main per-target/player power selection never changes unrelated kits or silently sends to unsupported peers',()=>{
 const console=readFileSync('lib/LaserGame/console.h','utf8');
 compile('test_power_selection411',`
#include <cassert>
#include <algorithm>
#include <cstring>
#include "fleet.h"
#include "kit_control49.h"
using namespace lasergame;using std::max;
${block(console,'struct CommandResult41')};
struct{bool active()const{return false;}}startJob44;bool setupBusy43(){return false;}
Fleet fleet;ReportState47 reporting47;MainRole role;Mac host=gunMac(7);uint8_t selfId=7;
GameDescriptor42 descriptor42;uint64_t powerPending410=0;uint32_t powerExpected410=0,powerScopeGeneration411=13;uint8_t powerScopeMain411=7;
uint8_t commandBytes41[57]={};size_t commandSize41=0;bool commandForwarded41=false,commandExecuting41=false,commandIssued41=false;
uint8_t commandRequester41=0;uint32_t resetValue49=0,resetAt49=0,commandStarted41=0,commandDeadline41=0;uint8_t resetCopies49=0;
struct Previous{uint32_t crc;uint16_t status;uint8_t code;uint32_t revision;};struct{const Previous* find(uint8_t,uint32_t,uint32_t){return nullptr;}}commandHistory41;
CommandResult41 result{0,AckOk41,0};int local=0;void finishCommand41(CommandResult41 r,uint32_t){result=r;}
uint32_t issued=100;bool reserve(uint32_t minimum,uint32_t& ticket){ticket=max(issued,minimum)+1;issued=ticket;return true;}bool(*reserveTicket43)(uint32_t,uint32_t&)=reserve;
CommandResult41 handler(const ControlView41&){++local;return {200,AckOk41,0};}CommandResult41(*commandHandler41)(const ControlView41&)=handler;
${block(console,'void syncPowerScope411(')}
void start(const ControlView41& command){const uint32_t now=10000;${block(console,'if(command.operation==LowPower410)')}}
void add(Mac mac,uint32_t status,uint16_t fw){fleet.receive(mac,Packet(Telemetry,status),7000);Packet caps(Capabilities,31);caps.term=13;caps.inSession(7);fleet.receive(mac,caps,10000);fleet.receive(mac,Packet(Firmware,fw),10000);auto* d=fleet.find(mac);d->setPowerTicket411(3);d->setLowPower(true);if(isGun(mac)){d->gun().adminRevision=10;}}
void setup(){fleet=Fleet();role.id=7;role.generation=13;add(host,teamHue48(0),411);add(gunMac(9),teamHue48(0)|256|512,410);
 add(kitControlMac49(2,3),16|256|1024|2048|(9u<<16),410);add(kitControlMac49(2,4),16|256|1024|2048|(9u<<16),409);add(kitControlMac49(2,5),32|256|1024|2048|(8u<<16),411);
 reporting47.kitTargets47[8][0]=3;reporting47.kitTargets47[8][1]=4;powerPending410=0;commandIssued41=false;result={0,AckOk41,0};local=0;}
void command(uint8_t kind,uint8_t id,bool on){uint8_t bytes[]={kind,id,uint8_t(on)};commandSize41=encodeControl48(commandBytes41,sizeof(commandBytes41),1,LowPower410,0,0,bytes,3,7,13);ControlView41 c;assert(commandSize41&&decodeControl48(commandBytes41,commandSize41,c));start(c);}
int main(){
 setup();const auto* main=fleet.find(host);auto* target=fleet.find(kitControlMac49(2,3));command(2,3,false);assert(commandIssued41&&!local&&powerPending410==(uint64_t(1)<<uint8_t(target-fleet.devices))&&main->lowPower());
 assert(!target->lowPowerKnown()&&target->powerTicket411()==issued&&!target->observePower411((issued-1)<<8|1));
 setup();command(1,9,true);const auto* gun=fleet.find(gunMac(9));target=fleet.find(kitControlMac49(2,3));assert(commandIssued41&&!local&&powerPending410==((uint64_t(1)<<uint8_t(gun-fleet.devices))|(uint64_t(1)<<uint8_t(target-fleet.devices))));
 assert(fleet.find(kitControlMac49(2,4))->powerTicket411()==3&&fleet.find(kitControlMac49(2,5))->powerTicket411()==3);
 setup();command(2,4,false);assert(result.code==AckUpgrade41&&!commandIssued41&&!local);
}
`);
});
