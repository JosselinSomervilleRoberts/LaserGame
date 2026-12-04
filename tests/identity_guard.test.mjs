import {test} from 'node:test';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
test('identity guard prevents damaged RAM/flash from erasing existing identity',()=>{
  const identity=readFileSync(new URL('../lib/LaserGame/identity_guard.h',import.meta.url),'utf8').replace('#pragma once','').replace('#include "identity.h"','');
  const source=readFileSync(new URL('../lib/LaserGame/storage_commit.h',import.meta.url),'utf8');
  const start=source.indexOf('inline bool commitStorage()'),commit=source.slice(start,source.lastIndexOf('\n}'));
  const fixture=`
#include <cassert>
#include <cstring>
#include <cstdint>
#include "identity.h"
using namespace lasergame;
${identity}
constexpr uint32_t EEPROM_start=0x405fb000;
uint8_t flash[256]={};int writes=0,logs=0;bool readFail=false,damageAfterWrite=false;
struct {uint8_t data[256]={};size_t length(){return 256;}const uint8_t* getConstDataPtr(){return data;}bool commit(){++writes;memcpy(flash,data,256);if(damageAfterWrite)flash[0]=0;return true;}} EEPROM;
struct {uint32_t heap=24000,block=20000;uint32_t getFreeHeap(){return heap;}uint32_t getMaxFreeBlockSize(){return block;}bool flashRead(uint32_t address,uint32_t* out,size_t bytes){assert(address==0x3fb000&&bytes==256);if(readFail)return false;memcpy(out,flash,bytes);return true;}} ESP;
struct {void println(const char*){++logs;}} Serial;
inline IdentityGuard& storageGuard(){static IdentityGuard guard;return guard;}
inline bool armStorageGuard(){return storageGuard().arm(EEPROM.getConstDataPtr());}
struct Journal{bool commit(const uint8_t*,size_t size){assert(size==256);return EEPROM.commit();}};
Journal& configJournal(){static Journal journal;return journal;}
${commit}
void reset(){storageGuard()=IdentityGuard();memset(EEPROM.data,0,256);memset(flash,0,256);writes=logs=0;readFail=damageAfterWrite=false;ESP.heap=24000;ESP.block=20000;}
void target(){reset();for(int i=0;i<4;++i)EEPROM.data[i]=EEPROM.data[6+i]=50;EEPROM.data[4]=EEPROM.data[10]=80;EEPROM.data[5]=17;EEPROM.data[11]=18;EEPROM.data[24]=1;EEPROM.data[25]=160;memcpy(flash,EEPROM.data,256);assert(armStorageGuard());}
int main(){
 reset();assert(!armStorageGuard()&&!commitStorage()&&writes==0);
 target();EEPROM.data[32]=80;assert(commitStorage()&&writes==1); // pairing may change
 target();EEPROM.data[12]=50;EEPROM.data[17]=9;assert(commitStorage()); // owner may change
 target();EEPROM.data[0]=0;assert(!commitStorage()&&writes==0&&logs==1&&flash[0]==50);
 EEPROM.data[0]=50;assert(!commitStorage()&&writes==0); // failure latches
 target();flash[6]=0;assert(!commitStorage()&&writes==0);
 target();EEPROM.data[24]=2;assert(!commitStorage()&&writes==0);
 target();EEPROM.data[25]=32;assert(!commitStorage()&&writes==0);
 target();readFail=true;assert(!commitStorage()&&writes==0);
 target();damageAfterWrite=true;assert(!commitStorage()&&writes==1&&storageGuard().failed);
 target();EEPROM.data[32]=77;ESP.heap=6287;assert(!commitStorage()&&writes==0&&storageGuard().failed);ESP.heap=6288;assert(!commitStorage()&&writes==0&&flash[32]==0);
 target();EEPROM.data[32]=77;ESP.block=287;assert(!commitStorage()&&writes==0&&storageGuard().failed);ESP.block=288;assert(!commitStorage()&&writes==0&&flash[32]==0);
 target();ESP.heap=6288;ESP.block=288;assert(commitStorage()&&writes==1); // Exact reserve boundary still fits.
 reset();for(int i=0;i<5;++i)EEPROM.data[i]=50;EEPROM.data[5]=EEPROM.data[30]=9;memcpy(flash,EEPROM.data,256);assert(armStorageGuard());
 EEPROM.data[99]=160;assert(commitStorage());EEPROM.data[30]=5;assert(!commitStorage()&&writes==1);
}
`;
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});
  const binary=fileURLToPath(new URL('../.build/test_identity_guard',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o',binary,'-'],{input:fixture});
  execFileSync(binary);
});
