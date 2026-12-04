import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
function block(source,marker){const start=source.indexOf(marker);assert.ok(start>=0,marker);let depth=0;for(let end=source.indexOf('{',start);end<source.length;++end){if(source[end]==='{')++depth;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}assert.fail(marker);}
test('active Stop atomically terminalizes its descriptor and runtime before target output or descriptor ACK',()=>{
  const gun=readFileSync('gun/gun.ino','utf8'),observer=readFileSync('gun/runtime_game.h','utf8'),power=readFileSync('gun/runtime_services.h','utf8');
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_atomic_stop','-'],{input:String.raw`
#include <cassert>
#include <cstring>
#include "main_lease.h"
#include "game_descriptor.h"
#include "kit_control.h"
#include "runtime_state.h"
#include "score_ledger.h"
#include "scoring.h"
#define F(value) value
using namespace lasergame;
uint32_t millis(){return 1000;}
struct {uint8_t data[1152];uint8_t* getDataPtr(){return data;}size_t length(){return sizeof(data);}uint8_t read(size_t at){return data[at];}void write(size_t at,uint8_t value){data[at]=value;}}EEPROM;
uint8_t persisted[1152];bool commitOkay=true,expectTerminal=true;unsigned commits=0,outputs=0,sounds=0,marks=0,captures=0,acks=0;
bool started=true,vivant=false,isReloading=true,invincible=true,munitions_illim=true,rapidFire=true,admin=false,needRefreshAll=false;
int munitions=11,respawnsRestants=2;uint8_t player=3,laser=1;constexpr uint8_t LOW=0;
RuntimeState gameState;EpochClock& roundClock=gameState.clock;Scores scores;ScoreLedger scoreLedger;MainLease mainLease410;
struct Context {MainRole role;ArenaSettings arena;GameDescriptor gameDescriptor;LowPowerState lowPowerState;uint32_t powerExpected=0;
  struct{uint16_t runningMatch(uint32_t)const{return 7;}}fleet;
  bool captured=false;void captureResult(uint32_t){assert(!started&&gameDescriptor.ended&&commits);if(!captured){++captures;captured=true;}}
}fieldConsole;
struct{void block(){}}triggerGate;struct{void clear(){}}soundQueue;
struct{void beginResult(uint32_t){assert(!started&&commits);}}display;
namespace lasergame {
  struct Guard{bool failed=false;};Guard& storageGuard(){static Guard guard;return guard;}
  enum class SoundEvent{Stop};
  bool commitStorage(){++commits;if(!commitOkay){storageGuard().failed=true;return false;}
    assert(EEPROM.data[100]==0);GameDescriptor descriptor;assert(descriptor.decode(EEPROM.data,sizeof(EEPROM.data))&&descriptor.ended==expectTerminal);
    RuntimeState recovered;recovered.match=7;recovered.started=false;assert(recovered.decode(EEPROM.data,sizeof(EEPROM.data),fieldConsole.arena.rules(),1000)&&recovered.action==ActionKind::None);
    memcpy(persisted,EEPROM.data,sizeof(persisted));return true;
  }
}
void digitalWrite(uint8_t,uint8_t){}
void showError(const char*,const char*,bool){assert(storageGuard().failed);}
void sendParametersCibles(){assert(!started&&commits&&!storageGuard().failed);++outputs;}
void queueSound(SoundEvent){assert(!started&&commits);++sounds;}
void mainDescriptorSeen(uint64_t id,uint16_t match,bool ended){assert(commits&&fieldConsole.gameDescriptor.id==id&&match==7&&ended);++marks;}
${block(gun,'bool stopperPartie(')}
struct {bool pairing=false,pairRequested=false;}connection;
unsigned powerApplies=0;void gunPowerHardware(){assert(!started&&fieldConsole.gameDescriptor.ended&&commits);++powerApplies;}
${block(power,'lasergame::AckCode applyGunPower(')}
Packet myData(Game,(51u<<8)|0x82);
void activeRadioStop(){${block(gun,'else if (started && (myData.value & 255) == 0x82').replace(/^else /,'')}}
DescriptorReceiver descriptorReceiver;uint8_t minimumClockEpoch=0;bool timedMatchKnown=false;
struct Received{Mac from;Packet packet;};
struct {void send(const Mac&,const Packet& packet){assert(packet.idMessage==DescriptorAck&&!started&&fieldConsole.gameDescriptor.ended&&commits&&!storageGuard().failed);++acks;}}radio;
void observeTerminal(const Received& event){const uint32_t now=millis();const auto& packet=event.packet;const bool peerPull=false;const uint8_t descriptorPullPeer=0;GameDescriptor candidate;
${block(observer,'if (descriptorReceiver.receive(')}
}
void setup(){
  memset(EEPROM.data,255,sizeof(EEPROM.data));commits=outputs=sounds=marks=captures=acks=powerApplies=0;storageGuard().failed=false;commitOkay=expectTerminal=true;
  started=gameState.started=isReloading=invincible=munitions_illim=rapidFire=true;vivant=false;munitions=11;respawnsRestants=2;needRefreshAll=false;
  fieldConsole=Context();fieldConsole.role.id=9;fieldConsole.role.generation=8;
  GameRules rules=fieldConsole.arena.rules();rules.mode=1;rules.lives=5;rules.minutes=0;assert(fieldConsole.arena.setRules(rules));
  gameState=RuntimeState();gameState.begin(7,rules,1000,20);gameState.localRevision=50;gameState.action=ActionKind::Reload;gameState.timer.start(1000,500);
  gameState.alive=false;gameState.ammo=11;gameState.budget=2;gameState.cheats=7;
  scores.reset(7);scores.died(2,false);scoreLedger.reset(7);assert(scoreLedger.death(1,rules));
  auto& d=fieldConsole.gameDescriptor;d.id=(uint64_t(3)<<56)|(uint64_t(7)<<24)|1;d.match=7;d.participants=7;d.mode=1;
  EEPROM.write(100,1);EEPROM.write(198,0);EEPROM.write(199,2);EEPROM.write(230,kScoreSchema);
  const auto self=gunMac(3);memcpy(EEPROM.data,self.bytes,6);EEPROM.data[30]=3;EEPROM.data[99]=64;
  assert(scores.encodePersistent(EEPROM.data,sizeof(EEPROM.data))&&scoreLedger.encodePersistent(EEPROM.data,sizeof(EEPROM.data))&&roundClock.encodePersistent(EEPROM.data,sizeof(EEPROM.data),7)&&gameState.encode(EEPROM.data,sizeof(EEPROM.data),1000)&&d.encode(EEPROM.data,sizeof(EEPROM.data)));
  memcpy(persisted,EEPROM.data,sizeof(persisted));myData.inSession(7);descriptorReceiver.cancel();
}
int main(){
  setup();uint8_t before[1152];memcpy(before,EEPROM.data,sizeof(before));activeRadioStop();
  assert(!started&&!gameState.started&&gameState.localRevision==51&&fieldConsole.gameDescriptor.ended&&commits==1&&outputs==1&&sounds==1&&marks==1&&captures==1);
  assert(!invincible&&!munitions_illim&&!rapidFire&&gameState.cheats==0&&gameState.action==ActionKind::None&&!gameState.timer.active);
  assert(!vivant&&respawnsRestants==2&&munitions==11);
  for(size_t at=0;at<sizeof(before);++at)if(!(at==100||(at>=189&&at<=192)||(at>=640&&at<704)))assert(before[at]==EEPROM.data[at]);
  GameDescriptor reboot;assert(reboot.decode(persisted,sizeof(persisted))&&reboot.ended);RuntimeState state;state.match=7;state.started=false;assert(state.decode(persisted,sizeof(persisted),fieldConsole.arena.rules(),1000)&&state.localRevision==51);
  Packet standby(kLowPowerCommand,(52u<<8)|1);standby.term=8;standby.inSession(kLowPowerScope);
  assert(applyGunPower(standby)==AckOk&&fieldConsole.lowPowerState.on&&powerApplies==1&&commits==2); // No delayed descriptor broadcast is needed.
  activeRadioStop();assert(commits==2&&outputs==1&&sounds==1); // Same-ticket duplicate cannot rewrite or replay.
  setup();memcpy(before,persisted,sizeof(before));commitOkay=false;activeRadioStop();
  assert(started&&gameState.started&&!fieldConsole.gameDescriptor.ended&&gameState.localRevision==50&&outputs==0&&sounds==0&&marks==0&&captures==0&&!memcmp(before,persisted,sizeof(before)));
  setup();auto terminal=fieldConsole.gameDescriptor;terminal.ended=true;
  for(uint8_t part=0;part<4;++part){Packet packet;assert(descriptorPacket(terminal,part,8,packet));observeTerminal({gunMac(9),packet});}
  assert(!started&&fieldConsole.gameDescriptor.ended&&commits==1&&outputs==1&&acks==1&&gameState.localRevision==50);
  setup();terminal=fieldConsole.gameDescriptor;terminal.ended=true;commitOkay=false;
  for(uint8_t part=0;part<4;++part){Packet packet;assert(descriptorPacket(terminal,part,8,packet));observeTerminal({gunMac(9),packet});}
  assert(started&&!fieldConsole.gameDescriptor.ended&&acks==0&&outputs==0&&storageGuard().failed);
  setup();uint8_t oldClock[16];memcpy(oldClock,EEPROM.data+608,sizeof(oldClock));roundClock=EpochClock();
  activeRadioStop();assert(!started&&fieldConsole.gameDescriptor.ended&&commits==1&&!storageGuard().failed);
  assert(!memcmp(oldClock,persisted+608,sizeof(oldClock))&&!roundClock.epoch&&!roundClock.known); // Unknown clock never prevents Stop or gains a fabricated epoch.
  setup();expectTerminal=false;assert(stopperPartie(0,nullptr)&&!started&&!fieldConsole.gameDescriptor.ended&&marks==0&&captures==0); // Disconnect is local, not a global terminal intent.
}
`});execFileSync('.build/test_atomic_stop');
});
