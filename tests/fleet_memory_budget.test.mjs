import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync} from 'node:fs';

test('48-device registry keeps every identity and diagnostic inside its fixed RAM budget',()=>{
  mkdirSync('.build',{recursive:true});
  const output=execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_fleet_memory_budget','-'],{input:`
#include <cassert>
#include <cstdio>
#include "fleet.h"
using namespace lasergame;
static_assert(Fleet::kCapacity==48,"Keep the full equipment registry");
static_assert(sizeof(Device)<=96,"Common device flag/padding regression increases fleet RAM");
static_assert(sizeof(GunData)<=92,"Gun-only observation RAM regression");
static_assert(sizeof(MetadataReceiver42)<=24,"Metadata padding regression");
static_assert(sizeof(Fleet)<=6456,"Fleet RAM regression: only the eight-byte test knowledge mask may grow");
Mac target(uint8_t id){Mac m=gunMac(1);m.bytes[4]=0x50;m.bytes[5]=id;return m;}
int main(){
 Fleet fleet;const uint32_t now=UINT32_MAX-1000;
 for(uint8_t slot=0;slot<45;++slot){
  const Mac mac=slot<15?gunMac(slot+1):target(slot-14);
  const uint32_t status=slot<15?uint32_t(slot+1):uint32_t(slot%8)*32;
  fleet.receive(mac,Packet(Telemetry,status),now);
  fleet.receive(mac,Packet(Firmware,406),now);
  const auto* device=fleet.find(mac);
  assert(device&&device->online(now)&&device->firmware==406&&device->status==status);
  // The metadata assembly is independent for all 45 senders, not one scratch
  // buffer shared across interleaved begin/end packets.
  HardwareMetadata42 metadata;const uint8_t factory[]={0xf4,0xcf,0xa2,1,2,uint8_t(slot+1)};
  metadata.factory=Mac(factory);metadata.known=true;
  if(slot>=15){metadata.sibling=slot%2?uint8_t(slot-13):uint8_t(slot-15);metadata.position=slot%2?1:2;}
  assert(metadata.valid(mac));Packet begin;assert(metadata.packet(0,begin));fleet.receive(mac,begin,now);
 }
 for(uint8_t slot=0;slot<45;++slot){
  const Mac mac=slot<15?gunMac(slot+1):target(slot-14);
  HardwareMetadata42 metadata;const uint8_t factory[]={0xf4,0xcf,0xa2,1,2,uint8_t(slot+1)};
  metadata.factory=Mac(factory);metadata.known=true;
  if(slot>=15){metadata.sibling=slot%2?uint8_t(slot-13):uint8_t(slot-15);metadata.position=slot%2?1:2;}
  Packet end;assert(metadata.packet(1,end));fleet.receive(mac,end,now+1);
  const auto* device=fleet.find(mac);assert(device&&device->metadata.value.known&&device->metadata.value.factory==metadata.factory);
  assert(device->online(500));assert(!device->online(3000)); // Wrap-safe presence, no erased identity.
  assert(fleet.find(mac)->firmware==406);
 }
 for(uint8_t id=31;id<=33;++id)fleet.receive(target(id),Packet(Telemetry,0),now+2);
 fleet.receive(target(34),Packet(Telemetry,0),now+2);assert(fleet.dropped==1&&!fleet.find(target(34)));
 for(uint8_t id=1;id<=30;++id)assert(fleet.find(target(id)));
 printf("Device=%zu Fleet=%zu Metadata=%zu",sizeof(Device),sizeof(Fleet),sizeof(MetadataReceiver42));
}
`});
  assert.ok(output.length===0);
  assert.equal(execFileSync('.build/test_fleet_memory_budget',{encoding:'utf8'}),'Device=96 Fleet=6456 Metadata=24');
});
