import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

function block(source,marker){
  const start=source.indexOf(marker);assert.ok(start>=0,marker);const brace=source.indexOf('{',start);let depth=0;
  for(let end=brace;end<source.length;++end){if(source[end]==='{')++depth;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}
  assert.fail('Unclosed '+marker);
}

test('actual A/B configuration journal survives every four-byte power cut and refuses unowned or conflicting banks',()=>{
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});
  const binary=fileURLToPath(new URL('../.build/test_config_journal',import.meta.url));
  const headers=fileURLToPath(new URL('../lib/LaserGame/',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-I'+headers,'-o',binary,'-'],{input:`
#include <cassert>
#include <cstring>
#include <array>
#include <string>
#include <iostream>
#include "config_journal.h"
#include "kit_control.h"
using namespace lasergame;
struct PowerCut{};
struct Flash {
  std::array<std::array<uint8_t,4096>,4> sectors;
  int mutations=0,cut=-1;bool readFailure=false;
  Flash(){for(auto& sector:sectors)sector.fill(255);sectors[3].fill(0xa9);}
  uint8_t* at(uint32_t address){const uint32_t base=address&~uint32_t(4095);int index=base==kConfigBankA?0:base==kConfigBankB?1:base==kConfigMirror?2:base==0x3f9000?3:-1;assert(index>=0);return sectors[index].data()+(address&4095);}
  bool read(uint32_t address,uint8_t* data,size_t size){assert(!(address&3)&&!(uintptr_t(data)&3)&&!(size&3)&&size<=4096-(address&4095));if(readFailure)return false;memcpy(data,at(address),size);return true;}
  void before(){if(cut==0)throw PowerCut();}
  void step(){++mutations;if(cut>0&&mutations==cut)throw PowerCut();}
  bool erase(uint32_t address){assert(address==kConfigBankA||address==kConfigBankB||address==kConfigMirror);before();for(size_t offset=0;offset<4096;offset+=4){memset(at(address+offset),255,4);step();}return true;}
  bool write(uint32_t address,const uint8_t* data,size_t size){assert(!(address&3)&&!(uintptr_t(data)&3)&&!(size&3));assert((address&~uint32_t(4095))!=0x3f9000);before();for(size_t offset=0;offset<size;offset+=4){for(uint8_t byte=0;byte<4;++byte){assert((at(address+offset)[byte]&data[offset+byte])==data[offset+byte]);at(address+offset)[byte]&=data[offset+byte];}step();}return true;}
};
using Payload=std::array<uint8_t,256>;
Payload target(){Payload data;data.fill(255);const uint8_t self[]={50,50,50,50,80,17},sibling[]={50,50,50,50,80,18},owner[]={50,50,50,50,50,3};memcpy(data.data(),self,6);memcpy(data.data()+6,sibling,6);memcpy(data.data()+12,owner,6);data[24]=1;data[25]=160;data[26]=0;data[230]=4;return data;}
Payload gun(){Payload data;data.fill(255);const Mac self=gunMac(7);memcpy(data.data(),self.bytes,6);data[30]=7;data[99]=96;data[230]=4;for(uint8_t i=0;i<28;++i)data[201+i]=i+1;return data;}
void install(Flash& flash,const Payload& payload){memcpy(flash.at(kConfigMirror),payload.data(),256);}
bool equal(Flash& flash,const Payload& payload){return !memcmp(flash.at(kConfigMirror),payload.data(),256);}
void owned(Flash& flash,uint32_t address,const Payload& payload,uint32_t factory,uint32_t generation){
  alignas(4) uint8_t header[32];memset(header,255,32);memcpy(header,"LGCF",4);header[4]=1;header[5]=configKind(payload.data());header[6]=header[7]=0;
  configWrite32(header+8,factory);configWrite32(header+12,generation);configWrite32(header+16,configCrc(payload.data(),256));configWrite32(header+20,configCrc(header,20));configWrite32(header+24,kConfigOwned);configWrite32(header+28,kConfigComplete);
  memcpy(flash.at(address),header,32);memcpy(flash.at(address+32),payload.data(),256);
}
int main(){
  assert(configCrc(reinterpret_cast<const uint8_t*>("123456789"),9)==0xcbf43926);
  int tested=0;
  for(bool isGun:{false,true}){
    alignas(4) Payload old=isGun?gun():target(),next=old,third=old;
    if(isGun){next[99]=224;next[198]=50;third[99]=64;third[198]=25;}
    else{next[17]=9;next[26]=1;next[40]=42;third[17]=5;third[26]=0;third[40]=43;
      TargetResetFence receipt;receipt.main=4;receipt.generation=12;receipt.ticket=99;receipt.hue=48;receipt.encode(next.data()+kTargetResetOffset);
      MainRole role;role.id=4;role.generation=12;encodeMain(role,next.data()+232);
      receipt.main=8;receipt.generation=13;receipt.ticket=1;receipt.hue=64;receipt.encode(third.data()+kTargetResetOffset);role.id=8;role.generation=13;encodeMain(role,third.data()+232);
    }
    Flash initial;install(initial,old);ConfigJournal<Flash> seed(initial,0x987654);
    assert(seed.begin()&&seed.initialized()&&seed.matches(old.data())&&!seed.mirrorRestored());
    const auto legacy=initial.sectors[3];initial.mutations=0;
    assert(seed.commit(old.data())&&initial.mutations==0);
    Flash gen2=initial;ConfigJournal<Flash> second(gen2,0x987654);assert(second.begin()&&second.commit(next.data()));
    for(int direction=0;direction<2;++direction){
      const Flash baseline=direction?gen2:initial;
      const Payload& before=direction?next:old;const Payload& after=direction?third:next;
      Flash complete=baseline;ConfigJournal<Flash> count(complete,0x987654);assert(count.begin());complete.mutations=0;assert(count.commit(after.data()));
      const int steps=complete.mutations;assert(steps==2184);
      for(int cut=0;cut<=steps;++cut){
        Flash interrupted=baseline;ConfigJournal<Flash> store(interrupted,0x987654);assert(store.begin());interrupted.mutations=0;interrupted.cut=cut;
        try{store.commit(after.data());}catch(const PowerCut&){}
        // The previously active bank is byte-for-byte untouched by the attempt.
        assert(interrupted.sectors[direction?1:0]==baseline.sectors[direction?1:0]);
        interrupted.cut=-1;ConfigJournal<Flash> reboot(interrupted,0x987654);assert(reboot.begin());
        assert(equal(interrupted,before)||equal(interrupted,after));assert(reboot.matches(interrupted.at(kConfigMirror)));
        if(!isGun&&interrupted.at(kConfigMirror)[kTargetResetOffset]=='K'){
          TargetResetFence receipt;MainRole role;assert(receipt.decode(interrupted.at(kConfigMirror)+kTargetResetOffset)&&restoreMain(role,interrupted.at(kConfigMirror)+232));assert(receipt.main==role.id&&receipt.generation==role.generation);
        }
        assert(interrupted.sectors[3]==legacy);++tested;
      }
    }
    // Initial ownership has no old journal yet: interrupted seed blocks writes,
    // but cannot damage the still-valid legacy mirror.
    for(int cut=0;cut<=72;++cut){
      Flash fresh;install(fresh,old);fresh.cut=cut;ConfigJournal<Flash> store(fresh,0x987654);
      try{store.begin();}catch(const PowerCut&){}
      assert(equal(fresh,old));fresh.cut=-1;const auto banks=fresh.sectors;
      ConfigJournal<Flash> reboot(fresh,0x987654);const bool valid=reboot.begin();
      if(!valid){assert(fresh.sectors==banks);assert(std::string(reboot.error()).find("Unknown")!=std::string::npos);}
      assert(equal(fresh,old));
    }
    {
      Flash damaged=gen2;damaged.sectors[2].fill(255);ConfigJournal<Flash> reboot(damaged,0x987654);assert(reboot.begin()&&reboot.mirrorRestored()&&equal(damaged,next));
    }
    for(int cut=0;cut<=1088;++cut){
      Flash damaged=gen2;damaged.sectors[2].fill(255);damaged.mutations=0;damaged.cut=cut;const auto a=damaged.sectors[0],b=damaged.sectors[1];
      ConfigJournal<Flash> first(damaged,0x987654);try{first.begin();}catch(const PowerCut&){}
      assert(damaged.sectors[0]==a&&damaged.sectors[1]==b);
      damaged.cut=-1;ConfigJournal<Flash> retry(damaged,0x987654);assert(retry.begin()&&equal(damaged,next));++tested;
    }
    {
      Flash damaged=gen2;damaged.sectors[1][32+100]^=1;ConfigJournal<Flash> reboot(damaged,0x987654);assert(reboot.begin()&&equal(damaged,old));
    }
    {
      Flash unchanged=initial;ConfigJournal<Flash> store(unchanged,0x987654);assert(store.begin());unchanged.mutations=0;
      Payload foreign=old;foreign[5]=16;if(isGun)foreign[30]=16;
      assert(!store.commit(foreign.data())&&unchanged.mutations==0);
    }
  }
  const Payload payload=target();
  for(int bank=0;bank<2;++bank){Flash unknown;install(unknown,payload);unknown.sectors[bank][4095]=0;const auto before=unknown.sectors;ConfigJournal<Flash> store(unknown,1);assert(!store.begin()&&unknown.mutations==0&&unknown.sectors==before);}
  {
    Flash blank;ConfigJournal<Flash> store(blank,1);assert(!store.begin()&&blank.mutations==0);
  }
  {
    Flash flash;install(flash,payload);owned(flash,kConfigBankA,payload,1,1);ConfigJournal<Flash> wrongBoard(flash,2);assert(!wrongBoard.begin()&&flash.mutations==0);
  }
  {
    Flash flash;install(flash,payload);owned(flash,kConfigBankA,payload,1,1);owned(flash,kConfigBankB,payload,2,2);ConfigJournal<Flash> conflict(flash,1);assert(!conflict.begin()&&flash.mutations==0);
  }
  {
    Flash flash;install(flash,payload);Payload other=payload;other[5]=19;owned(flash,kConfigBankA,payload,1,1);owned(flash,kConfigBankB,other,1,2);ConfigJournal<Flash> conflict(flash,1);assert(!conflict.begin()&&flash.mutations==0);
  }
  {
    Flash flash;install(flash,payload);Payload other=payload;other[17]=9;owned(flash,kConfigBankA,payload,1,1);owned(flash,kConfigBankB,other,1,1);ConfigJournal<Flash> conflict(flash,1);assert(!conflict.begin()&&flash.mutations==0);
  }
  {
    Flash flash;install(flash,payload);owned(flash,kConfigBankA,payload,1,UINT32_MAX);ConfigJournal<Flash> store(flash,1);assert(store.begin());Payload next=payload;next[17]=9;assert(!store.commit(next.data())&&flash.mutations==0);assert(store.commit(payload.data())&&flash.mutations==0);
  }
  {
    Flash flash;install(flash,payload);owned(flash,kConfigBankA,payload,1,1);flash.readFailure=true;ConfigJournal<Flash> store(flash,1);assert(!store.begin()&&flash.mutations==0);
  }
  {
    Flash flash;Payload foreign=payload;foreign[5]=19;install(flash,foreign);owned(flash,kConfigBankA,payload,1,1);ConfigJournal<Flash> store(flash,1);assert(!store.begin()&&flash.mutations==0&&equal(flash,foreign));
  }
  {
    Flash flash;install(flash,payload);owned(flash,kConfigBankA,payload,1,1);owned(flash,kConfigBankB,gun(),1,2);ConfigJournal<Flash> store(flash,1);assert(!store.begin()&&flash.mutations==0);
  }
  std::cout<<tested<<" normal-commit word-boundary power cuts passed\\n";
}
`});
  execFileSync(binary);
  const journal=readFileSync(new URL('../lib/LaserGame/config_journal.h',import.meta.url),'utf8');
  assert.doesNotMatch(journal,/#include.*EEPROM|LittleFS\.|ESP\.|malloc\(/);
  const gun=readFileSync(new URL('../gun/gun.ino',import.meta.url),'utf8'),target=readFileSync(new URL('../plastron/plastron.ino',import.meta.url),'utf8');
  assert.ok(gun.indexOf('recoverStorage()')<gun.indexOf('  init_wifi();',gun.indexOf('void setup()')));
  assert.ok(target.indexOf('recoverStorage()')<target.indexOf('uint8_t self[6]'));
});

test('actual legacy migration commits kind and valid pairing metadata together while v5 running state remains unchanged',()=>{
  const gun=readFileSync(new URL('../gun/gun.ino',import.meta.url),'utf8');
  const target=readFileSync(new URL('../plastron/plastron.ino',import.meta.url),'utf8');
  const config=readFileSync(new URL('../lib/LaserGame/device_config.h',import.meta.url),'utf8');
  const gunStart=gun.indexOf('  uint8_t commitRecord[6]'),gunEnd=gun.indexOf('  if (!lasergame::decodeGunCommit',gunStart);
  const targetStart=target.indexOf('  for (uint8_t i = 0; i < 24; ++i) savedPairRecord[i]'),targetEnd=target.indexOf('  if (!migrating && !connection.restorePairRecord',targetStart);
  assert.ok(gunStart>0&&gunEnd>gunStart&&targetStart>0&&targetEnd>targetStart);
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});
  const binary=fileURLToPath(new URL('../.build/test_atomic_config_migration',import.meta.url));
  const headers=fileURLToPath(new URL('../lib/LaserGame/',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-I'+headers,'-o',binary,'-'],{input:`
#define F(value) value
#include <cassert>
#include <cstring>
#include <initializer_list>
#include "connection.h"
#include "identity.h"
using namespace lasergame;
struct {uint8_t data[256];uint8_t read(size_t index){return data[index];}void write(size_t index,uint8_t value){data[index]=value;}}EEPROM;
struct{bool ready=true;}radio;
struct{void println(const char*){}}Serial;
int commits=0;bool gunKind=false;
namespace lasergame{
bool commitStorage(){
  ++commits;const Mac self(EEPROM.data);const uint8_t kind=gunKind?GunKind:FrontKind;
  assert(identityValid(EEPROM.data+240,self,kind));
  if(gunKind){uint32_t token;assert(decodeGunCommit(EEPROM.data+18,token));}
  else{TargetPairRecord record;assert(decodeTargetPair(EEPROM.data+32,record));}
  return true;
}
${block(config,'inline bool migrateIdentity(')}
}
void showError(const char*,const char*,bool){}
void migrateGun(bool migrating){const bool extensionAbsent=false,profileMigration=false;uint8_t addressSelf[6];memcpy(addressSelf,EEPROM.data,6);${gun.slice(gunStart,gunEnd)}}
void migrateTarget(bool migrating){uint8_t self[6];memcpy(self,EEPROM.data,6);TargetConnection connection;connection.position=1;uint8_t savedPairRecord[24];${target.slice(targetStart,targetEnd)}}
int main(){
  for(bool gun:{false,true})for(bool migrating:{false,true}){
    memset(EEPROM.data,255,256);gunKind=gun;commits=0;
    const uint8_t self[]={50,50,50,50,uint8_t(gun?50:80),uint8_t(gun?7:17)},sibling[]={50,50,50,50,80,18};
    memcpy(EEPROM.data,self,6);memcpy(EEPROM.data+6,sibling,6);EEPROM.data[30]=7;EEPROM.data[24]=1;EEPROM.data[25]=96;EEPROM.data[100]=1;EEPROM.data[26]=1;EEPROM.data[230]=4;
    for(uint8_t index=0;index<28;++index)EEPROM.data[201+index]=index+1;
    if(!migrating){
      encodeIdentity(Mac(self),gun?GunKind:FrontKind,EEPROM.data+240);
      if(gun){uint8_t record[6];encodeGunCommit(0x123456,record);memcpy(EEPROM.data+18,record,6);}
      else{TargetPairRecord stored;stored.phase=3;stored.gun=3;stored.token=0x123456;uint8_t record[24];encodeTargetPair(stored,record);memcpy(EEPROM.data+32,record,24);}
    }
    uint8_t before[256];memcpy(before,EEPROM.data,256);
    if(gun)migrateGun(migrating);else migrateTarget(migrating);
    assert(commits==int(migrating));assert(EEPROM.data[100]==1&&EEPROM.data[26]==1&&EEPROM.data[230]==4);
    if(!migrating)assert(!memcmp(before,EEPROM.data,256));
    else for(size_t index=0;index<256;++index)if(!(index>=240&&index<248)&&!(gun?(index>=18&&index<24):(index>=32&&index<56)))assert(before[index]==EEPROM.data[index]);
  }
}
`});
  execFileSync(binary);
  assert.ok(gun.slice(gunStart,gunEnd).indexOf('EEPROM.write(18')<gun.slice(gunStart,gunEnd).indexOf('migrateIdentity'));
  assert.ok(target.slice(targetStart,targetEnd).indexOf('EEPROM.write(32')<target.slice(targetStart,targetEnd).indexOf('migrateIdentity'));
});

test('actual storage adapter restores only during early boot and never reloads edited application RAM during commits',()=>{
  const adapter=readFileSync(new URL('../lib/LaserGame/storage_commit.h',import.meta.url),'utf8')
    .replace('#pragma once','').replace(/#include[^\n]+\n/g,'');
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});
  const binary=fileURLToPath(new URL('../.build/test_config_adapter',import.meta.url));
  const headers=fileURLToPath(new URL('../lib/LaserGame/',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-I'+headers,'-o',binary,'-'],{input:`
#include <cassert>
#include <cstring>
#include <cstdlib>
#include "config_journal.h"
using namespace lasergame;
constexpr uint32_t EEPROM_start=0x405fb000;
struct Hardware{
  uint8_t sectors[3][4096];int mutations=0;uint32_t realSize=0x400000;bool failMirror=false;
  Hardware(){memset(sectors,255,sizeof(sectors));}
  uint8_t* at(uint32_t address){const uint32_t base=address&~uint32_t(4095);const int index=base==kConfigBankA?0:base==kConfigBankB?1:base==kConfigMirror?2:-1;assert(index>=0);return sectors[index]+(address&4095);}
  uint32_t getChipId(){return 0x987654;}uint32_t getFlashChipRealSize(){return realSize;}
  uint32_t getFreeHeap(){return 24000;}uint32_t getMaxFreeBlockSize(){return 20000;}
  bool flashRead(uint32_t address,uint32_t* data,size_t size){assert(!(address&3)&&!(uintptr_t(data)&3));memcpy(data,at(address),size);return true;}
  bool flashWrite(uint32_t address,const uint32_t* data,size_t size){assert(!(address&3)&&!(uintptr_t(data)&3));++mutations;memcpy(at(address),data,size);return true;}
  bool flashEraseSector(uint32_t sector){const uint32_t address=sector*4096;if(failMirror&&address==kConfigMirror)return false;++mutations;memset(at(address),255,4096);return true;}
}ESP;
struct Eeprom {
  alignas(4) uint8_t data[256];int begins=0,unsafeCommits=0;
  void begin(size_t size){assert(size==256);++begins;memcpy(data,ESP.at(kConfigMirror),256);}
  size_t length(){return 256;}const uint8_t* getConstDataPtr(){return data;}
  bool commit(){++unsafeCommits;return false;}
}EEPROM;
struct{void println(const char*){}}Serial;
${adapter}
void record(uint32_t address,const uint8_t* data,uint32_t factory,uint32_t generation){
  uint8_t* header=ESP.at(address);memcpy(header,"LGCF",4);header[4]=1;header[5]=configKind(data);header[6]=header[7]=0;
  configWrite32(header+8,factory);configWrite32(header+12,generation);configWrite32(header+16,configCrc(data,256));configWrite32(header+20,configCrc(header,20));configWrite32(header+24,kConfigOwned);configWrite32(header+28,kConfigComplete);memcpy(ESP.at(address+32),data,256);
}
int main(int argc,char** argv){
  assert(argc==2);const int mode=atoi(argv[1]);
  alignas(4) uint8_t old[256],next[256];memset(old,255,256);
  const uint8_t self[]={50,50,50,50,80,17},sibling[]={50,50,50,50,80,18};memcpy(old,self,6);memcpy(old+6,sibling,6);old[24]=1;old[25]=96;old[230]=4;memcpy(next,old,256);next[17]=9;
  memcpy(ESP.at(kConfigMirror),old,256);
  if(mode==1){record(kConfigBankA,old,0x987654,1);record(kConfigBankB,next,0x987654,2);memset(ESP.at(kConfigMirror),255,4096);}
  if(mode==2)ESP.at(kConfigBankA)[4095]=0;
  if(mode==3)ESP.realSize=0x200000;
  if(mode==4)record(kConfigBankA,old,1,1);
  if(mode==5){record(kConfigBankA,old,0x987654,1);memset(ESP.at(kConfigMirror),255,4096);ESP.failMirror=true;}
  EEPROM.begin(256);const bool ready=recoverStorage();
  if(mode>=2){assert(!ready&&storageGuard().failed&&EEPROM.begins==1&&ESP.mutations==0&&EEPROM.unsafeCommits==0);return 0;}
  assert(ready&&EEPROM.begins==(mode==1?2:1)&&!memcmp(EEPROM.data,mode==1?next:old,256));
  assert(armStorageGuard());const int begins=EEPROM.begins;EEPROM.data[40]=33;
  assert(commitStorage()&&EEPROM.begins==begins&&EEPROM.unsafeCommits==0&&!memcmp(EEPROM.data,ESP.at(kConfigMirror),256));
  const int mutations=ESP.mutations;assert(commitStorage()&&ESP.mutations==mutations);
  EEPROM.data[40]=34;assert(!recoverStorage()&&EEPROM.data[40]==34&&EEPROM.begins==begins&&ESP.mutations==mutations);
}
`});
  for(let mode=0;mode<6;mode++)execFileSync(binary,[String(mode)]);
});
