#pragma once
#include "game_descriptor42.h"

namespace lasergame {
enum class StartPhase44 : uint8_t { Idle, Preparing, Starting, Complete, Failed };
// One serviced, bounded transaction. It never owns EEPROM or an outgoing queue.
// Descriptors are acknowledged only after persistence; telemetry proves Start.
class StartJob44 {
 public:
  StartPhase44 phase = StartPhase44::Idle;
  uint64_t gameId = 0;
  uint32_t generation = 0, ticket = 0, at = 0;
  uint16_t match = 0, participants = 0, prepared = 0, started = 0, dispatched = 0;
  uint8_t main = 0;
  bool freshRound = false;
  bool active() const { return phase == StartPhase44::Preparing || phase == StartPhase44::Starting; }
  uint16_t missing() const { return participants & ~(phase == StartPhase44::Preparing ? prepared : started); }
  bool begin(const GameDescriptor42& descriptor, uint16_t selected, uint8_t owner,
             uint32_t term, uint32_t revision, uint32_t now, bool fresh) {
    if (active() || !descriptor.valid() || descriptor.ended || !descriptor.allTeams ||
        !selected || (selected & ~descriptor.participants) || (fresh&&selected!=descriptor.participants) || !validPlayer48(owner) ||
        !term || !revision || revision > 0xffffff) return false;
    *this = StartJob44();
    gameId = descriptor.id; match = descriptor.match; participants = selected;
    main = owner; generation = term; ticket = revision; at = now; freshRound = fresh;
    originalParticipants=descriptor.participants;originalMode=descriptor.mode;
    // Main's descriptor is already verified durable before begin().
    prepared = selected & (uint16_t(1) << (owner - 1));
    phase = StartPhase44::Preparing; lastSend = now - 60;
    return true;
  }
  bool acknowledge(const Mac& from, const Packet& packet, uint32_t now) {
    if (!active() || elapsed(now, at, 10000) || !isGun(from) ||
        packet.reserved[0] != kProtocolVersion || packet.idMessage != DescriptorAck42 ||
        packet.session() != match || packet.term != generation || packet.value != uint32_t(gameId) ||
        !(participants & (uint16_t(1) << (from.bytes[5] - 1)))) return false;
    prepared |= uint16_t(1) << (from.bytes[5] - 1);
    return true;
  }
  void observeStarted(uint8_t player, uint16_t round, uint32_t revision, uint32_t now) {
    if (phase != StartPhase44::Starting || elapsed(now, at, 10000) || !validPlayer48(player) ||
        round != match || revision < ticket || revision>0xffffff || !(dispatched & (uint16_t(1) << (player - 1)))) return;
    started |= uint16_t(1) << (player - 1);
    if (started == participants) phase = StartPhase44::Complete;
  }
  void tick(uint8_t owner, uint32_t term, const GameDescriptor42& descriptor, uint32_t now,bool ready=true) {
    if (!active()) return;
    if (owner != main || term != generation || !descriptor.valid() || descriptor.id != gameId ||
        descriptor.match != match || descriptor.ended || !descriptor.allTeams ||
        descriptor.participants!=originalParticipants || descriptor.mode!=originalMode || elapsed(now, at, 10000)) {
      phase = StartPhase44::Failed; failurePending = true; return;
    }
    if (phase == StartPhase44::Preparing && prepared == participants && ready) {
      // Do not release a nearly expired preparation: leave two seconds for
      // paced Start delivery and fresh application reports within the same bound.
      if(elapsed(now,at,8000)){phase=StartPhase44::Failed;failurePending=true;return;}
      phase = StartPhase44::Starting; lastSend = now - 25; cursor = kPlayers-1; part = 0;
    }
  }
  // One packet per call, spaced even while the main loop is fast. Complete
  // descriptor rounds are repeated for unacknowledged guns; a duplicate ACK
  // never resets the ten-second transaction deadline.
  bool next(const GameDescriptor42& descriptor, uint32_t now, Outgoing& output) {
    if(!active())return false;
    if(elapsed(now,at,10000)){phase=StartPhase44::Failed;failurePending=true;return false;}
    if (descriptor.id!=gameId || descriptor.match!=match ||
        descriptor.participants!=originalParticipants || descriptor.mode!=originalMode || descriptor.ended || !descriptor.allTeams) return false;
    const uint16_t pending = participants & ~(phase == StartPhase44::Preparing ? prepared : started);
    if (!pending || !elapsed(now, lastSend, phase == StartPhase44::Preparing ? 60 : 25)) return false;
    // Preparing a gun's four chunks must not change recipients mid-frame.
    if (!part || !(pending & (uint16_t(1) << cursor))) {
      part = 0;
      for (uint8_t count = 0; count < kPlayers; ++count) {
        cursor = (cursor + 1) % kPlayers;
        const uint16_t bit=uint16_t(1)<<cursor;
        if ((pending & bit) && (phase == StartPhase44::Preparing || !(dispatched & bit) ||
            uint16_t(uint16_t(now)-sentAt[cursor])>=250)) break;
      }
    }
    if(!(pending&(uint16_t(1)<<cursor)))return false;
    if(phase==StartPhase44::Starting&&(dispatched&(uint16_t(1)<<cursor))&&
       uint16_t(uint16_t(now)-sentAt[cursor])<250)return false;
    output.to = gunMac(cursor + 1);
    if (phase == StartPhase44::Preparing) {
      if (!descriptorPacket42(descriptor, part, generation, output.packet)) return false;
      part = (part + 1) % 4;
    } else {
      output.packet = Packet(Game, (ticket << 8) | 0x81).inSession(match);
      output.packet.term = generation;
      dispatched |= uint16_t(1) << cursor;
      sentAt[cursor]=uint16_t(now);
    }
    lastSend = now;
    return true;
  }
  bool takeFailure() { const bool value = failurePending; failurePending = false; return value; }
  void cancel() { phase = StartPhase44::Idle; failurePending = false; }

 private:
  uint32_t lastSend = 0;
  uint16_t originalParticipants=0;
  uint8_t originalMode=0;
  uint16_t sentAt[kPlayers] = {};
  uint8_t cursor = kPlayers-1, part = 0;
  bool failurePending = false;
};
}  // namespace lasergame
