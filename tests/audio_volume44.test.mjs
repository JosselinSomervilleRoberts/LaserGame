import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {namedCommand,decodeCommand} from '../web/control-wire.mjs';
import {LCD_ICONS} from '../web/lcd-icons.mjs';
import {pixelGlyph,lcdIconLegend} from '../web/lcd-icon-view.mjs';
import {syncLcdIcons} from '../scripts/sync-lcd-icons.mjs';
test('volume is one scoped byte 0–30; old controls and invalid levels cannot encode it',()=>{
  for(let volume=0;volume<=30;volume++){const command=decodeCommand(namedCommand('volume',{version:3,mainPlayer:9,mainTerm:8,player:2,volume,requestId:44}));assert.equal(command.operation,14);assert.deepEqual([...command.payload],[volume]);assert.equal(command.target,2);}
  const portable=Buffer.from(readFileSync('tests/fixtures/control44-volume.hex','utf8').trim(),'hex');assert.deepEqual(Buffer.from(namedCommand('volume',{version:3,mainPlayer:5,mainTerm:7,player:2,volume:0,requestId:42})),portable);
  for(const volume of [-1,31,1.5,null])assert.throws(()=>namedCommand('volume',{version:3,mainPlayer:9,mainTerm:8,player:2,volume}));
  assert.throws(()=>namedCommand('volume',{version:2,player:2,volume:22}));
});
test('actual volume saves only on Apply, before DFPlayer changes, preserves identity and fails safely',()=>{
  const source=readFileSync('gun/runtime41.h','utf8'),start=source.indexOf('bool setVolume44(');let depth=0,end=source.indexOf('{',start);
  for(;end<source.length;++end){if(source[end]==='{')++depth;if(source[end]==='}'&&!--depth){++end;break;}}
  mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-Ilib/LaserGame','-o','.build/test_volume44','-'],{input:`
#include <cassert>
#include <cstring>
#include "audio_volume.h"
#define F(value) value
uint8_t volume=22;int commits=0,calls=0,errors=0;bool fail=false;
namespace lasergame{bool commitStorage(){++commits;return !fail;}}
struct{uint8_t bytes[768];uint8_t read(size_t at){return bytes[at];}void write(size_t at,uint8_t value){bytes[at]=value;}}EEPROM;
struct{void volume(uint8_t value){assert(EEPROM.bytes[254]==value&&EEPROM.bytes[255]==0x56);++calls;}}myDFPlayer;
void error41(const char*,const char*,bool unsafe){assert(unsafe);++errors;}
${source.slice(start,end)}
int main(){memset(EEPROM.bytes,0xa9,sizeof(EEPROM.bytes));assert(lasergame::savedVolume44(255,255)==22);assert(lasergame::savedVolume44(0,0x56)==0);
 assert(setVolume44(0)&&volume==0&&commits==1&&calls==1);assert(setVolume44(0)&&commits==1&&calls==1);assert(!setVolume44(31)&&commits==1);
 for(size_t i=0;i<768;i++)if(i!=254&&i!=255)assert(EEPROM.bytes[i]==0xa9);
 fail=true;assert(!setVolume44(30)&&volume==0&&calls==1&&errors==1);
}`});execFileSync('.build/test_volume44');
});
test('LCD legend and firmware share exact distinct 5×8 bitmap data, with no extra blank splash',()=>{
  syncLcdIcons({check:true});assert.equal(LCD_ICONS.length,7);assert.equal(new Set(LCD_ICONS.map(icon=>icon.rows.join(','))).size,7);
  for(const icon of LCD_ICONS){const svg=pixelGlyph(icon);assert.equal((svg.match(/<rect /g)??[]).length,40);assert.equal((svg.match(/class="pixel-on"/g)??[]).length,icon.rows.reduce((sum,row)=>sum+row.toString(2).replace(/0/g,'').length,0));}
  assert.match(lcdIconLegend(),/Linked to Main/);const gun=readFileSync('gun/gun.ino','utf8');assert.doesNotMatch(gun,/lcd.print\("Laser Game"\)/);
});
