import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('actual report scheduler staggers startup, respects marks/wrap and bounds ten-second metadata budgets',()=>{
  const gun=readFileSync(new URL('../gun/gun.ino',import.meta.url),'utf8'),target=readFileSync(new URL('../plastron/plastron.ino',import.meta.url),'utf8');
  const gunPeriods=gun.match(/const uint16_t periods\[3\]\s*=\s*\{([^}]+)\}/)?.[1],targetPeriods=target.match(/const uint16_t periods\[9\]\s*=\s*\{([^}]+)\}/)?.[1];
  assert.ok(gunPeriods&&targetPeriods);
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});const binary=fileURLToPath(new URL('../.build/test_report_schedule',import.meta.url));const headers=fileURLToPath(new URL('../lib/LaserGame/',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-I'+headers,'-o',binary,'-'],{input:`
#include <cassert>
#include <iostream>
#include "report_schedule.h"
#include "report_delivery.h"
using namespace lasergame;
int main(){
  bool started=true;
  struct Power{bool on=false;};Power lowPowerState;struct{Power lowPowerState;}fieldConsole;
  const uint16_t gunPeriods[3]={${gunPeriods}},targetPeriods[9]={${targetPeriods}};
  assert(gunPeriods[0]==750&&gunPeriods[1]==10000&&gunPeriods[2]==1000);
  assert(targetPeriods[0]==750&&targetPeriods[1]==10000);
  started=false;const uint16_t idleGun[3]={${gunPeriods}};assert(idleGun[2]==30000&&targetPeriods[2]==30000);
  lowPowerState.on=fieldConsole.lowPowerState.on=true;
  const uint16_t lowGun[3]={${gunPeriods}},lowTarget[9]={${targetPeriods}};
  assert(lowGun[0]==3000&&lowGun[1]==30000&&lowTarget[0]==3000&&lowTarget[1]==30000);
  for(uint8_t seed=0;seed<15;++seed){ReportSchedule<3> schedule;schedule.begin(seed,1000);uint8_t slot=255;const uint32_t offset=(seed%17)*17;assert(offset==0?schedule.next(gunPeriods,1000,slot):!schedule.next(gunPeriods,1000+offset-1,slot));if(offset)assert(schedule.next(gunPeriods,1000+offset,slot)&&slot==0);}
  ReportSchedule<1> marked;const uint16_t one[1]={750};marked.begin(8,0);marked.mark(255,0);marked.mark(0,100);uint8_t slot=255;assert(!marked.next(one,849,slot)&&marked.next(one,850,slot)&&slot==0);
  ReportSchedule<2> wrap;const uint16_t two[2]={750,1000};const uint32_t start=UINT32_MAX-100;wrap.begin(1,start);uint32_t first[2]={UINT32_MAX,UINT32_MAX};
  for(uint32_t age=0;age<500;++age)if(wrap.next(two,start+age,slot)){assert(slot<2);if(first[slot]==UINT32_MAX)first[slot]=age;}assert(first[0]==17&&first[1]==137);
  int gunCount=0,targetCount=0;ReportSchedule<3> guns;ReportSchedule<9> targets;guns.begin(1,0);targets.begin(1,0);uint32_t lastGun[3]={},lastTarget[9]={};bool seenGun[3]={},seenTarget[9]={};
  MetadataDelivery<18> gunDelivery;MetadataDelivery<9> targetDelivery;gunDelivery.scope(1,0);targetDelivery.scope(1,0);
  gunDelivery.reconnect(1,0,456);targetDelivery.reconnect(1,0,456);
  for(uint32_t now=0;now<=10000;now+=4){
    if(guns.next(gunPeriods,now,slot)){assert(slot<3);if(seenGun[slot])assert(uint32_t(now-lastGun[slot])>=(gunPeriods[slot]>5000?5000:gunPeriods[slot]));lastGun[slot]=now;seenGun[slot]=true;
      if(slot==0||slot==1)++gunCount;else if(slot!=2){RadioReport report;report.packet=Packet(200+slot,1);if(gunDelivery.next(slot,report,now)){++gunCount;assert(gunDelivery.acknowledge(gunMac(1),metadataAck(report,123,456),123));}}}
    if(targets.next(targetPeriods,now,slot)){assert(slot<9);if(seenTarget[slot])assert(uint32_t(now-lastTarget[slot])>=(targetPeriods[slot]>5000?5000:targetPeriods[slot]));lastTarget[slot]=now;seenTarget[slot]=true;
      if(slot==0||slot==1)++targetCount;else{RadioReport report;report.packet=Packet(200+slot,1);if(targetDelivery.next(slot,report,now)){++targetCount;assert(targetDelivery.acknowledge(gunMac(1),metadataAck(report,123,456),123));}}}
  }
  assert(gunCount<=95&&targetCount<=45);std::cout<<"10s metadata incl shots/admin/factory/defaults: "<<gunCount<<" gun, "<<targetCount<<" target; excludes link/hit/control traffic\\n";
  ReportSchedule<2> disabled;const uint16_t none[2]={0,0};disabled.begin(0,0);assert(!disabled.next(none,UINT32_MAX,slot));
  ReportSchedule<1> immutable;const uint16_t slow[1]={30000};immutable.begin(0,0);immutable.mark(0,0);
  assert(immutable.next(slow,5000,slot)&&immutable.next(slow,10000,slot)&&immutable.next(slow,15000,slot));
  assert(!immutable.next(slow,20000,slot)&&!immutable.next(slow,44999,slot)&&immutable.next(slow,45000,slot));
}
`});
  execFileSync(binary);
});
