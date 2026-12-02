import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
test('all15 starts retain immutable descriptors, persisted ACK barriers, pacing and recovery without mask shrink',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_start15_contract','-'],{input:`
#include <cassert>
#include <cstring>
#include "start_job.h"
#include "connection.h"
using namespace lasergame;
static GameDescriptor42 descriptor(){GameDescriptor42 d;d.id=(15ull<<56)|(7ull<<24)|123;d.match=42;d.participants=0x7fff;return d;}
static Packet ack(const GameDescriptor42& d,uint32_t term=7){Packet p(DescriptorAck42,uint32_t(d.id));p.term=term;return p.inSession(d.match);}
static Mac target(uint8_t id){Mac m=gunMac(1);m.bytes[4]=0x50;m.bytes[5]=id;return m;}
struct Pairing {
  GunConnection gun;TargetConnection front,back;uint32_t now=100;bool dropBackFinal=true;
  Pairing(){front.sibling=target(2);back.sibling=target(1);front.position=1;back.position=2;front.baseHue=back.baseHue=240;
    gun.state=targetState(teamHue48(15),true,true,false,true,15,true);gun.requestPairing(now);front.pairFromIr(gunMac(15),now);}
  void drain(Outbox& box,const Mac& from){Outgoing copy[Outbox::kCapacity];const uint8_t count=box.count;memcpy(copy,box.items,count*sizeof(Outgoing));box.count=0;
    for(uint8_t i=0;i<count;++i){const auto& p=copy[i];if(p.to==gunMac(15)){
      if(dropBackFinal&&from==target(2)&&p.packet.idMessage==PairCommit&&p.packet.value==6)continue;
      gun.receive(from,p.packet,now);
    }else if(p.to==target(1))front.receive(from,p.packet,now);else if(p.to==target(2))back.receive(from,p.packet,now);}}
  void step(){now+=100;gun.tick(now);front.tick(now);back.tick(now);
    for(uint8_t n=0;n<30&&(gun.out.count||front.out.count||back.out.count);++n){drain(gun.out,gunMac(15));drain(front.out,target(1));drain(back.out,target(2));}}
};
int main(){
  const auto d=descriptor();assert(d.valid());auto invalid=d;invalid.participants=0x8000;assert(!invalid.valid());
  invalid=d;invalid.id=(16ull<<56)|(7ull<<24)|123;assert(!invalid.valid());invalid=d;invalid.id=7ull<<24|123;assert(!invalid.valid());
  uint8_t eeprom[1152];memset(eeprom,0xa6,sizeof(eeprom));assert(d.encode(eeprom,sizeof(eeprom)));GameDescriptor42 decoded;
  assert(decoded.decode(eeprom,sizeof(eeprom))&&decoded.same(d));for(size_t i=0;i<sizeof(eeprom);++i)if(i<680||i>=704)assert(eeprom[i]==0xa6);
  uint8_t counter[1152]={};uint64_t id=0;assert(nextGameId42(counter,sizeof(counter),15,7,id)&&(id>>56)==15);
  assert(!nextGameId42(counter,sizeof(counter),16,7,id)&&!nextGameId42(counter,sizeof(counter),0,7,id));
  GameDescriptor42 legacy=d;legacy.id=(9ull<<56)|(7ull<<24)|1;legacy.participants=511;legacy.allTeams=false;
  assert(legacy.encode(eeprom,sizeof(eeprom)));memcpy(eeprom+680,"GM42",4);profileWrite32(eeprom+700,profileCrc41(eeprom+680,20));
  assert(decoded.decode(eeprom,sizeof(eeprom))&&decoded.same(legacy));
  assert(d.encode(eeprom,sizeof(eeprom)));memcpy(eeprom+680,"GM42",4);eeprom[697]&=1;profileWrite32(eeprom+700,profileCrc41(eeprom+680,20));
  assert(!decoded.decode(eeprom,sizeof(eeprom))); // Historical GM42 never manufactured15-player rounds.
  StartJob44 job;assert(!job.begin(d,0x7ffe,15,7,100,0,true));
  assert(job.begin(d,0x7ffe,15,7,100,0,false)&&job.participants==0x7ffe);job.cancel();
  assert(job.begin(d,d.participants,15,7,100,0,true));
  assert(!job.acknowledge(gunMac(16),ack(d),1));assert(!job.acknowledge(gunMac(0),ack(d),1));assert(!job.acknowledge(gunMac(10),ack(d,8),1));
  DescriptorReceiver42 receivers[kPlayers];GameDescriptor42 saved[kPlayers];saved[14]=d;
  bool droppedPart=false,droppedAck=false,droppedStart=false;uint16_t delivered=0;unsigned descriptorFrames=0,startFrames=0;
  uint32_t firstStart=0,lastStart[kPlayers]={};
  for(uint32_t now=0;now<10000&&job.active();now+=5){job.tick(15,7,d,now);Outgoing out;if(!job.next(d,now,out))continue;
    const uint8_t player=out.to.bytes[5];assert(validPlayer48(player));const uint8_t slot=player-1;
    if(out.packet.idMessage==Game){
      assert(job.prepared==d.participants);for(uint8_t i=0;i<kPlayers;++i)assert(saved[i].same(d));
      if(!startFrames)firstStart=now;if(lastStart[slot])assert(now-lastStart[slot]>=250);lastStart[slot]=now;++startFrames;
      if(player==10&&!droppedStart){droppedStart=true;continue;}delivered|=uint16_t(1)<<slot;
      job.observeStarted(player,42,100,now+1);
    }else{++descriptorFrames;
      if(player==10&&out.packet.idMessage==DescriptorEnd42&&!droppedPart){droppedPart=true;continue;}
      GameDescriptor42 candidate;if(receivers[slot].receive(gunMac(15),out.packet,15,7,now,saved[slot],candidate)){
        uint8_t checkpoint[1152]={};assert(candidate.encode(checkpoint,sizeof(checkpoint)));assert(saved[slot].decode(checkpoint,sizeof(checkpoint)));
        if(player==14&&!droppedAck){droppedAck=true;continue;}assert(job.acknowledge(gunMac(player),ack(saved[slot]),now+1));}
    }
  }
  assert(droppedPart&&droppedAck&&droppedStart&&job.phase==StartPhase44::Complete&&delivered==0x7fff);
  assert(firstStart>=14*4*60-60&&firstStart<8000&&descriptorFrames<=14*4+8&&startFrames<30);
  // All15 initial sends and per-gun retry timestamps remain valid across16/32-bit clock wraps.
  const uint32_t base=UINT32_MAX-400;job=StartJob44();assert(job.begin(d,0x7fff,15,7,101,base,true));
  for(uint8_t player=1;player<15;++player)assert(job.acknowledge(gunMac(player),ack(d),base+1));
  uint16_t sent=0;uint32_t first[kPlayers]={},previous[kPlayers]={};unsigned starts=0;
  for(uint32_t age=0;age<10000;age+=5){const uint32_t now=base+age;job.tick(15,7,d,now);Outgoing out;if(!job.next(d,now,out))continue;
    assert(out.packet.idMessage==Game&&out.packet.value==(101u<<8|0x81));const uint8_t slot=out.to.bytes[5]-1;const uint16_t bit=uint16_t(1)<<slot;
    if(sent&bit)assert(uint32_t(now-previous[slot])>=250);else first[slot]=age;sent|=bit;previous[slot]=now;++starts;
  }
  assert(sent==0x7fff&&starts<=400);for(auto age:first)assert(age<=350);job.tick(15,7,d,base+10000);assert(!job.active()&&job.takeFailure());
  // One15th kit missing finalized persistence proof never releases a Start, even after all descriptor ACKs.
  Pairing pairing;for(uint8_t i=0;i<20;++i)pairing.step();assert(!pairing.gun.ready());
  job=StartJob44();assert(job.begin(d,0x7fff,15,7,102,pairing.now,true));for(uint8_t player=1;player<15;++player)assert(job.acknowledge(gunMac(player),ack(d),pairing.now+1));
  job.tick(15,7,d,pairing.now+1,pairing.gun.ready());Outgoing out;assert(!job.next(d,pairing.now+1,out)&&!job.dispatched);
  pairing.dropBackFinal=false;for(uint8_t i=0;i<10&&!pairing.gun.ready();++i)pairing.step();assert(pairing.gun.ready());
  job.tick(15,7,d,pairing.now,pairing.gun.ready());assert(job.phase==StartPhase44::Starting&&job.next(d,pairing.now,out));
  // Nearly expired prep, stale scope and unserviced deadlines fail without extending or silently shrinking selection.
  job=StartJob44();assert(job.begin(d,0x7fff,15,7,103,0,true));for(uint8_t player=1;player<15;++player)assert(job.acknowledge(gunMac(player),ack(d),8000));
  job.tick(15,7,d,8000);assert(job.phase==StartPhase44::Failed&&!job.dispatched);
  job=StartJob44();assert(job.begin(d,0x7fff,15,7,104,0,true));assert(!job.next(d,10000,out)&&job.phase==StartPhase44::Failed&&job.takeFailure());
  job=StartJob44();assert(job.begin(d,0x7fff,15,7,105,0,true));job.tick(14,7,d,1);assert(!job.active());
  job=StartJob44();assert(job.begin(d,0x7fff,15,7,106,0,true));auto changed=d;changed.participants=0x3fff;job.tick(15,7,changed,1);assert(!job.active());
  StartJob44 rebooted;assert(!rebooted.active()&&!rebooted.next(d,1,out));
  DescriptorReceiver42 receiver;auto ended=d;ended.ended=true;GameDescriptor42 candidate;
  const uint8_t order[]={0,3,2,1,3};for(uint8_t i=0;i<5;++i){Packet p;assert(descriptorPacket42(d,order[i],7,p));assert(!receiver.receive(gunMac(15),p,15,7,i,ended,candidate,0,true));}
}
`});execFileSync('.build/test_start15_contract');
});
