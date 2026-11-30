#pragma once
#include "protocol.h"

namespace lasergame {
inline bool isControl(uint8_t id) { return id == Game || (id >= Respawns && id <= LightsRule) || id == BaseReturn || id == Doom || id == TeamConfig || id==CheatsConfig || id==DisconnectKit; }
inline bool validControl(const Mac& from, const Mac& controller, const Packet& packet) {
  if (from != controller || packet.reserved[0]!=kProtocolVersion) return false;
  switch (packet.idMessage) {
    case Game: return packet.value == 1 || packet.value == 2;
    case TeamConfig: return !(packet.value & ~uint32_t(0x307ff));
    case BaseReturn: return packet.value>=1 && packet.value<=255;
    case Respawns: case Deaths: case RespawnTime: case Duration: return packet.value <= 255;
    case LightsRule: return packet.value <= 1;
    case Doom: return packet.value <= 224 && packet.value % 32 == 0;
    case CheatsConfig: return packet.value<=7;
    case DisconnectKit: return packet.value==1;
    default: return false;
  }
}
inline bool baseReturnAllowed(bool playing,bool alive,bool ready,bool clockKnown,uint8_t respawns,uint8_t used,uint8_t limit) {
  return playing && !alive && ready && clockKnown && !respawns && used<limit;
}
inline bool baseReturnIndex(uint32_t expected,uint8_t used) { return expected && expected<=255 && expected==uint32_t(used)+1; }
inline bool validKill(const Mac& from, uint32_t value) {
  const uint8_t victim = value & 15, target = (value >> 5) & 3;
  return isGun(from) && victim == from.bytes[5] && (target == 1 || target == 2) && value < 128;
}
inline bool validGamePacket(const Packet& packet, uint16_t currentMatch) {
  if (packet.idMessage != Game || packet.reserved[0] != kProtocolVersion) return false;
  if (packet.value == 1) return packet.session() != 0;
  return packet.value == 2 && packet.session() == currentMatch;
}
inline bool matchesCode(const uint8_t* expected, size_t length, const uint8_t* entered, size_t enteredLength) {
  return enteredLength == length && memcmp(expected, entered, length) == 0;
}
} // namespace lasergame
