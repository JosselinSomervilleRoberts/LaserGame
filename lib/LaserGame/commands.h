#pragma once
#include "protocol.h"

namespace lasergame {
struct Command {
  Mac to;
  Packet packet;
  uint8_t remaining = 0;
  uint8_t authority = 0;
  bool announceMain = false;
  uint32_t lastSend = 0;
};
struct CommandQueue {
  Command items[32];
  bool add(uint8_t player, const Packet& packet, uint32_t now, uint8_t authority=0) {
    if (player < 1 || player > kPlayers || items[player - 1].remaining) return false;
    auto& entry = items[player - 1];
    entry.to = gunMac(player); entry.packet = packet; entry.remaining = 3; entry.lastSend = now - 250;
    entry.authority=authority;
    entry.announceMain=packet.idMessage==RelayUpdate;
    return true;
  }
  bool addDevice(const Mac& mac, const Packet& packet, uint32_t now, uint8_t authority=0) {
    if (isGun(mac)) return add(mac.bytes[5], packet, now,authority);
    if (!isTarget(mac)) return false;
    for (int i = kPlayers; i < 32; ++i) if (items[i].to == mac && items[i].remaining) return false;
    for (int i = kPlayers; i < 32; ++i) if (!items[i].remaining) {
      auto& entry = items[i];
      entry.to = mac; entry.packet = packet; entry.remaining = 3; entry.lastSend = now - 250;
      entry.authority=authority;
      entry.announceMain=packet.idMessage==RelayUpdate;
      return true;
    }
    return false;
  }
  void cancelStale(uint8_t main,uint32_t term) {
    for(auto& entry:items)if(entry.remaining&&(entry.authority!=main||entry.packet.term!=term))entry.remaining=0;
  }
  bool next(uint32_t now, Outgoing& outgoing) {
    for (auto& entry : items) if (entry.remaining && elapsed(now, entry.lastSend, entry.packet.idMessage==RelayUpdate?125:250)) {
      // A receiver may have missed Main's broadcast while scanning. Announce
      // directly before each bounded update attempt; keep one send per loop.
      if(entry.announceMain) {
        outgoing={entry.to,Packet(MainClaim,entry.authority)};
        outgoing.packet.term=entry.packet.term;entry.announceMain=false;
      } else {
        outgoing = {entry.to, entry.packet};
        --entry.remaining;entry.announceMain=entry.packet.idMessage==RelayUpdate;
      }
      entry.lastSend = now;
      return true; // One send per loop, not a broadcast burst.
    }
    return false;
  }
};
} // namespace lasergame
