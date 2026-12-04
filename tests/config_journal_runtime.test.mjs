import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

test('runtime journal uses one role-sized immutable snapshot and releases it on every exit', () => {
  mkdirSync('.build', {recursive: true});
  execFileSync(process.env.CXX ?? 'c++', ['-x', 'c++', '-std=c++11', '-Wall', '-Wextra', '-Werror',
    '-pedantic', '-fsanitize=undefined', '-Ilib/LaserGame', '-o', '.build/test_communication_journal_runtime', '-'], {input: String.raw`
#include <cassert>
#include <cstdlib>
#include <cstring>
#include <initializer_list>
#include <new>
#include "config_journal.h"
using namespace lasergame;
size_t allocated=0, requested=0;
bool allocationFails=false;
void* operator new[](size_t size,const std::nothrow_t&) noexcept {
  requested=size;
  if(allocationFails)return nullptr;
  assert(!allocated);
  void* result=std::malloc(size);if(result)allocated=size;
  return result;
}
void operator delete[](void* memory) noexcept {if(memory){assert(allocated);allocated=0;std::free(memory);}}
struct Flash {
  alignas(4) uint8_t sectors[3][4096];
  unsigned writes=0;
  bool failRead=false,failWrite=false,reenter=false,mutate=false;
  uint8_t* input=nullptr;
  ConfigJournal<Flash>* journal=nullptr;
  Flash(){memset(sectors,255,sizeof(sectors));}
  uint8_t* at(uint32_t address){
    const uint32_t base=address&~uint32_t(4095);
    const int index=base==kConfigBankA?0:base==kConfigBankB?1:base==kConfigMirror?2:-1;
    assert(index>=0);return sectors[index]+(address&4095);
  }
  bool read(uint32_t address,uint8_t* data,size_t size){
    assert(!(uintptr_t(data)&3)&&!(size&3));
    if(reenter){reenter=false;assert(!journal->commit(input,1152));assert(!journal->begin(1152));}
    if(failRead)return false;
    memcpy(data,at(address),size);return true;
  }
  bool erase(uint32_t address){
    if(mutate){mutate=false;input[1000]^=0xff;}
    ++writes;memset(at(address),255,4096);return true;
  }
  bool write(uint32_t address,const uint8_t* data,size_t size){
    assert(!(uintptr_t(data)&3)&&!(size&3));
    if(failWrite)return false;
    ++writes;memcpy(at(address),data,size);return true;
  }
};
int main(){
  for(size_t size:{size_t(256),size_t(768),size_t(1152)}){
    Flash flash;alignas(4) uint8_t old[1152],next[1152];memset(old,255,sizeof(old));
    const auto self=gunMac(9);memcpy(old,self.bytes,6);old[30]=9;
    memcpy(next,old,sizeof(next));next[size-4]=33;
    memcpy(flash.at(kConfigMirror),old,size);ConfigJournal<Flash> journal(flash,0x123456);
    assert(journal.begin(size));flash.writes=0;
    allocationFails=true;assert(!journal.commit(next,size)&&!allocated&&!flash.writes&&requested==size);
    allocationFails=false;assert(journal.commit(next,size)&&!allocated&&requested==size);
    assert(!memcmp(flash.at(kConfigMirror),next,size));
    const unsigned writes=flash.writes;assert(journal.commit(next,size)&&flash.writes==writes&&!allocated);
    flash.failRead=true;assert(!journal.commit(next,size)&&!allocated&&flash.writes==writes);
    flash.failRead=false;assert(journal.commit(next,size)&&!allocated);
    next[size-4]=34;flash.failWrite=true;assert(!journal.commit(next,size)&&!allocated);
    flash.failWrite=false;assert(journal.commit(next,size)&&!allocated);
  }
  Flash flash;alignas(4) uint8_t next[1152],expected[1152];memset(next,255,sizeof(next));
  const auto self=gunMac(9);memcpy(next,self.bytes,6);next[30]=9;
  memcpy(flash.at(kConfigMirror),next,sizeof(next));ConfigJournal<Flash> journal(flash,0x123456);
  assert(journal.begin(1152));next[1000]=33;memcpy(expected,next,sizeof(next));
  flash.input=next;flash.journal=&journal;flash.reenter=flash.mutate=true;
  assert(journal.commit(next,1152)&&!allocated&&journal.initialized());
  assert(next[1000]!=expected[1000]&&!memcmp(flash.at(kConfigMirror),expected,sizeof(expected)));
  assert(journal.matches(expected,1152));
  // Failed/reentrant attempts cannot leave the transaction permanently busy.
  assert(journal.commit(next,1152)&&!allocated&&journal.matches(next,1152));
}
`});
  execFileSync('.build/test_communication_journal_runtime');
  const journal = readFileSync('lib/LaserGame/config_journal.h', 'utf8');
  const commit = journal.slice(journal.indexOf('  bool commit('), journal.indexOf('\n private:'));
  assert.doesNotMatch(commit, /payload\[kConfigMaxBytes\]/);
  assert.match(commit, /new \(std::nothrow\) uint32_t\[size \/ 4\]/);
  const runtime = readFileSync('gun/runtime_services.h', 'utf8');
  const command = runtime.slice(runtime.indexOf('lasergame::CommandResult handleCommand('));
  assert.doesNotMatch(command, /ArenaSettings next/);
  assert.match(runtime, /__attribute__\(\(noinline\)\) lasergame::CommandResult handleArenaCommand/);
});
