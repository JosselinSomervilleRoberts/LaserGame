import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
function block(source,marker){const start=source.indexOf(marker);assert.ok(start>=0);let depth=0;for(let end=source.indexOf('{',start);end<source.length;++end){if(source[end]==='{')++depth;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}assert.fail(marker);}
test('late target health invalidation repairs metadata/power with bounded read-only pairs, never commands or presence',()=>{
  const source=readFileSync('lib/LaserGame/console.h','utf8');mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_metadata_power_recovery','-'],{input:`
#include <cassert>
#include "fleet.h"
#include "commands.h"
#include "main_role.h"
#include "main_lease.h"
#include "game_descriptor.h"
using namespace lasergame;
struct Context {
 Fleet fleet;ReportState reporting;CommandQueue commands;MainRole role;uint8_t selfId=9;
 bool mainOwnershipReady=true,mainReady=true,networkBusy=false,pendingHttpWrite=false,httpWriteRunning=false,busy=false,setup=false,commandBusy=false;struct{bool on=false;bool active(){return on;}}startJob;GameDescriptor gameDescriptor;
 bool commandPending(){return commandBusy;}
 bool updateBusy(){return busy;}bool setupBusy(){return setup;}
 bool queueDevice(const Mac& mac,Packet packet,uint32_t now){packet.term=role.generation;return commands.addDevice(mac,packet,now,role.id);}
 ${block(source,'void serviceMetadataRecovery(')}
};
Mac target(uint8_t id){Mac m=gunMac(id);m.bytes[4]=0x50;return m;}
int main(){Context c;c.role.id=9;c.role.generation=45;const Mac t=target(1);
 c.fleet.receive(t,Packet(Telemetry,(2u<<16)|256|1024|2048),100);
 assert(c.fleet.receiveHealth(t,healthReport(0,20000,10,100),100,c.reporting));
 auto* d=c.fleet.find(t);d->firmware=415;d->capabilities=31;d->setLowPower(false);d->setPowerTicket(123);
 // New metadata can be forwarded before a delayed first new-boot health frame.
 assert(c.fleet.receiveHealth(t,healthReport(0,20000,1,200),101,c.reporting));
 assert(!d->firmware&&!d->lowPowerKnown()&&d->hasStatus);const auto seen=d->lastSeen;
 c.serviceMetadataRecovery(102);assert(c.commands.pendingFor(gunMac(2)));
 c.serviceMetadataRecovery(103);unsigned claims=0,reads=0;Outgoing out;
 for(uint32_t now=102;now<=1702;now+=250)if(c.commands.next(now,out)){
   assert(out.to==gunMac(2));if(out.packet.idMessage==MainClaim){++claims;assert(out.packet.value==9&&out.packet.term==45&&out.packet.session()==(kMainLeaseTag|kMainMature));}
   else{++reads;assert(out.packet.idMessage==kMetadataRequest&&!out.packet.value&&!out.packet.term);}
 }
 assert(claims==3&&reads==3);c.serviceMetadataRecovery(2000);assert(!c.commands.pendingFor(gunMac(2)));
 d->firmware=415;d->capabilities=31;d->setLowPower(false,false);c.serviceMetadataRecovery(2000);assert(c.commands.pendingFor(t));
 c.commands.items[kPlayers]=Command(); // Simulate the completed bounded read burst.
 assert(d->observePower(124u<<8));c.serviceMetadataRecovery(2100);assert(!c.commands.pendingFor(t)&&d->lastSeen==seen);
 assert(d->firmware==415&&d->lowPowerKnown()&&!d->lowPower());
 for(uint32_t now=3000;now<=60000;now+=1000){c.fleet.receive(t,Packet(Telemetry,2u<<16),now);c.serviceMetadataRecovery(now);assert(!c.commands.pendingFor(t)&&!c.commands.pendingFor(gunMac(2)));}
 // No repairs in an active round, on a follower, during updates or without fresh presence.
 d->firmware=0;c.busy=true;c.serviceMetadataRecovery(63000);assert(!c.commands.pendingFor(gunMac(2)));
 c.busy=false;c.startJob.on=true;c.serviceMetadataRecovery(63000);assert(!c.commands.pendingFor(gunMac(2)));
 c.startJob.on=false;c.selfId=3;c.serviceMetadataRecovery(63000);assert(!c.commands.pendingFor(gunMac(2)));
 c.selfId=9;c.serviceMetadataRecovery(67000);assert(!c.commands.pendingFor(gunMac(2)));
 // A real control owns its slot and is never replaced by a repair.
 c.fleet.receive(t,Packet(Telemetry,2u<<16),68000);Packet control(Game,123);control.term=45;
 assert(c.commands.add(2,control,68000,9));c.serviceMetadataRecovery(68000);assert(c.commands.items[1].packet.idMessage==Game);
 // New Main3 must address an old-scope target directly, even if its Gun9
 // owner is valid, its power is known, or metadata otherwise looks current.
 for(unsigned variant=0;variant<13;++variant){
   Context repair;repair.role.id=repair.selfId=3;repair.role.generation=46;
   repair.fleet.receive(t,Packet(Telemetry,(9u<<16)|256|1024|2048),100);
   assert(repair.fleet.receiveHealth(t,healthReport(0,20000,10,100),100,repair.reporting));
   auto* old=repair.fleet.find(t);old->mainPlayer=9;old->mainGeneration=45;
   old->firmware=variant==1?0:416;old->capabilities=31;old->setLowPower(true);old->setPowerTicket(123);
   const auto beforeSeen=old->lastSeen;
   if(variant==2){old->mainPlayer=3;old->mainGeneration=46;} // Current healthy: no repair.
   if(variant==3)repair.busy=true;
   if(variant==4)repair.commandBusy=true;
   if(variant==5)repair.pendingHttpWrite=true;
   if(variant==6)repair.httpWriteRunning=true;
   if(variant==7)repair.startJob.on=true;
   if(variant==8)repair.setup=true;
   if(variant==9)repair.networkBusy=true;
   if(variant==10)repair.selfId=9;
   if(variant==11)repair.mainOwnershipReady=false;
   if(variant==12){repair.gameDescriptor.id=(uint64_t(3)<<56)|(uint64_t(46)<<24)|1;repair.gameDescriptor.match=7;repair.gameDescriptor.participants=1;assert(repair.gameDescriptor.valid());}
   repair.serviceMetadataRecovery(101);
   if(variant<2){
     assert(repair.commands.pendingFor(t)&&!repair.commands.pendingFor(gunMac(9)));
     assert(repair.commands.next(101,out)&&out.to==t&&out.packet.idMessage==MainClaim);
     assert(out.packet.value==3&&out.packet.term==46&&out.packet.session()==(kMainLeaseTag|kMainMature));
     assert(repair.commands.next(351,out)&&out.to==t&&out.packet.idMessage==kMetadataRequest);
   }else assert(!repair.commands.pendingFor(t)&&!repair.commands.pendingFor(gunMac(9)));
   assert(old->lastSeen==beforeSeen&&old->mainPlayer==(variant==2?3:9)&&old->mainGeneration==(variant==2?46:45));
   assert(old->lowPowerKnown()&&old->lowPower()&&old->powerTicket()==123);
 }
}
`});execFileSync('.build/test_metadata_power_recovery');
});
test('target resync reports its original saved power scope without committing, renaming or synthetic Off',()=>{
  const source=readFileSync('plastron/plastron.ino','utf8'),handler=block(source,'if(event.packet.idMessage==lasergame::kMetadataRequest)');
  mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_target_power_resync','-'],{input:`
#include <cassert>
#include <vector>
#include "kit_control.h"
#include "radio_reports.h"
using namespace lasergame;
MainRole mainRole;LowPowerState lowPowerState;uint32_t reportBoot=100,now=100;
struct{unsigned count=0;void reconnect(uint8_t,uint32_t){++count;}}metadataDelivery;
struct{void mark(uint8_t id,uint32_t){assert(id==1);}}reports;
struct{std::vector<Packet> packets;void send(const Mac& mac,const Packet& p){assert(mac==gunMac(9));packets.push_back(p);}}radio;
void targetHealth(uint32_t){}
struct Event{Mac from;Packet packet;};
void receive(const Event& event){for(unsigned once=0;once<1;++once){${handler}}}
int main(){mainRole.id=9;mainRole.generation=45;lowPowerState.valid=true;lowPowerState.main=9;lowPowerState.generation=44;lowPowerState.ticket=123;lowPowerState.on=true;
 Event query{gunMac(9),Packet(kMetadataRequest,0)};query.packet.term=100;
 receive(query);assert(radio.packets.size()==1);const auto report=radio.packets[0];
 assert(report.idMessage==kLowPowerReport&&report.value==((123u<<8)|1)&&report.term==44&&report.session()==(kLowPowerScope|9));
 assert(lowPowerState.generation==44&&lowPowerState.ticket==123&&lowPowerState.on); // Never upgrades a stale receipt.
 lowPowerState.valid=false;receive(query);assert(radio.packets.size()==1);
 lowPowerState.valid=true;query.packet.term=99;receive(query);assert(radio.packets.size()==1);
}
`});execFileSync('.build/test_target_power_resync');
});
