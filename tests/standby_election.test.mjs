import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

test('standby followers do not self-elect, still follow fresh authority, and can elect after wake',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-Ilib/LaserGame','-o','.build/test_standby_election','-'],{input:`
#include "main_lease410.h"
#include <cassert>
using namespace lasergame;
int main(){
 MainRole role;role.id=7;role.generation=10;MainLease410 lease;lease.begin(role,0);
 Packet claim(MainClaim,7);claim.term=10;claim.inSession(kMainLeaseTag410|kMainMature410);
 assert(lease.claim(gunMac(7),claim,1,role,100,false)==MainLease410::None);
 assert(mainElectionBlocked(false,true,1,role));
 assert(lease.tick(1,role,12000,mainElectionBlocked(false,true,1,role))==MainLease410::None);
 assert(role.id==7&&role.generation==10);
 claim.term=11;assert(lease.claim(gunMac(7),claim,1,role,12001,false)==MainLease410::Follow);
 role.dirty=false;assert(role.id==7&&role.generation==11);
 assert(lease.tick(1,role,24000,mainElectionBlocked(false,true,1,role))==MainLease410::None);
 assert(lease.tick(1,role,24000,mainElectionBlocked(false,false,1,role))==MainLease410::Renew);
 assert(role.id==1&&role.generation==12);
 assert(!mainElectionBlocked(false,true,1,role)); // Already-owned Main remains available in standby.
 assert(mainElectionBlocked(true,false,1,role)); // Active-game/OTA fences are unchanged.
}
`});execFileSync('.build/test_standby_election');
  const gun=readFileSync('gun/gun.ino','utf8');
  assert.match(gun,/mainLease410\.tick\(player,fieldConsole\.role,now,lasergame::mainElectionBlocked/);
  assert.match(gun,/mainLease410\.claim\(event\.from,event\.packet,player,fieldConsole\.role,now,mainFrozen410\(now\)\)/);
  const routing=/networkRoutes\.service\(radio, fieldConsole\.role,[\s\S]*?mainLease410\.selfReady\(player,fieldConsole\.role\)\);/.exec(gun)?.[0];
  assert.ok(routing);assert.doesNotMatch(routing,/power410\.on/);assert.match(routing,/started/);assert.match(routing,/descriptor42\.ended/);assert.match(routing,/homeJobs\.busy/);
});
test('a former Main releases home access without scanning, changing channel or repeatedly disconnecting',()=>{
  const header=readFileSync('lib/LaserGame/network_routes.h','utf8');
  const body=/void leaveHome\(Radio& radio\)\{[\s\S]*?\n  \}/.exec(header)?.[0];assert.ok(body);
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-o','.build/test_leave_home','-'],{input:`
#include <cassert>
struct {bool connected=true;unsigned disconnects=0;void disconnect(){connected=false;++disconnects;}}WiFi;
struct Radio{unsigned channel=6,tunes=0;void tune(unsigned next){assert(next==channel);++tunes;}};
struct Routes{bool mdns=true;bool homeConnected(){return WiFi.connected;} ${body}};
int main(){Routes routes;Radio radio;routes.leaveHome(radio);assert(!routes.mdns&&!WiFi.connected&&radio.channel==6&&radio.tunes==1);
 routes.leaveHome(radio);assert(WiFi.disconnects==1&&radio.tunes==1);}
`});execFileSync('.build/test_leave_home');
});
