#include <cassert>
#include <cstdio>
#include "start_job.h"
using namespace lasergame;

static GameDescriptor42 descriptor() {
  GameDescriptor42 value;
  value.id=(9ull<<56)|(8ull<<24)|123;value.match=42;
  value.participants=(1u<<1)|(1u<<4)|(1u<<8);value.allTeams=true;
  return value;
}
static Packet ack(const GameDescriptor42& d,uint32_t generation=8) {
  Packet result(DescriptorAck42,uint32_t(d.id));result.term=generation;return result.inSession(d.match);
}
int main() {
  const auto d=descriptor();StartJob44 job;
  assert(!job.begin(d,0,9,8,100,0,true));
  assert(!job.begin(d,1,9,8,100,0,true));
  assert(job.begin(d,d.participants,9,8,100,0,true));
  assert(!job.begin(d,d.participants,9,8,100,0,true));
  job.observeStarted(2,42,100,1);assert(!job.started); // Reports cannot bypass preparation.
  assert(!job.acknowledge(gunMac(3),ack(d),1));
  assert(!job.acknowledge(gunMac(2),ack(d,7),1));
  Packet wrong=ack(d);wrong.value++;assert(!job.acknowledge(gunMac(2),wrong,1));
  wrong=ack(d);wrong.inSession(41);assert(!job.acknowledge(gunMac(2),wrong,1));
  Mac target=gunMac(2);target.bytes[4]=0x50;assert(!job.acknowledge(target,ack(d),1));

  // Drop one descriptor chunk, one descriptor ACK, and the first Start to gun 2.
  // Both receivers use the actual CRC/policy decoder. The first lost transfer
  // must heal before *any* Start, not exhaust the old 0/250/500-ms retries.
  DescriptorReceiver42 receivers[9];GameDescriptor42 saved[9];saved[8]=d;
  unsigned descriptorPackets=0,startPackets=0;bool lostChunk=false,lostAck=false,lostStart=false;
  uint32_t firstStart=0,lastStart[9]={};uint16_t delivered=0;
  for(uint32_t now=0;now<10000&&job.active();now+=5) {
    job.tick(9,8,d,now);
    Outgoing output;if(!job.next(d,now,output))continue;
    const uint8_t id=output.to.bytes[5];assert(d.participants&(1u<<(id-1)));
    if(output.packet.idMessage==Game) {
      assert(job.prepared==d.participants);
      assert(saved[1].same(d)&&saved[4].same(d));
      if(!startPackets)firstStart=now;
      if(lastStart[id-1])assert(now-lastStart[id-1]>=250);
      lastStart[id-1]=now;++startPackets;
      if(id==2&&!lostStart){lostStart=true;continue;}
      assert(output.packet.term==8&&output.packet.session()==42&&output.packet.value==(100u<<8|0x81));
      delivered|=1u<<(id-1);
      // Model the fresh playing report emitted only after Start's durable commit.
      job.observeStarted(id,42,100,now+1);
    } else {
      ++descriptorPackets;
      if(id==2&&output.packet.idMessage==DescriptorEnd42&&!lostChunk){lostChunk=true;continue;}
      GameDescriptor42 candidate;
      if(receivers[id-1].receive(gunMac(9),output.packet,9,8,now,saved[id-1],candidate)){
        saved[id-1]=candidate; // Persistence precedes its application echo.
        if(id==5&&!lostAck){lostAck=true;continue;}
        assert(job.acknowledge(gunMac(id),ack(candidate),now+1));
      }
    }
  }
  assert(lostChunk&&lostAck&&lostStart&&firstStart>500);
  assert(job.phase==StartPhase44::Complete&&delivered==d.participants&&job.started==d.participants);
  assert(descriptorPackets<100&&startPackets<20);

  // All-nine preflight and retry pacing, including the compact timestamp wrap.
  auto all=d;all.participants=511;job=StartJob44();const uint32_t base=UINT32_MAX-500;
  assert(job.begin(all,511,9,8,101,base,true));
  for(uint8_t id=1;id<=8;id++)assert(job.acknowledge(gunMac(id),ack(all),base+1));
  unsigned starts=0;uint16_t sent=0;uint32_t first[9]={},previous[9]={};
  for(uint32_t step=0;step<10000;step+=5){const uint32_t now=base+step;job.tick(9,8,all,now);
    Outgoing out;if(!job.next(all,now,out))continue;assert(out.packet.idMessage==Game);
    const uint8_t id=out.to.bytes[5];const uint16_t bit=1u<<(id-1);
    if(sent&bit)assert(uint32_t(now-previous[id-1])>=250);else first[id-1]=step;
    previous[id-1]=now;sent|=bit;++starts;
  }
  assert(sent==511&&starts<=400);for(auto time:first)assert(time<=200);
  job.tick(9,8,all,base+10000);assert(job.phase==StartPhase44::Failed&&job.takeFailure()&&!job.takeFailure());
  assert(!job.acknowledge(gunMac(2),ack(all),base+10000));
  Outgoing output;assert(!job.next(all,base+10001,output));

  job=StartJob44();assert(job.begin(d,d.participants,9,8,102,1000,true));
  assert(job.acknowledge(gunMac(2),ack(d),1001));assert(job.acknowledge(gunMac(5),ack(d),1001));
  job.tick(9,8,d,1002,false);assert(job.phase==StartPhase44::Preparing&&!job.next(d,1002,output));
  job.tick(9,8,d,11000,false);assert(job.phase==StartPhase44::Failed&&!job.dispatched);
  job=StartJob44();assert(job.begin(d,d.participants,9,8,102,0,true));
  assert(job.acknowledge(gunMac(2),ack(d),8000));assert(job.acknowledge(gunMac(5),ack(d),8000));
  job.tick(9,8,d,8000);assert(job.phase==StartPhase44::Failed&&!job.dispatched);
  job=StartJob44();assert(job.begin(d,d.participants,9,8,103,0,true));job.tick(1,9,d,1);
  assert(job.phase==StartPhase44::Failed&&job.takeFailure());
  job=StartJob44();assert(job.begin(d,d.participants,9,8,104,0,true));auto changed=d;changed.mode=1;job.tick(9,8,changed,1);assert(job.phase==StartPhase44::Failed);
  job=StartJob44();assert(job.begin(d,d.participants,9,8,105,0,true));job.cancel();assert(!job.active()&&!job.next(d,1,output));

  // An idle abandoned preparation can be replaced, but an active round and a
  // terminal same-ID descriptor remain protected against reset/resurrection.
  GameDescriptor42 next=d;next.id++;next.match++;DescriptorReceiver42 receiver;GameDescriptor42 candidate;
  for(uint8_t part=0;part<4;part++){Packet packet;assert(descriptorPacket42(next,part,8,packet));
    const bool done=receiver.receive(gunMac(9),packet,9,8,part,d,candidate,0,false);assert(!done);}
  for(uint8_t part=0;part<4;part++){Packet packet;assert(descriptorPacket42(next,part,8,packet));
    const bool done=receiver.receive(gunMac(9),packet,9,8,100+part,d,candidate,0,true);assert(done==(part==3));}
  auto terminal=d;terminal.ended=true;receiver=DescriptorReceiver42();
  for(uint8_t part=0;part<4;part++){Packet packet;assert(descriptorPacket42(d,part,8,packet));assert(!receiver.receive(gunMac(9),packet,9,8,part,terminal,candidate,0,true));}
  receiver=DescriptorReceiver42();GameDescriptor42 empty;
  const uint8_t order[]={0,3,2,1,3};
  for(uint8_t i=0;i<5;i++){Packet packet;assert(descriptorPacket42(d,order[i],8,packet));
    assert(receiver.receive(gunMac(9),packet,9,8,100+i,empty,candidate)==(i==4));}
  // A controller reboot loses the in-memory job, never its way into a replay.
  StartJob44 rebooted;assert(!rebooted.active()&&!rebooted.next(d,1,output));
  // An already persisted descriptor survives a receiver restart; re-decoding it
  // yields the same complete candidate rather than a different round.
  receiver=DescriptorReceiver42();
  for(uint8_t part=0;part<4;part++){Packet packet;assert(descriptorPacket42(d,part,8,packet));
    assert(receiver.receive(gunMac(9),packet,9,8,part,d,candidate)==(part==3));}
  puts("Start barrier: loss/reordering, all-nine pacing, deadlines/wrap, scope changes and idle recovery passed");
}
