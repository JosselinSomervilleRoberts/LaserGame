import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
function block(s,marker){const at=s.indexOf(marker);assert.ok(at>=0);let depth=0;for(let end=s.indexOf('{',at);end<s.length;end++){if(s[end]==='{')depth++;if(s[end]==='}'&&!--depth)return s.slice(at,end+1);}assert.fail(marker);}
test('offline-owner reservation is explicitly stopped before selected OTA without erasing pairing; foreign/stale assertions reject',()=>{
  const s=readFileSync('plastron/plastron.ino','utf8'),marker=block(s,'if(event.packet.idMessage==lasergame::RelayUpdate&&mainRole.controls(event.from,event.packet)&&\n       event.packet.session()==');
  mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_ota_reservation','-'],{input:`
#define LASERGAME_PASSWORD "test-api-password"
#define LASERGAME_WIFI_PASSWORD "test-arena-password"
#include <cassert>
#include "connection.h"
#include "main_role.h"
using namespace lasergame;
struct Received{Mac from;Packet packet;};TargetConnection connection;MainRole mainRole;int saves=0;bool failed=false;
namespace lasergame{struct Guard{bool failed=false;};Guard& storageGuard(){static Guard g;return g;}}
void savePairing(){saves++;assert(connection.gun==gunMac(3)&&connection.paired&&connection.preparedToken==123&&!connection.reservedForRound());}
void process(const Received& event){for(int once=0;once<1;++once){${marker}}}
void reset(){connection=TargetConnection();connection.gun=gunMac(3);connection.paired=true;connection.preparedToken=123;connection.transactionPhase=3;connection.online=false;connection.state=targetState(64,true,true,true,true);mainRole.id=9;mainRole.generation=10;}
int main(){reset();Packet p(RelayUpdate,0x12341e);p.term=10;process({gunMac(9),p});assert(connection.reservedForRound()&&saves==0);
 p.inSession(kRelayStoppedAssertion);process({gunMac(8),p});assert(connection.reservedForRound());p.term=9;process({gunMac(9),p});assert(connection.reservedForRound());
 p.term=10;process({gunMac(9),p});assert(!connection.reservedForRound()&&saves==1&&connection.gun==gunMac(3));
 reset();connection.receive(gunMac(3),Packet(Accept,1),1000);Packet ping(Ping,1);ping.term=targetState(64,true,true,false,true)|kPingStateMarker;connection.receive(gunMac(3),ping,1000);assert(!connection.reservedForRound());
}
`});execFileSync('.build/test_ota_reservation');
});
