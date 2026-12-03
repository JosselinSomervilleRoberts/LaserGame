import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync} from 'node:fs';
test('metadata ACKs bind exact bytes, boot and recipient; retries stop and new peers re-arm only missing delivery',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_metadata_delivery47','-'],{input:`
#include <cassert>
#include "report_delivery.h"
using namespace lasergame;
int main(){
  MetadataDelivery47<2> delivery;RadioReport47 report;report.packet=Packet(Firmware,407);
  const uint32_t start=UINT32_MAX-100;delivery.scope(3,start);
  delivery.reconnect(1,start,456);delivery.reconnect(2,start,456);
  assert(delivery.next(0,report,start));auto ack=metadataAck47(report,123,456);
  assert(!delivery.acknowledge(gunMac(3),ack,123));assert(!delivery.acknowledge(gunMac(1),ack,124));
  auto bad=ack;bad.packet.value^=1;assert(!delivery.acknowledge(gunMac(1),bad,123));
  assert(delivery.acknowledge(gunMac(1),ack,123));assert(!delivery.next(0,report,start+249));
  assert(delivery.next(0,report,start+250));assert(delivery.acknowledge(gunMac(2),ack,123));
  for(uint32_t age=500;age<60000;age+=250)assert(!delivery.next(0,report,start+age));
  delivery.scope(7,100000);delivery.reconnect(3,100000,456);assert(delivery.next(0,report,100000));assert(delivery.acknowledge(gunMac(3),ack,123));
  assert(!delivery.next(0,report,100250));delivery.reconnect(2,100500,789);
  assert(delivery.next(0,report,100500));assert(!delivery.acknowledge(gunMac(2),ack,123));
  auto fresh=metadataAck47(report,123,789);assert(delivery.acknowledge(gunMac(2),fresh,123));
  report.packet.value=408;assert(delivery.next(0,report,100501));assert(!delivery.acknowledge(gunMac(1),ack,123));
  unsigned attempts=1;for(uint32_t age=250;age<6750;age+=250)if(delivery.next(0,report,100501+age))++attempts;
  assert(attempts==8);assert(delivery.next(0,report,107251)); // A lost ACK cannot leave this slot stopped forever.
  delivery.reconnect(1,200000);assert(delivery.next(0,report,200000));
  delivery.scope(0,200001);assert(!delivery.next(0,report,200250));
  MetadataDelivery47<1> alone;assert(alone.next(0,report,0));assert(!alone.next(0,report,60000));
}
`});execFileSync('.build/test_metadata_delivery47');
});
