import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

test('green means finalized pairing and normal-power blue indicates image reception or update-Wi-Fi joining',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_status_led49','-'],{input:`
#include <cassert>
#include "power_policy.h"
using namespace lasergame;
int main(){for(uint32_t now=0;now<4000;now++){
 assert(pairingGreen49(now,true,false)&&pairingGreen49(now,true,true));
 assert(!pairingGreen49(now,false,false)&&pairingGreen49(now,false,true)==bool((now/140)%2));
 assert(!updateBlue49(now,false,false));
 assert(updateBlue49(now,true,false)==bool((now/100)%2));
 assert(updateBlue49(now,false,true)==bool((now/800)%2));
 assert(updateBlue49(now,true,true)==updateBlue49(now,true,false));
}}
`});execFileSync('.build/test_status_led49');
  const gun=readFileSync('gun/gun.ino','utf8'),target=readFileSync('plastron/plastron.ino','utf8');
  const normal=gun.slice(gun.indexOf('void gererAttenteDeConnexion()'),gun.indexOf('\nvoid affichage()'));
  assert.match(normal,/blueUpdate49\(\)\.idle\(led,fieldConsole.power410.on\)/);assert.doesNotMatch(normal,/ledState/);
  const setup=target.slice(target.indexOf('void setup()'),target.indexOf('\nvoid loop()'));
  assert.ok(setup.indexOf('digitalWrite(kPowerLed, HIGH)')<setup.indexOf('initializeInstalledImage()'));
  const transfer=gun.slice(gun.indexOf('bool showTransferStatus()'),gun.indexOf('bool serviceMainFlash()'));
  assert.match(transfer,/if\(fieldConsole.cache.receiving\)lasergame::blueUpdate49\(\)\.start\(led,100\);else lasergame::blueUpdate49\(\)\.stop\(\)/);
});

test('OTA-only blue timer cannot alias steady-on with slow chunk callbacks and releases on every stop',()=>{
  const source=readFileSync('lib/LaserGame/power_policy.h','utf8');
  const timer=source.slice(source.indexOf('class UpdateBlueTicker49'),source.indexOf('#endif',source.indexOf('class UpdateBlueTicker49')));
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-o','.build/test_blue_timer49','-'],{input:`
#include <cassert>
#include <cstdint>
#include <functional>
#define LOW 0
int pinValue=0,starts=0,stops=0,period=0;std::function<void()> tick;
void digitalWrite(int pin,bool level){assert(pin==15||pin==13);pinValue=level;}
struct Ticker{void attach_ms(uint16_t ms,std::function<void()> callback){period=ms;tick=callback;++starts;}void detach(){tick=nullptr;++stops;}};
${timer}
int main(){UpdateBlueTicker49 blue;blue.start(-1,100);assert(!starts);blue.start(15,800);assert(starts==1&&period==800&&!pinValue);
 tick();assert(pinValue);blue.start(15,100);assert(starts==2&&stops==1&&period==100&&!pinValue);
 for(int callback=0;callback<30;callback++){blue.start(15,100);assert(starts==2);tick();assert(pinValue);tick();assert(!pinValue);}
 blue.stop();assert(stops==2&&!pinValue&&!tick);blue.stop();assert(stops==2);blue.start(13,100);assert(starts==3);blue.stop();assert(!pinValue&&!tick);
 blue.idle(15,true);assert(pinValue);blue.start(15,100);assert(!pinValue);blue.idle(15,true);assert(!pinValue);tick();assert(pinValue);tick();assert(!pinValue);
 blue.stop();assert(pinValue&&!tick);blue.stop();assert(pinValue);blue.idle(15,false);assert(!pinValue);
 blue.idle(13,true);assert(pinValue);blue.start(13,100);assert(!pinValue);
 tick();assert(pinValue);tick();assert(!pinValue);blue.stop();assert(pinValue&&!tick);
 blue.idle(13,false);assert(!pinValue);
}
`});execFileSync('.build/test_blue_timer49');
  const receiver=readFileSync('lib/LaserGame/relay_receiver.h','utf8');
  assert.match(receiver,/if \(failed\) \{blueUpdate49\(\)\.stop\(\)/);
  assert.match(receiver,/blueUpdate49\(\)\.start\(activityPin,800\)/);
  assert.ok((receiver.match(/blueUpdate49\(\)\.stop\(\)/g)??[]).length>=4);
  assert.match(readFileSync('lib/LaserGame/maintenance.h','utf8'),/ArduinoOTA\.onError.*blueUpdate49\(\)\.stop\(\)/);
});

test('original target red LED is driven by D5 GPIO14 through its resistor, not a direct power LED',()=>{
  const shapes=JSON.parse(readFileSync('PCB/Plastron/1-Schematic_LaserGame_plastron_v1.json','utf8')).schematics[0].dataStr.shape;
  const component=ref=>shapes.find(s=>s.startsWith('LIB')&&s.split('#@$').some(part=>part.startsWith('T~P')&&part.includes('~comment~'+ref+'~')));
  const pin=(ref,label)=>component(ref).split('#@$').filter(p=>p.startsWith('P~')).map(p=>p.split('^^')).find(parts=>parts[3].split('~')[4]===label)?.[1];
  assert.equal(pin('U1','D5'),'590~-500');assert.equal(pin('L1','1'),'730~-500');
  assert(component('R_LED1').includes('670~-500')&&component('R_LED1').includes('700~-500'));
  assert(shapes.some(s=>s.startsWith('W~590 -500 670 -500~')));
  assert(shapes.some(s=>s.startsWith('W~700 -500 730 -500~')));
  assert.equal(pin('U1','D4'),'590~-530');
  assert.match(readFileSync('plastron/plastron.ino','utf8'),/kPowerLed = 14, kAliveLed = 12, kLinkLed = 13/);
});
