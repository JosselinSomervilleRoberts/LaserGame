#pragma once
#include "protocol.h"

namespace lasergame {
class HitDelivery {
 public:
  bool pending = false;
  uint8_t sequence = 0, attempts = 0;
  uint32_t value = 0, started = 0, lastSend = 0;
  void begin(uint32_t shot, uint8_t position, uint32_t now) {
    value = encodeHit(shot, position, ++sequence);
    pending = true;
    attempts = 0;
    started = now;
    lastSend = now - 80;
  }
  void acknowledge(uint32_t echo) { if (pending && echo == value) pending = false; }
  void tick(const Mac& gun, Outbox& out, uint32_t now) {
    if (!pending) return;
    if (elapsed(now, started, 500)) { pending = false; return; }
    if (attempts < 4 && elapsed(now, lastSend, 80)) {
      out.send(gun, Hit, value);
      ++attempts;
      lastSend = now;
    }
  }
};
class HitReceiver {
 public:
  bool seen[2] = {};
  uint8_t sequences[2] = {};
  uint32_t lastSeen[2] = {};
  bool first(uint8_t slot, uint32_t value, uint32_t now) {
    if (slot >= 2) return false;
    const uint8_t sequence = (value >> 4) & 255;
    const uint8_t delta = sequence - sequences[slot];
    if (seen[slot] && !elapsed(now, lastSeen[slot], 1500) && (!delta || delta >= 128)) return false;
    seen[slot] = true;
    sequences[slot] = sequence;
    lastSeen[slot] = now;
    return true;
  }
};
} // namespace lasergame
