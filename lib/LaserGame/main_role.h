#pragma once
#include "protocol.h"
namespace lasergame {
struct MainRole {
  uint8_t id = LASERGAME_HOST_PLAYER;
  uint32_t generation = 1;
  bool dirty = false;
  bool explicitClaim = false; // Runtime only; fits existing padding, never journalled.
  bool accept(uint8_t selected, uint32_t term) {
    if (selected < 1 || selected > kPlayers || !term) return false;
    if (term < generation || (term == generation && selected <= id)) return false;
    id = selected; generation = term; dirty = true; explicitClaim = false; return true;
  }
  bool claim(uint8_t self) {
    if (generation == UINT32_MAX || self < 1 || self > kPlayers) return false;
    id = self; ++generation; dirty = true; explicitClaim = true; return true;
  }
  bool controls(const Mac& from, const Packet& packet) const {
    return from == gunMac(id) && packet.term == generation && packet.reserved[0] == kProtocolVersion;
  }
};
inline bool mainRecordValid(const uint8_t* b) {
  uint8_t check = 0x5a; for (uint8_t i = 0; i < 7; ++i) check ^= b[i];
  return b[0] == 0x4c && b[1] == 1 && b[2] >= 1 && b[2] <= kPlayers && check == b[7] &&
    (b[3] || b[4] || b[5] || b[6]);
}
inline void encodeMain(const MainRole& role, uint8_t* b) {
  b[0] = 0x4c; b[1] = 1; b[2] = role.id;
  for (uint8_t i = 0; i < 4; ++i) b[3+i] = role.generation >> (i*8);
  b[7] = 0x5a; for (uint8_t i = 0; i < 7; ++i) b[7] ^= b[i];
}
inline bool restoreMain(MainRole& role, const uint8_t* b) {
  if (!mainRecordValid(b)) return false;
  role.id = b[2]; role.generation = 0;
  role.explicitClaim = false;
  for (uint8_t i = 0; i < 4; ++i) role.generation |= uint32_t(b[3+i]) << (i*8);
  return true;
}
}
