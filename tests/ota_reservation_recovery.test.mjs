import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
function block(s,marker){const at=s.indexOf(marker);assert.ok(at>=0);let depth=0;for(let end=s.indexOf('{',at);end<s.length;++end){if(s[end]==='{')++depth;if(s[end]==='}'&&!--depth)return s.slice(at,end+1);}assert.fail(marker);}
test('direct OTA stops an offline-owner reservation only for a valid current-Main job and preserves the complete pairing',()=>{
  const source=readFileSync('plastron/plastron.ino','utf8'),handler=block(source,'if(event.packet.idMessage==lasergame::kHomeOta)');
  mkdirSync('.build',{recursive:true});const path='.build/test_home_reservation';
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o',path,'-'],{input:`
#define LASERGAME_PASSWORD "test-api-password"
#define LASERGAME_WIFI_PASSWORD "test-arena-password"
#include <cassert>
#include <cstring>
#include "connection.h"
#include "main_role.h"
#include "home_ota.h"
using namespace lasergame;
TargetConnection connection;MainRole mainRole;int saves=0,updates=0,stops=0;uint32_t flashToken=42;
namespace lasergame{struct Guard{bool failed=false;};Guard& storageGuard(){static Guard g;return g;}uint32_t lastFlashResult(){return flashToken;}void saveRole(MainRole& role){role.dirty=false;}}
struct{struct{bool value=false;bool on()const{return value;}}state;}testController;
struct{bool ready=true;}radio;
struct{void disableIRIn(){++stops;}}irrecv;void esp_now_deinit(){++stops;}
struct CRGB{enum{Black=0};};int leds[9];const int kLedCount=9,kLinkLed=13;const uint8_t selfId=20;
void fill_solid(int*,int,int){}struct{void show(){}}FastLED;
struct{bool active=false;uint32_t token=0;void begin(uint8_t main,const RadioReport& image,const char* kind,uint8_t id,int pin){assert(main==9&&id==20&&pin==13&&!strcmp(kind,"target")&&image.packet.value==100);++updates;}}homeReceiver;
struct Received{Mac from;Packet packet;uint8_t extra[12];};
void savePairing(){++saves;assert(connection.gun==gunMac(3)&&connection.sibling.bytes[5]==19&&connection.paired&&connection.preparedToken==123&&!connection.reservedForRound());}
void process(const Received& event){for(int once=0;once<1;++once){${handler}}}
void reset(){connection=TargetConnection();connection.gun=gunMac(3);connection.sibling=gunMac(19);connection.sibling.bytes[4]=0x50;connection.paired=true;connection.preparedToken=123;connection.transactionPhase=3;connection.online=false;connection.state=targetState(64,true,true,true,true);mainRole.id=9;mainRole.generation=10;saves=updates=stops=0;radio.ready=true;testController.state.value=false;homeReceiver.active=false;homeReceiver.token=0;flashToken=42;}
int main(){
 RadioReport image;image.packet=Packet(kHomeOta,100);image.packet.term=10;assert(parseHomeOtaSpec("192,168,1,8,8767,4096,414",image));
 for(int bad=0;bad<8;++bad){reset();Received event;event.from=gunMac(9);event.packet=image.packet;memcpy(event.extra,image.extra,12);
  if(bad==1)event.from=gunMac(8);if(bad==2)event.packet.term=9;if(bad==3)event.extra[10]=0;if(bad==4)testController.state.value=true;if(bad==5)connection.pending=true;if(bad==6)homeReceiver.token=100;if(bad==7)flashToken=100;
  process(event);assert(connection.gun==gunMac(3)&&connection.sibling.bytes[5]==19&&connection.preparedToken==123&&connection.paired);
  if(!bad){assert(saves==1&&updates==1&&stops==2&&!radio.ready&&!connection.reservedForRound());}
  else{assert(!saves&&!updates&&!stops&&radio.ready&&connection.reservedForRound());}
 }
}
`});execFileSync(path);
});
