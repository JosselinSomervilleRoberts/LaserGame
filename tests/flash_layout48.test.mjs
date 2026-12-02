import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

test('generated names use ESP flash storage and every production table access is flash-safe',()=>{
  const generated=readFileSync('lib/LaserGame/equipment_defaults.h','utf8'),profile=readFileSync('lib/LaserGame/game_profile.h','utf8');
  assert.match(generated,/defined\(ESP8266\).*defined\(ARDUINO_ARCH_ESP8266\)/);
  assert.match(generated,/#define LASERGAME_EQUIPMENT_STORAGE PROGMEM/);
  assert.match(generated,/kEquipmentPlayerNames42\[15\]\[8\] LASERGAME_EQUIPMENT_STORAGE/);
  assert.match(profile,/memcpy_P\(value.names, kEquipmentPlayerNames42, sizeof\(value.names\)\)/);
  assert.match(profile,/memcmp_P\(value.names\+9,kEquipmentPlayerNames42\+9,48\)/);
  assert.equal((profile.match(/kEquipmentPlayerNames42/g)||[]).length,4); // Both ESP/host branches, no raw hidden access.
});

test('LCD rule/menu labels use flash-only pointers through bounded copies, never strlen or printf on flash',()=>{
  const source=path=>readFileSync(path,'utf8').replace(/^#pragma once\n/gm,'').replace(/^#include <pgmspace.h>\n/gm,'');
  const state=source('lib/LaserGame/display_state.h'),lcd=source('lib/LaserGame/lcd41.h').replace(/^#include "display_state.h"\n/gm,'');
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_lcd_flash_layout48','-'],{input:`
#include <cassert>
#include <cstdint>
#include <cstring>
#include <map>
#include <string>
#define ESP8266 1
static std::map<uintptr_t,const char*> literals;static unsigned flashReads=0;
const char* fakeFlash(const char* value){const uintptr_t key=0x1000+literals.size()*4;literals[key]=value;return reinterpret_cast<const char*>(key);}
#define PSTR(value) fakeFlash(value)
char* strncpy_P(char* output,const char* source,size_t size){
  ++flashReads;const auto found=literals.find(reinterpret_cast<uintptr_t>(source));assert(found!=literals.end());
  return std::strncpy(output,found->second,size);
}
${state}
${lcd}
using namespace lasergame;
int main(){
  const char* names[]={"Respawn","Reload","Shot interval","Magazine","Mode","Lives / respawns","Unlimited ammo","Round duration","Target lights","Friendly fire","Death front","Death back","Kill front","Kill back","Hold to fire","Shot sound off","Confirm off","Unsafe IR"};
  DisplayState41 state;DisplayView41 view;view.gun=view.main=5;view.front=view.back=true;
  state.menu=Menu41::Rules;
  for(uint8_t field=0;field<18;++field){state.selection=field;const auto frame=formatLcd41(state,view,10000);
    const size_t length=std::strlen(names[field])<14?std::strlen(names[field]):14;
    assert(!std::memcmp(frame.rows[0],names[field],length));
  }
  state.menu=Menu41::Main;state.selection=0;auto frame=formatLcd41(state,view,10000);
  assert(!std::memcmp(frame.rows[0],"Disconnect",10));
  state.menu=Menu41::Cheats;state.selection=0;frame=formatLcd41(state,view,10000);
  assert(!std::memcmp(frame.rows[0],"Invincible",10));
  struct{char text[4];char guard[4];} bounded;std::memset(&bounded,'Z',sizeof(bounded));
  displayLiteralCopy41(bounded.text,sizeof(bounded.text),PSTR("too-long"));
  assert(!std::strcmp(bounded.text,"too")&&!std::memcmp(bounded.guard,"ZZZZ",4));
  assert(flashReads>=39); // Rule name/unit plus menus and bounded-copy check.
}
`});execFileSync('.build/test_lcd_flash_layout48');
});
