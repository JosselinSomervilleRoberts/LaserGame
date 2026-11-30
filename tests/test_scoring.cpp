#include <assert.h>
#include <stdio.h>
#include "scoring.h"
#include "commands.h"
#include "main_role.h"
#include "fleet.h"
#include "game_validation.h"
#include "update_mode.h"
#include "score_ledger.h"
using namespace lasergame;
int main() {
  assert(passwordsValid("short", "long-wifi-key"));
  assert(!passwordsValid("short", "short"));
  assert(!passwordsValid("", "long-wifi-key"));
  Scores shooter, victim;
  ScoreLedger shooterPoints,victimPoints;
  GameRules prices;
  shooter.reset(123); victim.reset(123);
  shooterPoints.reset(123);victimPoints.reset(123);
  assert(shooter.valid() && victim.valid());
  assert(shooterPoints.points() == 0 && victim.deaths == 0);
  victim.died(1,false);
  assert(victimPoints.award(1,1,true,false,prices)&&victimPoints.death(1,prices));
  assert(victimPoints.points() == -50 && victim.deaths == 1 && victim.credit(1) == 1);
  Packet earned;assert(victimPoints.credit(1,earned)&&shooterPoints.receive(2,1,earned));
  assert(shooterPoints.points()==100&&!shooterPoints.receive(2,1,earned));
  auto credit = Packet(KillCredit,victim.credit(1)).inSession(123);
  assert(shooter.receive(2,credit));
  assert(shooterPoints.points() == 100 && shooter.kills() == 1);
  assert(!shooter.receive(2,credit)); // Duplicate cannot add points.
  victim.died(1,false); victim.died(1,false);
  assert(victimPoints.award(1,1,true,false,prices)&&victimPoints.death(1,prices));
  assert(victimPoints.award(1,2,true,false,prices)&&victimPoints.death(2,prices));
  const Packet previousEarned=earned;
  assert(victimPoints.credit(1,earned)&&shooterPoints.receive(2,1,earned));
  assert(!shooterPoints.receive(2,1,previousEarned));
  auto cumulative = Packet(KillCredit,victim.credit(1)).inSession(123);
  assert(shooter.receive(2,cumulative)); // Two intermediate reports lost.
  assert(shooterPoints.points() == 300 && shooter.kills() == 3);
  assert(!shooter.receive(2,credit)); // Old report cannot move counters back.
  victim.died(1,true);
  assert(victimPoints.award(1,2,true,true,prices)&&victimPoints.death(2,prices));
  assert(victimPoints.points() == -200 && victim.deaths == 4);
  assert(victimPoints.credit(1,earned)&&shooterPoints.receive(2,1,earned));
  assert(shooter.receive(2,Packet(KillCredit,victim.credit(1)).inSession(123)));
  assert(shooterPoints.points() == 250 && shooter.kills() == 4);
  assert(!shooter.receive(2,Packet(KillCredit,99).inSession(124)));
  auto oldVersion=Packet(KillCredit,99).inSession(123); oldVersion.reserved[0]=3;
  assert(!shooter.receive(2,oldVersion));
  assert(!shooter.receive(0,cumulative) && !shooter.receive(10,cumulative));
  assert(victim.credit(0)==0 && victim.credit(10)==0);
  Scores restored=shooter;
  assert(restored.valid() && restored.kills()==4);
  prices.killFront=700;prices.deathBack=-300;
  assert(shooterPoints.points()==250&&victimPoints.points()==-200); // Hot rules never reprice earned events.
  victim.died(1,false);
  assert(victimPoints.award(1,1,true,false,prices)&&victimPoints.death(1,prices));
  assert(victimPoints.credit(1,earned)&&shooterPoints.receive(2,1,earned));
  assert(shooter.receive(2,Packet(KillCredit,victim.credit(1)).inSession(123))&&shooter.kills()==5&&victim.deaths==5);
  assert(shooterPoints.points()==950&&victimPoints.points()==-250);
  auto foreignEarned=earned;foreignEarned.inSession(124);assert(!shooterPoints.receive(2,1,foreignEarned));
  assert(!shooterPoints.receive(0,1,earned)&&!shooterPoints.receive(10,1,earned));
  uint8_t ledger[128];shooterPoints.encode(ledger);ScoreLedger restoredPoints;
  assert(restoredPoints.decode(ledger,sizeof(ledger))&&restoredPoints.points()==950&&restoredPoints.match()==123);
  ledger[50]^=1;assert(!restoredPoints.decode(ledger,sizeof(ledger)));
  shooter.reset(124);
  shooterPoints.reset(124);
  assert(shooterPoints.points()==0 && shooter.kills()==0 && !shooter.receive(2,cumulative));
  assert(!shooterPoints.receive(2,1,earned));
  assert(!validGamePacket(Packet(Game,2).inSession(123),124));
  assert(validGamePacket(Packet(Game,(2u<<8)|130).inSession(124),124));
  assert(!validGamePacket(Packet(Game,1),124));
  assert(validGamePacket(Packet(Game,(3u<<8)|129).inSession(125),124));
  auto legacyStart=Packet(Game,1).inSession(125);legacyStart.reserved[0]=3;
  assert(!validGamePacket(legacyStart,124));
  victim.enemyDeaths=UINT16_MAX;
  assert(!victim.valid());
  Scores saturated;
  saturated.reset(1); saturated.deaths=UINT16_MAX; saturated.enemyDeaths=UINT16_MAX;
  saturated.died(1,false);
  assert(saturated.deaths==UINT16_MAX && saturated.enemyDeaths==UINT16_MAX);
  Fleet fleet;
  auto status=Packet(Telemetry,0x300 | (1<<10)).inSession(123);
  fleet.receive(gunMac(1),status,100);
  fleet.receive(gunMac(1),Packet(ScorePoints,uint32_t(-50)).inSession(123),110);
  assert(!fleet.find(gunMac(1))->scoreKnown());
  fleet.receive(gunMac(1),Packet(ScoreStats,1|(3<<16)).inSession(123),120);
  assert(fleet.find(gunMac(1))->scoreKnown());
  assert(fleet.find(gunMac(1))->score==-50 && fleet.find(gunMac(1))->kills==1);
  assert(fleet.runningMatch(200)==123 && fleet.runningMatch(4100)==0);
  assert(!fleet.find(gunMac(1))->scoreFresh(4200));
  fleet.receive(gunMac(1),Packet(Telemetry,0x300).inSession(124),4300);
  fleet.receive(gunMac(1),Packet(ScoreStats,99).inSession(123),4310);
  assert(!fleet.find(gunMac(1))->scoreKnown()); // Never mix games.
  fleet.receive(gunMac(1),Packet(ScorePoints,0).inSession(124),4320);
  fleet.receive(gunMac(1),Packet(ScoreStats,0).inSession(124),4330);
  assert(fleet.find(gunMac(1))->scoreKnown() && fleet.find(gunMac(1))->score==0);
  CommandQueue queue;
  assert(queue.add(1,Packet(Game,1).inSession(124),100));
  assert(!queue.add(1,Packet(Game,2),100));
  assert(!queue.add(0,Packet(Game,2),100) && !queue.add(10,Packet(Game,2),100));
  Outgoing outgoing;
  assert(queue.next(100,outgoing) && outgoing.to==gunMac(1) && outgoing.packet.session()==124);
  assert(!queue.next(200,outgoing));
  assert(queue.next(350,outgoing) && queue.next(600,outgoing));
  assert(!queue.next(900,outgoing));
  assert(queue.add(9,Packet(Game,2),UINT32_MAX-10));
  assert(queue.next(UINT32_MAX-10,outgoing));
  assert(queue.next(240,outgoing)); // Retry timer rollover.
  UpdateMode mode;
  const auto request=Packet(EnterMaintenance,123);
  assert(mode.receive(gunMac(2),request,false,true,100)==0);
  assert(mode.receive(hostMac(),request,true,true,100)==UpdateBusy);
  assert(mode.receive(hostMac(),request,false,false,100)==UpdateDisabled);
  assert(!mode.pending);
  assert(mode.receive(hostMac(),request,false,true,100)==UpdateAccepted);
  assert(!mode.ready(3099)&&mode.ready(3100));
  assert(mode.receive(hostMac(),request,false,true,200)==UpdateAccepted&&mode.requestedAt==100);
  assert(mode.receive(hostMac(),Packet(EnterMaintenance,124),false,true,200)==UpdateBusy);
  assert(updateReply(123,UpdateAccepted)==(123u<<8|1));
  UpdateMode wrap;wrap.receive(hostMac(),request,false,true,UINT32_MAX-100);assert(wrap.ready(2900));
  uint8_t deviceId;
  assert(parseDeviceId("254",deviceId)&&deviceId==254);assert(!parseDeviceId("255",deviceId));assert(!parseDeviceId("01",deviceId));assert(!parseDeviceId("20x",deviceId));
  const uint8_t targetBytes[]={0x32,0x32,0x32,0x32,0x50,19};
  assert(queue.addDevice(Mac(targetBytes),request,400));assert(queue.next(400,outgoing)&&outgoing.to==Mac(targetBytes));
  puts("Scoring, match isolation, persistence layout, score freshness and command retry tests passed");
  CommandQueue authority;
  Packet command(Game,1);command.term=7;
  assert(authority.add(1,command,0,5));authority.cancelStale(5,7);assert(authority.items[0].remaining==3);
  authority.cancelStale(9,7);assert(!authority.items[0].remaining); // Same-term tie changed Main identity.
  assert(authority.add(1,command,0,5));authority.cancelStale(5,8);assert(!authority.items[0].remaining);
  CommandQueue relay;
  Packet update(RelayUpdate,12345);update.term=4;
  assert(relay.addDevice(Mac(targetBytes),update,1000,9));
  MainRole receiverMain;receiverMain.id=5;receiverMain.generation=1;
  for(uint8_t attempt=0;attempt<3;++attempt) {
    const uint32_t at=1000+attempt*250;
    assert(relay.next(at,outgoing)&&outgoing.to==Mac(targetBytes));
    assert(outgoing.packet.idMessage==MainClaim&&outgoing.packet.value==9&&outgoing.packet.term==4);
    // Lose the first announcement: a subsequent attempt still synchronizes.
    if(attempt)receiverMain.accept(uint8_t(outgoing.packet.value),outgoing.packet.term);
    assert(!relay.next(at+124,outgoing));
    assert(relay.next(at+125,outgoing)&&outgoing.packet.idMessage==RelayUpdate&&outgoing.packet.value==12345);
    assert(receiverMain.controls(gunMac(9),outgoing.packet)==bool(attempt));
  }
  assert(!relay.next(2000,outgoing));
  assert(relay.addDevice(Mac(targetBytes),update,UINT32_MAX-50,9));
  relay.cancelStale(5,4);assert(!relay.next(UINT32_MAX-50,outgoing));
  // Retired return/rule/doom frames cannot expose gameplay functionality.
  const uint8_t retiredFrames[]={40,41,42,43,46,60};
  for(uint8_t retired:retiredFrames){
    assert(!isControl(retired));
    for(uint32_t value=0;value<=256;++value)assert(!validControl(gunMac(1),gunMac(1),Packet(retired,value)));
  }
}
