#pragma once
#include "protocol.h"

namespace lasergame {
enum UpdateReply : uint8_t { UpdateAccepted = 1, UpdateBusy = 2, UpdateDisabled = 3 };
struct UpdateMode {
  uint32_t token = 0, requestedAt = 0;
  bool pending = false;
  uint8_t receive(const Mac& from, const Packet& packet, bool playing, bool configured, uint32_t now) {
    if (from != hostMac() || packet.idMessage != EnterMaintenance ||
        packet.reserved[0] != kProtocolVersion || !packet.value || packet.value > 0xffffff) return 0;
    if (playing) return UpdateBusy;
    if (!configured) return UpdateDisabled;
    if (pending && token != packet.value) return UpdateBusy;
    if (!pending) { token = packet.value; requestedAt = now; pending = true; }
    return UpdateAccepted; // A retry must not postpone entry indefinitely.
  }
  bool ready(uint32_t now) const { return pending && elapsed(now, requestedAt, 3000); }
};
inline uint32_t updateReply(uint32_t token, uint8_t status) { return (token << 8) | status; }
inline bool parseDeviceId(const char* text, uint8_t& id) {
  if (!text || !*text) return false;
  uint16_t value = 0;
  size_t length = 0;
  for (; text[length]; ++length) {
    if (length >= 3 || text[length] < '0' || text[length] > '9') return false;
    value = value * 10 + (text[length] - '0');
  }
  if (!value || value > 254 || (length > 1 && text[0] == '0')) return false;
  id = value;
  return true;
}
} // namespace lasergame
