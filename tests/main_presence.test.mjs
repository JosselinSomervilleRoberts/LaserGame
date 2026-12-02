import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
test('only a fresh current Main claim or authorized telemetry suppresses idle scans',()=>{
  const s=readFileSync(new URL('../lib/LaserGame/network_routes.h',import.meta.url),'utf8');
  const start=s.indexOf('  void observeMain('),end=s.indexOf('\n  void begin(',start);
  const holdStart=s.indexOf('    if(!scanning&&self!=role.id&&seenMain'),holdEnd=s.indexOf('\n    if (!scanning',holdStart);
  assert.ok(start>=0&&end>start&&holdStart>0&&holdEnd>holdStart);
  const hold=s.slice(holdStart,holdEnd).replace('radio.tune(radio.channel);return;','return true;');
  const body=`
#include <cassert>
#include "main_role.h"
using namespace lasergame;
struct Routes{bool scanning=false,seenMain=false;uint8_t self=0,seenMainId=0;uint32_t seenMainTerm=0,lastMainSeen=0;
${s.slice(start,end)}
bool holds(const MainRole& role,uint32_t now){${hold}return false;}
};
int main(){MainRole role;role.id=8;role.generation=5;Routes r;
Packet p(MainClaim,8);p.term=5;
assert(!r.holds(role,100));r.observeMain(gunMac(9),p,role,100);assert(!r.holds(role,100));
r.observeMain(gunMac(8),p,role,100);assert(r.holds(role,5099)&&!r.holds(role,5100));
Packet heartbeat(Telemetry,40u<<16);heartbeat.term=5;r.observeMain(gunMac(9),heartbeat,role,500);assert(r.lastMainSeen==100);
r.observeMain(gunMac(8),heartbeat,role,500);assert(r.holds(role,5499)&&!r.holds(role,5500)&&r.mainFresh(role,5499));
Packet kit(kKitReport47,0);kit.term=999;r.observeMain(gunMac(9),kit,role,600);assert(r.lastMainSeen==500);
r.observeMain(gunMac(8),kit,role,600);assert(r.lastMainSeen==600);
role.generation=6;r.observeMain(gunMac(8),kit,role,650);assert(r.lastMainSeen==600);role.generation=5;
role.generation=6;assert(!r.holds(role,200));p.term=6;r.observeMain(gunMac(8),p,role,200);assert(r.holds(role,200));
r.scanning=true;assert(!r.holds(role,200));r.scanning=false;r.self=8;assert(!r.holds(role,200));
r.self=9;r.observeMain(gunMac(8),p,role,UINT32_MAX-100);assert(r.holds(role,3900)&&!r.holds(role,4900));
}
`;
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});
  const binary=fileURLToPath(new URL('../.build/test_main_presence',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o',binary,'-'],{input:body});execFileSync(binary);
});
