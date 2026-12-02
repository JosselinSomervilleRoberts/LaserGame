import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

function block(source,marker){
  const start=source.indexOf(marker);assert.ok(start>=0,marker);let depth=0;
  for(let end=source.indexOf('{',start);end<source.length;++end){if(source[end]==='{')++depth;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}
  assert.fail('Unclosed production function '+marker);
}
test('actual gun audio mutes only requested events; unlimited reload presses change no action, display, audio or ammunition',()=>{
  const gun=readFileSync(new URL('../gun/gun.ino',import.meta.url),'utf8');
  const methods=[
    'void queueSound41(lasergame::SoundEvent41 event, uint32_t key) {',
    'void cancelSound41(lasergame::SoundEvent41 event) {',
    'void serviceSound41() {','void startReload() {','void finishReload() {','void shoot() {'
  ].map(marker=>block(gun,marker)).join('\n');
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});
  const binary=fileURLToPath(new URL('../.build/test_audio_reload42',import.meta.url));
  const headers=fileURLToPath(new URL('../lib/LaserGame/',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-I'+headers,'-o',binary,'-'],{input:`
#include <cassert>
#include <vector>
#include <algorithm>
using std::max;
#include "runtime_state42.h"
#include "sound_events.h"
#include "hits.h"
#include "ir_sender.h"
#include "test_mode411.h"
uint32_t clockNow=1000;uint32_t millis(){return clockNow;}
lasergame::RuntimeState42 game42;lasergame::SoundEvents41 soundQueue41;lasergame::SoundTracks41 soundTracks41;
struct {lasergame::ArenaSettings arena;lasergame::TestModeController411 test411;struct{bool on=false;}power410;}fieldConsole;
std::vector<uint8_t> played;
struct {void play(uint8_t index){played.push_back(index);}void playFromMP3Folder(uint8_t index){played.push_back(index);}}myDFPlayer;
bool started=true,vivant=true,isReloading=false,munitions_illim=false,invincible=false,rapidFire=false,needRefreshMunitions=false;
int munitions=7,weapon=0,munitionsMax[]={40};uint32_t timeStartedReloading=17,timeLastShot=0;
uint8_t player=1,role=1,teamId=0;unsigned menuTouches=0,irFrames=0;
struct {uint8_t channel=1;}radio;
struct {bool ready()const{return true;}void requestPairing(uint32_t){}}connection;
struct {void sendGeneric(uint16_t,uint32_t,uint16_t,uint32_t,uint16_t,uint32_t,uint16_t,uint32_t,uint32_t period,uint64_t,uint16_t bits,uint16_t,bool,uint16_t repeats,uint8_t){assert(period==68000&&bits==14&&repeats==0);++irFrames;}}irsend;
bool uiBlocksActions41(){++menuTouches;return false;}
bool testModeEnabled411(){return false;}
struct{void shot(uint32_t){assert(false);}}testConfirm411;
void queueSound41(lasergame::SoundEvent41 event,uint32_t key=0);
${methods}
void reset(uint8_t flags){
  clockNow=1000;started=vivant=true;isReloading=munitions_illim=invincible=rapidFire=needRefreshMunitions=false;
  timeStartedReloading=17;timeLastShot=0;munitions=7;menuTouches=irFrames=0;played.clear();soundQueue41=lasergame::SoundEvents41();
  fieldConsole.arena=lasergame::ArenaSettings();lasergame::GameRules rules;rules.flags|=flags;assert(fieldConsole.arena.setRules(rules));
  game42=lasergame::RuntimeState42();game42.begin(30,rules,clockNow);game42.ammo=7;
}
int main(){
  uint8_t tracks[28];for(uint8_t i=0;i<28;++i)tracks[i]=i+1;assert(soundTracks41.load(tracks));
  for(uint8_t mask:{uint8_t(0),uint8_t(16),uint8_t(32),uint8_t(48)}){
    for(uint8_t raw=0;raw<uint8_t(lasergame::SoundEvent41::Count);++raw){
      reset(mask);const auto event=lasergame::SoundEvent41(raw);queueSound41(event,1);serviceSound41();
      const bool muted=(event==lasergame::SoundEvent41::Shot&&(mask&16))||
        ((event==lasergame::SoundEvent41::HitConfirmed||event==lasergame::SoundEvent41::FriendlyConfirmed)&&(mask&32));
      assert(played.size()==size_t(!muted));if(!muted)assert(played[0]==lasergame::soundPolicy41(event).track);
    }
  }
  reset(0);queueSound41(lasergame::SoundEvent41::Shot,1);queueSound41(lasergame::SoundEvent41::HitConfirmed,2);queueSound41(lasergame::SoundEvent41::FriendlyConfirmed,3);
  auto muted=fieldConsole.arena.rules();muted.flags|=48;assert(fieldConsole.arena.setRules(muted));serviceSound41();assert(played.empty()&&soundQueue41.size()==0);
  queueSound41(lasergame::SoundEvent41::Death,4);serviceSound41();assert(played.size()==1&&played[0]==13); // Victim audio still plays.
  reset(16);started=false;game42.started=false;shoot();serviceSound41();assert(irFrames==1&&game42.shots==0&&played.empty()); // Silent pairing still transmits.
  reset(32);started=false;game42.started=false;shoot();serviceSound41();assert(irFrames==1&&played.size()==1&&played[0]==1);
  for(int kind=0;kind<3;++kind){
    reset(kind==0?4:0);if(kind==1)game42.cheats|=2;if(kind==2)munitions_illim=true;
    const auto clock=game42.clock.left(clockNow);for(int press=0;press<10;++press)startReload();
    assert(!isReloading&&timeStartedReloading==17&&munitions==7&&game42.ammo==7&&!game42.timer.active&&game42.action==lasergame::ActionKind42::None);
    assert(!needRefreshMunitions&&menuTouches==0&&soundQueue41.size()==0&&played.empty()&&game42.clock.left(clockNow)==clock&&game42.shots==0);
  }
  reset(4);isReloading=true;timeStartedReloading=700;game42.action=lasergame::ActionKind42::Reload;game42.timer.start(600,clockNow);
  soundQueue41.enqueue(lasergame::SoundEvent41::Reload,clockNow);startReload();
  assert(isReloading&&timeStartedReloading==700&&game42.timer.left(clockNow)==600&&soundQueue41.size()==1&&munitions==7); // An earlier reload is not restarted.
  reset(48);startReload();assert(isReloading&&timeStartedReloading==1000&&game42.action==lasergame::ActionKind42::Reload&&game42.timer.left(clockNow)==2000);
  serviceSound41();assert(played.size()==1&&played[0]==7);clockNow=3000;finishReload();assert(!isReloading&&munitions==40&&game42.ammo==40&&needRefreshMunitions);
}
`});
  execFileSync(binary);
});
