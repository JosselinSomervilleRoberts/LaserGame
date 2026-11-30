#pragma once
#include "game_profile.h"
#include "monitor_wire.h"

namespace lasergame {
constexpr uint32_t kSettingsTimeoutMs41 = 3000;
constexpr uint8_t kSettingsMaxChunks41 = 24;
constexpr size_t kSettingsBufferBytes41 = 96;
constexpr uint8_t kMonitorMagic41[4] = {'L', 'G', 'M', 2};
constexpr size_t kMonitorDeviceBytes41 = 76, kMonitorMaxBytes41 = 4062;
constexpr uint8_t kMonitorMagic42[4] = {'L', 'G', 'M', 3};
constexpr size_t kMonitorHeaderBytes42 = 164, kMonitorDeviceBytes42 = 96, kMonitorMaxBytes42 = 4994;
constexpr uint8_t kMonitorMagic43[4] = {'L', 'G', 'M', 4};
constexpr size_t kMonitorHeaderBytes43 = 168, kMonitorMaxBytes43 = 4998;
template <class Sink>
using MonitorWriter43 = MonitorWriter<Sink, kMonitorMaxBytes43>;
template <class Sink>
using MonitorWriter42 = MonitorWriter<Sink, kMonitorMaxBytes42>;
template <class Sink>
using MonitorWriter41 = MonitorWriter<Sink, kMonitorMaxBytes41>;
enum MonitorActionFlags41 : uint8_t {
  ActionFresh41 = 1,
  ActionReloading41 = 2,
  ActionTeamConfirmed41 = 4,
  ActionKnown41 = 8,
  ActionHasSavedKit41 = 16
};
uint32_t settingsCrc41(const uint8_t* bytes, size_t size);
uint16_t settingsTag41(uint32_t revision);
uint16_t settingsSession41(uint32_t revision, uint8_t chunk);
uint8_t settingsMessage41(SettingsDataset dataset, uint8_t phase);

enum SettingsResult41 : uint8_t {
  SettingsIgnored41,
  SettingsPending41,
  SettingsReady41,
  SettingsAlreadyApplied41,
  SettingsRejected41
};
class SettingsReceiver {
 public:
  void authority(uint8_t main, uint32_t generation);
  void cancel();
  void tick(uint32_t now);
  SettingsResult41 receive(const Mac& from, const Packet& packet, uint32_t now,
                           const ArenaSettings& current, uint8_t allowPeerSnapshot = 0);
  bool candidate(const ArenaSettings& current, ArenaSettings& next) const;
  Packet acknowledgement() const;
  SettingsDataset dataset() const { return kind; }
  uint32_t revision() const { return pendingRevision; }

 private:
  uint8_t owner = 0, source = 0;
  uint32_t term = 0, started = 0, pendingRevision = 0, mask = 0;
  SettingsDataset kind = NamesDataset;
  bool pending = false, validated = false;
  uint8_t bytes[kSettingsBufferBytes41] = {};
};
class SettingsSender {
 public:
  bool begin(SettingsDataset dataset, const ArenaSettings& settings, uint32_t generation,
             uint32_t now);
  bool next(uint32_t now, Packet& packet);
  bool acknowledge(const Packet& packet) const;
  bool expired(uint32_t now) const;
  void cancel() { active = false; }

 private:
  SettingsDataset kind = NamesDataset;
  uint32_t revision = 0, term = 0, started = 0, last = 0;
  uint8_t bytes[kSettingsBufferBytes41] = {}, step = 0;
  size_t size = 0;
  bool active = false, sent = false;
};
class EpochClock {
 public:
  bool known = false, timed = false, paused = false;
  uint8_t epoch = 0;
  uint32_t remaining = 0, at = 0;
  uint32_t left(uint32_t now) const;
  bool expired(uint32_t now) const;
  bool start(uint32_t duration, uint32_t now);
  bool resync(uint16_t match, const Packet& report, uint32_t now, bool timedMatch = true,
              uint32_t globalRevision = 0);
  bool adjustment(const Mac& from, const Packet& packet, uint8_t main, uint32_t generation,
                  uint16_t match, uint32_t now);
  bool adjust(int32_t deltaMs, uint32_t now);
  bool encodePersistent(uint8_t* eeprom, size_t size, uint16_t match) const;
  bool decodePersistent(const uint8_t* eeprom, size_t size, uint16_t match);
  Packet report(uint16_t match, uint32_t now, uint32_t globalRevision = 0) const;
  void pause(bool value, uint32_t now) {
    if (value == paused) return;
    if (value) remaining = left(now);
    paused = value;
    at = now;
  }
};
size_t monitorSize41(size_t devices, size_t events, size_t relayError, size_t cacheError);
inline uint32_t settingsCrc41(const uint8_t* bytes, size_t size) {
  return profileCrc41(bytes, size);
}
inline uint16_t settingsTag41(uint32_t revision) {
  return revision ? uint16_t((revision - 1) % 2047 + 1) : 0;
}
// Session has 11 tag bits and 5 chunk-index bits; Begin pins the full revision
// while term remains available for the current Main generation.
inline uint16_t settingsSession41(uint32_t revision, uint8_t chunk) {
  return chunk < 32 ? uint16_t((settingsTag41(revision) << 5) | chunk) : 0;
}
inline uint8_t settingsMessage41(SettingsDataset dataset, uint8_t phase) {
  if (dataset == DefaultsDataset && phase < 4) return DefaultsBegin42 + phase;
  return dataset >= NamesDataset && dataset <= RulesDataset && phase < 4
             ? uint8_t(90 + (dataset - 1) * 4 + phase)
             : 0;
}
inline void SettingsReceiver::cancel() {
  pending = validated = false;
  mask = pendingRevision = 0;
  source = 0;
}
inline void SettingsReceiver::authority(uint8_t main, uint32_t generation) {
  if (main < 1 || main > 9 || !generation) {
    cancel();
    owner = 0;
    term = 0;
    return;
  }
  if (main != owner || generation != term) {
    cancel();
    owner = main;
    term = generation;
  }
}
inline void SettingsReceiver::tick(uint32_t now) {
  if (pending && elapsed(now, started, kSettingsTimeoutMs41)) cancel();
}
inline SettingsResult41 SettingsReceiver::receive(const Mac& from, const Packet& packet,
                                                  uint32_t now, const ArenaSettings& current,
                                                  uint8_t peer) {
  // Peer snapshots require explicit permission from the bounded Main-sync
  // caller. Normal traffic trusts only Main, never an arbitrary broadcast gun.
  tick(now);
  const uint8_t allowed = peer ? peer : owner;
  if (owner < 1 || owner > 9 || allowed < 1 || allowed > 9 || !term || from != gunMac(allowed) ||
      packet.term != term || packet.reserved[0] != kProtocolVersion ||
      !((packet.idMessage >= 90 && packet.idMessage <= 101) ||
        (packet.idMessage >= 129 && packet.idMessage <= 132)))
    return SettingsIgnored41;
  const auto dataset =
      packet.idMessage >= 129 ? DefaultsDataset : SettingsDataset(1 + (packet.idMessage - 90) / 4);
  const uint8_t phase =
      packet.idMessage >= 129 ? packet.idMessage - 129 : (packet.idMessage - 90) % 4;
  if (phase == 3) return SettingsIgnored41;
  if (pending && source != allowed) cancel();
  const uint16_t tag = packet.session() >> 5;
  const uint8_t index = packet.session() & 31;
  if (phase == 0) {
    if (index || !packet.value || packet.value < current.revision(dataset) ||
        tag != settingsTag41(packet.value))
      return SettingsRejected41;
    if (pending) {
      if (kind != dataset) return SettingsRejected41;
      if (packet.value < pendingRevision) return SettingsIgnored41;
      if (packet.value == pendingRevision) return validated ? SettingsReady41 : SettingsPending41;
    }
    kind = dataset;
    pendingRevision = packet.value;
    source = allowed;
    started = now;
    mask = 0;
    validated = false;
    pending = true;
    memset(bytes, 0, sizeof(bytes));
    return SettingsPending41;
  }
  if (!pending || kind != dataset || source != allowed || tag != settingsTag41(pendingRevision))
    return SettingsIgnored41;
  const size_t size = settingsSize41(kind);
  const uint8_t chunks = size / 4;
  if (phase == 1) {
    if (index >= chunks) return SettingsRejected41;
    uint8_t data[4];
    profileWrite32(data, packet.value);
    const uint32_t bit = uint32_t(1) << index;
    if (mask & bit) {
      if (memcmp(bytes + index * 4, data, 4)) {
        cancel();
        return SettingsRejected41;
      }
      return validated ? SettingsReady41 : SettingsPending41;
    }
    memcpy(bytes + index * 4, data, 4);
    mask |= bit;
    return SettingsPending41;
  }
  if (index) return SettingsRejected41;
  if (mask != ((uint32_t(1) << chunks) - 1)) return SettingsPending41;
  ArenaSettings next = current;
  if (settingsCrc41(bytes, size) != packet.value ||
      !next.apply(kind, bytes, size, pendingRevision)) {
    cancel();
    return SettingsRejected41;
  }
  validated = true;
  return pendingRevision == current.revision(kind) ? SettingsAlreadyApplied41 : SettingsReady41;
}
inline bool SettingsReceiver::candidate(const ArenaSettings& current, ArenaSettings& next) const {
  if (!pending || !validated) return false;
  next = current;
  return next.apply(kind, bytes, settingsSize41(kind), pendingRevision);
}
inline Packet SettingsReceiver::acknowledgement() const {
  // Integration sends this only after the candidate is durably persisted.
  if (!pending || !validated) return Packet();
  Packet ack(settingsMessage41(kind, 3), pendingRevision);
  ack.term = term;
  ack.inSession(settingsSession41(pendingRevision, 0));
  return ack;
}
inline bool SettingsSender::begin(SettingsDataset dataset, const ArenaSettings& settings,
                                  uint32_t generation, uint32_t now) {
  if (!generation || !settingsSize41(dataset) || !settings.revision(dataset)) return false;
  const size_t count = settings.encodeDataset(dataset, bytes, sizeof(bytes));
  if (!count) return false;
  kind = dataset;
  size = count;
  revision = settings.revision(dataset);
  term = generation;
  started = now;
  last = now - 12;
  step = 0;
  active = true;
  sent = false;
  return true;
}
inline bool SettingsSender::expired(uint32_t now) const {
  return size && elapsed(now, started, kSettingsTimeoutMs41);
}
inline bool SettingsSender::next(uint32_t now, Packet& packet) {
  // Retries repeat the same revisioned dataset, not a new control request;
  // neither retransmission nor duplicate Begin extends the original deadline.
  if (!active) return false;
  if (expired(now)) {
    active = false;
    return false;
  }
  if (!elapsed(now, last, step == 0 && sent ? 500 : 12)) return false;
  const uint8_t chunks = size / 4;
  uint8_t phase = step == 0 ? 0 : step <= chunks ? 1 : 2, index = phase == 1 ? step - 1 : 0;
  const uint32_t value = phase == 0   ? revision
                         : phase == 1 ? profileRead32(bytes + index * 4)
                                      : settingsCrc41(bytes, size);
  packet = Packet(settingsMessage41(kind, phase), value);
  packet.term = term;
  packet.inSession(settingsSession41(revision, index));
  last = now;
  sent = true;
  step = step >= chunks + 1 ? 0 : step + 1;
  return true;
}
inline bool SettingsSender::acknowledge(const Packet& packet) const {
  return active && packet.reserved[0] == kProtocolVersion &&
         packet.idMessage == settingsMessage41(kind, 3) && packet.term == term &&
         packet.value == revision && packet.session() == settingsSession41(revision, 0);
}
inline uint32_t EpochClock::left(uint32_t now) const {
  if (paused) return known && timed ? remaining : 0;
  return !known || !timed                  ? 0
         : uint32_t(now - at) >= remaining ? 0
                                           : remaining - uint32_t(now - at);
}
inline bool EpochClock::expired(uint32_t now) const { return known && timed && !left(now); }
inline bool EpochClock::start(uint32_t duration, uint32_t now) {
  if (duration > 255u * 60000) return false;
  known = true;
  timed = duration != 0;
  remaining = duration;
  at = now;
  epoch = 1;
  paused = false;
  return true;
}
inline bool EpochClock::resync(uint16_t match, const Packet& packet, uint32_t now, bool timedMatch,
                               uint32_t globalRevision) {
  const uint8_t incoming = packet.term;
  if (!match || packet.session() != match || packet.idMessage != RoundClock || paused ||
      packet.reserved[0] != kProtocolVersion || !incoming || (packet.term >> 8) != globalRevision ||
      packet.value > 255u * 60000 || incoming < epoch || (!timedMatch && packet.value))
    return false;
  if (known && incoming == epoch && (!timed || packet.value >= left(now))) return false;
  epoch = incoming;
  known = true;
  timed = timedMatch;
  remaining = packet.value;
  at = now;
  return true;
}
inline bool EpochClock::adjustment(const Mac& from, const Packet& packet, uint8_t main,
                                   uint32_t generation, uint16_t match, uint32_t now) {
  const uint8_t incoming = packet.value >> 24;
  const uint32_t time = packet.value & 0xffffff;
  if (!timed || !match || main < 1 || main > 9 || !generation || from != gunMac(main) ||
      packet.term != generation || packet.session() != match ||
      packet.reserved[0] != kProtocolVersion || packet.idMessage != ClockAdjustment || !incoming ||
      incoming <= epoch || time > 255u * 60000)
    return false;
  epoch = incoming;
  known = true;
  remaining = time;
  at = now;
  return true;
}
inline bool EpochClock::adjust(int32_t delta, uint32_t now) {
  if (!known || !timed || !delta || epoch == 255) return false;
  int64_t next = int64_t(left(now)) + delta;
  if (next > 255u * 60000) return false;
  if (next < 0) next = 0;
  ++epoch;
  remaining = uint32_t(next);
  at = now;
  return true;
}
inline Packet EpochClock::report(uint16_t match, uint32_t now, uint32_t globalRevision) const {
  if (!known || !epoch || !match || globalRevision > 0xffffff) return Packet();
  Packet packet(RoundClock, left(now));
  packet.term = epoch | (globalRevision << 8);
  packet.inSession(match);
  return packet;
}
inline bool EpochClock::encodePersistent(uint8_t* eeprom, size_t size, uint16_t match) const {
  if (!eeprom || size < 624 || (match && !epoch)) return false;
  uint8_t bytes[16] = {};
  memcpy(bytes, "CLK1", 4);
  profileWrite16(bytes + 4, match);
  bytes[6] = match ? epoch : 0;
  bytes[7] = match && timed;
  profileWrite32(bytes + 8, profileCrc41(bytes, 8));
  memcpy(eeprom + 608, bytes, 16);
  return true;
}
inline bool EpochClock::decodePersistent(const uint8_t* eeprom, size_t size, uint16_t match) {
  // Restore the minimum accepted epoch, not a fresh full-duration countdown.
  if (!eeprom || size < 624) return false;
  const uint8_t* bytes = eeprom + 608;
  if (memcmp(bytes, "CLK1", 4) || profileRead16(bytes + 4) != match ||
      (match ? !bytes[6] : bytes[6] || bytes[7]) || bytes[7] > 1 || profileRead32(bytes + 12) ||
      profileRead32(bytes + 8) != profileCrc41(bytes, 8))
    return false;
  known = false;
  timed = bytes[7];
  epoch = bytes[6];
  remaining = at = 0;
  return true;
}
inline size_t monitorSize41(size_t devices, size_t events, size_t relayError, size_t cacheError) {
  return devices > 40 || events > 20 || relayError > 127 || cacheError > 127
             ? 0
             : 136 + devices * 76 + events * 21 + relayError + cacheError + 212;
}
inline size_t monitorSize42(size_t devices, size_t events, size_t relayError, size_t cacheError,
                            size_t homeSsid, size_t arenaSsid) {
  return devices > 40 || events > 20 || relayError > 127 || cacheError > 127 || homeSsid > 32 ||
                 arenaSsid > 32
             ? 0
             : 164 + devices * 96 + events * 21 + relayError + cacheError + homeSsid + arenaSsid +
                   248 + 4;
}
inline size_t monitorSize43(size_t devices, size_t events, size_t relayError, size_t cacheError,
                            size_t homeSsid, size_t arenaSsid) {
  const auto previous = monitorSize42(devices, events, relayError, cacheError, homeSsid, arenaSsid);
  return previous ? previous + 4 : 0;
}
}  // namespace lasergame
