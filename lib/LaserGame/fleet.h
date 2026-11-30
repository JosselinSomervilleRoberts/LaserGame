#pragma once
#include "hardware_metadata42.h"
#include "protocol.h"
#include "firmware_identity.h"

namespace lasergame {
struct Device {
  Mac mac;
  uint32_t status = 0, lastSeen = 0, statusAt = 0;
  uint16_t match = 0, kills = 0, deaths = 0, heap = 0, gap = 0;
  int32_t score = 0;
  uint32_t scoreAt = 0, statsAt = 0, rx = 0, drops = 0, uptime = 0;
  uint32_t diagnosticsAt = 0, resourcesAt = 0, uptimeAt = 0;
  uint32_t capabilitiesAt = 0;
  uint8_t capabilities = 0;
  uint8_t protocol = 0;
  uint16_t firmware = 0;
  uint32_t remaining = 0, clockAt = 0;
  uint32_t clockAdminRevision = 0;
  bool hasClock = false;
  uint32_t rules = 0;
  bool hasRules = false;
  bool friendlyFire = true;
  uint16_t rulesMatch = 0;
  uint32_t rulesAt = 0;
  uint32_t lastFlashToken = 0;
  uint32_t onlineSince = 0, mainGeneration = 0;
  uint8_t mainPlayer = 0;
  uint32_t actionRemaining = 0, actionAt = 0, namesRevision = 0, teamsRevision = 0,
           rulesRevision = 0, defaultsRevision = 0;
  MetadataReceiver42 metadata;
  uint32_t adminRevision = 0, globalRevision = 0, shots = 0, shotRevision = 0, shotsAt = 0;
  bool disabled = false, adminPaused = false, globalPaused = false, shotsKnown = false;
  uint8_t cheats = 0;
  uint8_t health = 0, capacity = 0, actionFlags = 0, clockEpoch = 0;
  bool hasAction = false;
  bool readyForMain(uint8_t main, uint32_t generation, uint32_t now) const {
    return online(now) && elapsed(now, onlineSince, 2000) &&
           (!mainGeneration || (mainPlayer == main && mainGeneration == generation));
  }
  bool seen = false, hasStatus = false, hasScore = false, hasStats = false;
  bool hasDiagnostics = false, hasResources = false, hasUptime = false;
  bool online(uint32_t now) const { return seen && !elapsed(now, lastSeen, 4000); }
  bool statusFresh(uint32_t now) const { return hasStatus && !elapsed(now, statusAt, 4000); }
  bool scoreKnown() const { return match && hasScore && hasStats; }
  bool scoreFresh(uint32_t now) const {
    return scoreKnown() && statusFresh(now) && !elapsed(now, scoreAt, 4000) &&
           !elapsed(now, statsAt, 4000);
  }
};
class Fleet {
 public:
  static constexpr uint8_t kCapacity = 40;
  Device devices[kCapacity];
  GunBuildIdentity builds[kPlayers];
  uint32_t dropped = 0;
  Device* find(const Mac& mac) {
    for (auto& device : devices)
      if (device.seen && device.mac == mac) return &device;
    return nullptr;
  }
  const Device* find(const Mac& mac) const {
    for (const auto& device : devices)
      if (device.seen && device.mac == mac) return &device;
    return nullptr;
  }
  void receive(const Mac& from, const Packet& packet, uint32_t now) {
    if(packet.idMessage==BuildIdentity) {
      if(!isGun(from)||packet.reserved[0]!=kProtocolVersion||!packet.session())return;
      const auto* entry=find(from);
      const uint64_t fingerprint=uint64_t(packet.value)|(uint64_t(packet.term)<<32);
      auto& build=builds[from.bytes[5]-1];
      if(!entry||!entry->statusFresh(now)||!build.pending||packet.session()!=build.nonce||
          elapsed(now,build.probeAt,3000)||entry->firmware!=build.firmware||!fingerprint)return;
      build.fingerprint=fingerprint;build.at=now;build.pending=false;
      return; // Build metadata cannot keep an otherwise dead device online.
    }
    const bool details = packet.idMessage == GunDetails || packet.idMessage == NamesRevision ||
                         packet.idMessage == TeamsRevision || packet.idMessage == RuleRevision ||
                         packet.idMessage == DefaultsRevision42 ||
                         packet.idMessage == FactoryBegin42 || packet.idMessage == FactoryEnd42 ||
                         packet.idMessage == ShotsReport42 || packet.idMessage == StateReport42;
    if ((!isGun(from) && !isTarget(from)) || packet.idMessage < Telemetry ||
        (packet.idMessage > Firmware && packet.idMessage != RulesStatus && !details) ||
        packet.idMessage == KillCredit)
      return;
    if (packet.idMessage == Telemetry) {
      if (isGun(from)) {
        if (((packet.value >> 16) & 255) > 99) return;
      } else if ((packet.value & 0xff00f000) || (uint8_t(packet.value) % 32) ||
                 ((packet.value >> 16) & 255) > kPlayers)
        return;
    } else if (packet.reserved[0] != kProtocolVersion)
      return;
    Device* entry = find(from);
    if (!entry)
      for (auto& candidate : devices)
        if (!candidate.seen) {
          entry = &candidate;
          break;
        }
    if (!entry) {
      ++dropped;
      return;
    }
    if (!entry->online(now)) entry->onlineSince = now;
    entry->mac = from;
    entry->lastSeen = now;
    entry->seen = true;
    switch (packet.idMessage) {
      case Telemetry:
        if (entry->match != packet.session()) {
          entry->hasScore = entry->hasStats = entry->hasClock = entry->hasAction = false;
          entry->shotsKnown = false;
          entry->shotRevision = entry->adminRevision = entry->globalRevision = 0;
        }
        entry->match = packet.session();
        entry->protocol = packet.reserved[0];
        entry->status = packet.value;
        entry->statusAt = now;
        entry->hasStatus = true;
        break;
      case ScorePoints:
      case ScoreStats:
        if (!isGun(from) || !entry->hasStatus || !entry->match || packet.session() != entry->match)
          return;
        if (packet.idMessage == ScorePoints) {
          entry->score = static_cast<int32_t>(packet.value);
          entry->scoreAt = now;
          entry->hasScore = true;
        } else {
          entry->kills = packet.value & 65535;
          entry->deaths = packet.value >> 16;
          entry->statsAt = now;
          entry->hasStats = true;
        }
        break;
      case Diagnostics:
        entry->rx = packet.value & 65535;
        entry->drops = packet.value >> 16;
        entry->hasDiagnostics = true;
        entry->diagnosticsAt = now;
        break;
      case Resources:
        entry->heap = packet.value & 65535;
        entry->gap = packet.value >> 16;
        entry->hasResources = true;
        entry->resourcesAt = now;
        break;
      case Uptime:
        if(isGun(from)&&entry->hasUptime&&packet.value<entry->uptime) builds[from.bytes[5]-1]=GunBuildIdentity();
        entry->uptime = packet.value;
        entry->hasUptime = true;
        entry->uptimeAt = now;
        break;
      case Capabilities:
        if (packet.value <= 15) {
          entry->capabilities = packet.value;
          entry->capabilitiesAt = now;
        }
        if (packet.session() >= 1 && packet.session() <= kPlayers && packet.term) {
          entry->mainPlayer = packet.session();
          entry->mainGeneration = packet.term;
        }
        break;
      case Firmware:
        if (packet.value <= 65535) {
          if(isGun(from)&&entry->firmware!=packet.value)builds[from.bytes[5]-1]=GunBuildIdentity();
          entry->firmware = packet.value;
        }
        break;
      case GunDetails:
        if (!isGun(from) || !entry->hasStatus || packet.session() != entry->match ||
            ((packet.value >> 24) & ~7u) ||
            (entry->firmware >= 402 ? uint8_t(packet.value) != 0 : uint8_t(packet.value) > 9) ||
            uint8_t(packet.value >> 8) < 1 || uint8_t(packet.value >> 8) > 99 ||
            (uint8_t(packet.value >> 16) & ~uint8_t(entry->firmware >= 402 ? 0xfe : 0x1e)) ||
            packet.term > 600000)
          break;
        entry->health = packet.value & 255;
        entry->capacity = (packet.value >> 8) & 255;
        entry->actionFlags = (packet.value >> 16) & 255;
        entry->cheats = packet.value >> 24;
        entry->disabled = entry->actionFlags & 32;
        entry->adminPaused = entry->actionFlags & 64;
        entry->actionRemaining = packet.term;
        entry->hasAction = true;
        entry->actionAt = now;
        break;
      case NamesRevision:
        if (isGun(from) && packet.value) entry->namesRevision = packet.value;
        break;
      case TeamsRevision:
        if (isGun(from) && packet.value) entry->teamsRevision = packet.value;
        break;
      case RuleRevision:
        if (isGun(from) && packet.value) entry->rulesRevision = packet.value;
        break;
      case DefaultsRevision42:
        if (isGun(from) && packet.value) entry->defaultsRevision = packet.value;
        break;
      case FactoryBegin42:
      case FactoryEnd42:
        entry->metadata.receive(from, packet, now);
        break;
      case ShotsReport42: {
        const uint32_t revision = packet.term & 0xffffff;
        if (!isGun(from) || !entry->hasStatus || packet.session() != entry->match || !revision ||
            (packet.term & ~0x1ffffffu))
          break;
        if (revision < entry->shotRevision) break;
        if (revision == entry->shotRevision && packet.value != entry->shots) break;
        entry->shotRevision = revision;
        entry->shots = packet.value;
        entry->shotsKnown = packet.term & 0x1000000;
        entry->shotsAt = now;
        break;
      }
      case StateReport42: {
        if (!isGun(from) || !entry->hasStatus || packet.session() != entry->match) break;
        const uint32_t local = packet.value >> 8, global = packet.term >> 8;
        if (!local || !global || !(packet.value&128)||!(packet.term&128)||(packet.value & ~0xffffff83u) || (packet.term & ~0xffffff81u))
          break;
        if (local >= entry->adminRevision) {
          entry->adminRevision = local;
          entry->disabled = packet.value & 1;
          entry->adminPaused = packet.value & 2;
        }
        if (global >= entry->globalRevision) {
          entry->globalRevision = global;
          entry->globalPaused = packet.term & 1;
        }
        break;
      }
      case RulesStatus:
        if (isGun(from) && !(packet.term & ~uint32_t(0xff01))) {
          entry->rules = packet.value;
          entry->hasRules = true;
          entry->friendlyFire = bool(packet.term & 1);
          entry->rulesMatch = packet.session();
          entry->rulesAt = now;
        }
        break;
      case RoundClock:
        if (isGun(from) && packet.session() == entry->match && packet.value <= 255UL * 60000) {
          if (entry->firmware >= 402) {
            const uint32_t revision = packet.term >> 8;
            const uint8_t epoch = packet.term;
            if (!revision || !epoch || revision < entry->globalRevision ||
                (entry->hasClock && revision == entry->clockAdminRevision &&
                 epoch < entry->clockEpoch))
              break;
            entry->clockAdminRevision = revision;
          }
          entry->remaining = packet.value;
          entry->clockAt = now;
          entry->hasClock = true;
          entry->clockEpoch =
              entry->firmware >= 401 && uint8_t(packet.term) ? uint8_t(packet.term) : 0;
        }
        break;
      default:
        break;
    }
  }
  bool canControl(const Mac& mac, uint32_t now, bool start) {
    Device* device = find(mac);
    return isGun(mac) && device && device->online(now) && device->statusFresh(now) &&
           device->protocol == kProtocolVersion && (!start || ((device->status & 0x300) == 0x300));
  }
  uint16_t runningMatch(uint32_t now) const {
    for (const auto& device : devices)
      if (isGun(device.mac) && device.statusFresh(now) && (device.status & (1 << 10)) &&
          device.match)
        return device.match;
    return 0;
  }
  bool anyPlaying(uint32_t now) const {
    for (const auto& device : devices)
      if (isGun(device.mac) && device.statusFresh(now) && (device.status & (1 << 10))) return true;
    return false;
  }
};
inline bool parsePlayer(const char* text, uint8_t& player) {
  if (!text || text[0] < '1' || text[0] > '9' || text[1] != '\0') return false;
  player = text[0] - '0';
  return true;
}
}  // namespace lasergame
