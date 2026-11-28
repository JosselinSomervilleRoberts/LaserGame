#pragma once
#include "protocol.h"

namespace lasergame {
struct Command {
  Mac to;
  Packet packet;
  uint8_t remaining = 0;
  uint32_t lastSend = 0;
};
struct CommandQueue {
  Command items[kPlayers];
  bool add(uint8_t player, const Packet& packet, uint32_t now) {
    if (player < 1 || player > kPlayers || items[player - 1].remaining) return false;
    auto& entry = items[player - 1];
    entry.to = gunMac(player); entry.packet = packet; entry.remaining = 3; entry.lastSend = now - 250;
    return true;
  }
  bool next(uint32_t now, Outgoing& outgoing) {
    for (auto& entry : items) if (entry.remaining && elapsed(now, entry.lastSend, 250)) {
      outgoing = {entry.to, entry.packet};
      --entry.remaining; entry.lastSend = now;
      return true; // One send per loop, not a broadcast burst.
    }
    return false;
  }
};
} // namespace lasergame
