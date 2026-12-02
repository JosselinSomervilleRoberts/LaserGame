import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
test('ACKed metadata cannot regress within a boot or accept a previous boot; missing boot requests read-only repair',()=>{
  const source=readFileSync('gun/gun.ino','utf8');const start=source.indexOf('if(lasergame::ownMetadata47(event.packet.idMessage))');assert.ok(start>=0);
  let depth=0,end=source.indexOf('{',start);for(;end<source.length;end++){if(source[end]==='{')depth++;if(source[end]==='}'&&!--depth){end++;break;}}
  const guard=source.slice(start,end);
  mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_metadata_order48','-'],{input:`
#include <cassert>
#include <initializer_list>
#include "fleet.h"
#include "report_delivery.h"
using namespace lasergame;
struct Received{Mac from;Packet packet;uint8_t extra[12]={};};
struct{Fleet fleet;ReportState47 reporting47;}fieldConsole;
ReportDiscovery47 reportDiscovery47;uint32_t now=100;
struct{unsigned queries=0;bool send(const Mac&,const Packet& p){assert(p.idMessage==kMetadataRequest47&&!p.value&&!p.term);++queries;return true;}}radio;
bool receive(const Mac& from,const RadioReport47& value){Received event;event.from=from;event.packet=value.packet;memcpy(event.extra,value.extra,12);bool accepted=false;
  for(unsigned once=0;once<1;++once){${guard}fieldConsole.fleet.receive(from,event.packet,now);accepted=true;}return accepted;
}
RadioReport47 metadata(Packet packet,uint32_t boot,uint32_t revision=0){RadioReport47 out;out.packet=packet;profileWrite32(out.extra,boot);profileWrite32(out.extra+4,revision);return out;}
Mac target(){Mac m=gunMac(1);m.bytes[4]=0x50;m.bytes[5]=2;return m;}
int main(){
  auto& f=fieldConsole.fleet;auto& s=fieldConsole.reporting47;
  assert(f.receiveKitScope47(gunMac(1),kitScope47(0,100,1),s));
  assert(f.receiveKit47(gunMac(1),kitReport47(0,0,40u<<8,0,0,0,0,0,100,0,0,2),now,s));
  Packet cap(Capabilities,14);cap.inSession(2);cap.term=11;auto current=metadata(cap,100);assert(current.size()==16&&receive(gunMac(1),current));
  MetadataDelivery47<1> delivery;delivery.scope(1,now);delivery.reconnect(1,now,44);assert(delivery.next(0,current,now));
  assert(delivery.acknowledge(gunMac(1),metadataAck47(current,100,44),100));assert(!delivery.next(0,current,now+60000));
  cap.inSession(1);cap.term=10;assert(receive(gunMac(1),metadata(cap,100)));assert(f.find(gunMac(1))->mainGeneration==11&&f.find(gunMac(1))->mainPlayer==2);
  for(uint8_t id:{uint8_t(NamesRevision),uint8_t(TeamsRevision),uint8_t(RuleRevision),uint8_t(DefaultsRevision42)}){
    assert(receive(gunMac(1),metadata(Packet(id,10),100)));assert(receive(gunMac(1),metadata(Packet(id,9),100)));
  }
  auto* d=f.find(gunMac(1));assert(d->gun().namesRevision==10&&d->gun().teamsRevision==10&&d->gun().rulesRevision==10&&d->gun().defaultsRevision==10);
  auto rules=metadata(Packet(RulesStatus,7),100,11);assert(rules.size()==20&&receive(gunMac(1),rules));rules.packet.value=8;profileWrite32(rules.extra+4,10);
  assert(!receive(gunMac(1),rules)&&d->gun().rules==7&&d->gun().rulesRevision==11);
  assert(f.receiveKitScope47(gunMac(1),kitScope47(0,200,1),s));assert(d->mainGeneration==0&&d->gun().namesRevision==0&&d->capabilities==0);
  cap.inSession(1);cap.term=5;assert(receive(gunMac(1),metadata(cap,200)));assert(d->mainGeneration==5);
  assert(!receive(gunMac(1),current)&&d->mainGeneration==5);RadioReport47 legacy;legacy.packet=cap;assert(!receive(gunMac(1),legacy));
  f.receive(target(),Packet(Telemetry,0),now);auto tcap=metadata(cap,300);assert(!receive(target(),tcap)&&radio.queries==1);
  assert(f.receiveHealth47(target(),healthReport47(0,12000,10,300),now,s));assert(receive(target(),tcap));
  assert(f.receiveHealth47(target(),healthReport47(0,12000,1,400),now+1,s));assert(!receive(target(),tcap)&&radio.queries==2);
  auto fresh=metadata(cap,400);assert(receive(target(),fresh));assert(!f.receiveHealth47(target(),healthReport47(0,12000,11,300),now+2,s));
  uint8_t bytes[24];current.bytes(bytes);RadioReport47 decoded;assert(decodeReport47(bytes,16,decoded));assert(!decodeReport47(bytes,20,decoded));
}
`});execFileSync('.build/test_metadata_order48');
});
