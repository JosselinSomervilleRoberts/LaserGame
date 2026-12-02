import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync} from 'node:fs';

test('metadata loss heals after paced cooldown without blocking a live peer or restarting a board',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_metadata_recovery47','-'],{input:`
#include <cassert>
#include <cstdio>
#include "report_delivery.h"
using namespace lasergame;

RadioReport47 firmware(){RadioReport47 value;value.packet=Packet(Firmware,407);return value;}
void firstBurst(MetadataDelivery47<1>& delivery,const RadioReport47& value,uint32_t start){
  for(uint8_t attempt=0;attempt<8;++attempt){
    assert(delivery.next(0,value,start+uint32_t(attempt)*250));
    assert(!delivery.next(0,value,start+uint32_t(attempt)*250+249));
  }
}
int main(){
  const auto value=firmware();
  MetadataDelivery47<1> lost;lost.scope(1,0);lost.reconnect(1,0,11);firstBurst(lost,value,0);
  for(uint32_t now=2000;now<6750;now+=250)assert(!lost.next(0,value,now));
  assert(lost.next(0,value,6750)); // Radio remains live, all first-burst replies lost.
  assert(lost.acknowledge(gunMac(1),metadataAck47(value,22,11),22));
  for(uint32_t now=7000;now<120000;now+=250)assert(!lost.next(0,value,now));

  MetadataDelivery47<1> late;late.scope(1,0);late.reconnect(1,0,11);firstBurst(late,value,0);
  assert(late.acknowledge(gunMac(1),metadataAck47(value,22,11),22)); // ACK during cooldown is still useful.
  assert(!late.next(0,value,60000));

  MetadataDelivery47<1> unknown;unknown.scope(1,0);firstBurst(unknown,value,0);
  const auto discovered=metadataAck47(value,22,11);
  assert(!unknown.acknowledge(gunMac(2),discovered,22));
  assert(!unknown.acknowledge(gunMac(1),discovered,23));
  auto wrong=discovered;wrong.packet.value^=1;assert(!unknown.acknowledge(gunMac(1),wrong,22));
  assert(unknown.acknowledge(gunMac(1),discovered,22)); // First Kit nonce was lost, but this scoped ACK is valid.
  assert(!unknown.next(0,value,7000));
  unknown.reconnect(1,7100,33);assert(unknown.next(0,value,7100));
  assert(!unknown.acknowledge(gunMac(1),discovered,22));
  assert(unknown.acknowledge(gunMac(1),metadataAck47(value,22,33),22));

  MetadataDelivery47<1> removed;removed.scope(1,0);firstBurst(removed,value,0);removed.scope(0,2000);
  assert(!removed.next(0,value,60000));removed.scope(1,60001);assert(removed.next(0,value,60001));
  assert(removed.acknowledge(gunMac(1),metadataAck47(value,22,11),22));
  auto changed=value;changed.packet.value=408;assert(removed.next(0,changed,60002));
  assert(!removed.acknowledge(gunMac(1),metadataAck47(value,22,11),22));
  assert(removed.acknowledge(gunMac(1),metadataAck47(changed,22,11),22));

  MetadataDelivery47<1> wrap;const uint32_t start=UINT32_MAX-1000;wrap.scope(1,start);firstBurst(wrap,value,start);
  assert(!wrap.next(0,value,start+6749));assert(wrap.next(0,value,start+6750));
  assert(wrap.acknowledge(gunMac(1),metadataAck47(value,22,11),22));
  MetadataDelivery47<1> sparse;sparse.scope(1,0);firstBurst(sparse,value,0);
  assert(sparse.next(0,value,120000));assert(!sparse.next(0,value,120249));
  assert(sparse.next(0,value,120250));

  MetadataDelivery47<1> alone;assert(alone.next(0,value,0));assert(!alone.next(0,value,120000));
  static_assert(sizeof(MetadataDelivery47<23>)<=340,"Gun metadata retry RAM grew");
  static_assert(sizeof(MetadataDelivery47<5>)<=124,"Target metadata retry RAM grew");
  std::printf("metadata RAM: gun=%zu target=%zu; paced retries/late ACK/unknown boot/reconnect/wrap passed\\n",
    sizeof(MetadataDelivery47<23>),sizeof(MetadataDelivery47<5>));
}
`});
  const result=execFileSync('.build/test_metadata_recovery47',{encoding:'utf8'});
  assert.match(result,/paced retries\/late ACK\/unknown boot\/reconnect\/wrap passed/);
});

test('actual factory ACK gate keeps both parts retrying when every first-burst End is lost',()=>{
  const source=readFileSync('gun/runtime41.h','utf8');
  const method=name=>{
    const start=source.indexOf(name);assert.ok(start>=0);
    let depth=0,end=source.indexOf('{',start);
    for(;end<source.length;++end){if(source[end]==='{')++depth;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}
    assert.fail('Missing method end');
  };
  const accepted=method('bool metadataAccepted47(');
  const targetSlot=source.includes('int8_t targetMetadataSlot47(')?method('int8_t targetMetadataSlot47('):'';
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_metadata_factory_recovery47','-'],{input:`
#include <cassert>
#include "report_delivery.h"
#include "fleet.h"
#include "main_role.h"
#include "fleet.h"
#include "connection.h"
#include "fleet.h"
#include "connection.h"
#include "main_lease410.h"
using namespace lasergame;
namespace lasergame{struct Received{Mac from;Packet packet;uint8_t extra[12]={};};}
uint32_t now=0;uint32_t millis(){return now;}
struct{Fleet fleet;ReportState47 reporting47;MainRole role;}fieldConsole;
${targetSlot}
${accepted}
int main(){
  Mac target=gunMac(1);target.bytes[4]=0x50;
  const uint8_t bytes[6]={2,3,4,5,6,7};HardwareMetadata42 identity;identity.factory=Mac(bytes);identity.known=true;identity.sibling=2;identity.position=1;
  RadioReport47 reports[2];assert(identity.packet(0,reports[0].packet)&&identity.packet(1,reports[1].packet));
  MetadataDelivery47<2> delivery;delivery.scope(1,0);delivery.reconnect(1,0,11);
  unsigned sent=0;bool beginAcked=false;
  for(now=0;now<=9000;now+=250){
    fieldConsole.fleet.receive(target,Packet(Telemetry,0),now);
    for(uint8_t part=0;part<2;++part)if(delivery.next(part,reports[part],now)){
      ++sent;if(part==1&&now<6500)continue;
      fieldConsole.fleet.receive(target,reports[part].packet,now);
      Received event;event.from=target;event.packet=reports[part].packet;
      const bool accepted=metadataAccepted47(event);
      if(part==0&&now<6500)assert(!accepted); // Prefix alone is not a completed factory transaction.
      if(accepted){assert(delivery.acknowledge(gunMac(1),metadataAck47(reports[part],22,11),22));if(part==0)beginAcked=true;}
    }
  }
  assert(beginAcked&&fieldConsole.fleet.find(target)->metadata.value.known&&sent<=20);
  for(;now<120000;now+=250)for(uint8_t part=0;part<2;++part)assert(!delivery.next(part,reports[part],now));
}
`});
  execFileSync('.build/test_metadata_factory_recovery47');
});

test('actual gun discovery request replies directly even when the target missed its boot nonce',()=>{
  const source=readFileSync('gun/gun.ino','utf8');
  const start=source.indexOf('if(event.packet.idMessage==lasergame::kMetadataRequest47)');assert.ok(start>=0);
  let depth=0,end=source.indexOf('{',start);
  for(;end<source.length;++end){if(source[end]==='{')++depth;if(source[end]==='}'&&!--depth){++end;break;}}
  const handler=source.slice(start,end);
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_metadata_main_discovery47','-'],{input:`
#include <cassert>
#include <vector>
#include "report_delivery.h"
#include "main_role.h"
#include "fleet.h"
#include "connection.h"
#include "main_lease410.h"
using namespace lasergame;
namespace lasergame{struct Received{Mac from;Packet packet;uint8_t extra[12]={};};}
uint32_t reportBoot47=123,now=100;uint32_t millis(){return now;}uint8_t player=9;
struct{MainRole role;ReportState47 reporting47;}fieldConsole;
GunConnection connection;
MainLease410 mainLease410;
Packet mainAnnouncement410(uint32_t){Packet packet(MainClaim,fieldConsole.role.id);packet.term=fieldConsole.role.generation;return packet;}
MetadataDelivery47<22> metadataDelivery47;
struct Radio{std::vector<Outgoing> sent;bool send(const Mac& to,const Packet& packet){sent.push_back({to,packet});return true;}
  bool sendReport(const Mac& to,const RadioReport47& report){assert(validReport47(report));return send(to,report.packet);}}radio;
void receive(const Received& event){bool discoveryReplied47=false;for(uint8_t once=0;once<1;++once){${handler}}}
int main(){
  fieldConsole.role.id=9;fieldConsole.role.generation=777;fieldConsole.role.dirty=false;mainLease410.begin(fieldConsole.role,now);
  Received request;request.from=gunMac(2);request.from.bytes[4]=0x50;request.packet=Packet(kMetadataRequest47,0);
  receive(request);assert(radio.sent.empty()); // A cached self-Main listens before announcing ownership.
  mainLease410.committed(player,fieldConsole.role,now);
  receive(request);assert(radio.sent.size()==1);const auto reply=radio.sent.back();
  assert(reply.to==request.from&&reply.packet.idMessage==MainClaim&&reply.packet.value==9&&reply.packet.term==777);
  request.packet.term=999;receive(request);assert(radio.sent.size()==1);
  request.packet.term=123;receive(request);assert(radio.sent.size()==2); // The first direct reply was lost; query retry is idempotent.
  assert(fieldConsole.role.generation==777&&fieldConsole.role.id==9);
  fieldConsole.reporting47.kitSequence47[8]=100;fieldConsole.reporting47.kitTargets47[8][0]=2;fieldConsole.reporting47.kitTargets47[8][1]=3;connection.commitToken=321;
  request.from=gunMac(15);request.packet.term=0;receive(request);assert(radio.sent.size()==4);
  assert(radio.sent[2].packet.idMessage==kKitScope47&&radio.sent[2].packet.value==321&&radio.sent[2].packet.term==123);
  assert(radio.sent[3].packet.idMessage==MainClaim); // A lost initial scope is not a circular ACK dependency.
  fieldConsole.role.id=7;metadataDelivery47.scope(1u<<6,now);metadataDelivery47.reconnect(7,now,777);
  RadioReport47 firmware;firmware.packet=Packet(Firmware,410);profileWrite32(firmware.extra,reportBoot47);
  assert(metadataDelivery47.next(0,firmware,now));assert(metadataDelivery47.acknowledge(gunMac(7),metadataAck47(firmware,reportBoot47,777),reportBoot47));
  request.from=gunMac(7);request.packet.term=reportBoot47;receive(request);assert(!metadataDelivery47.next(0,firmware,now)); // Ordinary boot-bound discovery stays quiet.
  request.packet.term=0;receive(request);assert(metadataDelivery47.next(0,firmware,now)); // Explicit current-Main resync re-arms only its metadata proof.
}
`});
  execFileSync('.build/test_metadata_main_discovery47');
});
