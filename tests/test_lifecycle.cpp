#include <cassert>
#include <cstdio>
#include <initializer_list>
#include "main_role.h"
#include "identity.h"
#include "round_clock.h"
#include "connection.h"
#include "lcd_status.h"
#include "change_report.h"
using namespace lasergame;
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
  RoundClockState clock; assert(!clock.known);
  auto snapshot=Packet(RoundClock,60000).inSession(20);
  assert(!clock.resync(19,snapshot,100)); assert(clock.resync(20,snapshot,100));
  assert(clock.left(1100)==59000);
  assert(!clock.resync(20,Packet(RoundClock,90000).inSession(20),1100));
  assert(clock.resync(20,Packet(RoundClock,30000).inSession(20),1100));
  assert(clock.left(31100)==0);
  clock.start(1000,UINT32_MAX-500); assert(clock.left(499)==0);
  clock.start(1000,100);
  assert(clock.resync(20,Packet(RoundClock,0).inSession(20),200));
  assert(clock.remaining && clock.left(200)==0);
  assert(!clock.resync(20,Packet(RoundClock,900).inSession(20),201));
  RoundClockState unknownExpired;
  assert(unknownExpired.resync(20,Packet(RoundClock,0).inSession(20),UINT32_MAX));
  assert(unknownExpired.remaining && unknownExpired.left(UINT32_MAX)==0);
  RoundClockState untimed;
  assert(untimed.resync(20,Packet(RoundClock,0).inSession(20),100,false));
  assert(untimed.known && !untimed.remaining && !untimed.left(100000));
  assert(!untimed.resync(20,Packet(RoundClock,1000).inSession(20),200,false));
  TargetConnection target; const uint8_t b[6]={0x32,0x32,0x32,0x32,0x50,2}; target.sibling=Mac(b);
  target.restore(gunMac(5)); target.lastSeen=100;
  assert(!target.readyToPair(5099)); assert(target.readyToPair(5100));
  target.tick(5100); assert(target.gun==gunMac(5)&&target.paired);
  target.receive(gunMac(5),Packet(Accept,1),5200);
  target.receive(gunMac(5),Packet(Ping,77),5200);
  assert(target.online&&target.gun==gunMac(5));
  assert(!target.readyToPair(5200));
  target.state=targetState(32,true,true,true,true);
  assert(!target.readyToPair(100000));
  TargetConnection staleCommit;staleCommit.sibling=Mac(b);staleCommit.gun=gunMac(5);
  staleCommit.pending=staleCommit.online=staleCommit.accepted=true;
  staleCommit.preparedToken=55;staleCommit.transactionPhase=2;staleCommit.lastSeen=100;
  auto finalize=Packet(PairCommit,5);finalize.term=55;
  staleCommit.receive(gunMac(5),finalize,3100);assert(staleCommit.pending&&!staleCommit.paired);
  staleCommit.receive(gunMac(5),Packet(Ping,66),3101);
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
  identityTarget.receive(gunMac(5),Packet(Ping,123),6004);
  assert(identityTarget.online && identityTarget.out.count==1 && identityTarget.out.items[0].packet.idMessage==Pong);
  LcdStatus lcd; lcd.gun=5;lcd.main=5;
  char lines[2][17];formatLcd(lcd,lines);
  assert(!strcmp(lines[0],"G5 M* F-B- 4.0  "));assert(!strcmp(lines[1],"Aim + trigger   "));
  lcd.playing=true;lcd.team=2;lcd.front=lcd.back=true;lcd.clockKnown=true;
  lcd.remainingMs=754000;lcd.ammo=40;lcd.respawns=3;lcd.health=1;lcd.score=100;
  formatLcd(lcd,lines);assert(!strcmp(lines[0],"G5 T2 12:34 F+B+"));
  assert(!strcmp(lines[1],"A40 H1 R3 +100  "));
  lcd.clockKnown=false;formatLcd(lcd,lines);assert(strstr(lines[0],"Sync?"));
  lcd.clockKnown=true;lcd.untimed=true;formatLcd(lcd,lines);assert(strstr(lines[0],"Free"));
  lcd.untimed=false;lcd.alive=false;lcd.actionMs=8000;lcd.health=0;formatLcd(lcd,lines);assert(strstr(lines[1],"D08 H0 R3"));
  lcd.respawns=0;formatLcd(lcd,lines);assert(strstr(lines[1],"OUT"));
  lcd.alive=true;lcd.reloading=true;lcd.actionMs=1500;formatLcd(lcd,lines);assert(strstr(lines[1],"L02"));
  for(uint16_t respawns : {uint16_t(0),uint16_t(9),uint16_t(99),uint16_t(255)}) {
    lcd.respawns=respawns;
    for(int32_t score : {int32_t(0),int32_t(9999),int32_t(-50000),INT32_MIN,INT32_MAX}) {
      lcd.score=score;formatLcd(lcd,lines);assert(strlen(lines[0])==16&&strlen(lines[1])==16);
    }
  }
  puts("Role, identity integrity, round recovery and five-second availability checks passed");
}
