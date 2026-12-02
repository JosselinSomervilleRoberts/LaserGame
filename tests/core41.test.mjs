import {test} from 'node:test';
import {mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('actual 4.2 profiles, staged datasets, signed lethal credits, IR and revisioned clocks validate and recover',()=>{
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});
  const binary=fileURLToPath(new URL('../.build/test_core41',import.meta.url));
  const headers=fileURLToPath(new URL('../lib/LaserGame/',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-I'+headers,'-o',binary,'-'],{input:String.raw`
#include <cassert>
#include <cstring>
#include <vector>
#include "game_profile.h"
#include "settings_wire.h"
#include "score_ledger.h"
#include "hits.h"
#include "game_validation.h"
using namespace lasergame;
std::vector<Packet> transfer(SettingsDataset kind,const ArenaSettings& profile){SettingsSender sender;assert(sender.begin(kind,profile,7,0));std::vector<Packet> packets;for(uint32_t now=0;packets.size()<settingsSize41(kind)/4+2;++now){Packet packet;if(sender.next(now,packet))packets.push_back(packet);assert(now<1000);}return packets;}
int main(){
  ArenaSettings profile;assert(!strcmp(profile.playerName(1),kEquipmentPlayerNames42[0])&&!strcmp(profile.playerName(9),kEquipmentPlayerNames42[8]));assert(!profile.playerName(0)&&!profile.team(16));
  for(const char* bad:{"","TOOLONG8","lower","A\n","é"})assert(!validName41(bad));
  for(const char* good:{"A","ANGELA","A B-0_","1234567"})assert(validName41(good));
  assert(profile.setPlayerName(1,"ALICE")&&profile.namesRevision()==2);assert(profile.setPlayerName(1,"ALICE")&&profile.namesRevision()==2);
  GameRules rules;assert(rules.valid()&&rules.respawnMs==8000&&rules.reloadMs==2000&&rules.fireIntervalMs==120&&rules.ammoMax==40&&rules.lives==255);
  rules.deathFront=-321;rules.killBack=32767;uint8_t ruleBytes[32];encodeRules41(ruleBytes,rules);GameRules decoded;assert(decodeRules41(ruleBytes,32,decoded)&&decoded.deathFront==-321&&decoded.killBack==32767);
  for(int field=0;field<8;++field){GameRules bad=rules;if(field==0)bad.respawnMs=600001;if(field==1)bad.reloadMs=99;if(field==2)bad.reloadMs=60001;if(field==3)bad.fireIntervalMs=79;if(field==4)bad.ammoMax=0;if(field==5)bad.mode=2;if(field==6)bad.flags=128;if(field==7)bad.reserved[0]=1;assert(!profile.setRules(bad));}
  rules.flags|=RuleHoldToFire42;encodeRules41(ruleBytes,rules);assert(ruleBytes[13]&8);assert(decodeRules41(ruleBytes,32,decoded)&&decoded.holdToFire());
  uint8_t packed[248];profile.encode(packed);ArenaSettings copy;assert(copy.decode(packed,248)&&!strcmp(copy.playerName(1),"ALICE"));packed[7]=1;assert(!copy.decode(packed,248)&&!strcmp(copy.playerName(1),"ALICE"));
  profile.encode(packed);profileWrite32(packed+232,UINT32_MAX);assert(copy.decode(packed,248));assert(!copy.setPlayerName(1,"NEW")&&copy.namesRevision()==UINT32_MAX);
  uint8_t eeprom[768];memset(eeprom,0xa9,sizeof(eeprom));assert(!ArenaSettings::persistentAbsent(eeprom,768));assert(profile.encodePersistent(eeprom,768));for(int i=0;i<256;++i)assert(eeprom[i]==0xa9);ArenaSettings restored;assert(restored.decodePersistent(eeprom,768)&&!strcmp(restored.playerName(1),"ALICE"));
  for(SettingsDataset kind:{NamesDataset,TeamsDataset,RulesDataset,DefaultsDataset}){
    ArenaSettings source;if(kind==NamesDataset)assert(source.setPlayerName(2,"OSCAR"));else if(kind==TeamsDataset){TeamRecord team=*source.team(3);strcpy(team.name,"TEAL");memset(team.name+5,0,3);team.rgb[0]=17;assert(source.setTeam(3,team));}else{GameRules next=source.rules();next.killFront=250;next.flags|=RuleDisableShootingSound42|RuleDisableKillConfirmationSound42;assert(kind==RulesDataset?source.setRules(next):source.setDefaults(next));}
    auto packets=transfer(kind,source);ArenaSettings current;SettingsReceiver receiver;receiver.authority(1,7);
    assert(receiver.receive(gunMac(1),packets.front(),0,current)==SettingsPending41);
    const size_t missing=3;for(size_t i=packets.size()-2;i>0;--i)if(i!=missing)receiver.receive(gunMac(1),packets[i],100,current);
    assert(receiver.receive(gunMac(1),packets.back(),110,current)==SettingsPending41);assert(current.revision(kind)==1);
    receiver.receive(gunMac(1),packets[missing],120,current);assert(receiver.receive(gunMac(1),packets.back(),130,current)==SettingsReady41);
    ArenaSettings candidate;assert(receiver.candidate(current,candidate)&&candidate.revision(kind)==2&&current.revision(kind)==1);current=candidate;
    Packet ack=receiver.acknowledgement();assert(ack.idMessage==settingsMessage41(kind,3)&&ack.value==2);receiver.cancel();
    for(const auto& packet:packets)receiver.receive(gunMac(1),packet,200,current);assert(receiver.candidate(current,candidate)&&candidate.revision(kind)==2);
    receiver.cancel();receiver.receive(gunMac(1),packets[0],500,current);receiver.receive(gunMac(1),packets[0],3499,current);receiver.tick(3500);assert(!receiver.candidate(current,candidate));
    receiver.receive(gunMac(1),packets[0],4000,current);receiver.authority(2,8);assert(receiver.receive(gunMac(1),packets[1],4001,current)==SettingsIgnored41);
    receiver.authority(1,7);assert(receiver.receive(gunMac(3),packets[0],5000,current)==SettingsIgnored41);for(const auto& packet:packets)receiver.receive(gunMac(3),packet,5001,current,3);assert(receiver.candidate(current,candidate));
    receiver.cancel();receiver.receive(gunMac(1),packets[0],6000,current);receiver.receive(gunMac(1),packets[1],6001,current);Packet conflict=packets[1];conflict.value^=1;assert(receiver.receive(gunMac(1),conflict,6002,current)==SettingsRejected41);
  }
  ScoreLedger victim,shooter;victim.reset(5);shooter.reset(5);GameRules scoring;
  assert(victim.award(1,1,true,false,scoring));Packet credit;assert(victim.credit(1,credit)&&shooter.receive(2,1,credit)&&shooter.points()==100);assert(!shooter.receive(2,1,credit));
  scoring.killFront=333;assert(victim.award(1,1,true,false,scoring)&&victim.credit(1,credit)&&shooter.receive(2,1,credit)&&shooter.points()==433);
  assert(victim.award(1,2,true,true,scoring)&&victim.credit(1,credit)&&shooter.receive(2,1,credit)&&shooter.points()==383);
  assert(shooter.death(1,scoring)&&shooter.points()==333&&shooter.death(2,scoring)&&shooter.points()==283);
  uint8_t ledgerBytes[128];shooter.encode(ledgerBytes);ScoreLedger ledgerCopy;assert(ledgerCopy.decode(ledgerBytes,128)&&ledgerCopy.points()==283);ledgerBytes[50]^=1;assert(!ledgerCopy.decode(ledgerBytes,128));
  ScoreLedger large;large.reset(5);large.encode(ledgerBytes);profileWrite32(ledgerBytes+48,INT32_MAX);profileWrite16(ledgerBytes+102,1);profileWrite32(ledgerBytes+120,profileCrc41(ledgerBytes,120));assert(large.decode(ledgerBytes,128));Packet extra(EarnedCredit,1);extra.term=(1u<<16)|1;extra.inSession(5);assert(!large.receive(2,1,extra)&&large.overflowed()&&large.points()==INT32_MAX);
  victim.encode(ledgerBytes);profileWrite16(ledgerBytes+84,UINT16_MAX);profileWrite32(ledgerBytes+120,profileCrc41(ledgerBytes,120));assert(victim.decode(ledgerBytes,128));assert(!victim.award(1,1,false,false,scoring)&&victim.given(1).revision==UINT16_MAX);
  Shot shot;for(uint8_t sequence=0;sequence<16;++sequence){const uint32_t word=encodeShot(9,1,2,7,0,sequence);assert(decodeShot(word,shot)&&shot.sequence==sequence&&shot.role==2);for(uint8_t bit=0;bit<32;++bit)assert(!decodeShot(word^(1u<<bit),shot));for(uint8_t side=1;side<=2;++side){uint8_t decodedSide;assert(decodeHit(encodeHit(word,side,0),shot,decodedSide)&&decodedSide==side&&shot.sequence==sequence);}}
  assert(!decodeShot(0x11101866,shot));assert(decodeShot(encodeShot(1,0,1,0,13,15),shot)&&shot.channel==13);assert(!decodeShot(encodeShot(1,1,1,0,13,0),shot));
  static_assert(sizeof(ShotDedup)<=64,"15 wrap-safe timestamps and one bitmap must stay bounded");
  ShotDedup dedup;assert(dedup.first(1,0,0)&&!dedup.first(1,0,599)&&dedup.first(1,0,600));
  dedup.reset();for(uint8_t id=1;id<=kPlayers;++id)assert(dedup.first(id,0,0));
  for(uint8_t id=1;id<=kPlayers;++id){assert(!dedup.first(id,0,599));assert(dedup.first(id,0,600));}
  dedup.reset();for(uint32_t i=0;i<33;++i)assert(dedup.first(1,0,i*600));
  assert(!dedup.first(0,0,0)&&!dedup.first(16,0,0));for(unsigned sequence=1;sequence<256;++sequence)assert(!dedup.first(1,sequence,0));
  dedup.reset();assert(dedup.first(1,0,UINT32_MAX-99)&&!dedup.first(1,0,200)&&dedup.first(1,0,500));
  HitDelivery delivery;Outbox out;delivery.begin(encodeShot(1,1,1,0,0,0),2,0);delivery.tick(gunMac(2),out,0);assert(out.count==1&&out.items[0].packet.term==delivery.sequence);delivery.acknowledge(delivery.value,delivery.sequence+1);assert(delivery.pending);delivery.acknowledge(delivery.value,delivery.sequence);assert(!delivery.pending);
  EpochClock clock;assert(clock.start(5000,0)&&clock.adjust(60000,100)&&clock.epoch==2&&clock.left(100)==64900);Packet old(RoundClock,1);old.term=1;old.inSession(5);assert(!clock.resync(5,old,200));Packet adjust(ClockAdjustment,(3u<<24)|100000);adjust.term=7;adjust.inSession(5);assert(clock.adjustment(gunMac(1),adjust,1,7,5,200)&&clock.epoch==3);assert(!clock.adjustment(gunMac(1),adjust,1,7,5,300));assert(clock.encodePersistent(eeprom,768,5));EpochClock reboot;assert(reboot.decodePersistent(eeprom,768,5)&&!reboot.known&&reboot.epoch==3&&!reboot.resync(5,old,400));clock.epoch=255;assert(!clock.adjust(1,400));EpochClock untimed;assert(untimed.start(0,0)&&!untimed.adjust(1000,1)&&!untimed.expired(9999));
  assert(monitorSize41(40,20,127,127)==4062&&!monitorSize41(41,0,0,0));
  uint32_t teamWord=0;assert(encodeTeamConfig41(7,224,true,true,teamWord)&&teamWord==0x307e0);uint8_t team,hue;bool friendly,confirmed;assert(decodeTeamConfig41(teamWord,team,hue,friendly,confirmed)&&team==7&&hue==224&&friendly&&confirmed);assert(!decodeTeamConfig41(teamWord|(1u<<20),team,hue,friendly,confirmed));assert(!encodeTeamConfig41(16,0,false,false,teamWord));
  for(uint32_t flags=0;flags<9;++flags)assert(validControl(gunMac(1),gunMac(1),Packet(CheatsConfig,(1u<<8)|128|flags))==(flags<=7));
  assert(isControl(CheatsConfig)&&isControl(DisconnectKit));assert(validControl(gunMac(1),gunMac(1),Packet(DisconnectKit,(1u<<8)|129)));assert(!validControl(gunMac(1),gunMac(1),Packet(DisconnectKit,0)));assert(!validControl(gunMac(2),gunMac(1),Packet(DisconnectKit,(1u<<8)|129)));
}
`});
  execFileSync(binary);
});
