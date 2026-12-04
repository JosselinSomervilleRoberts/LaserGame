import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
function block(source,marker){const start=source.indexOf(marker);assert.ok(start>=0);let depth=0;for(let end=source.indexOf('{',start);end<source.length;++end){if(source[end]==='{')++depth;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}assert.fail(marker);}

test('actual target renderer keeps lobby circles, solid gameplay and a nonblocking white death flash',()=>{
  const source=readFileSync(new URL('../plastron/plastron.ino',import.meta.url),'utf8');
  const start=source.indexOf('void showLeds(uint32_t now) {');
  const end=source.indexOf('\nvoid handleIr(',start);
  assert.ok(start>=0&&end>start);
  const renderer=block(source,'void showLeds(uint32_t now) {');
  const fixture=`
#include <cstdint>
#include <cassert>
#include "protocol.h"
#include "power_policy.h"
#include "test_mode.h"
#include "target_color_preview.h"
#define LOW 0
#define HIGH 1
struct CHSV { int hue,saturation,value; CHSV(int h,int s,int v):hue(h),saturation(s),value(v){} };
struct CRGB {
  int hue=0,saturation=0,value=0;
  CRGB()=default; CRGB(CHSV hsv):hue(hsv.hue),saturation(hsv.saturation),value(hsv.value){}
  int red=0,green=0,blue=0;
  CRGB(uint8_t r,uint8_t g,uint8_t b):value(r>g?(r>b?r:b):(g>b?g:b)),red(r),green(g),blue(b){}
  void nscale8(uint8_t scale){value=value*scale/256;red=red*scale/256;green=green*scale/256;blue=blue*scale/256;}
  static const CRGB Black;
};
const CRGB CRGB::Black=CRGB();
void fill_solid(CRGB* leds,uint8_t count,CRGB color) { for(uint8_t i=0;i<count;++i)leds[i]=color; }
int draws=0;struct { void show(){++draws;} } FastLED;
constexpr uint8_t kPowerLed=14,kLinkLed=13,kAliveLed=12,kLedCount=9;
struct{bool on=false;}lowPowerState;bool powerLedsOff=false;
void digitalWrite(uint8_t pin,bool value);
namespace lasergame{struct Blue{void idle(uint8_t pin,bool on){digitalWrite(pin,on);}void stop(){}};Blue& blueUpdate(){static Blue blue;return blue;}}
int pins[17]={}; void digitalWrite(uint8_t pin,bool value) { pins[pin]=value; }
struct Link { bool online=false,paired=false,pending=false;uint8_t baseHue=160,position=1,transactionPhase=3;uint32_t state=0,preparedToken=123;lasergame::Mac gun=lasergame::gunMac(3); } connection;
uint8_t resetIdleHue=160;uint8_t targetIdleHue(){return resetIdleHue;}
bool targetTestMode(){return false;}bool testHadHit=false;struct{uint32_t started=0;}testHit;lasergame::TestModeRuntime testController;
lasergame::TargetColorPreview targetPreview;uint32_t ownerScopeBoot=7;
struct{uint32_t boot=7;uint32_t observerBoot(uint8_t)const{return boot;}}metadataDelivery;
lasergame::Mac colorOwner;uint32_t colorToken=0,teamColor=0;
CRGB leds[kLedCount]; uint32_t lastLedUpdate=0,deathAnimationStarted=0,lastIrActivity=0;
CRGB lastAppliedColor;bool hasAppliedColor=false;
bool wasAlive=true,deathAnimation=false,deathAnimationVisible=false;
${renderer}
void reset(uint8_t position,bool pending=false) {
  connection=Link();connection.position=position;connection.pending=pending;
  lowPowerState.on=powerLedsOff=false;hasAppliedColor=false;lastAppliedColor=CRGB::Black;
  resetIdleHue=connection.baseHue;
  colorOwner=lasergame::Mac();colorToken=teamColor=0;
  connection.state=(1u<<8)|(1u<<9)|(1u<<11);lastLedUpdate=0;lastIrActivity=0;wasAlive=true;deathAnimation=deathAnimationVisible=false;
  targetPreview=lasergame::TargetColorPreview();testController=lasergame::TestModeRuntime();
  metadataDelivery.boot=ownerScopeBoot=7;
  for(auto& pin:pins)pin=0;fill_solid(leds,kLedCount,CRGB::Black);
}
int lit() { int count=0;for(auto led:leds)if(led.value)++count;return count; }
int main() {
  reset(1);resetIdleHue=48;showLeds(450);assert(leds[0].hue==48&&connection.baseHue==160);resetIdleHue=160;
  reset(1);showLeds(450);assert(lit()==9&&pins[kLinkLed]==0);showLeds(850);assert(lit()==0);
  reset(2);showLeds(450);assert(lit()==9&&pins[kLinkLed]==0);showLeds(850);assert(lit()==9);
  reset(1,true);showLeds(150);assert(lit()==9);showLeds(300);assert(lit()==0);
  reset(2,true);showLeds(150);assert(lit()==9);showLeds(300);assert(lit()==9);
  reset(1);connection.state=1u<<9;showLeds(450);assert(lit()==9); // Unpaired kit stays visible despite stale game lights.
  reset(1);connection.state=1u<<11;showLeds(450);assert(lit()==9); // Stale death state cannot hide pairing indication.
  for(uint8_t position=1;position<=2;++position) {
    reset(position);connection.online=connection.paired=true;
    showLeds(500);assert(pins[kLinkLed]==0&&pins[kAliveLed]==1);assert(lit()==4&&leds[1].value==0&&leds[2].value==0&&leds[3].value==0&&leds[4].value==0&&leds[5].value==0);
    showLeds(550);assert(lit()==4&&leds[2].value==0&&leds[3].value==0&&leds[4].value==0&&leds[5].value==0&&leds[6].value==0&&leds[1].value==120);
    connection.state=1u<<9;showLeds(600);assert(lit()==0&&pins[kLinkLed]==0);
    connection.state=0;showLeds(650);assert(lit()==0&&pins[kAliveLed]==1&&pins[kLinkLed]==0);
    reset(position);connection.online=connection.paired=true;connection.state=(1u<<10)|(1u<<11);
    showLeds(500);assert(lit()==9&&pins[kAliveLed]==1&&leds[0].red==255&&leds[0].green==255&&leds[0].blue==255);
    showLeds(550);assert(lit()==9);showLeds(600);assert(lit()==0);showLeds(750);assert(lit()==0);
    showLeds(800);assert(lit()==0&&pins[kLinkLed]==0);
    connection.state&=~(1u<<10);showLeds(850);assert(lit()==4&&!deathAnimation);
    assert(!(connection.state&(1u<<9))); // Display repair never revives the saved game state.
    reset(position,true);connection.online=true;showLeds(150);assert(pins[kLinkLed]==0);
    reset(position);connection.paired=true;connection.online=false;showLeds(450);assert(pins[kLinkLed]==0);
    connection.state&=~(1u<<11);showLeds(500);assert(lit()==0);
    showLeds(850);assert(lit()==0); // Saved paired Lights-Off survives ordinary owner loss.
    connection.paired=false;showLeds(1250);assert(lit()==9); // Truly unpaired targets retain pairing indications.
    reset(position);connection.online=connection.paired=true;connection.state|=1u<<10;
    showLeds(500);assert(lit()==9);connection.online=false;showLeds(550);assert(lit()==9);
    showLeds(850);assert(lit()==9); // Active living targets never become a pairing blink on loss.
    connection.state&=~(1u<<9);showLeds(900);assert(lit()==9&&leds[0].red==255&&leds[0].green==255&&leds[0].blue==255);
    showLeds(1000);assert(lit()==0);showLeds(1250);assert(lit()==0); // Dead dropout remains black after its white flash.
    connection.state&=~(1u<<11);showLeds(1300);assert(lit()==0);
  }
  reset(1);connection.paired=connection.online=true;connection.transactionPhase=2;showLeds(300);assert(pins[kAliveLed]==0&&pins[kLinkLed]==0);
  showLeds(450);assert(pins[kAliveLed]==1); // Commit-ready is blinking, never a finalized link.
  reset(1);resetIdleHue=240;showLeds(450);assert(leds[0].hue==240&&connection.baseHue==160);
  for(int red=0;red<2;++red)for(int green=0;green<2;++green){
    reset(1);showLeds(450);pins[kPowerLed]=red;pins[kAliveLed]=green;
    lowPowerState.on=true;const int before=draws;showLeds(500);
    assert(lit()==0&&pins[kPowerLed]==red&&pins[kAliveLed]==green&&pins[kLinkLed]==1&&draws==before+1);
    showLeds(550);assert(draws==before+1);
    leds[0]=CRGB(CHSV(32,255,180));showLeds(1000);assert(lit()==0&&draws==before+2);
    assert(pins[kPowerLed]==red&&pins[kAliveLed]==green&&pins[kLinkLed]==1);
    lowPowerState.on=false;showLeds(1050);assert(pins[kPowerLed]==1&&pins[kLinkLed]==0);
  }
  reset(1);connection.online=connection.paired=true;colorOwner=connection.gun;colorToken=connection.preparedToken;teamColor=0x123456;
  showLeds(500);assert(lit()==4&&leds[0].red==0x12&&leds[0].green==0x34&&leds[0].blue==0x56);
  colorToken=124;showLeds(550);assert(leds[0].red==0x12&&leds[0].green==0x34&&leds[0].blue==0x56); // Keep last applied color, not a stale incoming scope.
  connection.online=false;showLeds(600);assert(leds[0].red==0x12&&leds[0].green==0x34&&leds[0].blue==0x56);
  reset(1);showLeds(450);connection.online=connection.paired=true;connection.state&=~(1u<<8);
  colorOwner=connection.gun;colorToken=connection.preparedToken;teamColor=0x00ff00;
  showLeds(500);assert(!hasAppliedColor&&leds[0].hue==160); // Menu draft does not jump color.
  connection.state|=1u<<8;showLeds(550);assert(hasAppliedColor&&leds[0].green==255);
  connection.online=false;showLeds(600);assert(leds[0].green==255); // Disconnect keeps applied color.
  reset(1);connection.online=connection.paired=true;connection.state|=1u<<10;
  showLeds(500);assert(lit()==9);showLeds(550);assert(lit()==9); // All nine living gameplay pixels stay lit.
  connection.state&=~(1u<<9);lastIrActivity=575;showLeds(575);assert(lit()==9&&!deathAnimationVisible);
  lastIrActivity=0;showLeds(600);assert(deathAnimationVisible&&deathAnimationStarted==600&&leds[0].red==255);
  showLeds(650);assert(lit()==9);showLeds(700);assert(lit()==0&&!deathAnimation);
  connection.state|=1u<<9;showLeds(750);assert(lit()==9);
  connection.state&=~((1u<<9)|(1u<<11));showLeds(800);assert(lit()==0&&!deathAnimation);
  connection.state|=1u<<11;showLeds(850);assert(lit()==0); // Lights-Off never queues a later flash.
  reset(1);connection.online=connection.paired=true;showLeds(500);
  lasergame::RadioReport reply;auto preview=lasergame::colorPreviewReport(lasergame::kColorPreview,lasergame::ColorPreviewSet,1,connection.preparedToken,0xff0040,ownerScopeBoot);
  assert(targetPreview.accept(connection.gun,preview,0,500,reply));showLeds(550);
  assert(lit()==4&&leds[0].red==255&&leds[0].blue==64&&!hasAppliedColor);
  connection.state&=~(1u<<11);showLeds(600);assert(lit()==0); // Preview never overrides Lights-Off.
  connection.state|=1u<<11;
  showLeds(3500);assert(!targetPreview.active(3500)&&lit()==4&&leds[5].hue==160);
  preview.packet.inSession(2);assert(targetPreview.accept(connection.gun,preview,0,3550,reply));
  metadataDelivery.boot=8;showLeds(3600);assert(!targetPreview.active(3600)); // A newer owner boot invalidates the old KitScope.
  assert(!targetPreview.accept(connection.gun,preview,0,3650,reply));
  ownerScopeBoot=8;showLeds(3700);lasergame::profileWrite32(preview.extra,8);
  preview.packet.inSession(3);assert(targetPreview.accept(connection.gun,preview,0,3750,reply));
  lowPowerState.on=true;showLeds(3800);assert(lit()==0&&!targetPreview.active(3800));
}
`;
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});
  const binary=fileURLToPath(new URL('../.build/test_target_led_features',import.meta.url));
  const headers=fileURLToPath(new URL('../lib/LaserGame/',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-I'+headers,'-o',binary,'-'],{input:fixture});
  execFileSync(binary);
});
