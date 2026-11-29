#pragma once
#include "protocol.h"
namespace lasergame {
struct RoundClockState {
  bool known = false;
  uint32_t remaining = 0, at = 0;
  uint32_t left(uint32_t now) const { return !known || !remaining ? remaining :
    (uint32_t(now-at) >= remaining ? 0 : remaining-uint32_t(now-at)); }
  bool expired(uint32_t now) const { return known && remaining && !left(now); }
  void start(uint32_t duration, uint32_t now) { known=true; remaining=duration; at=now; }
  bool resync(uint16_t localMatch, const Packet& packet, uint32_t now, bool timedMatch = true) {
    if (packet.idMessage != RoundClock || packet.reserved[0] != kProtocolVersion ||
        !localMatch || localMatch != packet.session() || packet.value > 255UL*60000) return false;
    if (!timedMatch) {
      if (packet.value || (known && remaining)) return false;
      if (known) return false;
      start(0,now); return true;
    }
    if (known && !remaining) return false; // An untimed round cannot become timed.
    if (!packet.value) {
      if (known && !left(now)) return false;
      // Keep the nonzero duration sentinel used by the hardware expiry check.
      // Zero remaining in a timed report means expired, never unlimited.
      known = true; remaining = 1; at = now - 1; return true;
    }
    // Never extend a running round; a restart can recover once from a live peer.
    if (!known || (remaining && packet.value < left(now))) { start(packet.value,now); return true; }
    return false;
  }
};
}
