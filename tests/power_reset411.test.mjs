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
#include "kit_control.h"
using namespace lasergame;
int main(){
 uint8_t power[20]={};assert(stagePowerOff(power,7,13,55)==AckOk);LowPowerState p;assert(p.decode(power)&&!p.on&&p.ticket==55&&p.main==7&&p.generation==13);
 p.on=true;p.ticket=56;p.encode(power);uint8_t old[20];memcpy(old,power,20);assert(stagePowerOff(power,7,13,55)==AckConflict&&!memcmp(old,power,20));
 power[0]^=1;assert(stagePowerOff(power,7,13,57)==AckStorage);memset(power,0,20);assert(stagePowerOff(power,7,13,0)==AckInvalid&&stagePowerOff(power,7,13,0x1000000)==AckInvalid);
 Packet report(kLowPowerReport,55u<<8);report.term=13;report.inSession(kLowPowerScope|7);assert(lowPowerShape(report,false));assert((report.session()&15)==7);
 Packet command(kLowPowerCommand,55u<<8);command.term=13;command.inSession(kLowPowerScope|7);assert(!lowPowerShape(command));
 uint8_t colour[20]={};TargetColourState c;assert(c.decode(colour));Packet colourCommand(kTargetColourCommand,(77u<<8)|64);colourCommand.term=13;colourCommand.inSession(kTargetColourScope);bool duplicate=false;
 assert(c.check(7,colourCommand,duplicate)==AckOk&&!duplicate);c.main=7;c.generation=13;c.ticket=77;c.hue=64;c.encode(colour);
 TargetColourState loaded;assert(loaded.decode(colour)&&loaded.check(7,colourCommand,duplicate)==AckOk&&duplicate);colourCommand.value=(76u<<8)|80;assert(loaded.check(7,colourCommand,duplicate)==AckConflict);
 for(size_t i=0;i<20;i++){uint8_t bad[20];memcpy(bad,colour,20);bad[i]^=1;TargetColourState invalid;assert(!invalid.decode(bad));}
}
`);
});
test('actual target reset is one atomic wake/unpair checkpoint; old retries cannot undo newer power or colour',()=>{
 const target=readFileSync('plastron/plastron.ino','utf8');
 compile('test_target_reset_wake411',`
#include <cassert>
#include <cstring>
#include <array>
#include "kit_control.h"
#include "test_mode.h"
#include "connection.h"
#include "hits.h"
#include "report_delivery.h"
#include "target_color_preview.h"
using namespace lasergame;
uint32_t millis(){return 10000;}
struct Received{Mac from;Packet packet;Received(Mac sender,Packet p):from(sender),packet(p){}};
struct{std::array<uint8_t,256> data;uint8_t read(size_t i){return data[i];}void write(size_t i,uint8_t v){data[i]=v;}}EEPROM;
std::array<uint8_t,256> persisted;bool okay=true;int commits=0,enabled=0,shown=0;
namespace lasergame{struct Guard{bool failed=false;};Guard& storageGuard(){static Guard g;return g;}bool commitStorage(){++commits;if(!okay)return false;persisted=EEPROM.data;return true;}}
MainRole mainRole;TargetConnection connection;LowPowerState lowPowerState;TestModeRuntime testController;TestHitDelivery testHit;bool testHadHit=true;
TargetColourState idleColour;uint8_t resetIdleHue=16;HitDelivery hitDelivery;struct{void reset(){}}unsafeConfirm;bool deathAnimation=true,wasAlive=false,hasAppliedColor=false;
uint32_t colorToken=42,teamColor=123;Mac colorOwner;ColorReceipt colorReceipt;TargetColorPreview targetPreview;uint8_t savedPairRecord[24];Mac savedGun;
struct{void enableIRIn(){++enabled;}}irrecv;void showLeds(uint32_t){++shown;}
Packet ack;struct{void send(const Mac&,const Packet& p){ack=p;}}radio;
void receive(const Packet& packet){const Received event(gunMac(7),packet);const uint32_t now=10000;for(int once=0;once<1;++once){
 ${block(target,'if(event.packet.idMessage==lasergame::kKitReset)')}
 ${block(target,'if(event.packet.idMessage==lasergame::kTargetColourCommand)')}
}}
void setup(){
 EEPROM.data.fill(0);const auto self=kitControlMac(2,3),sibling=kitControlMac(2,4);memcpy(EEPROM.data.data(),self.bytes,6);memcpy(EEPROM.data.data()+6,sibling.bytes,6);EEPROM.data[24]=1;EEPROM.data[25]=16;
 mainRole.id=7;mainRole.generation=13;mainRole.dirty=true;MainRole old=mainRole;old.generation=12;encodeMain(old,EEPROM.data.data()+232);
 connection=TargetConnection();connection.sibling=sibling;connection.position=1;connection.baseHue=16;connection.gun=gunMac(8);connection.paired=true;connection.transactionPhase=3;connection.preparedToken=123;connection.lowPower=true;connection.encodePairRecord(savedPairRecord);
 savedGun=connection.gun;memcpy(EEPROM.data.data()+12,savedGun.bytes,6);memcpy(EEPROM.data.data()+32,savedPairRecord,24);
 lowPowerState=LowPowerState();lowPowerState.main=7;lowPowerState.generation=13;lowPowerState.ticket=50;lowPowerState.on=true;lowPowerState.encode(EEPROM.data.data()+kTargetPowerOffset);
 TestModeState test;test.main=7;test.generation=13;test.ticket=51;test.flags=1;test.encode20(EEPROM.data.data()+kTargetTestOffset);testController.apply(test);
 idleColour=TargetColourState();idleColour.main=7;idleColour.generation=13;idleColour.ticket=52;idleColour.hue=16;idleColour.encode(EEPROM.data.data()+kTargetColourOffset);
 persisted=EEPROM.data;commits=enabled=shown=0;okay=true;storageGuard().failed=false;
}
int main(){
 Packet reset(kKitReset,(100u<<8)|64);reset.term=13;reset.inSession(kKitResetScope);
 setup();const auto before=persisted;receive(reset);assert(ack.idMessage==kKitResetAck&&ack.session()==AckOk&&commits==1&&enabled==1&&shown==1);
 assert(!lowPowerState.on&&!testController.enabled()&&!testController.state.on()&&!connection.paired&&!connection.gun.valid()&&idleColour.hue==64&&resetIdleHue==64&&!mainRole.dirty);
 assert(!memcmp(before.data(),persisted.data(),12)&&persisted[24]==1&&persisted[25]==16);for(size_t i=12;i<18;i++)assert(!persisted[i]);
 LowPowerState lp;TestModeState tm;TargetResetFence kr;assert(lp.decode(persisted.data()+76)&&!lp.on&&lp.ticket==100&&tm.decode20(persisted.data()+96)&&!tm.on()&&tm.ticket==100&&kr.decode(persisted.data()+56)&&kr.ticket==100);
 // A late original reset may acknowledge its old receipt, but cannot erase a later power choice.
 lowPowerState.on=true;lowPowerState.ticket=101;lowPowerState.encode(EEPROM.data.data()+76);persisted=EEPROM.data;const auto newer=persisted;receive(reset);assert(ack.session()==AckOk&&commits==1&&enabled==1&&persisted==newer&&lowPowerState.on);
 // Colour setup is independent of owner/sibling/power: it never disconnects or wakes.
 Packet colour(kTargetColourCommand,(102u<<8)|80);colour.term=13;colour.inSession(kTargetColourScope);receive(colour);assert(ack.idMessage==kTargetColourAck&&ack.session()==AckOk&&commits==2&&idleColour.hue==80&&lowPowerState.on&&enabled==1);
 assert(!memcmp(persisted.data(),before.data(),12)&&persisted[25]==16);const auto stable=persisted;receive(colour);assert(commits==2&&persisted==stable);
 setup();const auto original=persisted;okay=false;receive(reset);assert(ack.session()==AckStorage&&commits==1&&enabled==0&&shown==0&&persisted==original&&lowPowerState.on&&mainRole.dirty);
 setup();EEPROM.data[76]^=1;const auto corrupt=EEPROM.data;receive(reset);assert(ack.session()==AckStorage&&!commits&&!enabled&&!shown&&EEPROM.data==corrupt);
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
#include "kit_control.h"
using namespace lasergame;using std::max;
${block(console,'struct CommandResult')};
struct{bool active()const{return false;}}startJob;bool setupBusy(){return false;}
Fleet fleet;ReportState reporting;MainRole role;Mac host=gunMac(7);uint8_t selfId=7;
GameDescriptor gameDescriptor;uint64_t powerPending=0;uint32_t powerExpected=0,powerScopeGeneration=13;uint8_t powerScopeMain=7;
uint8_t commandBytes[57]={};size_t commandSize=0;bool commandForwarded=false,commandExecuting=false,commandIssued=false;
uint8_t commandRequester=0;uint32_t resetValue=0,resetAt=0,commandStarted=0,commandDeadline=0;uint8_t resetCopies=0;
struct Previous{uint32_t crc;uint16_t status;uint8_t code;uint32_t revision;};struct{const Previous* find(uint8_t,uint32_t,uint32_t){return nullptr;}}commandHistory;
CommandResult result{0,AckOk,0};int local=0;void finishCommand(CommandResult r,uint32_t){result=r;}
uint32_t issued=100;bool reserve(uint32_t minimum,uint32_t& ticket){ticket=max(issued,minimum)+1;issued=ticket;return true;}bool(*reserveTicket)(uint32_t,uint32_t&)=reserve;
CommandResult handler(const ControlView&){++local;return {200,AckOk,0};}CommandResult(*commandHandler)(const ControlView&)=handler;
${block(console,'void syncPowerScope(')}
void start(const ControlView& command){const uint32_t now=10000;${block(console,'if(command.operation==LowPower)')}}
void add(Mac mac,uint32_t status,uint16_t fw){fleet.receive(mac,Packet(Telemetry,status),7000);Packet caps(Capabilities,31);caps.term=13;caps.inSession(7);fleet.receive(mac,caps,10000);fleet.receive(mac,Packet(Firmware,fw),10000);auto* d=fleet.find(mac);d->setPowerTicket(3);d->setLowPower(true);if(isGun(mac)){d->gun().adminRevision=10;}}
void setup(){fleet=Fleet();role.id=7;role.generation=13;add(host,teamHue(0),411);add(gunMac(9),teamHue(0)|256|512,410);
 add(kitControlMac(2,3),16|256|1024|2048|(9u<<16),410);add(kitControlMac(2,4),16|256|1024|2048|(9u<<16),409);add(kitControlMac(2,5),32|256|1024|2048|(8u<<16),411);
 reporting.kitTargets[8][0]=3;reporting.kitTargets[8][1]=4;powerPending=0;commandIssued=false;result={0,AckOk,0};local=0;}
void command(uint8_t kind,uint8_t id,bool on){uint8_t bytes[]={kind,id,uint8_t(on)};commandSize=encodeControl48(commandBytes,sizeof(commandBytes),1,LowPower,0,0,bytes,3,7,13);ControlView c;assert(commandSize&&decodeControl48(commandBytes,commandSize,c));start(c);}
int main(){
 setup();const auto* main=fleet.find(host);auto* target=fleet.find(kitControlMac(2,3));command(2,3,false);assert(commandIssued&&!local&&powerPending==(uint64_t(1)<<uint8_t(target-fleet.devices))&&main->lowPower());
 assert(!target->lowPowerKnown()&&target->powerTicket()==issued&&!target->observePower((issued-1)<<8|1));
 setup();command(1,9,true);const auto* gun=fleet.find(gunMac(9));target=fleet.find(kitControlMac(2,3));assert(commandIssued&&!local&&powerPending==((uint64_t(1)<<uint8_t(gun-fleet.devices))|(uint64_t(1)<<uint8_t(target-fleet.devices))));
 assert(fleet.find(kitControlMac(2,4))->powerTicket()==3&&fleet.find(kitControlMac(2,5))->powerTicket()==3);
 setup();command(2,4,false);assert(result.code==AckUpgrade&&!commandIssued&&!local);
}
`);
});
