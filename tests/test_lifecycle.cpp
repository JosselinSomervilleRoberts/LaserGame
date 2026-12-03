#include <cassert>
#include <cstdio>
#include <initializer_list>
#include "main_role.h"
#include "identity.h"
#include "settings_wire.h"
#include "runtime_state.h"
#include "connection.h"
#include "lcd.h"
#include <string>
#include "report_schedule.h"
using namespace lasergame;
Packet pingState(uint32_t challenge,uint32_t state){Packet p(Ping,challenge);p.term=state|kPingStateMarker;return p;}
int main() {
  ChangeReport changes;
  assert(changes.due(1,0));assert(!changes.due(1,1000));
  assert(!changes.due(2,50));assert(changes.due(2,100));
  ChangeReport rollover;assert(rollover.due(1,UINT32_MAX-50));assert(!rollover.due(2,25));assert(rollover.due(2,50));
  MainRole role; role.id=5; role.generation=10;
  assert(!role.accept(1,9)); assert(!role.accept(4,10)); assert(role.accept(6,10));
  assert(!role.accept(0,11)); assert(role.claim(2)); assert(role.id==2&&role.generation==11);
  MainRole exhausted;exhausted.id=5;exhausted.generation=UINT32_MAX;
  assert(!exhausted.claim(2)&&exhausted.id==5&&exhausted.generation==UINT32_MAX);
  Packet control(Game,1); control.term=10; assert(!role.controls(gunMac(2),control));
  control.term=11; assert(role.controls(gunMac(2),control)); assert(!role.controls(gunMac(5),control));
  control.reserved[0]=4; assert(!role.controls(gunMac(2),control));
  uint8_t record[8]; encodeMain(role,record); MainRole restored;
  assert(restoreMain(restored,record)&&restored.id==2&&restored.generation==11);
  for (uint8_t i=0;i<8;++i) { record[i]^=1; assert(!mainRecordValid(record)); record[i]^=1; }
  encodeIdentity(gunMac(5),GunKind,record); assert(identityValid(record,gunMac(5),GunKind));
  assert(!identityValid(record,gunMac(5),BackKind)); assert(!identityValid(record,gunMac(6),GunKind));
  record[7]^=1; assert(!identityValid(record,gunMac(5),GunKind));
  EpochClock clock; assert(!clock.known);
  auto snapshot=Packet(RoundClock,60000).inSession(20);
  snapshot.term=(1u<<8)|1;
  assert(!clock.resync(19,snapshot,100,true,1)); assert(clock.resync(20,snapshot,100,true,1));
  assert(clock.left(1100)==59000);
  auto peerClock=[](uint32_t remaining,uint8_t epoch,uint32_t revision){Packet packet(RoundClock,remaining);packet.inSession(20);packet.term=(revision<<8)|epoch;return packet;};
  assert(!clock.resync(20,peerClock(90000,1,1),1100,true,1));
  assert(clock.resync(20,peerClock(30000,1,1),1100,true,1));
  assert(clock.left(31100)==0);
  clock.start(1000,UINT32_MAX-500); assert(clock.left(499)==0);
  clock.start(1000,100);
  assert(clock.resync(20,peerClock(0,1,1),200,true,1));
  assert(clock.known&&clock.timed&&clock.expired(200));
  assert(!clock.resync(20,peerClock(900,1,1),201,true,1));
  EpochClock unknownExpired;
  assert(unknownExpired.resync(20,peerClock(0,1,1),UINT32_MAX,true,1));
  assert(unknownExpired.timed&&unknownExpired.expired(UINT32_MAX));
  EpochClock untimed;
  assert(untimed.resync(20,peerClock(0,1,1),100,false,1));
  assert(untimed.known&&!untimed.timed&&!untimed.left(100000)&&!untimed.expired(100000));
  assert(!untimed.resync(20,peerClock(1000,1,1),200,false,1));
  clock.start(60000,0);clock.pause(true,1000);assert(clock.left(60000)==59000);
  assert(!clock.resync(20,peerClock(1,2,1),2000,true,2));
  clock.pause(false,60000);assert(!clock.resync(20,peerClock(1,2,1),60001,true,2));
  assert(clock.resync(20,peerClock(120000,2,2),60001,true,2));
  assert(clock.epoch==2&&clock.left(60001)==120000);
  RuntimeState playerState;GameRules gameRules;playerState.begin(20,gameRules,0);
  playerState.reload(gameRules,100);assert(playerState.playerState((2u<<8)|130,gameRules,500));
  assert(playerState.timer.left(10000)==1600&&playerState.clock.left(10000)==1190000);
  assert(!playerState.canFire(gameRules,10000)&&!playerState.tick(gameRules,10000));
  assert(playerState.playerState((3u<<8)|128,gameRules,10000));
  assert(!playerState.tick(gameRules,11599)&&playerState.tick(gameRules,11600));
  TargetConnection target; const uint8_t b[6]={0x32,0x32,0x32,0x32,0x50,2}; target.sibling=Mac(b);
  target.restore(gunMac(5)); target.lastSeen=100;
  assert(!target.readyToPair(5099)); assert(target.readyToPair(5100));
  target.tick(5100); assert(target.gun==gunMac(5)&&target.paired);
  target.receive(gunMac(5),Packet(Accept,1),5200);
  target.receive(gunMac(5),pingState(77,target.state),5200);
  assert(target.online&&target.gun==gunMac(5));
  assert(!target.readyToPair(5200));
  target.state=targetState(32,true,true,true,true);
  assert(!target.readyToPair(100000));
  TargetConnection staleCommit;staleCommit.sibling=Mac(b);staleCommit.gun=gunMac(5);
  staleCommit.pending=staleCommit.online=staleCommit.accepted=true;
  staleCommit.preparedToken=55;staleCommit.transactionPhase=2;staleCommit.lastSeen=100;
  auto finalize=Packet(PairCommit,5);finalize.term=55;
  staleCommit.receive(gunMac(5),finalize,3100);assert(staleCommit.pending&&!staleCommit.paired);
  staleCommit.receive(gunMac(5),pingState(66,staleCommit.state),3101);
  staleCommit.receive(gunMac(5),finalize,3101);assert(!staleCommit.pending&&staleCommit.paired);
  Shot shot; assert(decodeShot(encodeShot(1,0,1,0,6,0),shot)&&shot.channel==6);
  assert(!decodeShot(encodeShot(1,1,1,0,6,0),shot));
  assert(kScoreSchema==4 && kProtocolVersion==5);
  TargetConnection identityTarget;
  identityTarget.sibling=Mac(b);identityTarget.beginPair(gunMac(5),6000,true);identityTarget.out.count=0;
  const uint8_t apBytes[6]={0xf6,0xcf,0xa2,0xef,0xb1,0xe8};
  identityTarget.receive(Mac(apBytes),Packet(Accept,1),6001);
  identityTarget.receive(Mac(apBytes),Packet(Ping,123),6002);
  assert(!identityTarget.accepted && !identityTarget.online && !identityTarget.out.count);
  identityTarget.receive(gunMac(5),Packet(Accept,1),6003);
  identityTarget.receive(gunMac(5),pingState(123,identityTarget.state),6004);
  assert(identityTarget.online && identityTarget.out.count==1 && identityTarget.out.items[0].packet.idMessage==Pong);
  DisplayView lcd;DisplayState display;lcd.gun=5;lcd.main=5;lcd.name="TOBY";
  auto frame=formatLcdFrame(display,lcd,5000);
  auto line=[](const LcdFrame& value,uint8_t row){return std::string(value.rows[row],14);};
  assert(line(frame,0).find("DECO FRONT --")==0&&line(frame,1).find("DECO BACK  --")==0);
  lcd.playing=true;lcd.team=2;lcd.front=lcd.back=true;lcd.clockKnown=true;
  lcd.remainingMs=754000;lcd.ammo=40;lcd.respawns=3;lcd.score=100;
  frame=formatLcdFrame(display,lcd,5000);assert(line(frame,0).find("12:34 TOBY")==0);
  assert(line(frame,1).find("40/40 +100")==0&&line(frame,1).find(" H")==std::string::npos);
  lcd.clockKnown=false;frame=formatLcdFrame(display,lcd,5000);assert(line(frame,0).find("--:--")==0);
  lcd.clockKnown=true;lcd.untimed=true;frame=formatLcdFrame(display,lcd,5000);assert(line(frame,0).find("FREE")==0);
  lcd.untimed=false;lcd.alive=false;lcd.actionMs=8000;frame=formatLcdFrame(display,lcd,5000);assert(line(frame,0).find("RESPAWN 8s")==0);
  lcd.respawns=0;frame=formatLcdFrame(display,lcd,5000);assert(line(frame,0).find("OUT")==std::string::npos);
  lcd.alive=true;lcd.reloading=true;lcd.actionMs=1500;lcd.actionTotalMs=2000;
  frame=formatLcdFrame(display,lcd,5000);assert(frame.bank==LcdBank::Progress&&std::string(frame.rows[0],16)=="   RELOADING    ");
  lcd.reloading=false;lcd.paused=true;frame=formatLcdFrame(display,lcd,5000);assert(line(frame,0).find("PAUSED BY ADMI")==0);
  lcd.disabled=true;frame=formatLcdFrame(display,lcd,5000);assert(line(frame,0).find("DISABLED")==0);
  lcd.disabled=lcd.paused=false;
  for(uint16_t respawns : {uint16_t(0),uint16_t(9),uint16_t(99),uint16_t(255)}) {
    lcd.respawns=respawns;
    for(int32_t score : {int32_t(0),int32_t(9999),int32_t(-50000),INT32_MIN,INT32_MAX}) {
      lcd.score=score;frame=formatLcdFrame(display,lcd,5000);assert(frame.rows[0][16]==0&&frame.rows[1][16]==0);
      assert(std::string(frame.rows[0],16).size()==16&&std::string(frame.rows[1],16).size()==16);
    }
  }
  puts("Role, identity integrity, round recovery and five-second availability checks passed");
}
