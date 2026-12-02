import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

test('factory MAC reads exact ESP8266 OTP data, not a previously overridden SDK station MAC',()=>{
  const source=readFileSync('lib/LaserGame/radio.h','utf8');
  const start=source.indexOf('if(!factoryCaptured){');assert.ok(start>=0);
  const capture=source.slice(start,source.indexOf('\n    head=tail=0;',start));
  assert.doesNotMatch(capture,/WiFi\.macAddress|wifi_set_macaddr|flash|EEPROM/);
  for(const address of ['0x3ff00050','0x3ff00054','0x3ff0005c'])assert.ok(capture.includes(address));
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_metadata_factory_otp49','-'],{input:`
#include <cassert>
#include <cstring>
#include <initializer_list>
#include "hardware_metadata42.h"
using namespace lasergame;
unsigned otpReads=0;
uint32_t readOtp(uint32_t address){++otpReads;return address==0x3ff00050?0x3b000000:address==0x3ff00054?0x77af:0x8caab5;}
#define READ_PERI_REG(address) readOtp(address)
struct{uint32_t getChipId()const{return 0x77af3b;}}ESP;
struct Capture{bool factoryCaptured=false,factoryKnown=false;Mac factoryMac;void begin(){${capture}}};
int main(){
 Capture capture;capture.begin();assert(capture.factoryCaptured&&capture.factoryKnown&&otpReads==3);
 const uint8_t target5[]={0x8c,0xaa,0xb5,0x77,0xaf,0x3b};assert(capture.factoryMac==Mac(target5));
 capture.begin();assert(otpReads==3&&capture.factoryKnown); // Read once, never poll or alter factory state.
 for(uint32_t oui:{0x8caab5u,0xf4cfa2u,0xe8db84u,0x9c9c1fu,0x020304u})for(uint32_t tail:{1u,0x77af3bu,0xf01044u,0xffffffu}){
  const uint32_t mac0=(tail&255u)<<24,mac1=(tail>>8)&65535u;
  Mac decoded;assert(factoryMacFromOtp49(mac0,mac1,oui,tail,decoded));
  const uint8_t expected[]={uint8_t(oui>>16),uint8_t(oui>>8),uint8_t(oui),uint8_t(tail>>16),uint8_t(tail>>8),uint8_t(tail)};
  assert(decoded==Mac(expected));
  assert(!factoryMacFromOtp49(mac0,mac1,oui,tail^1,decoded)&&decoded==Mac(expected));
 }
 for(uint8_t index=0;index<2;++index){Mac decoded;assert(factoryMacFromOtp49(0x7f000000,0x1122|(uint32_t(index)<<16),0,(uint32_t(index)<<24)|0x11227f,decoded));
  const uint8_t expected[]={index?uint8_t(0xac):uint8_t(0x18),index?uint8_t(0xd0):uint8_t(0xfe),index?uint8_t(0x74):uint8_t(0x34),0x11,0x22,0x7f};
  assert(decoded==Mac(expected));}
 Mac unknown;assert(!factoryMacFromOtp49(0x7f000000,0x21122,0,0x11227f,unknown)); // esptool rejects unknown OUI selectors.
 assert(!factoryMacFromOtp49(0x7f000000,0x1122,0x030405,0x11227f,unknown)); // Multicast is not a factory station identity.
 assert(!factoryMacFromOtp49(0,0,0,0,unknown));
 assert(!factoryMacFromOtp49(0x01000000,0x3232,0x323232,0x323201,unknown)); // Never label a game gun MAC as factory hardware.
 assert(!factoryMacFromOtp49(0x01000000,0x3250,0x323232,0x325001,unknown)); // Likewise a target MAC.
}
`});execFileSync('.build/test_metadata_factory_otp49');
});

test('factory halves recover in either order with bounded expiry, immutable identity and unchanged RAM',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_metadata_siblings49','-'],{input:`
#include <cassert>
#include <initializer_list>
#include "hardware_metadata42.h"
using namespace lasergame;
Mac target(uint8_t id){Mac m=gunMac(1);m.bytes[4]=0x50;m.bytes[5]=id;return m;}
static_assert(sizeof(MetadataReceiver42)<=24,"Multipart recovery cannot grow every fleet record");
int main(){
 for(uint16_t id=1;id<255;++id)for(uint32_t start:{uint32_t(100),UINT32_MAX-1000}){
  const Mac logical=target(id);HardwareMetadata42 metadata;
  const uint8_t physical[]={2,3,4,5,6,uint8_t(id)};
  metadata.factory=Mac(physical);metadata.sibling=id==254?1:id+1;metadata.position=id%2?1:2;metadata.known=true;
  Packet parts[2];assert(metadata.packet(0,parts[0])&&metadata.packet(1,parts[1]));
  for(unsigned first=0;first<2;++first){
   MetadataReceiver42 receiver;
   assert(!receiver.receive(logical,parts[first],start)&&!receiver.value.known);
   assert(!receiver.receive(logical,parts[first],start+500));
   assert(receiver.receive(logical,parts[1-first],start+1000));
   assert(receiver.value.known&&receiver.value.factory==metadata.factory&&receiver.value.sibling==metadata.sibling);
   assert(receiver.receive(logical,parts[0],start+120000)&&receiver.receive(logical,parts[1],start+120001));
   assert(!receiver.receive(gunMac(1),parts[0],start+120002));
   assert(!receiver.receive(target(id==254?1:id+1),parts[1],start+120003));
   for(unsigned part=0;part<2;++part){auto bad=parts[part];bad.value^=1;assert(!receiver.receive(logical,bad,start+120002));
    bad=parts[part];bad.term^=1;assert(!receiver.receive(logical,bad,start+120003));}
   assert(receiver.value.factory==metadata.factory&&receiver.value.sibling==metadata.sibling);
   MetadataReceiver42 expires;assert(!expires.receive(logical,parts[first],start));
   assert(!expires.receive(logical,parts[first],start+2999));
   assert(!expires.receive(logical,parts[1-first],start+3000)&&!expires.value.known);
   assert(!expires.receive(logical,parts[1-first],start+3001));
   assert(expires.receive(logical,parts[first],start+3002)&&expires.value.known);
  }
  for(unsigned bit=0;bit<32;++bit){MetadataReceiver42 corrupt;auto bad=parts[0];bad.value^=uint32_t(1)<<bit;
   assert(!corrupt.receive(logical,bad,start));assert(!corrupt.receive(logical,parts[1],start+1)&&!corrupt.value.known);}
 }
}
`});execFileSync('.build/test_metadata_siblings49');
});

test('actual application ACK gate finishes reordered factory reports without ACKing a partial identity',()=>{
  const source=readFileSync('gun/runtime41.h','utf8'),start=source.indexOf('bool metadataAccepted47(');
  assert.ok(start>=0);let depth=0,end=source.indexOf('{',start);
  for(;end<source.length;++end){if(source[end]==='{')++depth;if(source[end]==='}'&&!--depth){++end;break;}}
  const accepted=source.slice(start,end);
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_metadata_sibling_ack49','-'],{input:`
#include <cassert>
#include "fleet.h"
#include "report_delivery.h"
#include "main_role.h"
using namespace lasergame;
namespace lasergame{struct Received{Mac from;Packet packet;uint8_t extra[12]={};};}
uint32_t now=0;uint32_t millis(){return now;}
struct{Fleet fleet;ReportState47 reporting47;MainRole role;}fieldConsole;
${accepted}
int main(){
 Mac logical=gunMac(1);logical.bytes[4]=0x50;logical.bytes[5]=5;
 HardwareMetadata42 identity;const uint8_t physical[]={2,3,4,5,6,7};identity.factory=Mac(physical);
 identity.sibling=6;identity.position=1;identity.known=true;
 RadioReport47 parts[2];assert(identity.packet(0,parts[0].packet)&&identity.packet(1,parts[1].packet));
 MetadataDelivery47<2> delivery;delivery.scope(1,0);delivery.reconnect(1,0,11);
 for(now=0;now<10000;now+=250){
  fieldConsole.fleet.receive(logical,Packet(Telemetry,0),now);
  for(uint8_t offset=0;offset<2;++offset){const uint8_t part=1-offset;
   if(!delivery.next(part,parts[part],now))continue;
   fieldConsole.fleet.receive(logical,parts[part].packet,now);
   Received event;event.from=logical;event.packet=parts[part].packet;
   if(now==0&&part==1)assert(!metadataAccepted47(event));
   if(metadataAccepted47(event))assert(delivery.acknowledge(gunMac(1),metadataAck47(parts[part],22,11),22));
  }
 }
 assert(fieldConsole.fleet.find(logical)->metadata.value.known);
 for(;now<120000;now+=250)for(uint8_t part=0;part<2;++part)assert(!delivery.next(part,parts[part],now));
 fieldConsole.fleet.receive(logical,Packet(Telemetry,0),now);
 Packet caps(Capabilities,31);caps.inSession(1);caps.term=7;
 fieldConsole.fleet.receive(logical,caps,now);assert(fieldConsole.fleet.find(logical)->capabilities==31);
 Received report;report.from=logical;report.packet=caps;assert(metadataAccepted47(report));
 caps.value=32;fieldConsole.fleet.receive(logical,caps,now+1);report.packet=caps;
 assert(fieldConsole.fleet.find(logical)->capabilities==31&&!metadataAccepted47(report));
}
`});execFileSync('.build/test_metadata_sibling_ack49');
});
