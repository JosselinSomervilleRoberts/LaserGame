import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('actual held firing counts completed game frames, respects 120 ms, and never repeats pairing or empty IR',()=>{
  const source=readFileSync(new URL('../gun/gun.ino',import.meta.url),'utf8');
  const start=source.indexOf('void shoot() {'),end=source.indexOf('\nvoid estTouche(',start);
  assert.ok(start>=0&&end>start);
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});
  const binary=fileURLToPath(new URL('../.build/test_firing42',import.meta.url));
  const headers=fileURLToPath(new URL('../lib/LaserGame/',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-I'+headers,'-o',binary,'-'],{input:`
#include <cassert>
#include <vector>
#include <algorithm>
using std::max;
#include "runtime_state.h"
#include "hits.h"
#include "ir_sender.h"
#include "sound_events.h"
#include "test_mode.h"
uint32_t clockNow=1000;uint32_t millis(){return clockNow;}
bool started=true,vivant=true,invincible=false,munitions_illim=false,rapidFire=false,isReloading=false,needRefreshMunitions=false,uiBlocked=false;
uint8_t player=1,role=1,teamId=0;int munitions=40;uint32_t timeLastShot=0;
lasergame::RuntimeState gameState;lasergame::TriggerGate gate;
struct {lasergame::ArenaSettings arena;lasergame::TestModeController testController;struct{bool on=false;}lowPowerState;}fieldConsole;
struct {uint8_t channel=1;}radio;
struct {bool linked=true;unsigned pairs=0;bool ready()const{return linked;}void requestPairing(uint32_t){++pairs;}}connection;
struct IrCall{uint32_t at,word;};std::vector<IrCall> emitted;unsigned shotSounds=0,emptySounds=0;
struct {void sendGeneric(uint16_t,uint32_t,uint16_t,uint32_t,uint16_t,uint32_t,uint16_t,uint32_t,uint32_t period,uint64_t word,uint16_t bits,uint16_t,bool,uint16_t repeats,uint8_t){assert(period==68000&&bits==14&&repeats==0);emitted.push_back({clockNow,uint32_t(word)});clockNow+=68;}}irsend;
bool uiBlocksActions(){return uiBlocked;}
bool testModeEnabled(){return false;}
struct{void shot(uint32_t){assert(false);}}testConfirm;
void queueSound(lasergame::SoundEvent event){if(event==lasergame::SoundEvent::Shot)++shotSounds;else if(event==lasergame::SoundEvent::Empty)++emptySounds;}
void cancelSound(lasergame::SoundEvent){}
${source.slice(start,end)}
void reset(bool hold,bool playing=true){clockNow=1000;timeLastShot=0;started=playing;vivant=true;isReloading=uiBlocked=false;munitions=40;
  invincible=munitions_illim=rapidFire=false;connection.linked=true;connection.pairs=0;emitted.clear();shotSounds=emptySounds=0;
  fieldConsole.arena=lasergame::ArenaSettings();lasergame::GameRules rules;if(hold)rules.flags|=lasergame::RuleHoldToFire;assert(fieldConsole.arena.setRules(rules));
  gameState=lasergame::RuntimeState();if(playing)gameState.begin(30,rules,clockNow);gate=lasergame::TriggerGate();gate.poll(false,true,false);
}
void heldUntil(uint32_t deadline){while(clockNow<=deadline){
  const auto& rules=fieldConsole.arena.rules();const bool eligible=!uiBlocked&&(!started||(vivant&&connection.ready()&&!gameState.blocked()));
  const bool repeat=started&&rules.holdToFire()&&(munitions>0||gameState.unlimited(rules))&&!isReloading;
  const uint32_t interval=!started||rapidFire?80:rules.fireIntervalMs;
  if(gate.poll(true,eligible,repeat)&&lasergame::elapsed(clockNow,timeLastShot,interval))shoot();clockNow+=4;
}}
int main(){
  reset(true);heldUntil(3000);assert(emitted.size()==17&&gameState.shots==17&&munitions==23&&shotSounds==17);
  for(size_t i=0;i<emitted.size();++i){lasergame::Shot shot;assert(lasergame::decodeIr14(emitted[i].word,shot)&&shot.weapon==1);if(i)assert(emitted[i].at-emitted[i-1].at>=120);}
  reset(false);heldUntil(3000);assert(emitted.size()==1&&gameState.shots==1&&munitions==39);
  reset(true);munitions=gameState.ammo=0;heldUntil(3000);assert(emitted.empty()&&gameState.shots==0&&emptySounds==1);
  reset(true,false);heldUntil(3000);assert(emitted.size()==1&&connection.pairs==1&&gameState.shots==0&&munitions==40&&shotSounds==1);
  lasergame::Shot pairing;assert(lasergame::decodeIr14(emitted[0].word,pairing)&&pairing.weapon==0);
  reset(true);gameState.globalPaused=true;heldUntil(1300);assert(emitted.empty());gameState.globalPaused=false;heldUntil(1600);assert(emitted.empty());
  gate.poll(false,true,true);heldUntil(1800);assert(!emitted.empty()); // Release after pause is mandatory.
  reset(true);connection.linked=false;heldUntil(1300);assert(emitted.empty());connection.linked=true;heldUntil(1600);assert(emitted.empty());
  reset(true);uiBlocked=true;heldUntil(1300);assert(emitted.empty());uiBlocked=false;heldUntil(1600);assert(emitted.empty());
  reset(true);vivant=false;heldUntil(1300);assert(emitted.empty());vivant=true;heldUntil(1600);assert(emitted.empty());
  reset(true);rapidFire=true;gameState.cheats=4;auto rules=fieldConsole.arena.rules();rules.fireIntervalMs=5000;assert(fieldConsole.arena.setRules(rules));heldUntil(3000);assert(emitted.size()==26&&gameState.shots==26);for(size_t i=1;i<emitted.size();++i)assert(emitted[i].at-emitted[i-1].at>=80);
}
`});
  execFileSync(binary);
});
