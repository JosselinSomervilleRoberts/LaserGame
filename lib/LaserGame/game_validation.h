#pragma once
#include "protocol.h"
#include "team_setup43.h"
#include "game_descriptor42.h"
#include "fleet.h"
#include "display_state.h"
#include "settings_wire.h"

namespace lasergame {
inline RoundResult49 roundResult49(const Fleet& fleet,const GameDescriptor42& descriptor,uint8_t self,uint32_t now,
                                   const uint8_t* endTeams=nullptr,uint16_t teamsKnown=0){
  if(!descriptor.valid()||!descriptor.ended||!descriptor.allTeams||!validPlayer48(self)||
     !(descriptor.participants&(uint16_t(1)<<(self-1))))return RoundResult49::Unknown;
  int64_t totals[kTeams]={};uint16_t teams=0,surviving=0;uint8_t selfTeam=0;bool infinite=false;
  for(uint8_t id=1;id<=kPlayers;++id)if(descriptor.participants&(uint16_t(1)<<(id-1))){
    const auto* d=fleet.find(gunMac(id));
    if(!d||!d->statusFresh(now)||d->match!=descriptor.match||(d->status&(1u<<10)))return RoundResult49::Unknown;
    if(endTeams?!(teamsKnown&(uint16_t(1)<<(id-1))):!d->gun().hasAction||!(d->gun().actionFlags&ActionTeamConfirmed41))return RoundResult49::Unknown;
    const uint8_t team=endTeams?endTeams[id-1]:gunStatusTeam48(d->status);if(team>=kTeams)return RoundResult49::Unknown;
    teams|=uint16_t(1)<<team;if(id==self)selfTeam=team;
    if(!descriptor.mode){if(!d->scoreFresh(now)||d->gun().creditPending)return RoundResult49::Unknown;totals[team]+=d->gun().score;}
    else{const uint16_t budget=d->status>>24;const bool alive=d->status&(1u<<11);
      if(budget||alive)surviving|=uint16_t(1)<<team;
      infinite=infinite||budget==255;totals[team]+=budget+uint16_t(alive);
    }
  }
  if(descriptor.mode){
    if(infinite)return RoundResult49::Unknown;
    if(!surviving||(surviving&(surviving-1)))return RoundResult49::Draw;
    return surviving&(uint16_t(1)<<selfTeam)?RoundResult49::Win:RoundResult49::Lose;
  }
  uint16_t winners=0;
  {
    int64_t best=INT64_MIN;
    for(uint8_t team=0;team<kTeams;++team)if(teams&(uint16_t(1)<<team)){
      if(totals[team]>best){best=totals[team];winners=uint16_t(1)<<team;}
      else if(totals[team]==best)winners|=uint16_t(1)<<team;
    }
  }
  if(!(winners&(uint16_t(1)<<selfTeam)))return RoundResult49::Lose;
  return winners&(winners-1)?RoundResult49::Draw:RoundResult49::Win;
}
inline bool isControl(uint8_t id) {
  return id == Game || id == LightsRule || id == TeamAssign43 || id == CheatsConfig ||
         id == DisconnectKit || id == PlayerState42 || id == GlobalState42;
}
inline bool teamAssignmentScope42(bool playing, uint16_t current, uint16_t incoming) {
  return playing ? current && incoming == current : incoming == 0;
}
inline bool validControl(const Mac& from, const Mac& controller, const Packet& packet) {
  if (!isGun(from)||!isGun(controller)||from != controller || packet.reserved[0] != kProtocolVersion) return false;
  switch (packet.idMessage) {
    case Game:
      return (packet.value >> 8) && ((packet.value & 255) == 0x81 || (packet.value & 255) == 0x82);
    case TeamAssign43:
      return (packet.value >> 8) && (packet.value & 128) && !(packet.value & 0x70);
    case LightsRule:
      return (packet.value >> 8) && (packet.value & 128) && !(packet.value & 126);
    case PlayerState42:
      return (packet.value >> 8) && (packet.value & 128) && !(packet.value & 0x70) &&
             ((packet.value & 12) != 12);
    case GlobalState42:
      return (packet.value >> 8) && (packet.value & 128) && !(packet.value & 0x7c);
    case CheatsConfig:
      return (packet.value >> 8) && (packet.value & 128) && !(packet.value & 120);
    case DisconnectKit:
      return (packet.value >> 8) && (packet.value & 255) == 0x81;
    default:
      return false;
  }
}
inline bool validKill(const Mac& from, uint32_t value) {
  const uint8_t victim = value & 15, target = (value >> 5) & 3;
  return isGun(from) && victim == from.bytes[5] && (target == 1 || target == 2) && value < 128;
}
inline bool validGamePacket(const Packet& packet, uint16_t currentMatch) {
  if (packet.idMessage != Game || packet.reserved[0] != kProtocolVersion) return false;
  if (!(packet.value >> 8)) return false;
  if ((packet.value & 255) == 0x81) return packet.session() != 0;
  return (packet.value & 255) == 0x82 && packet.session() == currentMatch;
}
inline bool matchesCode(const uint8_t* expected, size_t length, const uint8_t* entered,
                        size_t enteredLength) {
  return enteredLength == length && memcmp(expected, entered, length) == 0;
}
}  // namespace lasergame
