import {test} from 'node:test';
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

test('compact diagnostic clocks preserve freshness, history and ordering across both timer wraps',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_diagnostic_time48','-'],{input:`
#include <cassert>
#include <initializer_list>
#include "fleet.h"
using namespace lasergame;
Mac target(uint8_t id){Mac m=gunMac(1);m.bytes[4]=0x50;m.bytes[5]=id;return m;}
void present(Fleet& f,const Mac& m,uint32_t now){f.receive(m,Packet(Telemetry,0),now);}
bool fresh(const Fleet& f,const ReportState47& s,const Device& d,MeasurementKind48 kind,uint32_t now){
  return f.measurementFresh47(s,d,kind,now);
}
int main(){
  const auto diag=MeasurementKind48::Diagnostics,res=MeasurementKind48::Resources,up=MeasurementKind48::Uptime;
  // Independent legacy samples expire at exactly four seconds. Continued
  // presence/uptime must invalidate old diagnostics before their 16-bit alias.
  for(uint32_t start: {100u,65500u,UINT32_MAX-2000u}){
    Fleet f;ReportState47 s;const Mac m=target(1);present(f,m,start);
    auto* d=f.find(m);assert(d&&!fresh(f,s,*d,diag,start)&&!d->hasDiagnostics);
    f.receive(m,Packet(Diagnostics,3u|(2u<<16)),start);
    f.receive(m,Packet(Resources,12000u|(25u<<16)),start);
    f.receive(m,Packet(Uptime,100),start);
    present(f,m,start+3999);assert(fresh(f,s,*d,diag,start+3999));
    present(f,m,start+4000);assert(!fresh(f,s,*d,diag,start+4000));
    for(uint32_t age=5000;age<=66000;age+=1000){
      present(f,m,start+age);f.receive(m,Packet(Uptime,100+age/1000),start+age);
      assert(!fresh(f,s,*d,diag,start+age)&&!fresh(f,s,*d,res,start+age));
      assert(fresh(f,s,*d,up,start+age));
    }
    assert(!d->diagnosticsValid&&!d->resourcesValid&&d->uptimeValid);
    assert(d->hasDiagnostics&&d->hasResources&&d->hasUptime&&d->rx==3&&d->drops==2&&d->heap==12000&&d->gap==25);
    // A real new sample, including at a compact timestamp of zero, restores
    // only its own freshness. Malformed packets cannot do so.
    const uint32_t newAt=(start+131071u)&0xffff0000u;
    present(f,m,newAt);f.receive(m,Packet(Resources,13000),newAt);
    assert(d->resourcesAt==0&&fresh(f,s,*d,res,newAt)&&!fresh(f,s,*d,diag,newAt));
    Packet bad(Diagnostics,9);bad.reserved[0]=0;f.receive(m,bad,newAt+1);
    assert(!fresh(f,s,*d,diag,newAt+1)&&d->rx==3);
  }
  // No receive/expiry pass for an entire compact wrap: the full-width
  // presence guard rejects the alias, and return clears validity first.
  for(uint32_t start: {100u,UINT32_MAX-1000u}){
    Fleet f;ReportState47 s;const Mac m=target(2);present(f,m,start);
    f.receive(m,Packet(Diagnostics,7),start);auto* d=f.find(m);
    assert(!fresh(f,s,*d,diag,start+65536));
    present(f,m,start+65536);assert(d->statusFresh(start+65536));
    assert(!d->diagnosticsValid&&d->hasDiagnostics&&d->rx==7&&!fresh(f,s,*d,diag,start+65536));
    f.receive(m,Packet(Firmware,408),start+65537);assert(!fresh(f,s,*d,diag,start+65537));
  }
  // Current ten-second health samples remain atomic/fresh for twelve seconds;
  // expiry retains source-uptime ordering so duplicates cannot restart age.
  for(uint32_t start: {65000u,UINT32_MAX-5000u}){
    Fleet f;ReportState47 s;const Mac m=target(3);present(f,m,start);
    const auto h=healthReport47(4u|(3u<<16),14000u|(26u<<16),100,41);
    assert(f.receiveHealth47(m,h,start,s));auto* d=f.find(m);
    for(uint32_t age=1000;age<=11000;age+=1000){present(f,m,start+age);assert(fresh(f,s,*d,diag,start+age));}
    present(f,m,start+11999);
    assert(fresh(f,s,*d,diag,start+11999)&&fresh(f,s,*d,res,start+11999)&&fresh(f,s,*d,up,start+11999));
    present(f,m,start+12000);assert(!fresh(f,s,*d,diag,start+12000)&&!d->diagnosticsValid&&d->hasUptime);
    const uint16_t at=d->uptimeAt;
    assert(!f.receiveHealth47(m,h,start+12001,s)&&d->uptimeAt==at);
    assert(!f.receiveHealth47(m,healthReport47(9,15000,99,41),start+12001,s)&&d->rx==4);
    assert(f.receiveHealth47(m,healthReport47(5,15000,110,41),start+12002,s));
    assert(fresh(f,s,*d,diag,start+12002)&&d->rx==5);
    present(f,m,start+22002);assert(f.receiveHealth47(m,healthReport47(6,16000,120,41),start+22002,s));
    assert(fresh(f,s,*d,diag,start+22002)&&fresh(f,s,*d,res,start+22002)&&fresh(f,s,*d,up,start+22002));
    assert(f.receiveHealth47(m,healthReport47(8,17000,1,42),start+22003,s));
    f.receive(m,Packet(Capabilities,15),start+22004);
    assert(!f.receiveHealth47(m,h,start+22005,s)&&d->capabilities==15&&d->rx==8);
    present(f,m,start+87539);assert(!fresh(f,s,*d,diag,start+87539)&&d->hasUptime);
    assert(!f.receiveHealth47(m,healthReport47(8,17000,1,42),start+87540,s));
    assert(!d->diagnosticsValid&&d->rx==8);
  }
  // Forwarded target presence is older than the newly received measurement;
  // sample age cannot be computed by subtracting it from lastSeen.
  Fleet f;ReportState47 s;assert(f.receiveKitScope47(gunMac(1),kitScope47(7,99,1,11,12),s));
  auto k=kitReport47(7,0x300,40u<<8,0,11,12,64,7,99,12,4,2);
  assert(f.receiveKit47(gunMac(1),k,70000,s));auto* t=f.find(target(11));assert(t&&t->lastSeen==67000);
  auto h=healthReport47(3,14000,10,42,11);profileWrite32(h.extra+8,99);
  assert(f.receiveHealth47(gunMac(1),h,70001,s));
  assert(fresh(f,s,*t,diag,70001)&&fresh(f,s,*t,res,70001)&&fresh(f,s,*t,up,70001));
  const Fleet copied=f;const auto* ct=copied.find(target(11));assert(ct&&fresh(copied,s,*ct,diag,70001));
}
`});
  execFileSync('.build/test_diagnostic_time48');
});
test('gun refreshes its serviced clock after local metadata and persistence before observing packets and own samples',()=>{
  const gun=readFileSync('gun/gun.ino','utf8');
  const start=gun.indexOf('void verifierConnexion() {'),end=gun.indexOf('void drawHold(',start),loop=gun.slice(start,end);
  assert.match(loop,/uint32_t now = millis\(\);/);assert.doesNotMatch(loop,/const uint32_t now = millis\(\);/);
  const receive=loop.indexOf('while (processed++ < 16 && radio.pop(event))');
  assert.match(loop.slice(receive,loop.indexOf('fieldConsole.observe(event, now)',receive)),/now = millis\(\);/);
  assert.match(loop.slice(loop.indexOf('if (changed) lasergame::commitStorage();'),loop.indexOf('const uint32_t liveStatus')),/now = millis\(\);/);
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_local_time49','-'],{input:`
#include <cassert>
#include <initializer_list>
#include "fleet.h"
using namespace lasergame;
int main(){for(uint32_t start:{1000u,65530u,UINT32_MAX-1000u}){
 Fleet f;ReportState47 state;const auto self=gunMac(1);f.receive(self,Packet(Telemetry,0),start);
 assert(f.receiveHealth47(self,healthReport47(7,15000,10,41),start,state));
 for(uint32_t step=0;step<3000;++step){
   const uint32_t publishedAt=start+step+1;f.receive(self,Packet(Firmware,408),publishedAt);
   // The serviced producer now resamples after the metadata publication.
   f.receive(self,Packet(Telemetry,0),publishedAt);
   const auto* d=f.find(self);assert(d&&d->onlineSince==start);
   assert(f.measurementFresh47(state,*d,MeasurementKind48::Resources,publishedAt));
 }
 assert(f.find(self)->readyForMain(1,12,start+3000));
}}
`});execFileSync('.build/test_local_time49');
});
