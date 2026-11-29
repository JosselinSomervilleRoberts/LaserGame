#pragma once
#include "protocol.h"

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
  bool hasClock = false;
  uint32_t rules = 0;
  bool hasRules = false;
  bool friendlyFire = true;
  uint8_t usedBaseReturns=0;
  uint16_t rulesMatch=0;
  uint32_t rulesAt=0;
  uint32_t lastFlashToken=0;
  uint32_t onlineSince=0,mainGeneration=0;
  uint8_t mainPlayer=0;
  bool readyForMain(uint8_t main,uint32_t generation,uint32_t now) const {
    return online(now) && elapsed(now,onlineSince,2000) &&
      (!mainGeneration || (mainPlayer==main && mainGeneration==generation));
  }
  bool seen = false, hasStatus = false, hasScore = false, hasStats = false;
  bool hasDiagnostics = false, hasResources = false, hasUptime = false;
  bool online(uint32_t now) const { return seen && !elapsed(now, lastSeen, 4000); }
  bool statusFresh(uint32_t now) const { return hasStatus && !elapsed(now, statusAt, 4000); }
  bool scoreKnown() const { return match && hasScore && hasStats; }
  bool scoreFresh(uint32_t now) const {
    return scoreKnown() && statusFresh(now) && !elapsed(now, scoreAt, 4000) && !elapsed(now, statsAt, 4000);
  }
};
class Fleet {
 public:
  Device devices[32];
  uint32_t dropped = 0;
  Device* find(const Mac& mac) {
    for (auto& device : devices) if (device.seen && device.mac == mac) return &device;
    return nullptr;
  }
  void receive(const Mac& from, const Packet& packet, uint32_t now) {
    if ((!isGun(from) && !isTarget(from)) || packet.idMessage < Telemetry || (packet.idMessage > Firmware && packet.idMessage!=RulesStatus) ||
        packet.idMessage == KillCredit) return;
    if (packet.idMessage == Telemetry) {
      if (isGun(from)) {
        if (((packet.value >> 16) & 255) > 50) return;
      } else if ((packet.value & 0xff00f000) || (uint8_t(packet.value) % 32) ||
                 ((packet.value >> 16) & 255) > kPlayers) return;
    } else if (packet.reserved[0] != kProtocolVersion) return;
    Device* entry = find(from);
    if (!entry) for (auto& candidate : devices) if (!candidate.seen) { entry = &candidate; break; }
    if (!entry) { ++dropped; return; }
    if(!entry->online(now))entry->onlineSince=now;
    entry->mac = from; entry->lastSeen = now; entry->seen = true;
    switch (packet.idMessage) {
      case Telemetry:
        if (entry->match != packet.session()) entry->hasScore = entry->hasStats = entry->hasClock = false;
        entry->match = packet.session();
        entry->protocol = packet.reserved[0];
        entry->status = packet.value; entry->statusAt = now; entry->hasStatus = true;
        break;
      case ScorePoints:
      case ScoreStats:
        if (!isGun(from) || !entry->hasStatus || !entry->match || packet.session() != entry->match) return;
        if (packet.idMessage == ScorePoints) {
          entry->score = static_cast<int32_t>(packet.value); entry->scoreAt = now; entry->hasScore = true;
        } else {
          entry->kills = packet.value & 65535; entry->deaths = packet.value >> 16;
          entry->statsAt = now; entry->hasStats = true;
        }
        break;
      case Diagnostics:
        entry->rx = packet.value & 65535; entry->drops = packet.value >> 16; entry->hasDiagnostics = true; entry->diagnosticsAt = now;
        break;
      case Resources:
        entry->heap = packet.value & 65535; entry->gap = packet.value >> 16; entry->hasResources = true; entry->resourcesAt = now;
        break;
      case Uptime:
        entry->uptime = packet.value; entry->hasUptime = true; entry->uptimeAt = now;
        break;
      case Capabilities:
        if (packet.value <= 15) { entry->capabilities = packet.value; entry->capabilitiesAt = now; }
        if(packet.session()>=1 && packet.session()<=kPlayers && packet.term) {entry->mainPlayer=packet.session();entry->mainGeneration=packet.term;}
        break;
      case Firmware: if (packet.value <= 65535) entry->firmware=packet.value; break;
      case RulesStatus: if (isGun(from) && !(packet.term&~uint32_t(0xff01))) {
        const uint8_t used=packet.term>>8;
        if(entry->hasRules && entry->rulesMatch==packet.session() && used<entry->usedBaseReturns) return;
        entry->rules=packet.value;entry->hasRules=true;entry->friendlyFire=bool(packet.term&1);entry->usedBaseReturns=used;
        entry->rulesMatch=packet.session();entry->rulesAt=now;
      } break;
      case RoundClock:
        if (isGun(from) && packet.session()==entry->match && packet.value <= 255UL*60000) {
          entry->remaining=packet.value; entry->clockAt=now; entry->hasClock=true;
        }
        break;
      default: break;
    }
  }
  bool canControl(const Mac& mac, uint32_t now, bool start) {
    Device* device = find(mac);
    return isGun(mac) && device && device->online(now) && device->statusFresh(now) &&
           device->protocol == kProtocolVersion &&
           (!start || ((device->status & 0x300) == 0x300));
  }
  uint16_t runningMatch(uint32_t now) const {
    for (const auto& device : devices)
      if (isGun(device.mac) && device.statusFresh(now) && (device.status & (1 << 10)) && device.match) return device.match;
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
} // namespace lasergame
