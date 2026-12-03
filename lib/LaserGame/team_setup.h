#pragma once
#include "game_profile.h"
#include "radio_reports.h"

namespace lasergame {
constexpr uint8_t kPolicyMarker = 0x80;
constexpr uint32_t kTicketMax = 0xffffff;
constexpr uint16_t kSetupMask=uint16_t((1u<<kPlayers)-1u);
inline bool verifiedSelfJob(bool sameHost, bool selfMain, uint32_t token, uint32_t reported,
                              uint32_t before, uint32_t after, bool migrated) {
  return sameHost && selfMain && token && token == reported &&
         (before == after || (migrated && before < UINT32_MAX && after == before + 1));
}
enum SetupError : uint8_t {
  SetupNone = 0,
  SetupTimeout = 1,
  SetupChanged = 2,
  SetupStorage = 3,
  SetupRejected = 4,
  SetupInterrupted = 5,
  SetupUnavailable = 6
};
struct SetupState {
  bool known = false, busy = false, failed = false;
  uint8_t errorCode = 0;
  uint16_t mask = 0;
  uint32_t requestId = 0, at = 0;
  bool valid() const {
    if (mask & ~kSetupMask || errorCode > 6 || (busy && failed)) return false;
    if (!known) return !busy && !failed && !errorCode && !mask && !requestId;
    return busy     ? !errorCode && mask && requestId
           : failed ? errorCode && mask && requestId
                    : !errorCode && !mask;
  }
  bool decode(const Packet& packet, uint32_t now) {
    if (packet.idMessage != SetupReport || packet.reserved[0] != 5 ||
        !(packet.value & 0x80000000u) || (packet.value & 0x40000000u))
      return false;
    SetupState next;
    next.known = true;
    next.mask = packet.value & 511;
    next.busy = packet.value & 512;
    next.failed = packet.value & 1024;
    next.errorCode = (packet.value >> 11) & 7;
    next.requestId = packet.session() | ((packet.value >> 14 & 65535u) << 16);
    next.at = now;
    if (!next.valid()) return false;
    *this = next;
    return true;
  }
  Packet packet(uint32_t generation) const {
    if (!known || !valid() || !generation || (mask&~uint16_t(511))) return Packet();
    Packet out(SetupReport, 0x80000000u | mask | (busy ? 512u : 0) | (failed ? 1024u : 0) |
                                  (uint32_t(errorCode) << 11) | ((requestId >> 16) << 14));
    out.term = generation;
    out.inSession(uint16_t(requestId));
    return out;
  }
  bool decode48(const RadioReport& report,uint32_t now){
    if(report.packet.idMessage!=kSetupReport||!validReport(report))return false;
    SetupState next;next.known=true;next.mask=report.packet.value&kSetupMask;
    next.busy=report.packet.value&(1u<<15);next.failed=report.packet.value&(1u<<16);
    next.errorCode=(report.packet.value>>17)&7;next.requestId=profileRead32(report.extra);next.at=now;
    if(!next.valid())return false;*this=next;return true;
  }
  RadioReport report48(uint32_t generation)const{
    RadioReport out;if(!known||!valid()||!generation)return out;
    out.packet=Packet(kSetupReport,0x80000000u|mask|(uint32_t(busy)<<15)|(uint32_t(failed)<<16)|(uint32_t(errorCode)<<17));
    out.packet.term=generation;out.packet.inSession(uint16_t(requestId));profileWrite32(out.extra,requestId);return out;
  }
};
struct SetupJournal {
  uint32_t issued = 0, requestId = 0;
  uint16_t mask = 0;
  uint8_t phase = 0, errorCode = 0;
  bool valid() const {
    return issued <= kTicketMax && !(mask & ~kSetupMask) && phase <= 4 && errorCode <= 6 &&
           (phase == 0 || phase == 4 ? !requestId && !mask && !errorCode
            : phase == 1             ? requestId && mask && !errorCode
            : phase == 2             ? requestId && !mask && !errorCode
                                     : requestId && mask && errorCode);
  }
  bool reserve(uint32_t minimum, uint32_t& ticket) {
    const uint32_t top = issued > minimum ? issued : minimum;
    if (top >= kTicketMax) return false;
    issued = ticket = top + 1;
    return true;
  }
  bool encode(uint8_t* data, size_t size) const {
    if (!valid() || !data || size < 768) return false;
    uint8_t b[20] = {};
    memcpy(b, "SF43", 4);
    profileWrite32(b + 4, issued);
    profileWrite32(b + 8, requestId);
    profileWrite16(b + 12, mask);
    b[14] = phase;
    b[15] = errorCode;
    profileWrite32(b + 16, profileCrc(b, 16));
    memcpy(data + 748, b, 20);
    return true;
  }
  bool decode(const uint8_t* data, size_t size) {
    if (!data || size < 768) return false;
    const uint8_t* b = data + 748;
    if (memcmp(b, "SF43", 4) || profileRead32(b + 16) != profileCrc(b, 16)) return false;
    SetupJournal next;
    next.issued = profileRead32(b + 4);
    next.requestId = profileRead32(b + 8);
    next.mask = profileRead16(b + 12);
    next.phase = b[14];
    next.errorCode = b[15];
    if (!next.valid()) return false;
    *this = next;
    return true;
  }
};
inline bool validFfa(const uint8_t* bytes, size_t size, uint16_t& mask) {
  if (!bytes || size != size_t(kPlayers)+2) return false;
  mask = profileRead16(bytes);
  return validTeamAssignments(mask,bytes+2,true);
}
class TeamSetup {
 public:
  SetupState state;
  uint8_t main = 0;
  uint32_t generation = 0, catalogRevision = 0, ticket = 0;
  bool begin(uint8_t owner, uint32_t term, uint32_t revision, uint32_t request, uint16_t pending,
             const uint8_t* desired, uint32_t reserved, uint32_t now) {
    if (state.busy || !validPlayer(owner) || !term || !revision || !request || !pending ||
        (pending & ~kSetupMask) || !reserved || reserved > kTicketMax || !desired)
      return false;
    if(!validTeamAssignments(pending,desired,false))return false;
    main = owner;
    generation = term;
    catalogRevision = revision;
    ticket = reserved;
    memcpy(teams, desired, kPlayers);
    state = SetupState();
    state.known = state.busy = true;
    state.mask = pending;
    state.requestId = request;
    state.at = now;
    slot = 0;
    attempts = 0;
    sent = false;
    return true;
  }
  void fail(uint8_t error) {
    if (!state.busy) return;
    state.busy = false;
    state.failed = true;
    state.errorCode = error;
  }
  bool next(uint32_t now, uint8_t owner, uint32_t term, uint32_t revision, Mac& receiver,
            Packet& packet) {
    if (!state.busy) return false;
    if (owner != main || term != generation || revision != catalogRevision) {
      fail(SetupChanged);
      return false;
    }
    if (elapsed(now, state.at, 20000)) {
      fail(SetupTimeout);
      return false;
    }
    while (slot < kPlayers && !(state.mask & (1u << slot))) ++slot;
    if (slot >= kPlayers) {
      state.busy = false;
      return false;
    }
    if (sent && elapsed(now, first, 2000)) {
      fail(SetupTimeout);
      return false;
    }
    if (attempts >= 3 || (sent && !elapsed(now, last, 500))) return false;
    if (!sent) {
      first = now;
      sent = true;
    }
    last = now;
    ++attempts;
    receiver = gunMac(slot + 1);
    packet = Packet(TeamAssign, (ticket << 8) | kPolicyMarker | teams[slot]);
    packet.term = generation;
    return true;
  }
  bool acknowledge(const Mac& from, const Packet& packet, uint32_t now) {
    if (!state.busy || slot >= kPlayers || !sent || elapsed(now, state.at, 20000) ||
        elapsed(now, first, 2000) || from != gunMac(slot + 1) || packet.idMessage != TeamAck ||
        packet.reserved[0] != 5 || packet.term != generation || packet.session() ||
        packet.value >> 8 != ticket || !(packet.value & kPolicyMarker) ||
        uint8_t(packet.value & 15) != teams[slot])
      return false;
    const uint8_t status = (packet.value >> 4) & 7;
    if (status > 4) return false;
    if (status) {
      fail(status == 3 ? SetupStorage : SetupRejected);
      return true;
    }
    state.mask &= ~uint16_t(1u << slot);
    sent = false;
    attempts = 0;
    ++slot;
    if (!state.mask) state.busy = false;
    return true;
  }

 private:
  uint8_t teams[kPlayers] = {}, slot = 0, attempts = 0;
  uint32_t first = 0, last = 0;
  bool sent = false;
};
}  // namespace lasergame
