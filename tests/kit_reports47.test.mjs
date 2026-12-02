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
  const uint32_t details=(40u<<8)|(ActionKnown41<<16);
  auto report=kitReport47(7,0x300,details,2000,11,12,64,123,123,0,0,2);
  assert(validReport47(report));uint8_t bytes[24];report.bytes(bytes);RadioReport47 decoded;
  assert(decodeReport47(bytes,24,decoded));for(size_t n=0;n<24;++n)assert(!decodeReport47(bytes,n,decoded));
  Fleet fleet;ReportState47 state;assert(fleet.receiveKitScope47(gunMac(1),kitScope47(123,123,1,11,12),state));
  assert(fleet.receiveKit47(gunMac(1),report,100,state));
  const auto* front=fleet.find(target(11));const auto* back=fleet.find(target(12));
  assert(front&&back&&front->statusFresh(100)&&back->statusFresh(100));
  assert(front->status==(64u|256|1024|2048|(1u<<16)));
  assert(back->status==(front->status|512));assert(fleet.find(gunMac(1))->gun().capacity==40);
  auto health=healthReport47(3|(2u<<16),12000|(25u<<16),10,42,11);
  profileWrite32(health.extra+8,123);assert(validReport47(health));
  assert(fleet.receiveHealth47(gunMac(1),health,101,state)&&front->rx==3&&front->heap==12000);
  assert(front->lastSeen==100);assert(!fleet.receiveHealth47(gunMac(2),health,102,state));
  auto bad=health;profileWrite32(bad.extra+8,124);assert(!fleet.receiveHealth47(gunMac(1),bad,102,state));
  report=kitReport47(7,256,details,2000,11,12,64,123,123,0,0,3);assert(fleet.receiveKit47(gunMac(1),report,2000,state));
  assert(front->lastSeen==2000&&back->lastSeen==100);
  health.packet.inSession(12);assert(!fleet.receiveHealth47(gunMac(1),health,2001,state));
  report=kitReport47(7,0,details,2000,11,12,64,123,123,0,0,4);assert(fleet.receiveKit47(gunMac(1),report,4000,state));
  assert(!fleet.receiveHealth47(gunMac(1),health,4001,state)&&!back->online(4100));
  health.packet.inSession(0);profileWrite32(health.extra+8,0);
  assert(!fleet.receiveHealth47(target(12),health,4100,state));
  fleet.receive(target(12),Packet(Telemetry,512|64),4101);
  assert(fleet.receiveHealth47(target(12),health,4102,state));
  assert(!fleet.receiveKit47(target(11),report,4102,state));
  bad=kitReport47(7,256,details,0,0,12,64,123,123);assert(!validReport47(bad));
  bad=kitReport47(7,0x300,details,0,11,11,64,123,123);assert(!validReport47(bad));
  bad=kitReport47(7,0,details,600001,11,12,64,123,123);assert(!validReport47(bad));
  bad=kitReport47(7,0,details,0,11,12,64,0,0,0,0,0);assert(!validReport47(bad));
  bad=kitReport47(7,100u<<17,details,0,11,12,64,123,123);assert(!validReport47(bad));
  auto aged=kitReport47(7,0x300,details,0,11,12,64,123,123,8,4,5);
  assert(fleet.receiveKit47(gunMac(1),aged,10000,state));
  assert(front->lastSeen==8000&&back->lastSeen==9000&&!front->online(12000)&&back->online(12000));
  auto reboot=kitReport47(7,0x300,details,0,11,12,64,123,124,8,4,7);
  assert(fleet.receiveKitScope47(gunMac(1),kitScope47(123,124,6,11,12),state));
  assert(fleet.receiveKit47(gunMac(1),reboot,10001,state));
  assert(!fleet.receiveKit47(gunMac(1),aged,10002,state));
  health=healthReport47(3,12000,10,124);assert(fleet.receiveHealth47(gunMac(1),health,10003,state));
  auto* gun=fleet.find(gunMac(1));gun->statusAt=gun->lastSeen=18000;
  assert(fleet.measurementFresh47(state,*gun,MeasurementKind48::Diagnostics,18000));
  assert(!fleet.measurementFresh47(state,*gun,MeasurementKind48::Diagnostics,22003));
}
`});execFileSync('.build/test_kit_reports47');
  assert.match(readFileSync('lib/LaserGame/protocol.h','utf8'),/kHeartbeatMs = 500/);
  assert.match(readFileSync('lib/LaserGame/protocol.h','utf8'),/kLobbyHeartbeatMs = 1000/);
});
test('new gun scope then ACKed firmware/build survives the first later health sample; legacy boots still invalidate',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_health_scope49','-'],{input:`
#include <cassert>
#include "fleet.h"
using namespace lasergame;
int main(){Fleet f;ReportState47 s;const Mac gun=gunMac(1);
 assert(f.receiveKitScope47(gun,kitScope47(7,100,1),s));
 assert(f.receiveKit47(gun,kitReport47(0,0,40u<<8,0,0,0,0,7,100,0,0,2),1000,s));
 assert(f.receiveHealth47(gun,healthReport47(1,18000,10,100),1001,s));
 assert(f.receiveKitScope47(gun,kitScope47(7,200,1),s));auto* d=f.find(gun);assert(!d->firmware&&!d->capabilities);
 assert(f.receiveKit47(gun,kitReport47(0,0,40u<<8,0,0,0,0,7,200,0,0,2),1100,s));
 f.receive(gun,Packet(Firmware,409),1101);Packet cap(Capabilities,15);cap.inSession(4);cap.term=12;f.receive(gun,cap,1101);
 f.builds[0].fingerprint=123;f.builds[0].firmware=409;
 assert(f.receiveHealth47(gun,healthReport47(2,18000,1,200),1102,s));
 assert(d->firmware==409&&d->capabilities==15&&d->mainPlayer==4&&d->mainGeneration==12&&f.builds[0].fingerprint==123);
 assert(!f.receiveHealth47(gun,healthReport47(3,18000,11,100),1103,s)&&d->firmware==409);
 Fleet legacy;ReportState47 old;legacy.receive(gun,Packet(Telemetry,0),1000);
 assert(legacy.receiveHealth47(gun,healthReport47(1,18000,10,100),1001,old));legacy.receive(gun,Packet(Firmware,407),1002);
 assert(legacy.receiveHealth47(gun,healthReport47(2,18000,1,200),1003,old));assert(!legacy.find(gun)->firmware);
}
`});execFileSync('.build/test_health_scope49');
});
