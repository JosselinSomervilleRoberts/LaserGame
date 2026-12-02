import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
test('compact kit scopes reject reordered state, stale pairing tokens and old health boots without blocking restart',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_protocol_recovery47','-'],{input:`
#include <cassert>
#include <cstdio>
#include <initializer_list>
#include "fleet.h"
#include "settings_wire.h"
using namespace lasergame;
Mac target(uint8_t id){Mac m=gunMac(1);m.bytes[4]=0x50;m.bytes[5]=id;return m;}
RadioReport47 kit(uint32_t sequence,uint32_t token,uint32_t boot,uint16_t match=7,uint8_t front=11,uint8_t back=12){
  return kitReport47(match,0x300,(40u<<8)|(ActionKnown41<<16),1001,front,back,64,token,boot,0,0,sequence);
}
RadioReport47 metadata(uint32_t token,uint32_t boot,uint8_t id=11){
  RadioReport47 r;r.packet=Packet(kTargetMetadata47,token).inSession(id);r.packet.term=boot;
  const Packet inner(Firmware,407);memcpy(r.extra,&inner,12);return r;
}
int main(){
  static_assert(sizeof(RadioReport47)==24,"Report queue budget changed");
  static_assert(sizeof(ReportState47)<=kPlayers*22+sizeof(((ReportState47*)0)->healthBoot47)+
    sizeof(((ReportState47*)0)->retiredHealthBoot47)+4,"Report scopes unexpectedly grew");
  const uint32_t tokenA=0x8000ff11u,tokenB=0x8001ff11u,bootA=100,bootB=101;
  Fleet f;ReportState47 s;auto initial=kit(2,tokenA,bootA);
  assert(!f.receiveKit47(gunMac(1),initial,100,s)); // Missing scope is unknown, never inferred from a kit.
  assert(f.receiveKitScope47(gunMac(1),kitScope47(tokenA,bootA,1,11,12),s));
  assert(f.receiveKit47(gunMac(1),initial,100,s));auto current=kit(6,tokenA,bootA,9);
  assert(f.receiveKit47(gunMac(1),current,200,s));const auto* gun=f.find(gunMac(1));
  assert(gun->match==9&&gun->gun().actionRemaining==1100);
  assert(!f.receiveKit47(gunMac(1),kit(3,tokenA,bootA,7,21,22),300,s));
  assert(!f.receiveKit47(gunMac(1),current,400,s));assert(gun->statusAt==200&&gun->match==9);
  assert(s.kitTargets47[0][0]==11&&s.kitTargets47[0][1]==12);
  const auto oldMetadata=metadata(tokenA,bootA);Mac source;Packet inner;
  assert(f.targetMetadataSource47(gunMac(1),oldMetadata,201,s,source,inner)&&source==target(11));
  assert(f.receiveKitScope47(gunMac(1),kitScope47(tokenB,bootA,8,11,12),s));
  assert(gun->statusAt==200&&!f.targetMetadataSource47(gunMac(1),oldMetadata,202,s,source,inner));
  assert(f.receiveKit47(gunMac(1),kit(9,tokenB,bootA,9),500,s));
  assert(!f.receiveKitScope47(gunMac(1),kitScope47(tokenA,bootA,1,11,12),s));
  assert(!f.receiveKit47(gunMac(1),kit(10,tokenA,bootA,9),501,s)); // Full token, not its shared low 16 bits.
  assert(f.targetMetadataSource47(gunMac(1),metadata(tokenB,bootA),501,s,source,inner));
  assert(!f.targetMetadataSource47(gunMac(2),metadata(tokenB,bootA),501,s,source,inner));
  assert(!f.targetMetadataSource47(gunMac(1),metadata(tokenB,bootB),501,s,source,inner));
  assert(!f.targetMetadataSource47(gunMac(1),metadata(tokenB,bootA,22),501,s,source,inner));
  // Scope can arrive after a higher kit sequence without rewinding that sequence.
  assert(f.receiveKit47(gunMac(1),kit(12,tokenB,bootA,9,21,22),502,s));
  assert(f.receiveKitScope47(gunMac(1),kitScope47(tokenB,bootA,11,21,22),s));
  assert(s.kitSequence47[0]==12&&s.kitTargets47[0][0]==21);
  assert(f.receiveKit47(gunMac(1),kit(13,tokenB,bootA,9,21,22),503,s));
  assert(!f.receiveKitScope47(gunMac(1),kitScope47(tokenB,bootA,8,11,12),s));
  assert(!f.targetMetadataSource47(gunMac(1),metadata(tokenB,bootA),504,s,source,inner));
  // A real new boot accepts a fresh low sequence; delayed old-boot kit/scope cannot follow it.
  assert(f.receiveKitScope47(gunMac(1),kitScope47(tokenB,bootB,1,11,12),s));
  assert(f.receiveKit47(gunMac(1),kit(2,tokenB,bootB,9),600,s));
  assert(!f.receiveKit47(gunMac(1),kit(14,tokenB,bootA,9),601,s));
  assert(!f.receiveKitScope47(gunMac(1),kitScope47(tokenB,bootA,11,21,22),s));
  auto large=kit(0x01010002u,tokenB,bootB,9);assert(f.receiveKit47(gunMac(1),large,602,s)); // Beyond 16-bit and 24-bit gaps.
  assert(f.receiveKitScope47(gunMac(1),kitScope47(tokenB,bootB,1,11,12),s));
  assert(s.kitSequence47[0]==0x01010002u&&!f.receiveKit47(gunMac(1),kit(0x01010001u,tokenB,bootB,9),603,s));
  // Repeated tuples (A -> B -> A) still advance the scope fence, not the live timestamp.
  assert(f.receiveKitScope47(gunMac(1),kitScope47(tokenA,bootB,0x01010003u,11,12),s));
  assert(f.receiveKitScope47(gunMac(1),kitScope47(tokenA,bootB,0x01010004u,11,12),s));
  assert(!f.receiveKitScope47(gunMac(1),kitScope47(tokenB,bootB,0x01010003u,11,12),s));
  assert(gun->statusAt==602);
  Fleet wrap;ReportState47 ws;assert(wrap.receiveKitScope47(gunMac(1),kitScope47(7,99,0xfffffffeu,11,12),ws));
  assert(wrap.receiveKit47(gunMac(1),kit(0xffffffffu,7,99),UINT32_MAX-100,ws));
  assert(wrap.receiveKit47(gunMac(1),kit(1,7,99),49,ws));
  assert(!wrap.receiveKit47(gunMac(1),kit(0xfffffffdu,7,99),50,ws));
  assert(wrap.receiveKitScope47(gunMac(1),kitScope47(8,99,2,11,12),ws));
  assert(wrap.receiveKit47(gunMac(1),kit(3,8,99),51,ws));
  // Target health B -> A, duplicate B, and an expired C cannot clear known capability or refresh samples.
  auto healthA=healthReport47(3,12000,100,41);f.receive(target(11),Packet(Telemetry,256|1024|2048|(1u<<16)),700);
  assert(f.receiveHealth47(target(11),healthA,701,s));auto healthB=healthReport47(4,13000,1,42);
  assert(f.receiveHealth47(target(11),healthB,702,s));Packet caps(Capabilities,15);caps.inSession(1);caps.term=1;f.receive(target(11),caps,703);
  const auto* t=f.find(target(11));const auto healthAt=t->diagnosticsAt;
  assert(!f.receiveHealth47(target(11),healthA,704,s));assert(t->capabilities==15&&f.reportBoot47(s,target(11))==42);
  assert(!f.receiveHealth47(target(11),healthB,705,s)&&t->diagnosticsAt==healthAt);
  auto healthC=healthReport47(5,14000,0,43);assert(!f.receiveHealth47(target(11),healthC,5000,s));
  assert(t->capabilities==15&&f.reportBoot47(s,target(11))==42);
  f.receive(target(11),Packet(Telemetry,256|1024|2048|(1u<<16)),5001);assert(f.receiveHealth47(target(11),healthC,5002,s));
  assert(!f.receiveHealth47(target(11),healthB,5003,s));
  // Uptime wrapping at the millis boundary is new; delayed pre-wrap health is old.
  f.receive(target(12),Packet(Telemetry,512),6000);auto hw=healthReport47(1,10000,UINT32_MAX/1000,88);
  assert(f.receiveHealth47(target(12),hw,6001,s));auto hn=healthReport47(2,10001,0,88);
  assert(f.receiveHealth47(target(12),hn,6002,s));assert(!f.receiveHealth47(target(12),hw,6003,s));
  // Every sequence bit and range/rounding boundary survives the compact wire round trip.
  const uint32_t details=(99u<<8)|(0xfeu<<16)|(7u<<24);uint32_t rng=123;
  for(unsigned i=0;i<10000;++i){rng=rng*1664525u+1013904223u;const uint32_t sequence=rng?rng:1;
    const uint32_t action=i%600001;const uint8_t fa=i%13,ba=(i/13)%13,team=i%kTeams;
    const uint32_t status=teamHue48(team)|(0x1fu<<8)|(uint32_t(team)<<13)|(99u<<17)|(255u<<24);
    auto r=kitReport47(65535,status,details,action,254,253,224,0xffffffffu,0x80000001u,fa,ba,sequence);
    assert(validReport47(r)&&kitStatus47(r)==status&&kitDetails47(r)==details);
    assert(kitAction47(r)==((action+99)/100)*100&&kitAction47(r)-action<100);
    assert(kitSequence47(r)==sequence&&kitToken47(r)==0xffffffffu&&kitBoot47(r)==0x80000001u);
    assert(((kitData47(r)>>24)&15)==((fa+1)/2)*2&&((kitData47(r)>>28)&15)==((ba+1)/2)*2);
    uint8_t bytes[24];r.bytes(bytes);RadioReport47 decoded;assert(decodeReport47(bytes,24,decoded));
    assert(kitSequence47(decoded)==sequence&&kitStatus47(decoded)==status);
  }
  for(unsigned bit=0;bit<32;++bit){auto r=kit(uint32_t(1)<<bit,1,1);assert(kitSequence47(r)==uint32_t(1)<<bit&&validReport47(r));}
  for(uint32_t action: {0u,1u,99u,100u,599999u,600000u}){auto r=kitReport47(7,0,40u<<8,action,0,0,0,0,1);assert(validReport47(r)&&kitAction47(r)==((action+99)/100)*100);}
  auto malformed=kit(2,1,1);kitBits47(malformed,41,13,6001);assert(!validReport47(malformed));
  assert(!validReport47(kit(0,1,1)));assert(!validReport47(kit(1,1,0)));
  printf("Protocol scopes RAM: %zu bytes; 10000 compact round trips, reordering, boot/token and timer-wrap checks passed\\n",sizeof(ReportState47));
}
`});
  const result=execFileSync('.build/test_protocol_recovery47',{encoding:'utf8'});assert.match(result,/10000 compact round trips/);
});
