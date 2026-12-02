import {test} from 'node:test';
import {mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
test('48-chunk teams are atomic under reverse delivery, missing final chunk, duplicates, CRC errors and rollover',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_settings48','-'],{input:`
#include <cassert>
#include <cstring>
#include <vector>
#include "settings_wire.h"
using namespace lasergame;
int main(){
  static_assert(kSettingsMaxChunks41==48&&kSettingsBufferBytes41==192,"Current dataset bounds");
  ArenaSettings original,source;auto team=*source.team(15);strcpy(team.name,"TEAM15");assert(source.setTeam(15,team));
  SettingsSender sender;const uint32_t start=UINT32_MAX-300;assert(sender.begin(TeamsDataset,source,22,start));
  std::vector<Packet> parts;Packet packet;
  for(uint32_t age=0;age<1000&&parts.size()<50;age+=12)if(sender.next(start+age,packet))parts.push_back(packet);
  assert(parts.size()==50&&parts[48].session()%64==47&&parts[49].idMessage==settingsMessage41(TeamsDataset,2));
  SettingsReceiver receiver;receiver.authority(15,22);assert(receiver.receive(gunMac(15),parts[0],start,original)==SettingsPending41);
  ArenaSettings candidate;assert(!receiver.candidate(original,candidate));
  for(int part=47;part>=1;--part)assert(receiver.receive(gunMac(15),parts[part],start+12+uint32_t(47-part),original)==SettingsPending41);
  assert(receiver.receive(gunMac(15),parts[49],start+100,original)==SettingsPending41&&!receiver.candidate(original,candidate));
  assert(!strcmp(original.team(15)->name,"WHITE"));
  assert(receiver.receive(gunMac(15),parts[48],start+101,original)==SettingsPending41);
  assert(receiver.receive(gunMac(15),parts[48],start+102,original)==SettingsPending41);
  assert(receiver.receive(gunMac(15),parts[49],start+103,original)==SettingsReady41);
  assert(receiver.candidate(original,candidate)&&!strcmp(candidate.team(15)->name,"TEAM15"));
  assert(sender.acknowledge(receiver.acknowledgement()));
  assert(receiver.receive(gunMac(15),parts[0],start+2900,original)==SettingsReady41);receiver.tick(start+3000);
  assert(!receiver.candidate(original,candidate)); // Duplicate Begin never extends the three-second transaction.

  receiver.authority(15,22);assert(receiver.receive(gunMac(15),parts[0],10000,original)==SettingsPending41);
  assert(receiver.receive(gunMac(15),parts[1],10001,original)==SettingsPending41);
  auto conflicting=parts[1];conflicting.value^=1;
  assert(receiver.receive(gunMac(15),conflicting,10002,original)==SettingsRejected41&&!receiver.candidate(original,candidate));
  assert(receiver.receive(gunMac(15),parts[0],11000,original)==SettingsPending41);
  for(uint8_t part=1;part<=48;++part)assert(receiver.receive(gunMac(15),parts[part],11000+part,original)==SettingsPending41);
  auto crc=parts[49];crc.value^=1;assert(receiver.receive(gunMac(15),crc,11100,original)==SettingsRejected41&&!receiver.candidate(original,candidate));
  auto bad=parts[48];bad.inSession(settingsSession41(source.teamsRevision(),63));
  assert(receiver.receive(gunMac(15),parts[0],12000,original)==SettingsPending41);
  assert(receiver.receive(gunMac(15),bad,12001,original)==SettingsRejected41);
  receiver.authority(14,23);assert(receiver.receive(gunMac(15),parts[0],12002,original)==SettingsIgnored41);
  receiver.authority(0,22);assert(receiver.receive(gunMac(15),parts[0],12003,original)==SettingsIgnored41);
  auto newer=source;team=*newer.team(15);strcpy(team.name,"NEXT15");assert(newer.setTeam(15,team));
  SettingsSender restart;assert(restart.begin(TeamsDataset,newer,22,20000));
  receiver.authority(15,22);assert(receiver.receive(gunMac(15),parts[0],20000,original)==SettingsPending41);
  for(uint32_t now=20000;now<23000;now+=12)if(restart.next(now,packet)){
    const auto result=receiver.receive(gunMac(15),packet,now,original);
    if(result==SettingsReady41){assert(receiver.candidate(original,candidate)&&!strcmp(candidate.team(15)->name,"NEXT15"));break;}
  }
  assert(!strcmp(candidate.team(15)->name,"NEXT15"));
  // Main and receiver keep servicing between repeated real 68-ms IR commands.
  for(uint8_t lost=0;lost<2;++lost){
    ArenaSettings live;SettingsSender paced;SettingsReceiver staged;staged.authority(15,22);
    const uint32_t epoch=UINT32_MAX-500;assert(paced.begin(TeamsDataset,source,22,epoch));
    std::vector<Packet> queue;bool dropped=false,confirmed=false;unsigned commits=0;
    for(uint32_t age=0;age<3000&&!confirmed;++age){
      const uint32_t now=epoch+age;
      if(age%120>=68&&paced.next(now,packet)){
        const bool end=packet.idMessage==settingsMessage41(TeamsDataset,2);
        if(!lost&&end&&!dropped)dropped=true;else queue.push_back(packet);
      }
      assert(queue.size()<=31);
      if((age+17)%120<68)continue;
      for(uint8_t serviced=0;serviced<16&&!queue.empty();++serviced){
        const auto message=queue.back();queue.pop_back(); // Callback queue is copied; reordered work is loop-only.
        const auto result=staged.receive(gunMac(15),message,now,live);
        if(result==SettingsReady41||result==SettingsAlreadyApplied41){
          ArenaSettings next;assert(staged.candidate(live,next));
          if(result==SettingsReady41){live=next;++commits;}
          const auto ack=staged.acknowledgement();staged.cancel();
          if(lost&&!dropped)dropped=true;
          else{assert(paced.acknowledge(ack));paced.cancel();confirmed=true;}
        }
      }
    }
    assert(dropped&&confirmed&&commits==1&&!strcmp(live.team(15)->name,"TEAM15"));
  }
}
`});execFileSync('.build/test_settings48');
});
