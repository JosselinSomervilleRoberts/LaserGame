import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

test('Main leases yield returning owners, elect only after ten seconds and freeze active games/updates',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_main_lease410','-'],{input:`
#include <cassert>
#include "main_lease.h"
using namespace lasergame;
Packet claim(uint8_t id,uint32_t epoch,uint8_t flags=1){Packet p(MainClaim,id);p.term=epoch;p.inSession(kMainLeaseTag|flags);return p;}
MainRole role(uint8_t id,uint32_t epoch){MainRole r;r.id=id;r.generation=epoch;r.dirty=r.explicitClaim=false;return r;}
void commit(MainLease& lease,MainRole& r,uint8_t self,uint32_t now){r.dirty=false;lease.committed(self,r,now);}
int main(){
 {auto r=role(9,10);MainLease l;l.begin(r,100);assert(!l.selfReady(9,r));
  assert(l.claim(gunMac(7),claim(7,13),9,r,200,false)==MainLease::Follow);commit(l,r,9,200);
  assert(r.id==7&&r.generation==13&&!l.selfReady(9,r));
  assert(l.tick(9,r,5000,false)==MainLease::None);l.kit(7,9000);
  assert(l.tick(9,r,18000,false)==MainLease::None);}
 {auto r=role(7,13);MainLease l;l.begin(r,0);assert(l.tick(7,r,9999,false)==MainLease::None);
  assert(l.tick(7,r,10000,false)==MainLease::Activate);assert(l.selfReady(7,r)&&r.generation==13);
  auto stale=claim(9,69,0);assert(l.claim(gunMac(9),stale,7,r,13000,false)==MainLease::Renew);commit(l,r,7,13000);
  assert(r.id==7&&r.generation==70);assert(l.claim(gunMac(9),stale,7,r,14000,false)==MainLease::None&&r.generation==70);}
 {auto r=role(9,69);MainLease l;l.begin(r,0);
  assert(l.claim(gunMac(7),claim(7,13),9,r,100,false)==MainLease::None&&!l.selfReady(9,r));
  Mac dest;Packet p;assert(l.nextProbe(100,123,false,dest,p)&&dest==gunMac(7)&&p.value==69);
  assert(!l.nextProbe(200,123,false,dest,p));assert(l.nextProbe(350,123,false,dest,p));assert(l.nextProbe(600,123,false,dest,p));
  assert(!l.nextProbe(1000,123,false,dest,p));assert(l.nextProbe(5600,123,false,dest,p));
  assert(l.claim(gunMac(7),claim(7,70),9,r,5700,false)==MainLease::Follow);commit(l,r,9,5700);assert(r.id==7&&r.generation==70);}
 {auto r=role(7,13);MainLease l;l.begin(r,0);l.tick(7,r,10000,false);
  const auto epoch=r.generation;assert(l.claim(gunMac(9),claim(9,70),7,r,12000,true)==MainLease::None&&r.id==7&&r.generation==epoch);
  Packet p(kMainProbe,69);p.term=123;p.inSession(kMainProbeScope);
  assert(l.probe(gunMac(9),p,7,r,13000,true)==MainLease::None&&r.generation==epoch);
  assert(l.probe(gunMac(9),p,7,r,14000,false)==MainLease::Renew);commit(l,r,7,14000);assert(r.id==7&&r.generation==70);}
 {auto r=role(7,13);MainLease l;l.begin(r,0);l.claim(gunMac(7),claim(7,13,3),1,r,100,false);
  assert(l.tick(1,r,20000,false)==MainLease::None);assert(l.claim(gunMac(2),claim(2,14,0),1,r,21000,false)==MainLease::None);
  assert(l.tick(1,r,180100,false)==MainLease::Renew&&r.id==1&&r.generation==15);}
 {auto r=role(9,69);MainLease l;l.begin(r,0);l.claim(gunMac(7),claim(7,13,3),9,r,100,true);
  assert(l.tick(9,r,30000,true)==MainLease::None&&!l.selfReady(9,r));}
 {auto r=role(7,13);MainLease l;l.begin(r,0);assert(l.tick(1,r,9999,false)==MainLease::None);
  assert(l.tick(1,r,10000,false)==MainLease::Renew);commit(l,r,1,10000);assert(r.id==1&&r.generation==14);
  auto other=role(7,13);MainLease waiting;waiting.begin(other,0);assert(waiting.tick(15,other,11749,false)==MainLease::None);
  waiting.claim(gunMac(1),claim(1,14,0),15,other,10010,false);commit(waiting,other,15,10010);
  assert(waiting.tick(15,other,13000,false)==MainLease::None&&other.id==1);}
 {auto r=role(7,13);MainLease l;l.begin(r,0);l.tick(7,r,10000,false);
  assert(l.claim(gunMac(9),claim(9,14,5),7,r,12000,false)==MainLease::Follow);commit(l,r,7,12000);assert(r.id==9&&r.generation==14);
  assert(l.claim(gunMac(2),claim(2,15,5),7,r,12001,true)==MainLease::None&&r.id==9);}
 {auto r=role(7,13);MainLease l;l.begin(r,0);l.claim(gunMac(7),claim(7,13),1,r,100,false);
  Packet redirected=claim(9,14);assert(l.claim(gunMac(7),redirected,1,r,20000,false)==MainLease::None);
  assert(l.tick(1,r,20001,false)==MainLease::None);assert(l.tick(1,r,29999,false)==MainLease::None);
  l.claim(gunMac(9),claim(9,14),1,r,22000,false);commit(l,r,1,22000);assert(r.id==9);}
 {auto r=role(7,13);MainLease l;const uint32_t at=UINT32_MAX-5000;l.begin(r,at);
  l.claim(gunMac(7),claim(7,13),1,r,at+100,false);assert(l.tick(1,r,at+10099,false)==MainLease::None);
  assert(l.tick(1,r,at+10100,false)==MainLease::Renew);}
 {MainArenaFence fence;auto r=role(7,13);MainLease l;l.begin(r,0);
  fence.playing(123);assert(fence.active());assert(l.tick(2,r,90000,fence.active())==MainLease::None&&r.id==7);
  fence.descriptor(55,123,false);fence.descriptor(56,123,true);assert(fence.active());
  fence.descriptor(55,124,true);assert(fence.active());fence.descriptor(55,123,true);assert(!fence.active());
  assert(l.tick(2,r,90001,fence.active())==MainLease::Renew&&r.id==2);
  MainArenaFence unknown;unknown.playing(125);unknown.descriptor(57,125,true);assert(!unknown.active());}
 {auto r=role(7,13);MainLease l;l.begin(r,0);assert(l.tick(7,r,9999,true)==MainLease::None);
  assert(l.tick(7,r,10000,true)==MainLease::Activate&&r.id==7&&r.generation==13&&!r.dirty);}
 {auto r=role(7,13);MainLease l;l.begin(r,0);r.claim(9);r.dirty=false;
  assert(l.tick(9,r,30000,true)==MainLease::None&&!l.selfReady(9,r));}
 {auto r=role(7,13);MainLease l;l.begin(r,0);Packet p(kMainProbe,UINT32_MAX);p.term=1;p.inSession(kMainProbeScope);
  assert(!validMainProbe(gunMac(1),p)&&l.probe(gunMac(1),p,7,r,100,false)==MainLease::None);
  p.value=50;assert(!validMainProbe(Mac(),p));assert(l.claim(gunMac(1),claim(1,UINT32_MAX),7,r,100,false)==MainLease::None);}
}
`});execFileSync('.build/test_main_lease410');
});

test('new Main ownership is gated at boot and every explicit path refuses active rounds',()=>{
  const gun=readFileSync('gun/gun.ino','utf8'),console=readFileSync('lib/LaserGame/console.h','utf8'),target=readFileSync('plastron/plastron.ino','utf8');
  assert.match(gun,/mainLease410\.begin\(fieldConsole\.role,millis\(\)\)/);
  assert.match(gun,/fieldConsole\.mainOwnershipReady=false/);
  assert.match(gun,/networkRoutes\.service\([\s\S]*mainLease410\.selfReady\(player,fieldConsole\.role\)\)/);
  const manual=gun.slice(gun.indexOf('void menuCode()'),gun.indexOf('\nvoid stopperPartie()',gun.indexOf('void menuCode()')));
  assert.ok(manual.indexOf('mainFrozen(now)')<manual.indexOf('fieldConsole.role.claim(player)'));
  const usb=console.slice(console.indexOf('if (!strcmp(request.path, "/api/session"))'),console.indexOf('if (!strcmp(request.path, "/api/config"))'));
  assert.match(usb,/fleet\.anyPlaying\(millis\(\)\)/);assert.match(usb,/gameDescriptor\.valid\(\)&&!gameDescriptor\.ended/);
  assert.ok(usb.indexOf('mainChangeBlocked()')<usb.indexOf('role.claim(selfId)'));
  assert.match(gun,/fieldConsole\.mainChangeBlocked=\[\]\(\)\{return mainFrozen\(millis\(\)\);\}/);
  const runtime=readFileSync('gun/runtime_services.h','utf8'),selected=runtime.slice(runtime.indexOf('if(c.operation==SelectMain&&c.target==player)'),runtime.indexOf('// Sound controls'));
  assert.ok(selected.indexOf('mainChangeBlocked()')<selected.indexOf('fieldConsole.role.claim(player)'));
  assert.match(target,/connection\.reservedForRound\(\)\|\|updateMode\.pending\|\|homeReceiver\.active/);
  assert.match(readFileSync('gun/runtime_services.h','utf8'),/case 4:\{if\(fieldConsole\.role\.id!=player\|\|mainLease410\.selfReady/);
  const role=readFileSync('lib/LaserGame/main_role.h','utf8');assert.match(role,/Runtime only; fits existing padding/);
});

test('actual USB Main guard preserves authority after playing reports expire without a descriptor',()=>{
  const source=readFileSync('lib/LaserGame/console.h','utf8');
  const session=source.slice(source.indexOf('if (!strcmp(request.path, "/api/session"))'),source.indexOf('if (!strcmp(request.path, "/api/config"))'));
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_usb_main_fence410','-'],{input:`
#include <cassert>
#include <cstring>
#include "main_lease.h"
#define F(x) x
using namespace lasergame;
uint32_t millis(){return 90000;}
MainArenaFence fence;bool blocked(){return fence.active();}
struct Result{int status;const char* text;};
struct Context{
 MainRole role;uint8_t selfId=9;bool networkBusy=false;bool(*mainChangeBlocked)()=blocked;
 struct{bool busy()const{return false;}}cache;
 struct{bool anyPlaying(uint32_t)const{return false;}}fleet;
 struct{bool ended=false;bool valid()const{return false;}}gameDescriptor;
 bool updateBusy()const{return false;}Result apiError(int status,const char* text){return {status,text};}
 Result invoke(){
  struct{const char* path="/api/session";}request;
  struct{const char* get(const char*)const{return "main";}}fields;
  ${session}
  return {404,"not found"};
 }
};
int main(){Context c;c.role.id=7;c.role.generation=13;
 fence.playing(123);assert(c.invoke().status==409&&c.role.id==7&&c.role.generation==13&&!c.role.dirty);
 fence.descriptor(55,124,true);assert(c.invoke().status==409&&c.role.id==7);
 fence.descriptor(55,123,true);assert(c.invoke().status==202&&c.role.id==9&&c.role.generation==14);
}
`});execFileSync('.build/test_usb_main_fence410');
});
