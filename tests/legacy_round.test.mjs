import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('only the first protocol migration releases an incompatible saved round',()=>{
  const source=readFileSync(new URL('../gun/gun.ino',import.meta.url),'utf8');
  const start=source.indexOf('  if (migrating && started) {');
  const end=source.indexOf('\n  uint8_t commitRecord',start);
  assert.ok(start>0&&end>start);
  const body=`
#define F(value) value
#include <cassert>
#include <cstdint>
#include <cstring>
struct {uint8_t bytes[256];void write(int i,uint8_t v){bytes[i]=v;}} EEPROM;
struct {bool ready=true;} radio;
struct {void println(const char*){}} Serial;
int commits=0;bool commitOkay=true;
namespace lasergame {bool commitStorage(){++commits;return commitOkay;}}
bool started=false;
void migrate(bool migrating){${source.slice(start,end)}}
int main(){
  for(bool first:{false,true})for(bool running:{false,true}) {
    memset(EEPROM.bytes,0x32,sizeof(EEPROM.bytes));EEPROM.bytes[100]=running;
    uint8_t before[256];memcpy(before,EEPROM.bytes,sizeof(before));
    started=running;commits=0;radio.ready=true;commitOkay=true;migrate(first);
    assert(started==(running&&!first));assert(commits==0); // One later kind/profile checkpoint owns the write.
    assert(EEPROM.bytes[100]==uint8_t(running&&!first));
    for(int i=0;i<256;++i)if(i!=100)assert(EEPROM.bytes[i]==before[i]);
  }
  started=true;commitOkay=false;radio.ready=true;commits=0;migrate(true);
  assert(radio.ready&&commits==0); // Staging never performs an unsafe early commit.
}
`;
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});
  const binary=fileURLToPath(new URL('../.build/test_legacy_round',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-include','initializer_list','-o',binary,'-'],{input:body});
  execFileSync(binary);
});
