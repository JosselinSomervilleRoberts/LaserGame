import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('actual target renderer has front-only pairing indications and idle linked circles',()=>{
  const source=readFileSync(new URL('../plastron/plastron.ino',import.meta.url),'utf8');
  const start=source.indexOf('void showLeds(uint32_t now) {');
  const end=source.indexOf('\nvoid handleIr(',start);
  assert.ok(start>=0&&end>start);
  const renderer=source.slice(start,end);
  const fixture=`
#include <cstdint>
#include <cassert>
namespace lasergame { bool elapsed(uint32_t now,uint32_t then,uint32_t period) { return uint32_t(now-then)>=period; } }
struct CHSV { int hue,saturation,value; CHSV(int h,int s,int v):hue(h),saturation(s),value(v){} };
struct CRGB {
  int hue=0,saturation=0,value=0;
  CRGB()=default; CRGB(CHSV hsv):hue(hsv.hue),saturation(hsv.saturation),value(hsv.value){}
  static const CRGB Black;
};
const CRGB CRGB::Black=CRGB();
void fill_solid(CRGB* leds,uint8_t count,CRGB color) { for(uint8_t i=0;i<count;++i)leds[i]=color; }
struct { void show(){} } FastLED;
constexpr uint8_t kLinkLed=13,kAliveLed=12,kLedCount=9;
int pins[17]={}; void digitalWrite(uint8_t pin,bool value) { pins[pin]=value; }
struct Link { bool online=false,paired=false,pending=false;uint8_t baseHue=160,position=1;uint32_t state=0; } connection;
CRGB leds[kLedCount]; uint32_t lastLedUpdate=0,deathAnimationStarted=0;
bool wasAlive=true,deathAnimation=false;uint8_t currentLed=0;
${renderer}
void reset(uint8_t position,bool pending=false) {
  connection=Link();connection.position=position;connection.pending=pending;
  connection.state=(1u<<9)|(1u<<11);lastLedUpdate=0;wasAlive=true;deathAnimation=false;
  currentLed=0;for(auto& pin:pins)pin=0;fill_solid(leds,kLedCount,CRGB::Black);
}
int lit() { int count=0;for(auto led:leds)if(led.value)++count;return count; }
int main() {
  reset(1);showLeds(450);assert(lit()==9&&pins[kLinkLed]==0);showLeds(850);assert(lit()==0);
  reset(2);showLeds(450);assert(lit()==0&&pins[kLinkLed]==0);showLeds(850);assert(lit()==0);
  reset(1,true);showLeds(150);assert(lit()==9);showLeds(300);assert(lit()==0);
  reset(2,true);showLeds(150);assert(lit()==0);showLeds(300);assert(lit()==0);
  reset(1);connection.state=1u<<9;showLeds(450);assert(lit()==0);
  reset(1);connection.state=1u<<11;showLeds(450);assert(lit()==0);
  for(uint8_t position=1;position<=2;++position) {
    reset(position);connection.online=connection.paired=true;
    showLeds(500);assert(pins[kLinkLed]==1&&pins[kAliveLed]==1);assert(lit()==8&&leds[0].value==0);
    showLeds(550);assert(lit()==8&&leds[1].value==0&&leds[0].value==180);
    connection.state=1u<<9;showLeds(600);assert(lit()==0&&pins[kLinkLed]==1);
    connection.state=0;showLeds(650);assert(lit()==0&&pins[kAliveLed]==0&&pins[kLinkLed]==1);
    reset(position);connection.online=connection.paired=true;connection.state=1u<<11;
    showLeds(500);assert(lit()==9&&pins[kAliveLed]==0);showLeds(750);assert(lit()==0);
    showLeds(800);assert(lit()==0&&pins[kLinkLed]==1);
    reset(position,true);connection.online=true;showLeds(150);assert(pins[kLinkLed]==0);
    reset(position);connection.paired=true;connection.online=false;showLeds(450);assert(pins[kLinkLed]==0);
  }
}
`;
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});
  const binary=fileURLToPath(new URL('../.build/test_target_leds',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-o',binary,'-'],{input:fixture});
  execFileSync(binary);
});
