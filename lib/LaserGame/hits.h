#pragma once
#include "protocol.h"

namespace lasergame {
class HitDelivery {
 public:
  bool pending = false;
  bool unsafe = false;
  uint8_t sequence = 0, attempts = 0;
  uint16_t match = 0;
  uint32_t value = 0, started = 0, lastSend = 0;
  void begin(uint32_t shot, uint8_t position, uint32_t now, uint16_t session = 0) {
    unsafe = false;
    match = session;
    value = encodeHit(shot, position, ++sequence);
    pending = value != 0;
    attempts = 0;
    started = now;
    lastSend = now - 80;
  }
  void beginUnsafe(uint8_t position, uint32_t now, uint16_t session) {
    if (pending || position < 1 || position > 2 || !session) return;
    match = session;
    unsafe = true; value = position; ++sequence; pending = true;
    attempts = 0; started = now; lastSend = now - 80;
  }
  void acknowledge(uint32_t echo) { if (pending && echo == value) pending = false; }
  void acknowledge(uint32_t echo,uint32_t term){if(term<=255&&term==sequence)acknowledge(echo);}
  void tick(const Mac& gun, Outbox& out, uint32_t now) {
    if (!pending) return;
    if (elapsed(now, started, 500)) { pending = false; return; }
    if (attempts < 4 && elapsed(now, lastSend, 80)) {
      const uint8_t before=out.count;out.send(gun, unsafe ? UnsafeHit46 : Hit, value);
      if(out.count!=before){out.items[before].packet.term=sequence;out.items[before].packet.inSession(match);}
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
  bool firstUnsafe(uint8_t slot, uint32_t position, uint32_t term, uint32_t now) {
    if(slot>=2||position!=uint32_t(slot+1)||term>255)return false;
    const uint8_t sequence=term,delta=sequence-sequences[slot];
    if(seen[slot]&&!elapsed(now,lastSeen[slot],1500)&&(!delta||delta>=128))return false;
    seen[slot]=true;sequences[slot]=sequence;lastSeen[slot]=now;return true;
  }
  bool first(uint8_t slot, uint32_t value, uint32_t now) {
    Shot shot;uint8_t side;if(slot>=2||!decodeHit(value,shot,side)||side!=slot+1)return false;
    const uint8_t delta=(shot.sequence-sequences[slot])&15;
    if(seen[slot]&&!elapsed(now,lastSeen[slot],600)&&(!delta||delta>=8))return false;
    seen[slot]=true;sequences[slot]=shot.sequence;lastSeen[slot]=now;return true;
  }
  bool first(uint8_t slot,uint32_t value,uint32_t term,uint32_t now){
    Shot shot;uint8_t side;if(slot>=2||term>255||!decodeHit(value,shot,side)||side!=slot+1)return false;
    const uint8_t sequence=term,delta=sequence-sequences[slot];
    if(seen[slot]&&!elapsed(now,lastSeen[slot],1500)&&(!delta||delta>=128))return false;
    seen[slot]=true;sequences[slot]=sequence;lastSeen[slot]=now;return true;
  }
};
} // namespace lasergame
