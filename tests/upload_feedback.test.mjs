import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
test('actual upload indicator and LCD progress are bounded and suppress duplicate redraws',()=>{
  const receiver=readFileSync(new URL('../lib/LaserGame/relay_receiver.h',import.meta.url),'utf8');
  const gun=readFileSync(new URL('../gun/gun.ino',import.meta.url),'utf8');
  const blink=receiver.slice(receiver.indexOf('inline bool uploadBlink'),receiver.indexOf('inline bool recordFlashResult'));
  const start=gun.indexOf('void showUploadProgress(uint32_t done, uint32_t total) {');
  const progress=gun.slice(start,gun.indexOf('\nbool handleDisconnectHold()',start));
  const fixture=`
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <string>
#include "lcd41.h"
#include "power_policy.h"
using lasergame::updateBlue49;
template<typename T>T min(T a,T b){return a<b?a:b;}
uint32_t clockNow=250;uint32_t millis(){return clockNow;}constexpr uint8_t led=15;
void digitalWrite(uint8_t,bool){}
${blink}
namespace lasergame {using ::uploadBlink;}
namespace lasergame {struct Blue{void start(int,uint16_t){}};Blue& blueUpdate49(){static Blue blue;return blue;}}
struct{struct{bool on=false;}power410;}fieldConsole;
int draws=0;uint8_t units=0;
lasergame::DisplayState41 display41;lasergame::LcdDiff41 diff;std::string title;
void drawFrame41(const lasergame::LcdFrame41& frame){
  bool changed=diff.bankChanged(frame);for(uint8_t row=0;row<2;++row)for(uint8_t col=0;col<16;++col)changed=changed||diff.changed(frame,row,col);
  if(changed)++draws;diff.remember(frame);units=0;for(uint8_t col=0;col<16;++col)if(frame.rows[1][col]>=1&&frame.rows[1][col]<=5)units+=frame.rows[1][col];
  title=std::string(frame.rows[0],16);while(!title.empty()&&title.back()==' ')title.pop_back();
}
void drawHold(const char* text,uint8_t value,bool){lasergame::LcdFrame41 frame;lasergame::lcdBar41(frame,text,value);drawFrame41(frame);}
${progress}
int main(){
 assert(!uploadBlink(0)&&uploadBlink(100)&&!uploadBlink(200));
 for(uint32_t at=0;at<2000;at++)assert(!uploadBlink(at,true));
 showUploadProgress(0,0);assert(draws==1&&units==0&&title=="Updating   0%");
 showUploadProgress(0,1000);assert(draws==1);
 showUploadProgress(500,1000);assert(draws==2&&units==40&&title=="Updating  50%");
 showUploadProgress(1000,1000);assert(draws==3&&units==80&&title=="Updating 100%");
 showUploadProgress(2000,1000);assert(draws==3&&units==80);
}
`;
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});
  const binary=fileURLToPath(new URL('../.build/test_upload_feedback',import.meta.url));
  const headers=fileURLToPath(new URL('../lib/LaserGame/',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-I'+headers,'-o',binary,'-'],{input:fixture});
  execFileSync(binary);
  assert.match(receiver,/ESPhttpUpdate\.setLedPin\(-1\)/);
  assert.match(receiver,/blueUpdate49\(\)\.start\(activityPin,100\)/);
  assert.match(receiver,/ESPhttpUpdate\.onProgress/);
  assert.match(gun,/Update\.onProgress\(showUploadProgress\)/);
  assert.match(gun,/Update\.begin\(meta\.bytes,\s*U_FLASH\)/);
  const target=readFileSync(new URL('../plastron/plastron.ino',import.meta.url),'utf8');
  assert.match(target,/relayReceiver\.begin\([\s\S]*"target",\s*selfId,\s*power410\.on\?-1:kLinkLed\)/);
});
