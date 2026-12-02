#include "command_forward.h"
#include <cassert>
#include <cstdio>
using namespace lasergame;
int main() {
  uint8_t bytes[128];const uint8_t sound=1;
  const size_t size=encodeControl48(bytes,sizeof(bytes),1234,TestSound41,2,0,&sound,1,9,57);assert(size==26);
  CommandSender41 sender;CommandReceiver41 receiver;receiver.authority(9,57);
  assert(sender.begin(bytes,size,9,57,0));Packet packet;bool completed=false;
  for(uint32_t now=0;now<500;now+=20)if(sender.next(now,packet)&&receiver.receive(gunMac(5),packet,57,now)){completed=true;break;}
  assert(completed&&receiver.requestId()==1234&&receiver.size()==size&&!memcmp(receiver.data(),bytes,size));
  receiver.authority(9,58);assert(receiver.size()==0&&receiver.requestId()==0);
  CommandReceiver41 interrupted;interrupted.authority(9,57);
  Packet begin(kForwardBegin41,1234);begin.term=57;begin.inSession(uint16_t(size));
  assert(!interrupted.receive(gunMac(5),begin,57,0));assert(interrupted.size()==size);
  interrupted.authority(8,57);assert(interrupted.size()==0);
  assert(!interrupted.receive(gunMac(5),begin,57,0));interrupted.tick(3000);assert(interrupted.size()==0);
  assert(sender.begin(bytes,size,9,57,0,6000));
  Packet revision(kForwardRevision41,0x80000001);revision.term=1234;revision.inSession(0);
  Packet ack(kForwardAck41,1234);ack.term=57;ack.inSession(202);
  assert(!sender.acknowledge(gunMac(8),revision,9,57,100));
  assert(!sender.acknowledge(gunMac(9),revision,8,57,100));
  assert(!sender.acknowledge(gunMac(9),revision,9,58,100));
  Packet wrong=revision;wrong.term=1234+2047;assert(!sender.acknowledge(gunMac(9),wrong,9,57,100));
  assert(!sender.acknowledge(gunMac(9),revision,9,57,100));assert(sender.acknowledge(gunMac(9),ack,9,57,101));
  assert(sender.responseStatus()==202&&sender.responseRevision()==0x80000001);assert(!sender.acknowledge(gunMac(9),ack,9,57,102));
  assert(sender.begin(bytes,size,9,57,0));assert(!sender.acknowledge(gunMac(9),ack,9,57,100));
  assert(sender.acknowledge(gunMac(9),revision,9,57,101));
  assert(sender.begin(bytes,size,9,57,0));assert(!sender.acknowledge(gunMac(9),revision,9,57,2999));
  assert(!sender.acknowledge(gunMac(9),ack,9,57,3000));assert(sender.expired(3000));
  assert(sender.begin(bytes,size,9,57,0,6000));
  for(uint32_t now=0;now<1500;now+=20)sender.next(now,packet);
  assert(!sender.expired(5999));assert(!sender.acknowledge(gunMac(9),revision,9,57,5998));assert(sender.acknowledge(gunMac(9),ack,9,57,5999));
  assert(sender.begin(bytes,size,9,57,UINT32_MAX-999));assert(!sender.acknowledge(gunMac(9),revision,9,57,1999));
  assert(!sender.acknowledge(gunMac(9),ack,9,57,2000));
  assert(sender.begin(bytes,size,9,57,0));sender.cancel();assert(!sender.next(20,packet));assert(!sender.acknowledge(gunMac(9),ack,9,57,21));
  assert(!sender.begin(bytes,size,0,57,0));assert(!sender.begin(bytes,size,9,0,0));assert(!sender.begin(bytes,size,9,57,0,6001));
  CommandHistory41 history;const uint32_t first=controlRead32(bytes+size-4);
  history.remember(5,1234,first,202,0,7,0);const uint8_t other=2;
  encodeControl48(bytes,sizeof(bytes),1234,TestSound41,2,0,&other,1,9,57);const uint32_t second=controlRead32(bytes+size-4);
  assert(first!=second);assert(history.find(5,1234,1)->crc==first);assert(!history.find(6,1234,1));assert(!history.find(5,1234,30000));
  encodeControl48(bytes,sizeof(bytes),1234,TestSound41,2,0,&sound,1,9,57);
  bytes[3]=1;controlWrite32(bytes+size-4,controlCrc41(bytes,size-4));
  assert(!memcmp(bytes,"LGC\1",4));
  assert(!sender.begin(bytes,size,9,57,0)); // Old LGC1 is never executed by the 4.2 forwarder.
  assert(encodeControl48(bytes,sizeof(bytes),1234,ResetRules42,0,7,nullptr,0,9,57)==25);
  assert(sender.begin(bytes,25,9,57,0));CommandReceiver41 defaults;defaults.authority(9,57);completed=false;
  for(uint32_t now=0;now<500;now+=20)if(sender.next(now,packet)&&defaults.receive(gunMac(5),packet,57,now)){completed=true;break;}
  ControlView41 parsed;assert(completed&&decodeControl48(defaults.data(),defaults.size(),parsed)&&parsed.operation==ResetRules42&&parsed.expectedRevision==7&&parsed.expectedMain==9&&parsed.expectedMainTerm==57);
  assert(encodeControl48(bytes,sizeof(bytes),1234,TestSound41,15,0,&sound,1,15,57)==size);
  assert(sender.begin(bytes,size,15,57,0));CommandReceiver41 high;high.authority(15,57);completed=false;
  for(uint32_t now=0;now<500;now+=20)if(sender.next(now,packet)&&high.receive(gunMac(5),packet,57,now)){completed=true;break;}
  assert(completed&&decodeControl48(high.data(),high.size(),parsed)&&parsed.expectedMain==15&&parsed.target==15);
  assert(encodeControl43(bytes,sizeof(bytes),1234,TestSound41,9,0,&sound,1,9,57)==size);
  assert(decodeControl43(bytes,size,parsed)&&!sender.begin(bytes,size,9,57,0));
  std::puts("Command forwarding source, generation, full-request revision and deadline checks passed");
}
