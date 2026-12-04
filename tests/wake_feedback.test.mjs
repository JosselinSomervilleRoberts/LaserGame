import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const block=(source,marker)=>{
  const start=source.indexOf(marker);assert.ok(start>=0,marker);let depth=0;
  for(let end=source.indexOf('{',start);end<source.length;end++){
    if(source[end]==='{')depth++;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);
  }
  assert.fail('Unclosed '+marker);
};
test('sleeping startup/lobby frames stay normal and unlit; wake feedback cancels, commits once and consumes both buttons until release',()=>{
  const gun=readFileSync('gun/gun.ino','utf8'),runtime=readFileSync('gun/runtime_services.h','utf8');
  mkdirSync('.build',{recursive:true});
  const binary='.build/test_wake_feedback';
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o',binary,'-'],{input:`
#include <cassert>
#include <cstring>
#include <initializer_list>
#include "lcd.h"
#include "kit_control.h"
#define LOW 0
#define HIGH 1
#define A0 0
#define F(value) value
using namespace lasergame;
uint32_t now=100;uint32_t millis(){return now;}
unsigned adcReads=0,commits=0,errors=0,backlightOns=0,backlightOffs=0,normalFrames=0;
bool physicalBlue=false,physicalBlack=false,commitOkay=true,started=false,needRefreshAll=false;
bool audioInitialized=false,configurationValidated=false;
const uint8_t buttons[]={16,2,0},laser=14,led=15;uint8_t volume=22;
bool buttonStates[4]={};
int analogRead(int pin){assert(pin==A0);adcReads++;return physicalBlue?200:0;}
int digitalRead(uint8_t pin){assert(pin==buttons[2]);return physicalBlack?LOW:HIGH;}
void digitalWrite(uint8_t,bool){}
struct Guard{bool failed=false;};
namespace lasergame{
Guard& storageGuard(){static Guard guard;return guard;}
bool commitStorage(){commits++;storageGuard().failed=!commitOkay;return commitOkay;}
struct Blue{void idle(uint8_t,bool){}void stop(){}};
Blue& blueUpdate(){static Blue blue;return blue;}
}
struct{bool lowPower=true,pairing=false,pairRequested=false;}connection;
struct{uint32_t localRevision=150,globalRevision=200;bool encode(uint8_t*,size_t,uint32_t){return true;}}gameState;
struct{MainRole role;LowPowerState lowPowerState;uint32_t powerExpected=0;struct{bool ended=true;bool valid(){return false;}}gameDescriptor;}fieldConsole;
struct{uint8_t bytes[1152]={};unsigned writes=0;uint8_t read(size_t i){return bytes[i];}void write(size_t i,uint8_t value){writes++;bytes[i]=value;}uint8_t* getDataPtr(){return bytes;}size_t length(){return sizeof(bytes);}}EEPROM;
struct{void clear(){}}soundQueue;
struct{void block(){}}triggerGate;
struct{void sleep(){assert(audioInitialized);}void wakeUp(){assert(!fieldConsole.lowPowerState.on&&fieldConsole.lowPowerState.valid&&audioInitialized&&configurationValidated);}void volume(uint8_t){assert(audioInitialized);}}myDFPlayer;
struct LCD{
  bool backlit=false;uint8_t row=0,column=0;unsigned writes=0,glyphs=0;char cells[2][17]={};
  void init(){assert(!backlit&&!audioInitialized&&!configurationValidated);}
  void clear(){memset(cells,' ',sizeof(cells));cells[0][16]=cells[1][16]=0;row=column=0;}
  void backlight(){assert(!fieldConsole.lowPowerState.on&&fieldConsole.lowPowerState.valid&&audioInitialized&&configurationValidated);backlit=true;backlightOns++;}
  void noBacklight(){backlit=false;backlightOffs++;}
  void createChar(uint8_t,const uint8_t*){assert(!fieldConsole.lowPowerState.on||!backlit);glyphs++;}
  void setCursor(uint8_t c,uint8_t r){assert(!fieldConsole.lowPowerState.on||!backlit);column=c;row=r;}
  void write(uint8_t value){assert(!fieldConsole.lowPowerState.on||!backlit);assert(column<16&&row<2);cells[row][column++]=char(value);writes++;}
}lcd;
DisplayState display;LcdDiff lcdDiff;WakeHold wakeHold;
void showError(const char*,const char*,bool){errors++;}
${block(gun,'void drawFrame(')}
DisplayView normalView(){DisplayView view;view.gun=view.main=9;view.frontId=3;view.backId=4;view.name="CREED";return view;}
void affichage(){normalFrames++;drawFrame(formatLcdFrame(display,normalView(),now));}
${block(gun,'void serviceDisplay() {')}
${block(gun,'bool blueButtonPressed()')}
${block(runtime,'void gunPowerHardware()')}
${block(gun,'void init_lcd()')}
void applyBootPower(){${block(gun,'{uint8_t bytes[lasergame::kPowerRecordBytes];')}}
${block(runtime,'lasergame::AckCode applyGunPower(')}
${block(runtime,'lasergame::AckCode wakeGunFromButtons(')}
${block(gun,'bool handleWakeHold()')}
void setup(uint32_t start,bool asleep=true,bool corrupt=false){
  now=start;physicalBlue=physicalBlack=false;commitOkay=true;started=false;storageGuard().failed=false;
  commits=errors=backlightOns=backlightOffs=normalFrames=0;needRefreshAll=false;
  audioInitialized=configurationValidated=false;
  connection.lowPower=true;connection.pairing=connection.pairRequested=false;
  wakeHold=WakeHold();display=DisplayState();display.boot(now);lcdDiff=LcdDiff();lcd=LCD();
  fieldConsole.role.id=9;fieldConsole.role.generation=16;
  fieldConsole.lowPowerState.valid=true;fieldConsole.lowPowerState.main=9;fieldConsole.lowPowerState.generation=16;
  fieldConsole.lowPowerState.ticket=100;fieldConsole.lowPowerState.on=asleep;
  uint8_t receipt[kPowerRecordBytes];fieldConsole.lowPowerState.encode(receipt);memcpy(EEPROM.bytes+kGunPowerOffset,receipt,sizeof(receipt));
  if(corrupt)EEPROM.bytes[kGunPowerOffset+kPowerRecordBytes-1]^=1;
  fieldConsole.lowPowerState=LowPowerState();
  memset(EEPROM.bytes+12,42,12);EEPROM.writes=0;gameState.localRevision=150;gameState.globalRevision=200;
  init_lcd();assert(!lcd.backlit&&backlightOns==0);
  audioInitialized=configurationValidated=true;applyBootPower();
  assert(lcd.backlit==(!asleep&&!corrupt)&&backlightOns==unsigned(!asleep&&!corrupt));
}
void checkSleep(){assert(!lcd.backlit&&backlightOns==0);const auto expected=formatLcdFrame(display,normalView(),now);assert(!memcmp(lcd.cells[0],expected.rows[0],16)&&!memcmp(lcd.cells[1],expected.rows[1],16));}
void chord(){physicalBlue=physicalBlack=true;now+=20;assert(handleWakeHold());assert(wakeHold.holding&&!wakeHold.fired);}
int main(){
  static_assert(sizeof(WakeHold)<=8,"Wake feedback must not grow the hold state");
  setup(20,false);assert(lcd.backlit&&backlightOns==1&&!commits&&!EEPROM.writes);serviceDisplay();
  assert(!memcmp(lcd.cells[0],"PLAYER 9  V",11));
  setup(50,true,true);serviceDisplay();checkSleep();assert(!fieldConsole.lowPowerState.valid&&fieldConsole.lowPowerState.on);
  for(uint32_t start:{100u,UINT32_MAX-1000u}){
    setup(start);assert(handleWakeHold());checkSleep();assert(!commits&&!EEPROM.writes);
    assert(!memcmp(lcd.cells[0],"PLAYER 9  V",11)); // Persisted Sleep boots on the same initial frame, unlit.
    physicalBlack=true;now+=20;assert(handleWakeHold());checkSleep();assert(!wakeHold.holding); // No black-only wake.
    chord();const uint32_t began=now;assert(!memcmp(lcd.cells[0],"Wake gun",8));
    now=began+1000;assert(handleWakeHold());assert(wakeHold.progress(now)==40);
    for(uint8_t column=0;column<8;column++)assert(lcd.cells[1][column]==5);
    assert(!lcd.backlit&&!commits&&!EEPROM.writes&&backlightOns==0);
    const unsigned before=lcd.writes,beforeAdc=adcReads;now+=4;assert(handleWakeHold());assert(lcd.writes==before&&adcReads==beforeAdc);
    physicalBlue=false;now+=20;assert(handleWakeHold());checkSleep();assert(!wakeHold.consumed()&&!commits&&!EEPROM.writes);
    chord();const uint32_t wakeAt=now;display.openMenu(now);
    now=wakeAt+1999;assert(handleWakeHold());assert(!commits&&!EEPROM.writes&&!lcd.backlit);
    now=wakeAt+2000;assert(handleWakeHold());assert(commits==1&&!fieldConsole.lowPowerState.on&&lcd.backlit&&backlightOns==1);
    assert(normalFrames>0&&display.menu==Menu41::Closed&&needRefreshAll);
    assert(!memcmp(lcd.cells[0],"DECO FRONT 3",12)); // No optimistic target/readiness flags after local wake.
    for(uint8_t i=12;i<24;i++)assert(EEPROM.bytes[i]==42);
    now+=10000;assert(handleWakeHold());assert(commits==1&&wakeHold.consumed());
    physicalBlue=false;now+=20;assert(handleWakeHold());assert(wakeHold.consumed()&&commits==1); // Remaining black cannot become a menu hold.
    physicalBlack=false;now+=20;assert(!handleWakeHold());assert(!wakeHold.consumed()&&commits==1);
  }
  setup(50000);chord();const unsigned beforeFailure=normalFrames;commitOkay=false;now+=2000;assert(handleWakeHold());
  assert(commits==1&&fieldConsole.lowPowerState.on&&!lcd.backlit&&backlightOns==0&&errors==1);
  assert(!memcmp(lcd.cells[0]+2,"Wake failed",11)&&!memcmp(lcd.cells[1],"Release / retry",15));
  now+=6000;assert(handleWakeHold());assert(commits==1&&errors==1&&normalFrames==beforeFailure);
  physicalBlue=false;now+=20;assert(handleWakeHold());assert(commits==1&&wakeHold.consumed());
  physicalBlack=false;now+=20;assert(handleWakeHold());checkSleep();assert(!wakeHold.consumed());
  setup(70000);connection.pairing=true;chord();now+=2000;assert(handleWakeHold());
  assert(!commits&&!EEPROM.writes&&!lcd.backlit&&errors==1&&!normalFrames); // Rejected wake never pretends awake.
  now+=6000;assert(handleWakeHold());assert(!commits&&errors==1);
  setup(90000);chord();fieldConsole.lowPowerState.on=false;now+=1000;
  assert(handleWakeHold()&&wakeHold.consumed()&&!commits); // External wake during a hold does not duplicate a write.
  physicalBlue=false;now+=20;assert(handleWakeHold()&&wakeHold.consumed());
  physicalBlack=false;now+=20;assert(!handleWakeHold()&&!wakeHold.consumed());
}
`});
  execFileSync(binary);
  const handler=block(gun,'bool handleWakeHold()'),renderer=block(gun,'void serviceDisplay() {');
  assert.doesNotMatch(handler+renderer,/analogRead|lcd\.init|lcd\.begin|lcd\.backlight|radio\.send|requestPacked|EEPROM\.write/);
  assert.match(handler,/blueButtonPressed\(\)/);
  assert.match(handler,/code==lasergame::AckOk&&!fieldConsole\.lowPowerState\.on/);
  assert.match(renderer,/fieldConsole\.lowPowerState\.on&&wakeHold\.consumed\(\)/);
  assert.match(renderer,/else affichage\(\)/);
  assert.doesNotMatch(block(gun,'void init_lcd()'),/\.backlight\(\)/);
  const startup=block(gun,'void setup()');
  assert.ok(startup.indexOf('init_df_player();')<startup.indexOf('fieldConsole.lowPowerState.decode(bytes)'));
  assert.ok(startup.indexOf('init_data();')<startup.indexOf('fieldConsole.lowPowerState.decode(bytes)'));
  assert.match(startup,/lowPowerState\.decode\(bytes\);fieldConsole\.powerExpected=fieldConsole\.lowPowerState\.value\(\);gunPowerHardware\(\)/);
});
