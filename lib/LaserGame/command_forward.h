#pragma once
#include "control_wire.h"
#include "protocol.h"
namespace lasergame {
constexpr uint8_t kForwardBegin41 = 110, kForwardChunk41 = 111, kForwardCommit41 = 112,
                  kForwardAck41 = 113, kForwardRevision41 = 114;
constexpr size_t kForwardBytes41 = kCommandBufferBytes48;
class CommandReceiver41 {
  // A ready buffer stays pinned until the owner consumes/cancels it. Source or
  // Main-generation changes cannot complete an older partial transaction.
 public:
  void cancel() {
    active = ready = false;
    used = 0;
    mask = 0;
    request = 0;
  }
  void authority(uint8_t main, uint32_t generation) {
    if (main != owner || generation != term) {
      cancel();
      owner = main;
      term = generation;
    }
  }
  void tick(uint32_t now) {
    if (active && elapsed(now, at, 3000)) cancel();
  }
  bool receive(const Mac& source, const Packet& packet, uint32_t generation, uint32_t now) {
    if (generation != term) authority(owner, generation);
    tick(now);
    if (!generation || !isGun(source) || packet.reserved[0] != kProtocolVersion ||
        packet.term != generation)
      return false;
    if (packet.idMessage == kForwardBegin41) {
      if (!packet.value || packet.session() < 20 || packet.session() > kForwardBytes41)
        return false;
      if (active && from == source && request == packet.value && used == packet.session())
        return false;
      if (active) return false;
      from = source;
      request = packet.value;
      used = packet.session();
      at = now;
      mask = 0;
      active = true;
      ready = false;
      return false;
    }
    if (!active || from != source || !request) return false;
    const uint8_t index = packet.session() & 31;
    const uint16_t tag = uint16_t((request % 2047) + 1);
    if ((packet.session() >> 5) != tag) return false;
    if (packet.idMessage == kForwardChunk41) {
      if (ready) return false;
      if (index >= (used + 3) / 4) return false;
      const size_t offset = size_t(index) * 4, count = used - offset < 4 ? used - offset : 4;
      uint8_t value[4];
      controlWrite32(value, packet.value);
      if (mask & (1u << index)) {
        if (memcmp(bytes + offset, value, count)) cancel();
        return false;
      }
      memcpy(bytes + offset, value, count);
      mask |= 1u << index;
      return false;
    }
    if (packet.idMessage != kForwardCommit41 || index) return false;
    const uint8_t chunks = uint8_t((used + 3) / 4);
    const uint32_t all = chunks == 32 ? UINT32_MAX : (1u << chunks) - 1;
    if (mask != all || packet.value != controlCrc41(bytes, used)) return false;
    ControlView41 command;
    if (!decodeControl48(bytes, used, command) || command.request != request||command.expectedMain!=owner||command.expectedMainTerm!=generation) {
      cancel();
      return false;
    }
    ready = true;
    return true;
  }
  const Mac& sender() const { return from; }
  uint32_t requestId() const { return request; }
  const uint8_t* data() const { return bytes; }
  size_t size() const { return used; }

 private:
  Mac from;
  uint32_t request = 0, at = 0, mask = 0, term = 0;
  uint8_t owner = 0;
  size_t used = 0;
  bool active = false, ready = false;
  uint8_t bytes[kForwardBytes41] = {};
};
class CommandSender41 {
 public:
  void cancel() {
    active = waiting = false;
    used = 0;
    request = term = 0;
    destination = 0;
    gotAck = gotRevision = false;
  }
  bool begin(const uint8_t* data, size_t size, uint8_t peer, uint32_t generation, uint32_t now,
             uint32_t timeout = 3000) {
    ControlView41 command;
    if (size > sizeof(bytes) || !decodeControl48(data, size, command) || !validPlayer48(peer) ||
        !generation ||command.expectedMainTerm!=generation||!timeout || timeout > 6000)
      return false;
    memcpy(bytes, data, size);
    used = size;
    request = command.request;
    term = generation;
    at = now;
    last = now - 20;
    step = 0;
    active = true;
    destination = peer;
    deadline = timeout;
    waiting = true;
    gotAck = gotRevision = false;
    status = code = 0;
    revision = 0;
    return true;
  }
  bool next(uint32_t now, Packet& packet) {
    if (!active || elapsed(now, at, 3000)) {
      active = false;
      return false;
    }
    if (!elapsed(now, last, 20)) return false;
    const uint8_t chunks = uint8_t((used + 3) / 4), position = step % (chunks + 2);
    if (position == 0) {
      packet = Packet(kForwardBegin41, request);
      packet.inSession(uint16_t(used));
    } else if (position == chunks + 1) {
      packet = Packet(kForwardCommit41, controlCrc41(bytes, used));
      packet.inSession(uint16_t((request % 2047) + 1) << 5);
    } else {
      uint8_t value[4] = {};
      const size_t offset = size_t(position - 1) * 4, count = used - offset < 4 ? used - offset : 4;
      memcpy(value, bytes + offset, count);
      packet = Packet(kForwardChunk41, controlRead32(value));
      packet.inSession((uint16_t((request % 2047) + 1) << 5) | (position - 1));
    }
    packet.term = term;
    last = now;
    ++step;
    if (step >= uint8_t((chunks + 2) * 3)) active = false;
    return true;
  }
  bool acknowledge(const Mac& source, const Packet& packet, uint8_t peer, uint32_t generation,
                   uint32_t now) {
    // Revision replies use the full request ID, not only the fragment tag.
    // A separate authority-bound ACK completes the pair in either arrival order.
    if (!waiting || expired(now) || peer != destination || generation != term ||
        source != gunMac(destination) || packet.reserved[0] != kProtocolVersion)
      return false;
    if (packet.idMessage == kForwardRevision41) {
      if (packet.term != request || packet.session()) return false;
      revision = packet.value;
      gotRevision = true;
    } else if (packet.idMessage == kForwardAck41) {
      if (packet.term != term || packet.value != request) return false;
      status = packet.session() & 511;
      code = packet.session() >> 9;
      if (status < 100 || status > 511 || code > 8) return false;
      gotAck = true;
    } else
      return false;
    if (gotAck && (gotRevision || status >= 400)) {
      active = waiting = false;
      return true;
    }
    return false;
  }
  bool expired(uint32_t now) const { return waiting && elapsed(now, at, deadline); }
  uint16_t responseStatus() const { return status; }
  uint16_t responseCode() const { return code; }
  uint32_t responseRevision() const { return revision; }

 private:
  uint8_t bytes[kForwardBytes41] = {}, step = 0, destination = 0;
  size_t used = 0;
  uint32_t request = 0, term = 0, at = 0, last = 0, revision = 0, deadline = 3000;
  uint16_t status = 0, code = 0;
  bool active = false, waiting = false, gotAck = false, gotRevision = false;
};
struct CommandHistoryEntry41 {
  uint32_t request, crc, at, revision;
  uint16_t status, code;
  uint8_t source;
  CommandHistoryEntry41(uint32_t r = 0, uint32_t c = 0, uint32_t time = 0, uint32_t rev = 0,
                        uint16_t s = 0, uint16_t reason = 0, uint8_t owner = 0)
      : request(r), crc(c), at(time), revision(rev), status(s), code(reason), source(owner) {}
};
class CommandHistory41 {
 public:
  const CommandHistoryEntry41* find(uint8_t source, uint32_t request, uint32_t now) const {
    for (const auto& item : entries)
      if (item.source == source && item.request == request && !elapsed(now, item.at, 30000))
        return &item;
    return nullptr;
  }
  void remember(uint8_t source, uint32_t request, uint32_t crc, uint16_t status, uint16_t code,
                uint32_t revision, uint32_t now) {
    entries[next] = {request, crc, now, revision, status, code, source};
    next = (next + 1) % 16;
  }

 private:
  CommandHistoryEntry41 entries[16];
  uint8_t next = 0;
};
}  // namespace lasergame
