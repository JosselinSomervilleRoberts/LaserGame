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
test('terminal outcomes use complete match-scoped team totals and stay visible across lost links, ties and clock wrap',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_round_result49','-'],{input:`
#include <cassert>
#include <cstring>
#include <initializer_list>
#include "game_validation.h"
#include "lcd41.h"
#include "sound_events.h"
using namespace lasergame;
void add(Fleet& f,uint8_t id,uint8_t team,int32_t score,uint8_t budget=0,bool alive=true){
 f.receive(gunMac(id),Packet(Telemetry,(uint32_t(team)<<13)|(uint32_t(budget)<<24)|(uint32_t(alive)<<11)).inSession(42),1000);
 auto* d=f.find(gunMac(id));d->gun().hasAction=true;d->gun().actionFlags=ActionTeamConfirmed41;
 d->gun().hasScore=d->gun().hasStats=true;d->gun().score=score;d->gun().scoreAt=d->gun().statsAt=1000;
}
int main(){
 Fleet f;GameDescriptor42 d;d.id=(1ull<<56)|(3ull<<24)|1;d.match=42;d.participants=0x4003;d.ended=true;
 add(f,1,0,10);add(f,2,0,5);add(f,15,15,20);
 assert(roundResult49(f,d,1,1000)==RoundResult49::Lose&&roundResult49(f,d,15,1000)==RoundResult49::Win);
 f.find(gunMac(15))->status|=1u<<10;assert(roundResult49(f,d,1,1000)==RoundResult49::Unknown);f.find(gunMac(15))->status&=~(1u<<10); // Terminal intent is not a stopped application proof.
 f.find(gunMac(15))->gun().creditPending=true;assert(roundResult49(f,d,1,1000)==RoundResult49::Unknown);f.find(gunMac(15))->gun().creditPending=false;
 uint8_t teams[15]={};teams[0]=teams[1]=0;teams[14]=15;f.find(gunMac(15))->status&=~(15u<<13);
 assert(roundResult49(f,d,1,1000,teams,0x4003)==RoundResult49::Lose);f.find(gunMac(15))->status|=15u<<13;
 f.find(gunMac(15))->gun().score=15;assert(roundResult49(f,d,1,1000)==RoundResult49::Draw);
 f.find(gunMac(15))->gun().hasStats=false;assert(roundResult49(f,d,1,1000)==RoundResult49::Unknown);
 f.find(gunMac(15))->gun().hasStats=true;f.find(gunMac(15))->gun().hasAction=false;assert(roundResult49(f,d,1,1000)==RoundResult49::Unknown);
 assert(roundResult49(f,d,0,1000)==RoundResult49::Unknown&&roundResult49(f,d,3,1000)==RoundResult49::Unknown);
 assert(roundResult49(f,d,1,5000)==RoundResult49::Unknown);d.ended=false;assert(roundResult49(f,d,1,1000)==RoundResult49::Unknown);d.ended=true;
 f=Fleet();d.participants=0x7fff;for(uint8_t id=1;id<=15;++id)add(f,id,id<=8?0:15,INT32_MAX);
 assert(roundResult49(f,d,1,1000)==RoundResult49::Win&&roundResult49(f,d,15,1000)==RoundResult49::Lose); // int64 team sums.
 f=Fleet();d.participants=0x4001;add(f,1,0,-200);add(f,15,15,-100);
 assert(roundResult49(f,d,15,1000)==RoundResult49::Win); // Empty teams are not fabricated zero-score winners.
 d.mode=1;f=Fleet();add(f,1,0,0,0,false);add(f,15,15,0,0,true);
 assert(roundResult49(f,d,15,1000)==RoundResult49::Win&&roundResult49(f,d,1,1000)==RoundResult49::Lose);
 f.find(gunMac(15))->status&=~(1u<<11);assert(roundResult49(f,d,1,1000)==RoundResult49::Draw);
 add(f,1,0,0,3,true);add(f,15,15,0,2,true);assert(roundResult49(f,d,1,1000)==RoundResult49::Draw&&roundResult49(f,d,15,1000)==RoundResult49::Draw); // Manual stop with multiple surviving sides agrees with history.
 add(f,1,0,0,255,true);assert(roundResult49(f,d,1,1000)==RoundResult49::Unknown);
 for(uint32_t at:{0u,UINT32_MAX-1000u}){
   DisplayState41 state;DisplayView41 view;state.error("Score pending","Background retry",at);state.beginResult(at);
   assert(state.mode(at,view)==DisplayMode41::Result);auto frame=formatLcd41(state,view,at);assert(strstr(frame.rows[0],"GAME OVER"));
   assert(state.resolveResult(RoundResult49::Win,at+7000));assert(!state.resolveResult(RoundResult49::Lose,at+7001));
   frame=formatLcd41(state,view,at+7001);assert(strstr(frame.rows[0],"YOU WIN"));
   assert(state.mode(at+16999,view)==DisplayMode41::Result);assert(state.mode(at+17000,view)==DisplayMode41::Missing);
   state.beginResult(at+18000);state.resolveResult(RoundResult49::Lose,at+18001);frame=formatLcd41(state,view,at+18002);assert(strstr(frame.rows[0],"YOU LOSE"));
   state.clearResult();assert(state.result==RoundResult49::None);
 }
 uint8_t map[28];for(uint8_t i=0;i<28;++i)map[i]=(i+3)%28+1;SoundTracks41 tracks;assert(tracks.load(map));
 assert(tracks.index(SoundEvent41::Win)==23&&tracks.index(SoundEvent41::Lose)==24);
 assert(soundEnabled42(SoundEvent41::Win,true,true)&&soundEnabled42(SoundEvent41::Lose,true,true));
}
`});execFileSync('.build/test_round_result49');
});
