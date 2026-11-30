import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('actual report scheduler staggers startup, respects marks/wrap and bounds ten-second metadata budgets',()=>{
  const gun=readFileSync(new URL('../gun/gun.ino',import.meta.url),'utf8'),target=readFileSync(new URL('../plastron/plastron.ino',import.meta.url),'utf8');
  const gunPeriods=gun.match(/static const uint16_t periods\[21\]\s*=\s*\{([^}]+)\}/)?.[1],targetPeriods=target.match(/static const uint16_t periods\[9\]\s*=\s*\{([^}]+)\}/)?.[1];
  assert.ok(gunPeriods&&targetPeriods);
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});const binary=fileURLToPath(new URL('../.build/test_report_schedule',import.meta.url));const headers=fileURLToPath(new URL('../lib/LaserGame/',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-I'+headers,'-o',binary,'-'],{input:`
#include <cassert>
#include <iostream>
#include "report_schedule.h"
using namespace lasergame;
int main(){
  const uint16_t gunPeriods[21]={${gunPeriods}},targetPeriods[9]={${targetPeriods}};
  for(uint8_t seed=0;seed<9;++seed){ReportSchedule<21> schedule;schedule.begin(seed,1000);uint8_t slot=255;const uint32_t offset=(seed%17)*17;assert(offset==0?schedule.next(gunPeriods,1000,slot):!schedule.next(gunPeriods,1000+offset-1,slot));if(offset)assert(schedule.next(gunPeriods,1000+offset,slot)&&slot==0);}
  ReportSchedule<1> marked;const uint16_t one[1]={750};marked.begin(8,0);marked.mark(255,0);marked.mark(0,100);uint8_t slot=255;assert(!marked.next(one,849,slot)&&marked.next(one,850,slot)&&slot==0);
  ReportSchedule<2> wrap;const uint16_t two[2]={750,1000};const uint32_t start=UINT32_MAX-100;wrap.begin(1,start);uint32_t first[2]={UINT32_MAX,UINT32_MAX};
  for(uint32_t age=0;age<500;++age)if(wrap.next(two,start+age,slot)){assert(slot<2);if(first[slot]==UINT32_MAX)first[slot]=age;}assert(first[0]==17&&first[1]==137);
  int gunCount=0,targetCount=0;ReportSchedule<21> guns;ReportSchedule<9> targets;guns.begin(1,0);targets.begin(1,0);uint32_t lastGun[21]={},lastTarget[9]={};bool seenGun[21]={},seenTarget[9]={};
  for(uint32_t now=0;now<=10000;now+=4){
    if(guns.next(gunPeriods,now,slot)){assert(slot<21);if(seenGun[slot])assert(uint32_t(now-lastGun[slot])>=gunPeriods[slot]);lastGun[slot]=now;seenGun[slot]=true;if(slot!=1&&slot!=2&&slot!=9)++gunCount;}
    if(targets.next(targetPeriods,now,slot)){assert(slot<9);if(seenTarget[slot])assert(uint32_t(now-lastTarget[slot])>=targetPeriods[slot]);lastTarget[slot]=now;seenTarget[slot]=true;++targetCount;}
  }
  assert(gunCount<=95&&targetCount<=45);std::cout<<"10s metadata incl shots/admin/factory/defaults: "<<gunCount<<" gun, "<<targetCount<<" target; excludes link/hit/control traffic\\n";
  ReportSchedule<2> disabled;const uint16_t none[2]={0,0};disabled.begin(0,0);assert(!disabled.next(none,UINT32_MAX,slot));
}
`});
  execFileSync(binary);
});
