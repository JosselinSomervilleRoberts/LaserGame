import {test} from 'node:test';
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

test('factory metadata recovers after a lost End, ignores only live duplicates, and survives millis rollover',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_lock_recovery_audit','-'],{input:`
#include <cassert>
#include "hardware_metadata42.h"
using namespace lasergame;
Mac target(uint8_t id){Mac m=gunMac(1);m.bytes[4]=0x50;m.bytes[5]=id;return m;}
int main(){
  HardwareMetadata42 metadata;const uint8_t physical[6]={2,3,4,5,6,7};
  metadata.factory=Mac(physical);metadata.sibling=3;metadata.position=1;metadata.known=true;
  const Mac logical=target(2);assert(metadata.valid(logical));Packet begin,end;
  assert(metadata.packet(0,begin)&&metadata.packet(1,end));
  MetadataReceiver42 lost;
  assert(!lost.receive(logical,begin,1000));
  assert(!lost.receive(logical,end,4000)); // The first transaction expired.
  assert(!lost.value.known);
  assert(!lost.receive(logical,begin,5000)); // Same Begin starts a new bounded transaction.
  assert(lost.receive(logical,end,5001)&&lost.value.known&&lost.value.factory==metadata.factory);
  MetadataReceiver42 duplicates;
  assert(!duplicates.receive(logical,begin,1000));
  assert(!duplicates.receive(logical,begin,2000));
  assert(!duplicates.receive(logical,end,4000)); // A live duplicate did not extend the first deadline.
  assert(!duplicates.receive(logical,begin,4001));
  assert(duplicates.receive(logical,end,4002));
  MetadataReceiver42 wrongSource;
  assert(!wrongSource.receive(logical,begin,100));
  assert(!wrongSource.receive(gunMac(2),end,101)); // Equal ID, different logical kind.
  assert(!wrongSource.receive(target(4),end,102));
  auto corrupt=end;corrupt.value^=1;assert(!wrongSource.receive(logical,corrupt,103));
  assert(wrongSource.receive(logical,end,104)&&wrongSource.value.known);
  MetadataReceiver42 wrap;const uint32_t start=UINT32_MAX-1000;
  assert(!wrap.receive(logical,begin,start));
  assert(!wrap.receive(logical,begin,start+500));
  assert(!wrap.receive(logical,end,start+3000));
  assert(!wrap.receive(logical,begin,start+4000));
  assert(wrap.receive(logical,end,start+4001)&&wrap.value.factory==metadata.factory);
}
`});
  execFileSync('.build/test_lock_recovery_audit');
});

test('actual pairing/loss/reboot simulator bounds transient outboxes without losing a queued message',()=>{
  let source=readFileSync('tests/test_protocol.cpp','utf8');
  const gunSource=readFileSync('gun/gun.ino','utf8');
  const targetSource=readFileSync('plastron/plastron.ino','utf8');
  for(const adapter of [gunSource,targetSource])assert.match(adapter,/void OnDataRecv\([^)]*\) \{ radio\.receive\(mac, data, len\); \}/);
  assert.match(gunSource,/radio\.flush\(connection\.out\);\s*handleGameMessage\(event\)/);
  assert.match(targetSource,/connection\.tick\(now\);\s*radio\.flush\(connection\.out\)/);
  const reset=gunSource.match(/if \(previousChannel != radio\.channel\) \{\n    for \(auto& peer : connection\.peers\) \{([\s\S]*?)\n    \}/)?.[1];
  assert.ok(reset,'The actual channel-change pairing fence must remain testable');
  const marker='  void deliver(Outbox& out, const Mac& from, uint8_t dropId = 0) {';
  assert.ok(source.includes(marker));
  source=source.replace('struct Arena {','unsigned maxGunOutbox=0,maxTargetOutbox=0;\nstruct Arena {');
  source=source.replace(marker,`
  void channelReset(){auto& connection=gun;for(auto& peer:connection.peers){${reset}}}
  void sampleOutboxes(){
    if(gun.out.count>maxGunOutbox)maxGunOutbox=gun.out.count;
    if(front.out.count>maxTargetOutbox)maxTargetOutbox=front.out.count;
    if(back.out.count>maxTargetOutbox)maxTargetOutbox=back.out.count;
    CHECK(!gun.out.dropped&&!front.out.dropped&&!back.out.dropped);
  }
${marker}
    sampleOutboxes();`);
  source=source.replace('else if (message.to == targetMac(2)) back.receive(from, message.packet, now);',
    'else if (message.to == targetMac(2)) back.receive(from, message.packet, now);\n      sampleOutboxes();');
  source=source.replace('gun.tick(now); front.tick(now); back.tick(now);',
    'gun.tick(now); front.tick(now); back.tick(now);sampleOutboxes();');
  source=source.replace('int main() {',`int main() {
    {Arena channel;channel.pair();const uint32_t token=channel.gun.commitToken;
      channel.channelReset();CHECK(!channel.gun.ready());channel.sampleOutboxes();
      channel.run(40);CHECK(channel.gun.ready()&&channel.gun.commitToken==token);}
  `);
  source=source.replace('  printf("%d checks passed',
    '  CHECK(maxGunOutbox<=8&&maxTargetOutbox<=8);printf("Peak outboxes: gun=%u target=%u\\n",maxGunOutbox,maxTargetOutbox);\n  printf("%d checks passed');
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_outbox_audit','-'],{input:source});
  const output=execFileSync('.build/test_outbox_audit',{encoding:'utf8'});
  assert.match(output,/Peak outboxes: gun=\d+ target=\d+/);
  process.stdout.write(output);
});

test('compact command queue refuses excess admission, drains every accepted receiver and cancels stale scope across wrap',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_command_queue_audit','-'],{input:`
#include <cassert>
#include <cstdio>
#include "commands.h"
using namespace lasergame;
Mac target(uint8_t id){Mac m=gunMac(1);m.bytes[4]=0x50;m.bytes[5]=id;return m;}
static_assert(CommandQueue::kCapacity==kPlayers+3,"Target queue admission grew");
static_assert(sizeof(CommandQueue)==(kPlayers+3)*sizeof(Command),"Unexpected command queue overhead");
static_assert(Outbox::kCapacity==8,"Transient outbox budget grew");
void stress(uint32_t start){
  CommandQueue queue;Packet game(Game,0x181);game.term=11;game.inSession(7);
  for(uint8_t id=1;id<=kPlayers;++id)assert(queue.add(id,game,start,9));
  Packet probe(BuildProbe,17);probe.term=11;
  Packet claim(MainClaim,9);claim.term=11;
  Packet update(RelayUpdate,0xabc123);update.term=11;update.inSession(kRelayStoppedAssertion);
  assert(queue.addDevice(target(201),probe,start,9));
  assert(queue.addDevice(target(202),claim,start,9));
  assert(queue.addDevice(target(203),update,start,9));
  assert(!queue.canAddDevice(target(204))&&!queue.addDevice(target(204),probe,start,9));
  assert(!queue.add(1,game,start,9)&&!queue.addDevice(target(201),probe,start,9));
  for(const auto& item:queue.items)assert(item.remaining==3);
  unsigned guns[kPlayers]={},targetPackets[3][2]={};Outgoing out;
  for(uint32_t age=0;age<=3000;age+=5){
    if(!queue.next(start+age,out))continue;
    assert(out.packet.term==(out.packet.idMessage==kMetadataRequest47?0u:11u));
    if(isGun(out.to)){
      assert(out.packet.idMessage==Game&&out.packet.value==0x181&&out.packet.session()==7);
      ++guns[out.to.bytes[5]-1];
    }else{
      assert(isTarget(out.to)&&out.to.bytes[5]>=201&&out.to.bytes[5]<=203);
      const uint8_t row=out.to.bytes[5]-201;
      if(row==0){assert(out.packet.idMessage==BuildProbe&&out.packet.value==17);++targetPackets[row][0];}
      else if(row==1){if(out.packet.idMessage==MainClaim){assert(out.packet.value==9);++targetPackets[row][0];}else{assert(out.packet.idMessage==kMetadataRequest47&&!out.packet.value&&!out.packet.session());++targetPackets[row][1];}}
      else if(out.packet.idMessage==MainClaim){assert(out.packet.value==9);++targetPackets[row][0];}
      else{assert(out.packet.idMessage==RelayUpdate&&out.packet.value==0xabc123);++targetPackets[row][1];}
    }
  }
  for(unsigned count:guns)assert(count==3);
  assert(targetPackets[0][0]==3&&targetPackets[1][0]==3&&targetPackets[1][1]==3&&targetPackets[2][0]==3&&targetPackets[2][1]==3);
  for(const auto& item:queue.items)assert(!item.remaining);
  assert(!queue.next(start+60000,out));
  assert(queue.canAddDevice(target(204))&&queue.addDevice(target(204),probe,start+60001,9));
  queue.cancel(target(204),BuildProbe,18,11);assert(!queue.canAddDevice(target(204)));
  queue.cancel(target(204),BuildProbe,17,11);assert(queue.canAddDevice(target(204)));
  assert(queue.addDevice(target(204),update,start+60002,9));
  assert(queue.add(1,game,start+60002,9));queue.cancelStale(8,11);
  assert(!queue.next(start+60003,out));
  for(const auto& item:queue.items)assert(!item.remaining);
}
int main(){stress(1000);stress(UINT32_MAX-100);
  printf("CommandQueue %zu bytes, Outbox %zu bytes; gun slots=9, target slots=3\\n",sizeof(CommandQueue),sizeof(Outbox));
}
`});
  const output=execFileSync('.build/test_command_queue_audit',{encoding:'utf8'});
  assert.match(output,/gun slots=9, target slots=3/);process.stdout.write(output);
});
