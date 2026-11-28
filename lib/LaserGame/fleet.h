#pragma once
#include "protocol.h"

namespace lasergame {
struct Device {
  Mac mac;
  uint32_t status = 0, lastSeen = 0;
  bool seen = false;
  bool online(uint32_t now) const { return seen && !elapsed(now, lastSeen, 4000); }
};
class Fleet {
 public:
  Device devices[32];
  uint32_t dropped = 0;
  void receive(const Mac& from, const Packet& packet, uint32_t now) {
    if (packet.idMessage != Telemetry || (!isGun(from) && !isTarget(from))) return;
    if (isGun(from)) {
      if ((packet.value & 0xe000) || (uint8_t(packet.value) % 32) ||
          ((packet.value >> 16) & 255) > 50) return;
    } else if ((packet.value & 0xff00f800) || (uint8_t(packet.value) % 32) ||
               ((packet.value >> 16) & 255) > kPlayers) return;
    Device* entry = find(from);
    if (!entry) {
      for (auto& candidate : devices) if (!candidate.seen) { entry = &candidate; break; }
    }
    if (!entry) { ++dropped; return; }
    entry->mac = from; entry->status = packet.value; entry->lastSeen = now; entry->seen = true;
  }
  Device* find(const Mac& mac) {
    for (auto& device : devices) if (device.seen && device.mac == mac) return &device;
    return nullptr;
  }
  bool canControl(const Mac& mac, uint32_t now, bool start) {
    Device* device = find(mac);
    return isGun(mac) && device && device->online(now) &&
           (!start || ((device->status & 0x300) == 0x300));
  }
};
inline bool parsePlayer(const char* text, uint8_t& player) {
  if (!text || text[0] < '1' || text[0] > '9' || text[1] != '\0') return false;
  player = text[0] - '0';
  return true;
}
} // namespace lasergame
