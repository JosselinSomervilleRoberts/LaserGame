import {test} from 'node:test';
import {mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

test('57-byte command storage covers every current operation without sacrificing forwarding recovery or scope',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_compact_limits48','-'],{input:`
#include <cassert>
#include <cstring>
#include <vector>
#include "command_forward.h"
using namespace lasergame;
struct Guarded {uint8_t before[16],bytes[kCommandBufferBytes48],after[16];
  Guarded(){memset(this,0xa5,sizeof(*this));}
  void intact()const{for(uint8_t v:before)assert(v==0xa5);for(uint8_t v:after)assert(v==0xa5);}
};
struct ReceiverGuard {uint32_t before=0x11223344;CommandReceiver41 receiver;uint32_t after=0x55667788;
  void intact()const{assert(before==0x11223344&&after==0x55667788);}
};
std::vector<Packet> packets(const uint8_t* bytes,size_t size,uint32_t start){
  CommandSender41 sender;assert(sender.begin(bytes,size,15,42,start));std::vector<Packet> result;Packet packet;
  const size_t cycle=(size+3)/4+2;
  for(size_t i=0;i<cycle;++i){assert(sender.next(start+uint32_t(i)*20,packet));result.push_back(packet);}
  return result;
}
int main(){
  static_assert(kCommandBufferBytes48==57&&kForwardBytes41==57,"Active storage must fit the maximum supported command exactly");
  static_assert(kControlMaxBytes41==148,"Legacy wire bound must not shrink with active storage");
  size_t maximum=0;unsigned operations=0,shapes=0;uint8_t payload[123]={};
  for(uint8_t op=1;op<=14;++op){bool seen=false;
    for(uint8_t target=0;target<=16;++target)for(size_t length=0;length<=123;++length){
      if(!controlShape48(op,target,length))continue;
      seen=true;++shapes;assert(length+25<=kCommandBufferBytes48);if(length+25>maximum)maximum=length+25;
      memset(payload,0,sizeof(payload));if(op==AssignTeam41)payload[0]=15;
      if(op==FreeForAll43){controlWrite16(payload,0x7fff);for(uint8_t i=0;i<15;++i)payload[i+2]=i+1;}
      Guarded encoded;const auto size=encodeControl48(encoded.bytes,sizeof(encoded.bytes),0x89abcdef,op,target,7,payload,length,15,42);
      assert(size==length+25);encoded.intact();ControlView41 view;
      assert(decodeControl48(encoded.bytes,size,view)&&view.operation==op&&view.target==target&&view.size==length&&view.expectedMain==15);
      if(op==FreeForAll43)assert(controlRead16(view.payload)==0x7fff&&view.payload[16]==15);
      Guarded small;assert(!encodeControl48(small.bytes,size-1,1,op,target,7,payload,length,15,42));small.intact();
      for(uint8_t value:small.bytes)assert(value==0xa5);
      const auto tx=packets(encoded.bytes,size,100);ReceiverGuard rx;rx.receiver.authority(15,42);bool completed=false;
      for(size_t i=0;i<tx.size();++i)completed=rx.receiver.receive(gunMac(15),tx[i],42,100+uint32_t(i)*20)||completed;
      assert(completed&&rx.receiver.size()==size&&!memcmp(rx.receiver.data(),encoded.bytes,size));rx.intact();
    }
    assert(seen);++operations;
  }
  assert(operations==14&&shapes==128&&maximum==57);
  Guarded encoded;memset(payload,0,sizeof(payload));
  const auto size=encodeControl48(encoded.bytes,sizeof(encoded.bytes),100,EditRules41,0,7,payload,32,15,42);assert(size==57);
  const uint32_t start=UINT32_MAX-100;const auto tx=packets(encoded.bytes,size,start);
  ReceiverGuard repaired;repaired.receiver.authority(15,42);
  assert(!repaired.receiver.receive(gunMac(15),tx.front(),42,start));
  // Early commit and reversed chunks, including a dropped first chunk: no early application.
  assert(!repaired.receiver.receive(gunMac(15),tx.back(),42,start+1));
  for(size_t i=tx.size()-2;i>1;--i)assert(!repaired.receiver.receive(gunMac(15),tx[i],42,start+2));
  assert(!repaired.receiver.receive(gunMac(15),tx.back(),42,start+3));
  assert(!repaired.receiver.receive(gunMac(15),tx[1],42,start+4));
  assert(repaired.receiver.receive(gunMac(15),tx.back(),42,start+5));repaired.intact();
  assert(!memcmp(repaired.receiver.data(),encoded.bytes,size));
  // Once ready, conflicting late chunks cannot mutate the pinned command.
  Packet changed=tx[1];changed.value^=1;assert(!repaired.receiver.receive(gunMac(15),changed,42,start+6));
  assert(!memcmp(repaired.receiver.data(),encoded.bytes,size));repaired.receiver.cancel();
  assert(!repaired.receiver.receive(gunMac(15),tx[0],42,start));
  assert(!repaired.receiver.receive(gunMac(15),tx[1],42,start+1));
  assert(!repaired.receiver.receive(gunMac(15),changed,42,start+2));assert(!repaired.receiver.size());
  assert(!repaired.receiver.receive(gunMac(15),tx[0],42,start));repaired.receiver.tick(start+2999);assert(repaired.receiver.size()==57);
  repaired.receiver.tick(start+3000);assert(!repaired.receiver.size());repaired.intact();
  assert(!repaired.receiver.receive(gunMac(15),tx[0],42,start));repaired.receiver.authority(14,42);assert(!repaired.receiver.size());
  bool complete=false;for(size_t i=0;i<tx.size();++i)complete=repaired.receiver.receive(gunMac(15),tx[i],42,start+uint32_t(i)*20)||complete;
  assert(!complete&&!repaired.receiver.size());repaired.intact();
  repaired.receiver.authority(15,43);for(const auto& p:tx)assert(!repaired.receiver.receive(gunMac(15),p,43,start));assert(!repaired.receiver.size());
  // A valid CRC does not make an unsupported 33-byte payload valid or safe to copy.
  uint8_t oversized[58]={};memcpy(oversized,encoded.bytes,53);controlWrite16(oversized+10,33);
  controlWrite32(oversized+54,controlCrc41(oversized,54));ControlView41 invalid;
  assert(!decodeControl48(oversized,sizeof(oversized),invalid));
  CommandSender41 sender;assert(!sender.begin(oversized,sizeof(oversized),15,42,start));
  repaired.receiver.authority(15,42);Packet huge(kForwardBegin41,100);huge.term=42;huge.inSession(58);
  assert(!repaired.receiver.receive(gunMac(15),huge,42,start)&&!repaired.receiver.size());repaired.intact();
  // Reordered ACK/revision replies still complete the command exactly once.
  assert(sender.begin(encoded.bytes,size,15,42,start));Packet ack(kForwardAck41,100);ack.term=42;ack.inSession(200);
  Packet revision(kForwardRevision41,17);revision.term=100;
  assert(!sender.acknowledge(gunMac(15),ack,15,42,start+10));assert(sender.acknowledge(gunMac(15),revision,15,42,start+11));
  assert(!sender.acknowledge(gunMac(15),revision,15,42,start+12));
}
`});
  execFileSync('.build/test_compact_limits48');
});
