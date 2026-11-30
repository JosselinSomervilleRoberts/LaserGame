#pragma once
#include "protocol.h"

namespace lasergame {
inline bool isControl(uint8_t id) {
  return id == Game || id == LightsRule || id == TeamConfig || id == CheatsConfig ||
         id == DisconnectKit || id == PlayerState42 || id == GlobalState42;
}
inline bool teamAssignmentScope42(bool playing, uint16_t current, uint16_t incoming) {
  return playing ? current && incoming == current : incoming == 0;
}
inline bool validControl(const Mac& from, const Mac& controller, const Packet& packet) {
  if (from != controller || packet.reserved[0] != kProtocolVersion) return false;
  switch (packet.idMessage) {
    case Game:
      return packet.value == 1 || packet.value == 2;
    case TeamConfig:
      return !(packet.value & ~uint32_t(0x307ff));
    case LightsRule:
      return packet.value <= 1;
    case PlayerState42:
      return (packet.value >> 8) && !(packet.value & 0xf0) && ((packet.value & 12) != 12);
    case GlobalState42:
      return (packet.value >> 8) && !(packet.value & 0xfc);
    case CheatsConfig:
      return packet.value <= 7;
    case DisconnectKit:
      return packet.value == 1;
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
  if (packet.value == 1) return packet.session() != 0;
  return packet.value == 2 && packet.session() == currentMatch;
}
inline bool matchesCode(const uint8_t* expected, size_t length, const uint8_t* entered,
                        size_t enteredLength) {
  return enteredLength == length && memcmp(expected, entered, length) == 0;
}
}  // namespace lasergame
