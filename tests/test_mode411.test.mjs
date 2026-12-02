import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
function compile(name,input){mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/'+name,'-'],{input});execFileSync('.build/'+name);}
function block(source,marker){const start=source.indexOf(marker);assert(start>=0);let depth=0;for(let end=source.indexOf('{',start);end<source.length;++end){if(source[end]==='{')++depth;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}throw new Error(marker);}

test('test receipts bind authority/flags/tickets, preserve dormant boot intent and reject corrupt or stale writes',()=>{
 compile('test_test_state411',`
#include <cassert>
#include <cstring>
#include <initializer_list>
#include "test_mode411.h"
using namespace lasergame;
int main(){uint8_t bytes[20]={};TestModeState411 s;assert(s.decode20(bytes)&&!s.on());
 memset(bytes,255,sizeof(bytes));assert(s.decode20(bytes)&&!s.on());
 for(uint8_t flags=0;flags<128;++flags){const bool expected=flags==0||((flags&1)&&(!(flags&16)||(flags&32))&&(((flags>>1)&3)!=3||((flags&16)&&(flags&32))));assert(testFlagsValid411(flags)==expected);}
 Packet p(kTestState411,(123u<<8)|1);p.term=13;p.inSession(kTestScope411);bool duplicate=true;assert(s.check(7,p,duplicate)==AckOk41&&!duplicate);
 s.main=7;s.generation=13;s.ticket=123;s.flags=1;s.encode20(bytes);TestModeRuntime411 r;r.load(bytes);assert(r.state.on()&&!r.enabled()&&!r.reportReady());r.apply(s);assert(r.enabled()&&r.reportReady());r.stop();assert(!r.enabled()&&r.state.on());
 assert(s.check(7,p,duplicate)==AckOk41&&duplicate);auto changed=p;changed.value|=8;assert(s.check(7,changed,duplicate)==AckConflict41);
 changed=p;changed.value=(122u<<8)|1;assert(s.check(7,changed,duplicate)==AckConflict41);changed=p;changed.term=12;assert(s.check(7,changed,duplicate)==AckConflict41);
 changed=p;changed.term=14;assert(s.check(1,changed,duplicate)==AckOk41);assert(s.check(0,changed,duplicate)==AckInvalid41);
 const auto original=s;for(int i=0;i<20;i++){s=original;s.encode20(bytes);bytes[i]^=1;TestModeState411 bad;assert(!bad.decode20(bytes)&&bad.check(7,p,duplicate)==AckStorage41);}
 s=original;s.encode20(bytes);assert(stageTestOff411(bytes,7,13,124)==AckOk41);TestModeState411 off;assert(off.decode20(bytes)&&!off.on()&&off.ticket==124);
 assert(stageTestOff411(bytes,7,13,123)==AckConflict41);const uint32_t before=controlCrc41(bytes,20);assert(stageTestOff411(bytes,7,13,124)==AckOk41&&before==controlCrc41(bytes,20));
 bytes[0]=1;assert(stageTestOff411(bytes,7,13,125)==AckStorage41);
}
`);
});

test('test controller ACKs and hit confirmation remain bounded across loss, scope changes, duplicates and timer wrap',()=>{
 compile('test_test_delivery411',`
#include <cassert>
#include "test_mode411.h"
using namespace lasergame;
int main(){TestModeState411 state;state.main=7;state.generation=13;state.ticket=123;state.flags=1;
 const uint32_t start=UINT32_MAX-300;TestModeController411 c;c.begin(state,(uint64_t(1)<<0)|(uint64_t(1)<<47),start);
 uint32_t last[48][2]={};bool seen[48][2]={};int sends[48]={};for(uint32_t age=0;age<6000;++age)c.tick(start+age,[&](uint8_t slot,Packet p){assert(slot==0||slot==47);assert(p.idMessage==MainClaim||testStateShape411(p));const uint8_t kind=p.idMessage==MainClaim?0:1;if(seen[slot][kind])assert(uint32_t(start+age-last[slot][kind])>=250);seen[slot][kind]=true;last[slot][kind]=start+age;++sends[slot];});
 assert(sends[0]<=6&&sends[47]<=6&&c.done(start+6000)&&c.result(start+6000)==AckTimeout41);
 c.begin(state,3,10);Packet ack=testStateAck411(state.packet(),AckOk41);auto wrong=ack;wrong.term=14;assert(!c.acknowledge(0,wrong,11));assert(c.acknowledge(0,ack,11)&&!c.acknowledge(0,ack,12));assert(c.acknowledge(1,ack,12)&&c.done(12)&&c.result(12)==AckOk41);
 TestHitDelivery411 hit;assert(hit.begin(9,state,start));Packet notice;assert(hit.next(start,notice)&&testHitShape411(notice)&&notice.session()==0x79);auto echo=testHitAck411(notice);MainRole role;role.id=7;role.generation=13;
 assert(!hit.acknowledge(gunMac(8),echo,role));assert(hit.acknowledge(gunMac(9),echo,role)&&!hit.pending);
 assert(hit.begin(0,state,start));assert(hit.next(start,notice)&&notice.session()==uint16_t(kTestUnattributed411|0x70));echo=testHitAck411(notice);assert(!hit.acknowledge(gunMac(9),echo,role)&&hit.acknowledge(gunMac(7),echo,role));
 assert(hit.begin(9,state,start));int copies=0;for(uint32_t age=0;age<=700;++age)if(hit.next(start+age,notice))++copies;assert(copies==4&&!hit.pending);
 TestShotConfirmation411 confirm;bool duplicate=false;Mac target=gunMac(3);target.bytes[4]=0x50;notice=Packet(kTestHit411,(123u<<8)|1);notice.term=13;notice.inSession(0x79);
 assert(!confirm.accept(target,notice,9,state,start,duplicate));confirm.shot(start);assert(confirm.accept(target,notice,9,state,start+20,duplicate)&&!duplicate);assert(confirm.accept(target,notice,9,state,start+80,duplicate)&&duplicate);
 assert(!confirm.accept(target,notice,9,state,start+600,duplicate));notice.inSession(kTestUnattributed411|0x70);confirm.shot(start);assert(!confirm.accept(target,notice,9,state,start+20,duplicate));notice.inSession(0x99);assert(!confirm.accept(target,notice,9,state,start+20,duplicate));notice.inSession(0x79);notice.term=12;assert(!confirm.accept(target,notice,9,state,start+20,duplicate));
}
`);
});

test('actual test firing needs neither kit nor ammunition and never enters game score/shot/pairing paths',()=>{
 const gun=readFileSync('gun/gun.ino','utf8');
 const shoot=block(gun,'void shoot()');const boundary=shoot.indexOf('\n  if (uiBlocksActions41()');assert(boundary>0);
 const testing=shoot.slice(0,boundary)+'\n}';
 compile('test_actual_test_shoot411',`
#include <cassert>
#include <cstdint>
#include <algorithm>
#include "test_mode411.h"
#include "ir14.h"
#include "game_profile.h"
uint32_t now=1000;uint32_t millis(){return now;}bool enabled=true,blocked=false;bool testModeEnabled411(){return enabled;}bool uiBlocksActions41(){return blocked;}
using std::max;
uint8_t player=9,teamId=0;uint32_t timeLastShot=0;int irsend=0,sent=0,sounds=0;uint16_t frame=0;
namespace lasergame{enum class SoundEvent41{Shot};void sendIr14(int&,uint16_t value){frame=value;++sent;}}
void queueSound41(lasergame::SoundEvent41){++sounds;}
struct{struct{bool on=false;}power410;struct{lasergame::GameRules r;const lasergame::GameRules& rules()const{return r;}}arena;}fieldConsole;
lasergame::TestShotConfirmation411 testConfirm411;
${testing}
int main(){shoot();assert(sent==1&&sounds==1);lasergame::Shot shot;assert(lasergame::decodeIr14Strict(frame,shot)&&shot.player==9&&shot.weapon==1);
 now=1119;shoot();assert(sent==1);now=1120;shoot();assert(sent==2);fieldConsole.power410.on=true;now=2000;shoot();assert(sent==2);fieldConsole.power410.on=false;player=0;shoot();assert(sent==2);
}
`);
 const code=testing.replace(/\/\/[^\n]*/g,'');
 for(const forbidden of ['requestPairing','shotCompleted','persist','scoreLedger','munitions','clock','game42'])assert(!code.includes(forbidden),forbidden);
 assert.match(gun,/fieldConsole\.test411\.mode\.state\.on\(\) \|\| !match/);
 assert.match(gun,/if\(started\|\|!fieldConsole\.test411\.mode\.state\.on\(\)\)connection\.tick\(now\)/);
 assert.match(gun,/if\(started\|\|!fieldConsole\.test411\.mode\.state\.on\(\)\)connection\.receive/);
});

test('actual target test IR branch accepts strict/repair modes, keeps unsafe unattributed and requires confirmed pairs',()=>{
 const target=readFileSync('plastron/plastron.ino','utf8'),receiver=readFileSync('lib/LaserGame/ir_receiver.h','utf8');
 compile('test_actual_target_ir411',`
#include <cassert>
#include "test_mode411.h"
#include "ir14.h"
using namespace lasergame;
struct Capture{uint16_t word=0;bool shaped=true;}results;int irrecv=0;uint8_t passedMode=255;bool passedRepair=false;
namespace lasergame{
${block(receiver,'class UnsafeIrConfirm49')};
bool unsafeIrShape49(int&,const Capture& capture,uint16_t& value,uint8_t mode){passedMode=mode;value=capture.word;return capture.shaped&&value&&!(value&0x2000);}
bool decodeIrCapture44(int&,const Capture& capture,Shot& shot,uint32_t& value,bool repair,uint8_t mode){passedMode=mode;passedRepair=repair;if(!capture.shaped||!decodeIr14(capture.word,shot,repair))return false;value=encodeShot(shot.player,shot.weapon,shot.role,shot.team,shot.channel,0);return true;}
}
TestModeRuntime411 test411;TestHitDelivery411 testHit411;UnsafeIrConfirm49 unsafeConfirm49;bool testHadHit411=false;
${block(target,'void handleTestIr411(')}
void reset(uint8_t flags){test411=TestModeRuntime411();test411.state.main=7;test411.state.generation=13;test411.state.ticket=123;test411.state.flags=flags;test411.accepted=true;testHit411=TestHitDelivery411();unsafeConfirm49.reset();testHadHit411=false;results.shaped=true;}
int main(){const auto shot=encodeIr14(false,9,0);
 reset(1);results.word=shot;handleTestIr411(1000);assert(testHadHit411&&testHit411.pending&&testHit411.hit.session()==0x79);const auto seq=testHit411.sequence;handleTestIr411(1100);assert(testHit411.sequence==seq);
 testHit411.clear();handleTestIr411(2999);assert(!testHit411.pending);handleTestIr411(3000);assert(testHit411.pending&&testHit411.sequence==uint8_t(seq+1));
 reset(1);results.word=shot^1;handleTestIr411(1000);assert(!testHadHit411);reset(9);handleTestIr411(1000);assert(testHadHit411&&testHit411.hit.session()==0x79&&passedRepair);
 reset(9);results.word=shot^3;handleTestIr411(1000);assert(!testHadHit411);
 reset(5);results.word=shot;handleTestIr411(1000);assert(testHadHit411&&passedMode==2);
 reset(49);results.word=shot^3;handleTestIr411(1000);assert(testHadHit411&&testHit411.hit.session()==uint16_t(kTestUnattributed411|0x70));
 reset(49);results.word=shot;handleTestIr411(1000);assert(testHadHit411&&testHit411.hit.session()==0x79);
 reset(55);results.word=shot;handleTestIr411(1000);assert(!testHadHit411);handleTestIr411(1120);assert(testHadHit411&&testHit411.hit.session()==0x79);
 reset(55);results.word=shot^3;handleTestIr411(1000);assert(!testHadHit411);handleTestIr411(1120);assert(testHadHit411&&testHit411.hit.session()==uint16_t(kTestUnattributed411|0x70));
 reset(55);results.word=shot;handleTestIr411(1000);results.word=encodeIr14(false,5,1);handleTestIr411(1120);assert(!testHadHit411);handleTestIr411(1240);assert(testHadHit411&&testHit411.hit.session()==0x75);
 reset(1);results.word=encodeIr14(true,9,11);handleTestIr411(1000);assert(!testHadHit411);
 reset(49);results.word=shot;results.shaped=false;handleTestIr411(1000);assert(!testHadHit411);
}
`);
});

test('actual target mode checkpoint wakes once, retains pairing and preserves newer individual sleep choices',()=>{
 const target=readFileSync('plastron/plastron.ino','utf8');
 compile('test_actual_target_mode411',`
#include <array>
#include <cassert>
#include "test_mode411.h"
#include "kit_control49.h"
#include "connection.h"
using namespace lasergame;
uint32_t millis(){return 1000;}
struct{std::array<uint8_t,256> data;uint8_t read(size_t i){return data[i];}void write(size_t i,uint8_t v){data[i]=v;}}EEPROM;
struct{void mark(uint8_t,uint32_t){}}reports41;
std::array<uint8_t,256> persisted;bool okay=true;int commits=0,shown=0;
namespace lasergame{bool commitStorage(){++commits;if(!okay)return false;TestModeState411 t;LowPowerState410 p;MainRole m;assert(t.decode20(EEPROM.data.data()+kTargetTestOffset411)&&p.decode(EEPROM.data.data()+kTargetPowerOffset410)&&restoreMain(m,EEPROM.data.data()+232));assert(t.main==m.id&&t.generation==m.generation);persisted=EEPROM.data;return true;}}
MainRole mainRole;TargetConnection connection;LowPowerState410 power410;TestModeRuntime411 test411;TestHitDelivery411 testHit411;bool testHadHit411=false,deathAnimation=true,wasAlive=false;
struct{bool pending=false;}hitDelivery;struct{void reset(){}}unsafeConfirm49;struct{int enabled=0,resumes=0;void enableIRIn(){++enabled;}void resume(){++resumes;}}irrecv;
void showLeds(uint32_t){++shown;}bool targetTestMode411(){return test411.enabled()&&test411.state.main==mainRole.id&&test411.state.generation==mainRole.generation;}
${block(target,'lasergame::AckCode41 applyTargetTest411(')}
void reset(){EEPROM.data.fill(0);const Mac self=kitControlMac49(2,3),sibling=kitControlMac49(2,4),gun=gunMac(9);memcpy(EEPROM.data.data(),self.bytes,6);memcpy(EEPROM.data.data()+6,sibling.bytes,6);memcpy(EEPROM.data.data()+12,gun.bytes,6);EEPROM.data[24]=1;EEPROM.data[25]=32;EEPROM.data[26]=1;
 mainRole.id=7;mainRole.generation=13;mainRole.dirty=true;power410=LowPowerState410();power410.main=7;power410.generation=13;power410.ticket=50;power410.on=true;power410.encode(EEPROM.data.data()+kTargetPowerOffset410);encodeMain(mainRole,EEPROM.data.data()+232);persisted=EEPROM.data;
 connection=TargetConnection();connection.gun=gun;connection.sibling=sibling;connection.position=1;connection.paired=connection.accepted=connection.online=true;connection.transactionPhase=3;connection.preparedToken=99;connection.state|=1<<10;connection.match=1234;connection.lowPower=true;
 test411=TestModeRuntime411();testHit411=TestHitDelivery411();testHadHit411=false;hitDelivery.pending=false;okay=true;commits=shown=0;irrecv.enabled=irrecv.resumes=0;
}
int main(){reset();const auto original=persisted;Packet on(kTestState411,(123u<<8)|1);on.term=13;on.inSession(kTestScope411);
 assert(applyTargetTest411(on)==AckOk41&&commits==1&&test411.enabled()&&!power410.on&&!connection.lowPower&&!connection.online&&connection.paired&&connection.preparedToken==99);
 assert(!memcmp(persisted.data(),original.data(),18)&&persisted[24]==original[24]&&persisted[25]==original[25]&&persisted[26]==0);
 const auto stable=persisted;assert(applyTargetTest411(on)==AckOk41&&commits==1&&persisted==stable);
 power410.ticket=124;power410.on=true;power410.encode(EEPROM.data.data()+kTargetPowerOffset410);persisted=EEPROM.data;test411.load(EEPROM.data.data()+kTargetTestOffset411);connection.online=true;
 assert(applyTargetTest411(on)==AckOk41&&commits==1&&test411.enabled()&&power410.on&&!connection.online&&persisted==EEPROM.data);
 Packet update(kTestState411,(125u<<8)|9);update.term=13;update.inSession(kTestScope411);assert(applyTargetTest411(update)==AckOk41&&commits==2&&power410.on);
 reset();const auto before=persisted;okay=false;assert(applyTargetTest411(on)==AckStorage41&&commits==1&&!test411.enabled()&&power410.on&&connection.online&&persisted==before);
 reset();EEPROM.data[kTargetTestOffset411]=1;assert(applyTargetTest411(on)==AckStorage41&&!commits);
 reset();connection.pending=true;assert(applyTargetTest411(on)==AckBusy41&&!commits);
 reset();Packet off(kTestState411,123u<<8);off.term=13;off.inSession(kTestScope411);assert(applyTargetTest411(off)==AckOk41&&connection.online&&connection.paired&&!test411.enabled());
}
`);
});

test('actual Main mode coordinator reserves before local apply, keeps every selected peer and skips legacy peers only for Off',()=>{
 const source=readFileSync('lib/LaserGame/console.h','utf8');
 compile('test_actual_main_mode411',`
#include <cassert>
#include "test_mode411.h"
#include "fleet.h"
#include "start_job.h"
#include "kit_control49.h"
using namespace lasergame;
struct CommandResult41{uint16_t status;AckCode41 code;uint32_t revision;};
uint32_t minimumSeen=0;int reservations=0,applied=0;bool reserveOkay=true;
bool reserve(uint32_t minimum,uint32_t& ticket){++reservations;minimumSeen=minimum;ticket=minimum+1;return reserveOkay;}
AckCode41 apply(const Packet& p){++applied;assert(testStateShape411(p));return AckOk41;}
struct Context{Fleet fleet;ReportState47 reporting47;MainRole role;uint8_t selfId=7;Mac host=gunMac(7);TestModeController411 test411;
 uint8_t testScopeMain411=0;uint32_t testScopeGeneration411=0,testBroadcastAt411=0;bool mainOwnershipReady410=true,playing=false;
 GameDescriptor42 descriptor42;StartJob44 startJob44;bool(*mainChangeBlocked410)()=nullptr;AckCode41(*testApply411)(const Packet&)=apply;bool(*reserveTicket43)(uint32_t,uint32_t&)=reserve;
 bool setupBusy43()const{return false;}
 ${block(source,'void syncTestScope411(')}
 ${block(source,'bool testExitNeeded411(')}
 ${block(source,'CommandResult41 beginTestTransition411(')}
};
void populate(Context& c){c.role.id=7;c.role.generation=13;const Mac ids[3]={gunMac(7),gunMac(9),kitControlMac49(2,3)};
 for(uint8_t i=0;i<3;i++){c.fleet.receive(ids[i],Packet(Telemetry,0),1000);auto* d=c.fleet.find(ids[i]);assert(d);d->firmware=411;d->capabilities=31;d->capabilitiesAt=1000;if(isGun(ids[i]))d->gun().adminRevision=50;d->observePower411(60u<<8);}}
int main(){Context c;populate(c);auto result=c.beginTestTransition411(65,1000);assert(result.status==200&&applied==1&&reservations==1&&minimumSeen==60&&result.revision==61);
 const auto* self=c.fleet.find(c.host);const uint8_t own=uint8_t(self-c.fleet.devices);assert(!(c.test411.pending&(uint64_t(1)<<own))&&c.fleet.testKnownMask411==(uint64_t(1)<<own));assert(c.test411.mode.state.on()&&c.testExitNeeded411(1000));
 c.fleet.find(gunMac(9))->firmware=410;const int before=applied;result=c.beginTestTransition411(65,1000);assert(result.code==AckUpgrade41&&applied==before);
 result=c.beginTestTransition411(0,1000);assert(result.status==200&&!c.test411.mode.state.on());const auto* old=c.fleet.find(gunMac(9));assert(!(c.test411.pending&(uint64_t(1)<<uint8_t(old-c.fleet.devices))));
 c.test411.mode.state.valid=false;const int saved=reservations;result=c.beginTestTransition411(0,1000);assert(result.code==AckStorage41&&reservations==saved);
}
`);
});

test('actual Start testing barrier requires known Off on gun and both targets, including dormant cached On',()=>{
 const source=readFileSync('lib/LaserGame/console.h','utf8');
 compile('test_actual_mode_start_barrier411',`
#include <cassert>
#include "test_mode411.h"
#include "kit_control49.h"
#include "fleet.h"
using namespace lasergame;
struct Context{Fleet fleet;ReportState47 reporting47;TestModeController411 test411;
 ${block(source,'bool testStartReady411(')}
};
int main(){Context c;const Mac ids[3]={gunMac(9),kitControlMac49(2,3),kitControlMac49(2,4)};
 for(uint8_t i=0;i<3;i++){c.fleet.receive(ids[i],Packet(Telemetry,0),1000);auto* d=c.fleet.find(ids[i]);d->firmware=411;d->setTestMode(false);c.fleet.testKnownMask411|=uint64_t(1)<<uint8_t(d-c.fleet.devices);}
 c.reporting47.kitTargets47[8][0]=3;c.reporting47.kitTargets47[8][1]=4;assert(c.testStartReady411(9,1000));
 for(const auto& mac:ids){auto* d=c.fleet.find(mac);const auto bit=uint64_t(1)<<uint8_t(d-c.fleet.devices);d->setTestMode(true);assert(!c.testStartReady411(9,1000));d->setTestMode(false);c.fleet.testKnownMask411&=~bit;assert(!c.testStartReady411(9,1000));c.fleet.testKnownMask411|=bit;assert(c.testStartReady411(9,1000));}
 c.test411.mode.state.flags=1;c.test411.mode.accepted=false;assert(!c.testStartReady411(9,1000));c.test411.mode.state.flags=0;c.test411.mode.state.valid=false;assert(!c.testStartReady411(9,1000));
 assert(!c.testStartReady411(0,1000)&&!c.testStartReady411(16,1000));
}
`);
});

test('dormant valid cached testing cannot initiate ordinary pairing or process ordinary target IR before fresh mode state',()=>{
 const gun=readFileSync('gun/gun.ino','utf8'),target=readFileSync('plastron/plastron.ino','utf8');
 const body=block(gun,'void shoot()'),pairingPrefix=body.slice(0,body.indexOf('\n  game42.ammo'))+'\n}';
 compile('test_cached_test_gun_pair411',`
#include <cassert>
#include <algorithm>
#include "test_mode411.h"
#include "ir14.h"
#include "game_profile.h"
using std::max;uint32_t millis(){return 1000;}bool started=false,vivant=true;uint8_t player=9,teamId=0;uint32_t timeLastShot=0;int irsend=0,sent=0,pairs=0;
namespace lasergame{enum class SoundEvent41{Shot};void sendIr14(int&,uint16_t){++sent;}}
void queueSound41(lasergame::SoundEvent41){}bool uiBlocksActions41(){return false;}
struct{lasergame::MainRole role;lasergame::TestModeController411 test411;struct{bool on=false;}power410;struct{lasergame::GameRules r;const lasergame::GameRules& rules()const{return r;}}arena;}fieldConsole;
struct{bool ready()const{return true;}void requestPairing(uint32_t){++pairs;}}connection;struct{bool blocked()const{return false;}}game42;struct{uint8_t channel=11;}radio;lasergame::TestShotConfirmation411 testConfirm411;
${block(gun,'bool testModeEnabled411(){')}
${pairingPrefix}
int main(){fieldConsole.role.id=7;fieldConsole.role.generation=13;auto& mode=fieldConsole.test411.mode;mode.state.main=7;mode.state.generation=13;mode.state.ticket=123;mode.state.flags=1;mode.accepted=false;
 shoot();assert(!pairs&&!sent);mode.accepted=true;mode.state.main=9;shoot();assert(!pairs&&!sent);mode.state.flags=0;mode.accepted=false;shoot();assert(pairs==1&&sent==1);
}
`);
 const handler=block(target,'void handleIr('),prefix=handler.slice(0,handler.indexOf('\n  // save_buffer'));
 compile('test_cached_test_target_ir411',`
#include <cassert>
#include "test_mode411.h"
struct decode_results{void* rawbuf=nullptr;};decode_results results;int normal=0,test=0;
struct{bool decode(decode_results* capture){capture->rawbuf=&normal;return true;}}irrecv;
lasergame::TestModeRuntime411 test411;lasergame::MainRole mainRole;
${block(target,'bool targetTestMode411()')}
void handleTestIr411(uint32_t){++test;}
${prefix}
 (void)decoded;++normal;
}
int main(){mainRole.id=7;mainRole.generation=13;test411.state.main=7;test411.state.generation=13;test411.state.ticket=123;test411.state.flags=1;test411.accepted=false;
 handleIr(1000);assert(!normal&&!test);test411.accepted=true;handleIr(1001);assert(!normal&&test==1);mainRole.generation=14;handleIr(1002);assert(!normal&&test==1);test411.state.flags=0;handleIr(1003);assert(normal==1&&test==1);
}
`);
 assert.match(target,/if\(test411\.state\.on\(\)\)continue/);
 assert.match(target,/if\(!test411\.state\.on\(\)\)connection\.tick/);
});
