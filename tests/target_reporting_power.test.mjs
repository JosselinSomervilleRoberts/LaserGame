import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
function block(source,marker){const start=source.indexOf(marker);assert.ok(start>=0,marker);let depth=0;for(let end=source.indexOf('{',start);end<source.length;++end){if(source[end]==='{')++depth;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}assert.fail(marker);}
test('a normal target with a validated sleeping owner uses existing direct reports without changing its own power or rates',()=>{
  const source=readFileSync('plastron/plastron.ino','utf8');
  mkdirSync('.build',{recursive:true});const binary='.build/test_target_owner_standby_reporting';
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o',binary,'-'],{input:`
#include <cassert>
#include "connection.h"
#include "test_mode.h"
#include "report_delivery.h"
#include "fleet.h"
using namespace lasergame;
TargetConnection connection;TestModeRuntime testController;MetadataDelivery<5> metadataDelivery;
struct{bool on=false;}lowPowerState;uint32_t ownerScopeBoot=123,reportBoot=321;
struct{unsigned sent=0,broadcast=0;void sendReport(const Mac& to,const RadioReport&){assert(to==connection.gun);++sent;}void broadcastReport(const RadioReport&){++broadcast;}}radio;
${block(source,'bool reportingThroughGun()')}
${block(source,'void targetMetadataReport(')}
Mac target(uint8_t id){uint8_t bytes[6]={0x32,0x32,0x32,0x32,0x50,id};return Mac(bytes);}
Packet ping(bool asleep,uint32_t challenge){Packet p(Ping,challenge);p.term=targetState(160,true,true,false,true)|kPingStateMarker|(asleep?kLowPowerStateBit:0);return p;}
int main(){
 connection.gun=gunMac(7);connection.sibling=target(20);connection.baseHue=160;
 connection.online=connection.paired=connection.accepted=true;connection.transactionPhase=3;connection.preparedToken=987;
 metadataDelivery.reconnect(7,100,123);metadataDelivery.scope((1u<<6)|(1u<<8),100);
 assert(reportingThroughGun());targetMetadataReport(Packet(Firmware,kTargetFirmwareCode),100);
 assert(radio.sent==1&&!radio.broadcast);
 const auto owner=connection.gun,sibling=connection.sibling;const auto token=connection.preparedToken;
 connection.receive(owner,ping(true,1),150);assert(connection.gunLowPower&&!connection.lowPower&&!(connection.state&kLowPowerStateBit));
 assert(!reportingThroughGun());metadataDelivery.invalidate(1);targetMetadataReport(Packet(Firmware,kTargetFirmwareCode),200);
 assert(radio.sent==1&&radio.broadcast==1);
 // A malformed or foreign heartbeat cannot switch the observed owner power.
 auto bad=ping(false,2);bad.term&=~kPingStateMarker;connection.receive(owner,bad,250);assert(connection.gunLowPower&&connection.lastSeen==150);
 bad=ping(false,2);bad.term|=1u<<25;connection.receive(owner,bad,300);assert(connection.gunLowPower&&connection.lastSeen==150);
 bad=ping(false,0);connection.receive(owner,bad,350);assert(connection.gunLowPower&&connection.lastSeen==150);
 bad=ping(false,2);bad.reserved[0]=4;connection.receive(owner,bad,400);assert(connection.gunLowPower&&connection.lastSeen==150);
 connection.receive(gunMac(8),ping(false,2),450);assert(connection.gunLowPower&&connection.lastSeen==150);
 connection.accepted=false;connection.receive(owner,ping(false,2),500);assert(connection.gunLowPower&&connection.lastSeen==150);connection.accepted=true;
 // Normal direct telemetry remains fresh between the sleeping owner's 2.5s Pings.
 Fleet fleet;const uint32_t status=160|256|1024|2048|(7u<<16);
 for(uint32_t now=1000;now<61000;now+=250){
   if((now-1000)%2500==0){connection.receive(owner,ping(true,now),now);connection.out.count=0;}
   connection.tick(now);connection.out.count=0;assert(connection.online&&connection.gunLowPower&&!reportingThroughGun());
   if((now-1000)%750==0)fleet.receive(target(19),Packet(Telemetry,status),now);
   const auto* device=fleet.find(target(19));assert(device&&device->statusFresh(now)&&device->online(now));
 }
 assert(connection.gun==owner&&connection.sibling==sibling&&connection.preparedToken==token&&connection.transactionPhase==3&&!connection.lowPower);
 connection.receive(owner,ping(false,999),62000);assert(!connection.gunLowPower&&reportingThroughGun());
 bad=ping(true,0);connection.receive(owner,bad,62050);assert(!connection.gunLowPower);
 metadataDelivery.invalidate(1);targetMetadataReport(Packet(Firmware,kTargetFirmwareCode),62100);assert(radio.sent==2&&radio.broadcast==1);
 lowPowerState.on=true;assert(!reportingThroughGun());connection.gunLowPower=true;assert(!reportingThroughGun()); // Existing all-standby direct path stays unchanged.
}
`});execFileSync(binary);
  assert.match(source,/const uint16_t periods\[9\] = \{uint16_t\(lowPowerState\.on\?3000:750\),uint16_t\(lowPowerState\.on\?30000:10000\)/);
  assert.match(source,/const bool changedStatus = !throughGun&&statusChanges\.due/);
});
