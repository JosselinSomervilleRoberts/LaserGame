import {test} from 'node:test';
import {mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('actual journal upgrades legacy 256-byte gun records to 768 bytes and survives all write and restore cuts',()=>{
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});
  const binary=fileURLToPath(new URL('../.build/test_config_journal768',import.meta.url));
  const headers=fileURLToPath(new URL('../lib/LaserGame/',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-I'+headers,'-o',binary,'-'],{input:String.raw`
#include <cassert>
#include <array>
#include <cstring>
#include <iostream>
#include "config_journal.h"
#include "pair_record.h"
#include "game_profile.h"
#include "score_ledger.h"
#include "settings_wire.h"
using namespace lasergame;
struct Cut{};
struct Flash {
  std::array<std::array<uint8_t,4096>,4> sectors;int steps=0,cut=-1;
  Flash(){for(auto& s:sectors)s.fill(255);sectors[3].fill(0xa9);}
  uint8_t* at(uint32_t address){const auto base=address&~uint32_t(4095);int i=base==kConfigBankA?0:base==kConfigBankB?1:base==kConfigMirror?2:base==0x3f9000?3:-1;assert(i>=0);return sectors[i].data()+(address&4095);}
  bool read(uint32_t address,uint8_t* data,size_t size){assert(!(uintptr_t(data)&3)&&!(address&3)&&!(size&3)&&size<=768);memcpy(data,at(address),size);return true;}
  void before(){if(cut==0)throw Cut();}void step(){++steps;if(cut>0&&steps==cut)throw Cut();}
  bool erase(uint32_t address){assert(address!=0x3f9000);before();for(size_t i=0;i<4096;i+=4){memset(at(address+i),255,4);step();}return true;}
  bool write(uint32_t address,const uint8_t* data,size_t size){assert(!(uintptr_t(data)&3));before();for(size_t i=0;i<size;i+=4){for(uint8_t j=0;j<4;++j){assert((at(address+i)[j]&data[i+j])==data[i+j]);at(address+i)[j]&=data[i+j];}step();}return true;}
};
using Payload=std::array<uint8_t,768>;
int main(){
  alignas(4) Payload old,next,third;old.fill(255);const Mac self=gunMac(7);memcpy(old.data(),self.bytes,6);old[30]=7;old[230]=4;
  for(uint8_t i=0;i<28;++i)old[201+i]=i+1;
  encodeIdentity(self,GunKind,old.data()+240);uint8_t pair[6];encodeGunCommit(0x123456,pair);memcpy(old.data()+18,pair,6);
  next=old;ArenaSettings profile;assert(profile.setPlayerName(7,"TEST"));assert(profile.encodePersistent(next.data(),768));ScoreLedger ledger;ledger.reset(0);assert(ledger.encodePersistent(next.data(),768));EpochClock clock;assert(clock.encodePersistent(next.data(),768,0));
  assert(!memcmp(old.data(),next.data(),256));third=next;assert(profile.setPlayerName(7,"NEW"));assert(profile.encodePersistent(third.data(),768));
  Flash legacy;memcpy(legacy.at(kConfigMirror),old.data(),768);ConfigJournal<Flash> seed(legacy,0x123456);assert(seed.begin(256)&&seed.payloadSize()==256);
  ConfigJournal<Flash> migration(legacy,0x123456);assert(migration.begin(768)&&migration.payloadSize()==256&&migration.matches(old.data(),768));
  Flash extended=legacy;ConfigJournal<Flash> complete(extended,0x123456);assert(complete.begin(768)&&complete.commit(next.data(),768)&&complete.payloadSize()==768);assert(extended.at(kConfigBankB)[4]==2&&extended.at(kConfigBankB)[6]==0&&extended.at(kConfigBankB)[7]==3);
  int tests=0;
  for(int stage=0;stage<2;++stage){
    const Flash baseline=stage?extended:legacy;const Payload& before=stage?next:old;const Payload& after=stage?third:next;
    Flash count=baseline;ConfigJournal<Flash> store(count,0x123456);assert(store.begin(768));count.steps=0;assert(store.commit(after.data(),768)&&count.steps==2440);
    for(int cut=0;cut<=2440;++cut){
      Flash interrupted=baseline;ConfigJournal<Flash> attempt(interrupted,0x123456);assert(attempt.begin(768));interrupted.steps=0;interrupted.cut=cut;
      try{attempt.commit(after.data(),768);}catch(const Cut&){}
      assert(interrupted.sectors[stage?1:0]==baseline.sectors[stage?1:0]);interrupted.cut=-1;ConfigJournal<Flash> reboot(interrupted,0x123456);assert(reboot.begin(768));
      assert(!memcmp(interrupted.at(kConfigMirror),before.data(),768)||!memcmp(interrupted.at(kConfigMirror),after.data(),768));assert(reboot.matches(interrupted.at(kConfigMirror),768));assert(interrupted.sectors[3]==baseline.sectors[3]);++tests;
    }
  }
  for(int cut=0;cut<=1216;++cut){
    Flash damaged=extended;damaged.sectors[2].fill(255);const auto a=damaged.sectors[0],b=damaged.sectors[1];damaged.steps=0;damaged.cut=cut;
    ConfigJournal<Flash> recover(damaged,0x123456);try{recover.begin(768);}catch(const Cut&){}
    assert(damaged.sectors[0]==a&&damaged.sectors[1]==b);damaged.cut=-1;ConfigJournal<Flash> reboot(damaged,0x123456);assert(reboot.begin(768)&&!memcmp(damaged.at(kConfigMirror),next.data(),768));++tests;
  }
  ConfigJournal<Flash> wrongSize(extended,0x123456);extended.steps=0;assert(!wrongSize.begin(256)&&extended.steps==0);
  ConfigJournal<Flash> ready(extended,0x123456);assert(ready.begin(768));extended.steps=0;assert(ready.commit(next.data(),768)&&extended.steps==0);assert(!ready.commit(next.data(),256)&&extended.steps==0);
  std::cout<<tests<<" extended/restore word cuts passed; journal object "<<sizeof(ready)<<" bytes\n";
}
`});
  execFileSync(binary);
});
