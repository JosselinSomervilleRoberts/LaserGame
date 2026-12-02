import {test} from 'node:test';
import {execFileSync} from 'node:child_process';
import {mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
test('common registry has48 boards but only15 gun states; copies/moves own their pointers and targets have read-only empty state',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_compact_registry48','-'],{input:`
#include <cassert>
#include <cstdio>
#include <type_traits>
#include <utility>
#include "fleet.h"
using namespace lasergame;
static_assert(Fleet::kCapacity==48,"Registry capacity lost");
static_assert(sizeof(Device)<=104,"Common registry grew");
static_assert(sizeof(GunData)<=92,"Gun state grew");
static_assert(sizeof(Fleet)<=6960,"Compact fleet RAM regression");
static_assert(std::is_same<decltype(std::declval<const Device&>().gun()),const GunData&>::value,"Target reads must not expose writable dummy state");
Mac target(uint8_t id){Mac m=gunMac(1);m.bytes[4]=0x50;m.bytes[5]=id;return m;}
void assign(Fleet& destination,const Fleet& source){destination=source;}
Fleet returned(){Fleet f;f.receive(gunMac(15),Packet(Telemetry,0),100);f.find(gunMac(15))->gun().score=987;return f;}
int main(){
  Fleet f;for(uint8_t id=1;id<=15;++id){f.receive(gunMac(id),Packet(Telemetry,0),100);auto* d=f.find(gunMac(id));assert(d&&d->gunData==&f.guns[id-1]);d->gun().score=id*10;}
  for(uint8_t id=1;id<=33;++id){f.receive(target(id),Packet(Telemetry,32),100);assert(f.find(target(id))&&!f.find(target(id))->gunData);}
  const Fleet& cf=f;for(uint8_t id=1;id<=33;++id){const auto* d=cf.find(target(id));assert(d->gun().score==0&&d->gun().friendlyFire&&!d->gun().hasAction&&!d->scoreKnown());}
  auto* d=f.find(gunMac(15));d->gun().hasScore=d->gun().hasStats=true;d->match=7;d->gun().scoreAt=d->gun().statsAt=100;assert(d->scoreFresh(100));
  Fleet copy=f;for(uint8_t id=1;id<=15;++id){assert(&copy.find(gunMac(id))->gun()!=&f.find(gunMac(id))->gun());assert(copy.find(gunMac(id))->gun().score==id*10);}
  copy.find(gunMac(15))->gun().score=456;assert(d->gun().score==150);
  Fleet moved=std::move(copy);assert(moved.find(gunMac(15))->gun().score==456&&&moved.find(gunMac(15))->gun()!=&copy.find(gunMac(15))->gun());
  Fleet assigned;assigned=std::move(moved);assert(assigned.find(gunMac(15))->gun().score==456&&&assigned.find(gunMac(15))->gun()!=&moved.find(gunMac(15))->gun());
  assign(f,f);assert(d->gun().score==150&&d->gunData==&f.guns[14]);
  Fleet temporary=returned();assert(temporary.find(gunMac(15))->gun().score==987&&temporary.find(gunMac(15))->gunData==&temporary.guns[14]);
  f.receive(target(34),Packet(Telemetry,0),100);assert(f.dropped==1&&!f.find(target(34)));
  f.receive(target(1),Packet(Telemetry,32).inSession(7),101);assert(cf.find(target(1))->gun().score==0&&!cf.find(target(1))->scoreKnown());
  ReportState47 state;
  assert(f.receiveKitScope47(gunMac(15),kitScope47(123,99,1,1,2),state));
  const uint32_t status=teamHue48(15)|0x1f00|(15u<<13)|(99u<<17)|(255u<<24);
  assert(f.receiveKit47(gunMac(15),kitReport47(9,status,(40u<<8)|(8u<<16),100,1,2,32,123,99,0,0,2),200,state));
  assert(d->gun().capacity==40&&d->gun().hasAction&&d->gun().actionRemaining==100);
  assert(f.receiveStats47(gunMac(15),statsReport47(9,-50,5,3,200,201,true,1000),201));
  assert(d->gun().score==-50&&d->gun().kills==5&&d->gun().deaths==3&&d->gun().shots==200&&d->scoreFresh(201));
  Packet rules(RulesStatus,123);rules.inSession(9);rules.term=1;f.receive(gunMac(15),rules,202);
  assert(d->gun().hasRules&&d->gun().rules==123&&d->gun().rulesMatch==9&&d->gun().friendlyFire);
  f.receive(gunMac(15),Packet(NamesRevision,7),203);f.receive(gunMac(15),Packet(NamesRevision,6),204);assert(d->gun().namesRevision==7);
  assert(f.receiveHealth47(target(1),healthReport47(10|(2u<<16),12000|(25u<<16),10,77),204,state));
  const auto* measured=cf.find(target(1));assert(measured->rx==10&&measured->drops==2&&measured->heap==12000&&measured->gap==25&&measured->uptime==10&&!measured->scoreKnown());
  printf("Device=%zu GunData=%zu Fleet=%zu; 48/15, copy/move/rebind and target isolation passed\\n",sizeof(Device),sizeof(GunData),sizeof(Fleet));
}
`});
  const output=execFileSync('.build/test_compact_registry48',{encoding:'utf8'});assert.match(output,/48\/15, copy\/move\/rebind and target isolation passed/);
});
