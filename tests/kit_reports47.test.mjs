import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
test('kit summaries preserve independent target presence and health cannot invent connection proof',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_kit_reports47','-'],{input:`
#include <cassert>
#include "fleet.h"
#include "settings_wire.h"
using namespace lasergame;
Mac target(uint8_t id){Mac m=gunMac(1);m.bytes[4]=0x50;m.bytes[5]=id;return m;}
int main(){
  const uint32_t details=(40u<<8)|(ActionKnown<<16);
  auto report=kitReport(7,0x300,details,2000,11,12,64,123,123,0,0,2);
  assert(validReport(report));uint8_t bytes[24];report.bytes(bytes);RadioReport decoded;
  assert(decodeReport(bytes,24,decoded));for(size_t n=0;n<24;++n)assert(!decodeReport(bytes,n,decoded));
  Fleet fleet;ReportState state;assert(fleet.receiveKitScope(gunMac(1),kitScope(123,123,1,11,12),state));
  assert(fleet.receiveKit(gunMac(1),report,100,state));
  const auto* front=fleet.find(target(11));const auto* back=fleet.find(target(12));
  assert(front&&back&&front->statusFresh(100)&&back->statusFresh(100));
  assert(front->status==(64u|256|1024|2048|(1u<<16)));
  assert(back->status==(front->status|512));assert(fleet.find(gunMac(1))->gun().capacity==40);
  auto health=healthReport(3|(2u<<16),12000|(25u<<16),10,42,11);
  profileWrite32(health.extra+8,123);assert(validReport(health));
  assert(fleet.receiveHealth(gunMac(1),health,101,state)&&front->rx==3&&front->heap==12000);
  assert(front->lastSeen==100);assert(!fleet.receiveHealth(gunMac(2),health,102,state));
  auto bad=health;profileWrite32(bad.extra+8,124);assert(!fleet.receiveHealth(gunMac(1),bad,102,state));
  report=kitReport(7,256,details,2000,11,12,64,123,123,0,0,3);assert(fleet.receiveKit(gunMac(1),report,2000,state));
  assert(front->lastSeen==2000&&back->lastSeen==100);
  health.packet.inSession(12);assert(!fleet.receiveHealth(gunMac(1),health,2001,state));
  report=kitReport(7,0,details,2000,11,12,64,123,123,0,0,4);assert(fleet.receiveKit(gunMac(1),report,4000,state));
  assert(!fleet.receiveHealth(gunMac(1),health,4001,state)&&!back->online(4100));
  health.packet.inSession(0);profileWrite32(health.extra+8,0);
  assert(!fleet.receiveHealth(target(12),health,4100,state));
  fleet.receive(target(12),Packet(Telemetry,512|64),4101);
  assert(fleet.receiveHealth(target(12),health,4102,state));
  assert(!fleet.receiveKit(target(11),report,4102,state));
  bad=kitReport(7,256,details,0,0,12,64,123,123);assert(!validReport(bad));
  bad=kitReport(7,0x300,details,0,11,11,64,123,123);assert(!validReport(bad));
  bad=kitReport(7,0,details,600001,11,12,64,123,123);assert(!validReport(bad));
  bad=kitReport(7,0,details,0,11,12,64,0,0,0,0,0);assert(!validReport(bad));
  bad=kitReport(7,100u<<17,details,0,11,12,64,123,123);assert(!validReport(bad));
  auto aged=kitReport(7,0x300,details,0,11,12,64,123,123,8,4,5);
  assert(fleet.receiveKit(gunMac(1),aged,10000,state));
  assert(front->lastSeen==8000&&back->lastSeen==9000&&!front->online(12000)&&back->online(12000));
  auto reboot=kitReport(7,0x300,details,0,11,12,64,123,124,8,4,7);
  assert(fleet.receiveKitScope(gunMac(1),kitScope(123,124,6,11,12),state));
  assert(fleet.receiveKit(gunMac(1),reboot,10001,state));
  assert(!fleet.receiveKit(gunMac(1),aged,10002,state));
  health=healthReport(3,12000,10,124);assert(fleet.receiveHealth(gunMac(1),health,10003,state));
  auto* gun=fleet.find(gunMac(1));gun->statusAt=gun->lastSeen=18000;
  assert(fleet.measurementFresh(state,*gun,MeasurementKind::Diagnostics,18000));
  assert(!fleet.measurementFresh(state,*gun,MeasurementKind::Diagnostics,22003));
}
`});execFileSync('.build/test_kit_reports47');
  assert.match(readFileSync('lib/LaserGame/protocol.h','utf8'),/kHeartbeatMs = 500/);
  assert.match(readFileSync('lib/LaserGame/protocol.h','utf8'),/kLobbyHeartbeatMs = 1000/);
});
test('unconfirmed standby intent retains truthful paired presence but cannot invent power or health proof',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_unconfirmed_standby_presence','-'],{input:`
#include <cassert>
#include "fleet.h"
#include "settings_wire.h"
using namespace lasergame;
Mac target(uint8_t id){Mac m=gunMac(1);m.bytes[4]=0x50;m.bytes[5]=id;return m;}
int main(){
  Fleet f;ReportState state;const auto owner=gunMac(1);
  assert(f.receiveKitScope(owner,kitScope(123,456,1,11,12),state));
  const uint32_t details=(40u<<8)|(ActionKnown<<16);
  assert(f.receiveKit(owner,kitReport(7,0x300,details,0,11,12,64,123,456,2,4,2),10000,state));
  auto* front=f.find(target(11));auto* back=f.find(target(12));assert(front&&back);
  assert(front->lastSeen==9500&&back->lastSeen==9000);
  front->setPowerTicket(292);front->setLowPower(true,false);
  back->setPowerTicket(292);back->setLowPower(true,true);
  assert(f.receiveKit(owner,kitReport(7,0x300,details,0,11,12,64,123,456,4,2,3),13000,state));
  // A still-normal target's valid owner reply remains presence, at its real
  // carried age. An expected On without a receipt remains unknown, not asleep.
  assert(front->lastSeen==12000&&front->statusAt==12000&&front->statusFresh(13000));
  assert(uint8_t(front->status>>16)==1&&(front->status&256)&&(front->status&1024)&&(front->status&2048));
  assert(front->lowPower()&&!front->lowPowerKnown()&&front->powerTicket()==292);
  assert(!front->hasDiagnostics&&!front->hasResources&&!front->hasUptime&&state.healthBoot[front-f.devices]==0);
  // Confirmed sleeping targets still require their independent presence path.
  assert(back->lastSeen==9000&&back->lowPowerKnown()&&back->lowPower()&&back->powerTicket()==292);
  f.receive(target(12),Packet(Telemetry,64|256|512|1024|2048|(1u<<16)).inSession(7),13050);
  assert(back->lastSeen==13050&&back->statusFresh(13050));
  auto saturated=kitReport(7,0x300,details,0,11,12,64,123,456,12,0,4);
  assert(f.receiveKit(owner,saturated,20000,state));
  assert(front->lastSeen==12000&&front->statusAt==12000&&!front->lowPowerKnown()&&front->powerTicket()==292);
  assert(!front->hasDiagnostics&&!front->hasResources&&!front->hasUptime&&state.healthBoot[front-f.devices]==0);
  // The precision guard is only for uncertain On intent. Established normal
  // power retains its existing saturated-age handling and truthful timestamp.
  Fleet normal=f;ReportState normalState=state;auto* normalFront=normal.find(target(11));normalFront->setLowPower(false,true);
  saturated=kitReport(7,0x300,details,0,11,12,64,123,456,12,0,5);
  assert(normal.receiveKit(owner,saturated,20001,normalState));
  assert(normalFront->lastSeen==17001&&normalFront->statusAt==17001&&normalFront->lowPowerKnown()&&!normalFront->lowPower());
  // Link loss and repeated/old summaries cannot fabricate a newer target reply.
  auto missing=kitReport(7,512,details,0,11,12,64,123,456,0,0,5);
  assert(f.receiveKit(owner,missing,21000,state)&&front->lastSeen==12000);
  assert(!f.receiveKit(owner,missing,22000,state)&&front->lastSeen==12000);
  assert(!front->lowPowerKnown()&&front->powerTicket()==292);
}
`});execFileSync('.build/test_unconfirmed_standby_presence');
});
test('new gun scope then ACKed firmware/build survives the first later health sample; legacy boots still invalidate',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_health_scope49','-'],{input:`
#include <cassert>
#include "fleet.h"
using namespace lasergame;
int main(){Fleet f;ReportState s;const Mac gun=gunMac(1);
 assert(f.receiveKitScope(gun,kitScope(7,100,1),s));
 assert(f.receiveKit(gun,kitReport(0,0,40u<<8,0,0,0,0,7,100,0,0,2),1000,s));
 assert(f.receiveHealth(gun,healthReport(1,18000,10,100),1001,s));
 assert(f.receiveKitScope(gun,kitScope(7,200,1),s));auto* d=f.find(gun);assert(!d->firmware&&!d->capabilities);
 assert(f.receiveKit(gun,kitReport(0,0,40u<<8,0,0,0,0,7,200,0,0,2),1100,s));
 f.receive(gun,Packet(Firmware,409),1101);Packet cap(Capabilities,15);cap.inSession(4);cap.term=12;f.receive(gun,cap,1101);
 f.builds[0].fingerprint=123;f.builds[0].firmware=409;
 assert(f.receiveHealth(gun,healthReport(2,18000,1,200),1102,s));
 assert(d->firmware==409&&d->capabilities==15&&d->mainPlayer==4&&d->mainGeneration==12&&f.builds[0].fingerprint==123);
 assert(!f.receiveHealth(gun,healthReport(3,18000,11,100),1103,s)&&d->firmware==409);
 Fleet legacy;ReportState old;legacy.receive(gun,Packet(Telemetry,0),1000);
 assert(legacy.receiveHealth(gun,healthReport(1,18000,10,100),1001,old));legacy.receive(gun,Packet(Firmware,407),1002);
 assert(legacy.receiveHealth(gun,healthReport(2,18000,1,200),1003,old));assert(!legacy.find(gun)->firmware);
}
`});execFileSync('.build/test_health_scope49');
});
