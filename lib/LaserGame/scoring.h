#pragma once
#include "protocol.h"
#include "game_profile.h"
#include <limits.h>

namespace lasergame {
// Plain data so the gun can persist it with the health update, not heartbeats.
struct Scores {
  uint16_t match = 0, deaths = 0, enemyDeaths = 0;
  uint16_t givenEnemy[kPlayers] = {}, givenFriendly[kPlayers] = {};
  uint16_t receivedEnemy[kPlayers] = {}, receivedFriendly[kPlayers] = {};
  void reset(uint16_t id) { *this = Scores(); match = id; }
  bool valid() const {
    if (!match || enemyDeaths > deaths) return false;
    uint32_t given = 0;
    for (int i = 0; i < kPlayers; ++i) given += uint32_t(givenEnemy[i]) + givenFriendly[i];
    return given <= deaths;
  }
  bool validOrEmpty()const{
    if(match)return valid();
    if(deaths||enemyDeaths)return false;
    for(uint8_t i=0;i<kPlayers;++i)if(givenEnemy[i]||givenFriendly[i]||receivedEnemy[i]||receivedFriendly[i])return false;
    return true;
  }
  void encodeLegacy(uint8_t* bytes)const{
    profileWrite16(bytes,match);profileWrite16(bytes+2,deaths);profileWrite16(bytes+4,enemyDeaths);
    for(uint8_t i=0;i<9;++i){profileWrite16(bytes+6+i*2,givenEnemy[i]);profileWrite16(bytes+24+i*2,givenFriendly[i]);
      profileWrite16(bytes+42+i*2,receivedEnemy[i]);profileWrite16(bytes+60+i*2,receivedFriendly[i]);}
  }
  bool decodeLegacy(const uint8_t* bytes,size_t size){
    if(!bytes||size!=78)return false;Scores next;
    next.match=profileRead16(bytes);next.deaths=profileRead16(bytes+2);next.enemyDeaths=profileRead16(bytes+4);
    for(uint8_t i=0;i<9;++i){next.givenEnemy[i]=profileRead16(bytes+6+i*2);next.givenFriendly[i]=profileRead16(bytes+24+i*2);
      next.receivedEnemy[i]=profileRead16(bytes+42+i*2);next.receivedFriendly[i]=profileRead16(bytes+60+i*2);}
    if(!next.validOrEmpty())return false;*this=next;return true;
  }
  bool encodePersistent(uint8_t* eeprom,size_t size)const{
    if(!eeprom||size<179||!validOrEmpty())return false;
    const bool extended=size>=kScoreExtensionOffset48+kScoreExtensionBytes48;
    if(!extended)for(uint8_t i=9;i<kPlayers;++i)if(givenEnemy[i]||givenFriendly[i]||receivedEnemy[i]||receivedFriendly[i])return false;
    if(extended){const auto* prior=eeprom+kScoreExtensionOffset48;
      if(!extensionAbsent48(prior,kScoreExtensionBytes48)&&
         (memcmp(prior,"KD48",4)||prior[6]!=1||prior[7]||profileRead32(prior+60)!=profileCrc41(prior,60)||
          profileRead32(prior+56)!=profileCrc41(eeprom+101,78)))return false;}
    encodeLegacy(eeprom+101);
    if(extended){auto* extra=eeprom+kScoreExtensionOffset48;memcpy(extra,"KD48",4);profileWrite16(extra+4,match);extra[6]=1;extra[7]=0;
      for(uint8_t i=0;i<6;++i){profileWrite16(extra+8+i*2,givenEnemy[9+i]);profileWrite16(extra+20+i*2,givenFriendly[9+i]);
        profileWrite16(extra+32+i*2,receivedEnemy[9+i]);profileWrite16(extra+44+i*2,receivedFriendly[9+i]);}
      profileWrite32(extra+56,profileCrc41(eeprom+101,78));profileWrite32(extra+60,profileCrc41(extra,60));}
    return true;
  }
  bool decodePersistent(const uint8_t* eeprom,size_t size){
    if(!eeprom||size<179)return false;Scores next;if(!next.decodeLegacy(eeprom+101,78))return false;
    if(size>=kScoreExtensionOffset48+kScoreExtensionBytes48){const auto* extra=eeprom+kScoreExtensionOffset48;
      if(!extensionAbsent48(extra,kScoreExtensionBytes48)){
        if(memcmp(extra,"KD48",4)||extra[6]!=1||extra[7]||profileRead16(extra+4)!=next.match||
           profileRead32(extra+56)!=profileCrc41(eeprom+101,78)||profileRead32(extra+60)!=profileCrc41(extra,60))return false;
        for(uint8_t i=0;i<6;++i){next.givenEnemy[9+i]=profileRead16(extra+8+i*2);next.givenFriendly[9+i]=profileRead16(extra+20+i*2);
          next.receivedEnemy[9+i]=profileRead16(extra+32+i*2);next.receivedFriendly[9+i]=profileRead16(extra+44+i*2);}
        if(!next.validOrEmpty())return false;
      }
    }
    *this=next;return true;
  }
  void died(uint8_t shooter, bool friendly) {
    if (!match || deaths == UINT16_MAX) return;
    ++deaths;
    if (!friendly) ++enemyDeaths;
    if (shooter >= 1 && shooter <= kPlayers) {
      auto& count = friendly ? givenFriendly[shooter - 1] : givenEnemy[shooter - 1];
      if (count != UINT16_MAX) ++count;
    }
  }
  uint32_t credit(uint8_t shooter) const {
    if (shooter < 1 || shooter > kPlayers) return 0;
    return givenEnemy[shooter - 1] | (uint32_t(givenFriendly[shooter - 1]) << 16);
  }
  bool receive(uint8_t victim, const Packet& packet) {
    if (packet.idMessage != KillCredit || packet.reserved[0] != kProtocolVersion ||
        !match || packet.session() != match || victim < 1 || victim > kPlayers) return false;
    const uint16_t enemy = packet.value & 65535, friendly = packet.value >> 16;
    auto& previousEnemy = receivedEnemy[victim - 1];
    auto& previousFriendly = receivedFriendly[victim - 1];
    // Cumulative reports heal loss and ignore duplicates / old snapshots.
    if (enemy < previousEnemy || friendly < previousFriendly ||
        (enemy == previousEnemy && friendly == previousFriendly)) return false;
    previousEnemy = enemy; previousFriendly = friendly;
    return true;
  }
  uint16_t kills() const {
    uint32_t total = 0;
    for (int i = 0; i < kPlayers; ++i) total += uint32_t(receivedEnemy[i]) + receivedFriendly[i];
    return total > UINT16_MAX ? UINT16_MAX : total;
  }
  int32_t points() const {
    int32_t total = -50 * int32_t(enemyDeaths);
    for (int i = 0; i < kPlayers; ++i)
      total += 100 * int32_t(receivedEnemy[i]) - 50 * int32_t(receivedFriendly[i]);
    return total;
  }
};
static_assert(sizeof(Scores)==6+kPlayers*8,"Score RAM layout changed; legacy EEPROM remains explicit 78 bytes");
} // namespace lasergame
