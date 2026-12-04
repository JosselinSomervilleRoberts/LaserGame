import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
function block(source,marker){const at=source.indexOf(marker);assert.ok(at>=0,marker);let depth=0;for(let end=source.indexOf('{',at);end<source.length;++end){if(source[end]==='{')++depth;if(source[end]==='}'&&!--depth)return source.slice(at,end+1);}assert.fail(marker);}
test('physical gun-only wake receipts remain scoped and revision-ordered through Main monitor telemetry',()=>{
  const source=readFileSync('lib/LaserGame/console.h','utf8');
  const wireStart=source.indexOf('        wire.u8(((device.capabilities&16)'),wireEnd=source.indexOf('\n        wire.u16(flags)',wireStart);assert.ok(wireStart>=0&&wireEnd>wireStart);
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_power_wake_telemetry','-'],{input:`
#include <cassert>
#include <initializer_list>
#include "fleet.h"
#include "kit_control.h"
#include "main_role.h"
#include "settings_wire.h"
using namespace lasergame;
struct Received{Mac from;Packet packet;};
struct CommandResult{uint16_t status;AckCode code;uint32_t revision;};
struct Context {
  Fleet fleet;ReportState reporting;MainRole role;uint8_t selfId=3;
  LowPowerState lowPowerState;uint64_t powerPending=0;uint32_t powerExpected=0,powerScopeGeneration=46;uint8_t powerScopeMain=3;
  bool commandIssued=false;uint8_t commandMain=3;uint32_t commandTerm=46,resetValue=0;CommandResult outcome={0,AckOk,0};
  bool commandPower()const{return commandIssued;}
  void finishCommand(const CommandResult& result,uint32_t){outcome=result;commandIssued=false;}
  Context(){role.id=3;role.generation=46;lowPowerState.main=3;lowPowerState.generation=46;lowPowerState.ticket=100;lowPowerState.on=true;}
  ${block(source,'void syncPowerScope(')}
  void receive(const Received& event,uint32_t now){${block(source,'if(event.packet.idMessage==kLowPowerReport)')}}
  void acknowledge(const Received& event,uint32_t now){${block(source,'if(commandPower()&&selfId==commandMain&&commandIssued&&event.packet.reserved[0]==kProtocolVersion&&')}}
  uint8_t monitorPower(const Device& device,uint32_t now){struct{uint8_t value=0;void u8(uint8_t b){value=b;}}wire;${source.slice(wireStart,wireEnd)}return wire.value;}
  Device* populate(uint8_t gun=1){const auto mac=gunMac(gun);
    assert(fleet.receiveKitScope(mac,kitScope(123,100,1,17,18),reporting));
    assert(fleet.receiveKit(mac,kitReport(7,0x300,40u<<8,0,17,18,64,123,100,0,0,2),1000,reporting));
    fleet.receive(mac,Packet(Firmware,422),1000);Packet cap(Capabilities,31);cap.term=46;cap.inSession(3);fleet.receive(mac,cap,1000);
    auto* d=fleet.find(mac);d->setPowerTicket(100);d->setLowPower(true);return d;
  }
};
Mac target(uint8_t id){Mac m=gunMac(1);m.bytes[4]=0x50;m.bytes[5]=id;return m;}
Packet receipt(uint32_t ticket,bool on=false){Packet p(kLowPowerReport,(ticket<<8)|uint32_t(on));p.term=46;p.inSession(kLowPowerScope|3);return p;}
int main(){
  Context c;auto* gun=c.populate();auto* front=c.fleet.find(target(17));auto* back=c.fleet.find(target(18));assert(front&&back);
  front->setPowerTicket(100);front->setLowPower(true);back->setPowerTicket(100);back->setLowPower(true);
  const uint32_t seen=gun->lastSeen,frontSeen=front->lastSeen;
  c.receive({gunMac(1),receipt(101)},1001);
  assert(gun->powerTicket()==101&&gun->lowPowerKnown()&&!gun->lowPower()&&gun->lastSeen==seen);
  assert((c.monitorPower(*gun,1001)&6)==4); // Readable/packed monitor advertises confirmed normal power.
  assert(front->lowPower()&&back->lowPower()&&front->powerTicket()==100&&front->lastSeen==frontSeen&&c.lowPowerState.on);
  for(auto old:{receipt(100,true),receipt(101,true)})c.receive({gunMac(1),old},1002);
  assert(!gun->lowPower()&&gun->powerTicket()==101); // Lost/reordered old On never undoes the wake.
  for(unsigned invalid=0;invalid<5;++invalid){auto p=receipt(102);Mac from=gunMac(1);
    if(invalid==0)p.term=45;if(invalid==1)p.inSession(kLowPowerScope|9);if(invalid==2)p.reserved[0]=4;
    if(invalid==3)p.value|=2;if(invalid==4)from=gunMac(15);
    c.receive({from,p},1003);assert(gun->powerTicket()==101&&!gun->lowPower()&&gun->lastSeen==seen);
  }
  Context absent;absent.receive({gunMac(1),receipt(101)},1000);assert(!absent.fleet.find(gunMac(1))); // A receipt cannot create presence.
  Context stale;auto* expired=stale.populate();stale.receive({gunMac(1),receipt(101)},12000);assert(expired->lowPower()&&expired->powerTicket()==100);
  assert(stale.fleet.receiveKit(gunMac(1),kitReport(7,0x300,40u<<8,0,17,18,64,123,100,0,0,3),12001,stale.reporting));
  stale.receive({gunMac(1),receipt(101)},12002);assert(!expired->lowPower()&&expired->lastSeen==12001);
  Context self;auto* main=self.populate(3);self.lowPowerState.on=false;self.lowPowerState.ticket=101;self.powerExpected=101u<<8;
  self.receive({gunMac(3),receipt(101)},1001);assert(!main->lowPower()&&main->lowPowerKnown()&&!self.lowPowerState.on&&main->lastSeen==1000);
  Context concurrent;auto* selected=concurrent.populate();selected->setPowerTicket(102);selected->setLowPower(true,false);
  concurrent.powerPending=uint64_t(1)<<uint8_t(selected-concurrent.fleet.devices);concurrent.powerExpected=(102u<<8)|1;
  concurrent.receive({gunMac(1),receipt(101)},1001);assert(selected->powerTicket()==102&&!selected->lowPowerKnown()&&concurrent.powerPending);
  concurrent.receive({gunMac(1),receipt(103)},1002);assert(selected->powerTicket()==103&&selected->lowPowerKnown()&&!selected->lowPower()&&concurrent.powerPending);
  // A newer local wake is truthful Off but cannot falsely complete a pending Main On job.
  Context collision;auto* same=collision.populate();same->setPowerTicket(101);same->setLowPower(true,false);
  collision.powerPending=uint64_t(1)<<uint8_t(same-collision.fleet.devices);collision.powerExpected=(101u<<8)|1;
  collision.receive({gunMac(1),receipt(101)},1001);
  assert(!same->lowPower()&&same->lowPowerKnown()&&same->powerTicket()==101&&collision.powerPending);
  assert((collision.monitorPower(*same,1001)&6)==4&&same->lastSeen==1000);
  collision.receive({gunMac(1),receipt(101)},1002);assert(!same->lowPower()&&same->powerTicket()==101&&same->lastSeen==1000);
  collision.commandIssued=true;collision.resetValue=collision.powerExpected;
  Packet late(kLowPowerAck,(101u<<8)|1);late.term=46;late.inSession(AckOk);
  collision.acknowledge({gunMac(1),late},1003);
  assert(collision.outcome.status==409&&collision.outcome.code==AckConflict&&!same->lowPower()&&same->lowPowerKnown()&&collision.powerPending);
  Context lost;auto* waiting=lost.populate();waiting->setPowerTicket(101);waiting->setLowPower(true,false);
  lost.receive({gunMac(1),receipt(100,true)},1001);assert(!waiting->lowPowerKnown());
  assert(lost.fleet.receiveKit(gunMac(1),kitReport(7,0x300,40u<<8,0,17,18,64,123,100,0,0,3),4000,lost.reporting));
  assert(!waiting->lowPowerKnown()&&waiting->powerTicket()==101); // Fresh heartbeat is not a missing wake receipt.
  lost.receive({gunMac(1),receipt(101)},4001);assert(waiting->lowPowerKnown()&&!waiting->lowPower()&&waiting->lastSeen==4000);
  Context metadata;auto* unknown=metadata.populate();unknown->firmware=0;metadata.receive({gunMac(1),receipt(101)},1001);assert(unknown->lowPower());
  metadata.fleet.receive(gunMac(1),Packet(Firmware,422),1002);
  assert(metadata.fleet.receiveKit(gunMac(1),kitReport(7,0x300,40u<<8,0,17,18,64,123,100,0,0,3),1003,metadata.reporting));
  metadata.receive({gunMac(1),receipt(101)},1004);assert(unknown->lowPowerKnown()&&!unknown->lowPower()&&unknown->lastSeen==1003);
  Context reboot;auto* restarted=reboot.populate();
  assert(reboot.fleet.receiveKitScope(gunMac(1),kitScope(123,200,1,17,18),reboot.reporting));
  assert(!restarted->firmware&&!restarted->lowPowerKnown());
  assert(!reboot.fleet.receiveKit(gunMac(1),kitReport(7,0x300,40u<<8,0,17,18,64,123,100,0,0,3),2000,reboot.reporting));
  assert(reboot.fleet.receiveKit(gunMac(1),kitReport(7,0x300,40u<<8,0,17,18,64,123,200,0,0,2),2001,reboot.reporting));
  reboot.receive({gunMac(1),receipt(101)},2002);assert(!restarted->lowPowerKnown());
  reboot.fleet.receive(gunMac(1),Packet(Firmware,422),2003);const auto reportedAt=restarted->lastSeen;
  reboot.receive({gunMac(1),receipt(101)},2004);
  assert(restarted->lowPowerKnown()&&!restarted->lowPower()&&restarted->lastSeen==reportedAt&&restarted->statusAt==2001);
}
`});execFileSync('.build/test_power_wake_telemetry');
});
