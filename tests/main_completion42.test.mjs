import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('actual Main completion uses known clocks/sides, including unpaired Main, and never stale pause/extension reports',()=>{
  const source=readFileSync(new URL('../gun/runtime42.h',import.meta.url),'utf8');
  const start=source.indexOf('void serviceDescriptor42(');assert.ok(start>=0);
  const method=source.slice(start); // Last function in the adapter, compiled below unchanged.
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});
  const binary=fileURLToPath(new URL('../.build/test_main_completion42',import.meta.url));
  const headers=fileURLToPath(new URL('../lib/LaserGame/',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-I'+headers,'-o',binary,'-'],{input:`
#include <cassert>
#include "runtime_state42.h"
#include "game_descriptor42.h"
#include "start_job.h"
#include "fleet.h"
#include "scoring.h"
// Match the gun adapter's namespace imports: never import all helper functions.
using lasergame::GameDescriptor42;using lasergame::Fleet;using lasergame::Mac;
using lasergame::Packet;using lasergame::RuntimeState42;using lasergame::EpochClock;
using lasergame::Scores;using lasergame::Device;using lasergame::gunMac;
struct {GameDescriptor42 descriptor42;lasergame::StartJob44 startJob44;Fleet fleet;struct{struct{Packet packet;}items[9];}commands;struct{bool busy()const{return false;}}cache;
  uint32_t relayToken=0;uint8_t relayState=0;struct{uint32_t generation=7;}role;}fieldConsole;
struct {void send(const Mac&,const Packet&){}void broadcast(const Packet&){}}radio;
bool started=false,admin=true;uint8_t player=1,descriptorPart42=0,descriptorPullPeer42=0,minimumClockEpoch42=0;
uint32_t descriptorAt42=0,descriptorRequestAt42=0,descriptorPullAt42=0,shotsRequestAt42=0;
bool timedMatchKnown42=false;RuntimeState42 game42;EpochClock& roundClock=game42.clock;Scores scores;
int ends=0;void endMatch42(){++ends;}
${method}
Device& participant(uint8_t id,uint8_t team){auto& d=fieldConsole.fleet.devices[id-1];d.mac=gunMac(id);d.gunData=&fieldConsole.fleet.guns[id-1];d.seen=d.hasStatus=true;d.lastSeen=d.statusAt=0;d.match=9;d.status=(1u<<10)|(1u<<11)|(uint32_t(team)<<13);d.gun().adminRevision=d.gun().globalRevision=d.gun().clockAdminRevision=1;return d;}
void reset(uint8_t mode){fieldConsole.fleet=Fleet();for(auto& command:fieldConsole.commands.items)command.packet=Packet();ends=0;minimumClockEpoch42=0;timedMatchKnown42=false;game42=RuntimeState42();scores=Scores();fieldConsole.descriptor42=GameDescriptor42();auto& descriptor=fieldConsole.descriptor42;descriptor.id=(1ull<<56)|(7ull<<24)|1;descriptor.match=9;descriptor.participants=6;descriptor.mode=mode;}
int main(){
  reset(0);auto& timed=participant(2,0);timed.gun().hasClock=true;timed.gun().clockAt=0;timed.gun().clockEpoch=1;timed.gun().remaining=1000;participant(3,0);
  serviceDescriptor42(999);assert(!ends);serviceDescriptor42(1000);assert(ends==1); // Main has no kit or local clock.
  reset(0);auto& old=participant(2,0);old.gun().hasClock=true;old.gun().clockEpoch=1;old.gun().remaining=1;participant(3,0);minimumClockEpoch42=2;
  serviceDescriptor42(1000);assert(!ends);old.gun().clockEpoch=2;old.gun().remaining=60000;serviceDescriptor42(1000);assert(!ends);
  old.gun().globalPaused=true;old.gun().remaining=1;serviceDescriptor42(1000);assert(!ends);old.gun().globalPaused=false;game42.globalPaused=true;serviceDescriptor42(1000);assert(!ends);
  reset(0);auto& stale=participant(2,0);stale.gun().hasClock=true;stale.gun().clockEpoch=1;stale.gun().remaining=1;stale.statusAt=stale.lastSeen=5000;participant(3,0);serviceDescriptor42(5000);assert(!ends);
  reset(1);participant(2,2);auto& other=participant(3,3);serviceDescriptor42(1000);assert(!ends);other.gun().disabled=other.gun().adminPaused=true;serviceDescriptor42(1000);assert(!ends);
  other.status&=~(1u<<11);serviceDescriptor42(1000);assert(ends==1);ends=0;other.statusAt=UINT32_MAX-5000;serviceDescriptor42(1000);assert(!ends);
  reset(1);participant(2,0);participant(3,0);serviceDescriptor42(1000);assert(ends==1); // Team zero is a real shared side.
  reset(1);participant(2,2);participant(3,2);serviceDescriptor42(1000);assert(ends==1); // One surviving team, never one surviving gun.
  reset(1);participant(2,2);auto& moving=participant(3,2);fieldConsole.commands.items[2].packet=Packet(lasergame::TeamAssign43,(3u<<8)|131).inSession(9);
  serviceDescriptor42(1000);assert(!ends);moving.status=(moving.status&~(7u<<13))|(3u<<13);moving.gun().adminRevision=3;serviceDescriptor42(1000);assert(!ends);
  moving.status&=~(1u<<11);serviceDescriptor42(1000);assert(ends==1); // Use applied membership, never partially queued teams.
  reset(1);auto& one=participant(2,0);auto& two=participant(3,0);one.status&=~(1u<<11);two.status&=~(1u<<11);serviceDescriptor42(1000);assert(ends==1); // Explicit all-out draw, no invented winner.
}
`});
  execFileSync(binary);
});
