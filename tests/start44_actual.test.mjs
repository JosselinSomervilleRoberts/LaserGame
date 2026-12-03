import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {namedCommand,decodeCommand} from '../web/control-wire.mjs';
function block(source,marker){const at=source.indexOf(marker);assert.ok(at>=0,marker);let depth=0;for(let end=source.indexOf('{',at);end<source.length;end++){if(source[end]==='{')depth++;if(source[end]==='}'&&!--depth)return source.slice(at,end+1);}assert.fail(marker);}
function compile(name,source){mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/'+name,'-'],{input:source});execFileSync('.build/'+name);}
test('explicit selected-start frame carries the exact mask and cannot encode invalid masks or other actions',()=>{
  const bytes=namedCommand('match',{version:4,mainPlayer:15,mainTerm:8,action:'start',participants:0x4012,requestId:42});
  const command=decodeCommand(bytes);assert.equal(bytes.length,30);assert.deepEqual([...command.payload],[1,0,0,18,64]);
  for(const participants of [0,0x8000,-1,1.5])assert.throws(()=>namedCommand('match',{version:4,mainPlayer:15,mainTerm:8,action:'start',participants}));
  assert.throws(()=>namedCommand('match',{version:4,mainPlayer:15,mainTerm:8,action:'stop',participants:18}));
  assert.throws(()=>namedCommand('match',{version:2,action:'start',participants:18}));
});
test('actual Main preflight refuses a missing selected kit before writes; Start waits for persisted descriptor ACKs and Stop reaches idle prepared guns',()=>{
  const source=readFileSync('lib/LaserGame/console.h','utf8');
  compile('test_start_actual',`
#include <cassert>
#include <string>
#include <type_traits>
#include "fleet.h"
#include "main_role.h"
#include "start_job.h"
#include "commands.h"
#include "game_validation.h"
#include "settings_wire.h"
#include "kit_control49.h"
using namespace lasergame;
#define F(value) value
struct String:std::string{using std::string::string;String(const std::string& value):std::string(value){}template<class T,typename std::enable_if<std::is_integral<T>::value,int>::type=0>String(T value):std::string(std::to_string(value)){}bool startsWith(const char* prefix)const{return find(prefix)==0;} };
struct ApiResult{uint16_t status;String body;};uint32_t clockNow=10000;uint32_t millis(){return clockNow;}
struct Context;Context* current;int writes=0,captures=0;
bool saveDescriptor(bool,uint16_t,uint16_t);bool ticket(uint32_t minimum,uint32_t& value){++writes;clockNow+=20;value=minimum+1;return true;}
struct Context{Fleet fleet;ReportState47 reporting47;MainRole role;ArenaSettings arena;GameDescriptor42 descriptor42;StartJob44 startJob44;
 CommandQueue commands;LowPowerState410 power410;uint64_t powerPending410=0;uint8_t selfId=9;bool profileReady41=true,resultPending42=false,networkBusy=false,mainReady=true;
 uint16_t startRejected44=0,currentMatch=0;uint32_t globalRevision42=1;bool globalKnown42=false,globalPaused42=false;
 bool(*descriptorAction42)(bool,uint16_t,uint16_t)=saveDescriptor;bool(*reserveTicket43)(uint32_t,uint32_t&)=ticket;
 struct{bool busy()const{return false;}}cache;
 bool updateBusy()const{return false;}bool updateTransition()const{return false;}bool setupBusy43()const{return false;}
 bool testStartReady411(uint8_t,uint32_t)const{return true;}bool testExitNeeded411(uint32_t)const{return false;}
 struct TestResult{uint16_t status;AckCode41 code;uint32_t revision;};TestResult beginTestTransition411(uint8_t,uint32_t){assert(false);return {409,AckBusy41,0};}
 uint16_t matchForStart(uint32_t){return 42;}void captureResult42(uint32_t){++captures;}
 ApiResult apiError(uint16_t code,const char* text){return {code,text};}
 ${block(source,'bool powerStartReady410(')}
 ${block(source,'bool readyToStart41(')}
 ${block(source,'bool queueCommand(')}
 ${block(source,'bool next(')}
 ${block(source,'ApiResult matchAction(')}
 ${block(source,'ApiResult controlAction(')}
};
bool saveDescriptor(bool start,uint16_t match,uint16_t mask){++writes;clockNow+=50;auto& d=current->descriptor42;if(start){d.id=(uint64_t(current->role.id)<<56)|(8ull<<24)|1;d.match=match;d.participants=mask;d.allTeams=true;d.ended=false;}else d.ended=true;return true;}
Mac target(uint8_t id){Mac result=gunMac(1);result.bytes[4]=0x50;result.bytes[5]=id;return result;}
void addGun(Context& c,uint8_t id){c.fleet.receive(gunMac(id),Packet(Telemetry,0x300),clockNow);auto* d=c.fleet.find(gunMac(id));d->firmware=kFirmwareCode;d->setLowPower(false);d->gun().hasRules=d->gun().hasRuleMode=true;d->gun().livesMode=c.arena.rules().livesMode();d->gun().hasAction=true;d->gun().actionAt=clockNow;d->gun().actionFlags=ActionTeamConfirmed41;d->gun().adminRevision=d->gun().globalRevision=1;d->gun().namesRevision=c.arena.namesRevision();d->gun().teamsRevision=c.arena.teamsRevision();d->gun().rulesRevision=c.arena.rulesRevision();d->gun().defaultsRevision=c.arena.defaultsRevision();d->mainPlayer=c.role.id;d->mainGeneration=c.role.generation;d->onlineSince=clockNow-2000;d->capabilitiesAt=clockNow;}
void kit(Context& c,uint8_t gun,uint8_t front){for(uint8_t i=0;i<2;i++){c.fleet.receive(target(front+i),Packet(Telemetry,(uint32_t(gun)<<16)|(1u<<8)|(1u<<11)|(uint32_t(i)<<9)),clockNow);auto* d=c.fleet.find(target(front+i));d->firmware=kFirmwareCode;d->setLowPower(false);c.reporting47.kitTargets47[gun-1][i]=front+i;}}
int main(){Context c;current=&c;c.role.id=9;c.role.generation=8;addGun(c,9);addGun(c,2);addGun(c,5);kit(c,2,1);kit(c,5,3);
 assert(c.matchAction("start",6).status==409&&c.startRejected44==4&&writes==0&&!c.descriptor42.valid());
 assert(c.matchAction("start",0x4000).status==409&&c.startRejected44==0x4000&&writes==0&&!c.descriptor42.valid());
 assert(c.matchAction("start").status==409&&c.startRejected44==256&&writes==0&&!c.descriptor42.valid()); // Unpaired online Main cannot be silently skipped.
 c.fleet.find(target(4))->firmware=403;assert(c.matchAction("start",18).status==409&&c.startRejected44==16&&writes==0);c.fleet.find(target(4))->firmware=kFirmwareCode;
 const uint32_t oldLoopTime=clockNow;
 assert(c.matchAction("start",18).status==202&&writes==2&&c.startJob44.participants==18&&c.descriptor42.participants==18);
 for(const auto& entry:c.commands.items)assert(!entry.remaining);
 Outgoing outgoing;assert(c.next(oldLoopTime,outgoing)&&outgoing.packet.idMessage==DescriptorBegin42&&c.startJob44.active());
 assert(c.matchAction("start",18).status==409&&writes==2);
 Packet reply(DescriptorAck42,uint32_t(c.descriptor42.id));reply.term=8;reply.inSession(42);
 assert(c.startJob44.acknowledge(gunMac(2),reply,clockNow));assert(c.startJob44.acknowledge(gunMac(5),reply,clockNow));
 c.fleet.find(target(4))->firmware=403;clockNow+=60;assert(!c.next(clockNow,outgoing)&&!c.startJob44.dispatched);c.fleet.find(target(4))->firmware=kFirmwareCode;
 assert(c.next(clockNow,outgoing)&&outgoing.packet.idMessage==Game&&outgoing.to==gunMac(2));
 auto* started=c.fleet.find(gunMac(2));started->match=42;started->status|=1u<<10;started->gun().globalRevision=c.startJob44.ticket;started->statusAt=clockNow;
 assert(c.matchAction("stop").status==202&&!c.startJob44.active()&&c.descriptor42.ended);
 for(uint8_t id:{2,5}){const auto& queued=c.commands.items[id-1];assert(queued.remaining==3&&queued.packet.session()==42&&(queued.packet.value&255)==0x82);}
 Context high;current=&high;high.selfId=high.role.id=15;high.role.generation=8;addGun(high,15);addGun(high,10);kit(high,15,7);kit(high,10,9);
 const int before=writes;high.fleet.find(target(10))->firmware=407;
 assert(high.matchAction("start",0x4200).status==409&&high.startRejected44==0x200&&writes==before);
 assert(high.matchAction("start",0x4000).status==202&&high.startJob44.participants==0x4000&&high.descriptor42.participants==0x4000);
 assert(high.next(clockNow,outgoing)&&outgoing.to==gunMac(15)&&outgoing.packet.idMessage==Game);
 Context controls;current=&controls;controls.selfId=controls.role.id=9;controls.role.generation=8;addGun(controls,9);addGun(controls,2);kit(controls,2,21);
 assert(controls.controlAction("2","lights-off").status==202);
 assert(controls.commands.items[1].packet.idMessage==LightsRule&&(controls.commands.items[1].packet.value&255)==128);
 controls.commands.items[1].remaining=0;assert(controls.controlAction("2","lights-on").status==202);
 assert((controls.commands.items[1].packet.value&255)==129);controls.commands.items[1].remaining=0;
 auto* playing=controls.fleet.find(gunMac(2));playing->match=42;playing->status|=1u<<10;
 assert(controls.controlAction("2","stop").status==202);
 assert(controls.commands.items[1].packet.idMessage==Game&&(controls.commands.items[1].packet.value&255)==0x82&&controls.commands.items[1].packet.session()==42);
 controls.commands.items[1].remaining=0;playing->status&=~(1u<<10);
 assert(controls.controlAction("2","start").status==202&&controls.startJob44.participants==2);
}`);
});
test('actual idle cancellation persists a terminal descriptor without changing scores/identity; Start commit failure cannot report playing',()=>{
  const gun=readFileSync('gun/gun.ino','utf8');const body=block(gun,'if(idlePreparation&&(myData.value&255)==0x82');
  compile('test_idle_stop',`
#include <cassert>
#include <cstring>
#include "game_descriptor42.h"
#include "runtime_state42.h"
#define F(value) value
using namespace lasergame;
bool idlePreparation=true,commitOkay=true,fault=false;Packet myData(Game,0x282);struct{GameDescriptor42 descriptor42;}fieldConsole;RuntimeState42 game42;uint32_t millis(){return 1000;}
struct{uint8_t bytes[768];uint8_t* getDataPtr(){return bytes;}size_t length(){return 768;}}EEPROM;
namespace lasergame{bool commitStorage(){return commitOkay;}}
void error41(const char*,const char*,bool unsafe){fault=unsafe;}
void mainDescriptorSeen410(uint64_t id,uint16_t match,bool ended){assert(id==fieldConsole.descriptor42.id&&match==fieldConsole.descriptor42.match&&ended);}
void stop(){${body}}
int main(){memset(EEPROM.bytes,0xa9,768);game42.match=7;game42.localRevision=1;auto& d=fieldConsole.descriptor42;d.id=(9ull<<56)|(8ull<<24)|1;d.match=42;d.participants=18;stop();assert(d.ended&&game42.localRevision==2&&game42.match==7);
 for(size_t i=0;i<768;i++)if(i<640||i>=704)assert(EEPROM.bytes[i]==0xa9);
 d.ended=false;stop();assert(!d.ended); // An old cancellation cannot close a new preparation.
 myData.value=0x382;commitOkay=false;stop();assert(!d.ended&&fault&&game42.localRevision==2);
}`);
  assert.match(gun,/error41\(F\("Storage error"\), F\("Start blocked"\), true\);\s*started=game42.started=false/);
});
test('Main repairs equal-revision mode conflicts once in the lobby, and mismatched mode cannot acknowledge preparation',()=>{
  const runtime=readFileSync('gun/runtime41.h','utf8'),observer=readFileSync('gun/runtime42.h','utf8');
  assert.match(observer,/if\(!candidate\.ended&&!candidate\.preparedFor\(fieldConsole\.arena\.rules\(\)\)\)return/);
  compile('test_mode_reconcile49',`
#include <cassert>
#include "fleet.h"
#include "start_job.h"
using namespace lasergame;
bool admin=true,started=false;uint8_t player=1;unsigned writes=0;
struct{Fleet fleet;ArenaSettings arena;GameDescriptor42 descriptor42;StartJob44 startJob44;}fieldConsole;
bool saveArena41(const ArenaSettings& value){fieldConsole.arena=value;++writes;return true;}
${block(runtime,'bool reconcileRuleMode49(')}
int main(){
 fieldConsole.fleet.receive(gunMac(2),Packet(Telemetry,0),1000);
 auto* peer=fieldConsole.fleet.find(gunMac(2));peer->firmware=409;
 peer->gun().hasRules=peer->gun().hasRuleMode=peer->gun().livesMode=true;
 peer->gun().rulesRevision=fieldConsole.arena.rulesRevision();
 assert(reconcileRuleMode49(1000)&&writes==1&&fieldConsole.arena.rulesRevision()==2&&!fieldConsole.arena.rules().livesMode());
 assert(!reconcileRuleMode49(1001)&&writes==1); // No writes on every stale heartbeat.
 peer->gun().rulesRevision=2;started=true;assert(!reconcileRuleMode49(1001));started=false;
 admin=false;assert(!reconcileRuleMode49(1001));admin=true;
 peer->gun().livesMode=false;assert(!reconcileRuleMode49(1001)&&writes==1);
 GameDescriptor42 d;d.id=(1ull<<56)|(3ull<<24)|1;d.match=7;d.participants=3;d.mode=1;
 assert(!d.preparedFor(fieldConsole.arena.rules()));d.mode=0;assert(d.preparedFor(fieldConsole.arena.rules()));
 Packet mode(RulesStatus,255);mode.term=6;mode.inSession(7);fieldConsole.fleet.receive(gunMac(2),mode,1002);
 assert(peer->gun().hasRuleMode&&peer->gun().livesMode&&!peer->gun().friendlyFire);
 mode.term=1;fieldConsole.fleet.receive(gunMac(2),mode,1003);assert(!peer->gun().hasRuleMode&&peer->gun().friendlyFire);
}
`);
});
test('fresh match allocation excludes cached rounds and a stuck entropy source cannot lock the loop',()=>{
 const source=readFileSync('lib/LaserGame/console.h','utf8');
 compile('test_match_entropy49',`
#include <cassert>
#include "fleet.h"
#include "main_role.h"
using namespace lasergame;
uint32_t randomValue=42;unsigned calls=0;uint32_t os_random(){++calls;return randomValue;}
struct Context{Fleet fleet;MainRole role;uint8_t selfId=1;uint16_t currentMatch=0,lastMatch=0;uint32_t lastStart=0;
 ${block(source,'uint16_t matchForStart(')}
};
int main(){Context c;c.role.id=1;c.fleet.receive(gunMac(2),Packet(Telemetry,0).inSession(42),1000);
 assert(c.matchForStart(1000)==0&&calls==8&&c.lastMatch==0);
 randomValue=43;assert(c.matchForStart(1001)==43&&calls==9);
 c.fleet.receive(gunMac(2),Packet(Telemetry,1u<<10).inSession(42),1002);
 assert(c.matchForStart(1002)==42&&calls==9); // Original active round remains the authority.
}
`);
});
