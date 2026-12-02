import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
test('1152-byte journal upgrades a legacy bank and survives every four-byte cut including the 128-byte tail',()=>{
  const source=readFileSync('tests/config_journal.test.mjs','utf8');
  const flash=source.slice(source.indexOf('struct PowerCut{};'),source.indexOf('using Payload='));
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_config_journal1152','-'],{input:`
#include <cassert>
#include <cstring>
#include <array>
#include <cstdio>
#include "config_journal.h"
#include "kit_control49.h"
using namespace lasergame;
${flash}
int main(){
  alignas(4) std::array<uint8_t,768> old;old.fill(0);const auto self=gunMac(15);memcpy(old.data(),self.bytes,6);old[30]=15;
  alignas(4) std::array<uint8_t,1152> next;next.fill(255);memcpy(next.data(),old.data(),old.size());next[1000]=33;next[1100]=55;
  TargetResetFence49 receipt;receipt.main=4;receipt.generation=13;receipt.ticket=100;receipt.hue=48;receipt.encode(next.data()+kGunResetOffset49);
  MainRole role;role.id=4;role.generation=13;encodeMain(role,next.data()+232);
  Flash initial;memcpy(initial.at(kConfigMirror),old.data(),old.size());ConfigJournal<Flash> seed(initial,0x987654);
  assert(seed.begin(768)&&seed.matches(old.data(),old.size()));const auto before=initial;
  Flash complete=before;ConfigJournal<Flash> upgraded(complete,0x987654);assert(upgraded.begin(1152));complete.mutations=0;
  assert(upgraded.commit(next.data(),next.size())&&upgraded.payloadSize()==1152);const int steps=complete.mutations;assert(steps==2632);
  complete.mutations=0;assert(upgraded.commit(next.data(),next.size())&&complete.mutations==0);
  for(int cut=0;cut<=steps;++cut){
    Flash device=before;ConfigJournal<Flash> store(device,0x987654);assert(store.begin(1152));device.mutations=0;device.cut=cut;
    try{store.commit(next.data(),next.size());}catch(const PowerCut&){}
    assert(device.sectors[0]==before.sectors[0]&&device.sectors[3]==before.sectors[3]);
    device.cut=-1;ConfigJournal<Flash> reboot(device,0x987654);assert(reboot.begin(1152));
    if(reboot.payloadSize()==1152){assert(!memcmp(device.at(kConfigMirror),next.data(),next.size()));TargetResetFence49 saved;MainRole savedRole;assert(saved.decode(device.at(kConfigMirror)+kGunResetOffset49)&&restoreMain(savedRole,device.at(kConfigMirror)+232));assert(saved.main==savedRole.id&&saved.generation==savedRole.generation);}
    else{assert(reboot.payloadSize()==768&&!memcmp(device.at(kConfigMirror),old.data(),old.size()));}
    assert(reboot.matches(device.at(kConfigMirror),1152));
  }
  ConfigJournal<Flash> downgrade(complete,0x987654);const auto snapshot=complete.sectors;assert(!downgrade.begin(768)&&complete.sectors==snapshot);
  Flash unknown;memcpy(unknown.at(kConfigMirror),old.data(),old.size());unknown.sectors[0][0]=0;const auto raw=unknown.sectors;
  ConfigJournal<Flash> inspect(unknown,0x987654);assert(!inspect.begin(1152)&&unknown.sectors==raw&&unknown.mutations==0);
  std::printf("1152-byte upgrade: %d four-byte cuts, partial final read, no-op and unknown bank checks passed\\n",steps+1);
}
`});execFileSync('.build/test_config_journal1152');
});
