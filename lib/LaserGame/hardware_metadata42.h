#pragma once
#include "game_profile.h"
namespace lasergame {
struct HardwareMetadata42 {
  Mac factory;
  uint8_t sibling = 0, position = 0;
  bool known = false;
  bool valid(const Mac& logical) const {
    return factory.valid() && !(factory.bytes[0] & 1) &&
           (isGun(logical) ? !sibling && !position
                           : isTarget(logical) && sibling && sibling != 255 &&
                                 sibling != logical.bytes[5] && (position == 1 || position == 2));
  }
  void bytes(uint8_t (&data)[8]) const {
    memcpy(data, factory.bytes, 6);
    data[6] = sibling;
    data[7] = position;
  }
  bool packet(uint8_t index, Packet& out) const {
    if (!known || index > 1) return false;
    uint8_t data[8];
    bytes(data);
    out = Packet(index ? FactoryEnd42 : FactoryBegin42, profileRead32(data + index * 4));
    out.term = profileCrc41(data, 8);
    out.inSession(1);
    return true;
  }
};
class MetadataReceiver42 {
  // Only the first word needs staging. Logical radio MACs have a fixed prefix;
  // retain kind/ID, not another six-byte copy in every fleet entry.
  uint32_t crc = 0, at = 0, first = 0;
  uint16_t source = 0;
  bool pending = false;
 public:
  HardwareMetadata42 value;
  bool receive(const Mac& logical, const Packet& packet, uint32_t now) {
    if ((!isGun(logical)&&!isTarget(logical))||packet.reserved[0] != 5 || packet.session() != 1 ||
        (packet.idMessage != FactoryBegin42 && packet.idMessage != FactoryEnd42))
      return false;
    const uint16_t key=logical.bytes[5]|(isTarget(logical)?256:0);
    if (value.known) {
      uint8_t data[8];
      value.bytes(data);
      if (packet.term != profileCrc41(data, 8)) return false;
    }
    if (packet.idMessage == FactoryBegin42) {
      if (pending && source == key && crc == packet.term && first == packet.value && !elapsed(now,at,3000))
        return false;
      first = packet.value;
      crc = packet.term;
      at = now;
      pending = true;
      source = key;
      return false;
    }
    if (!pending || source != key || crc != packet.term || elapsed(now, at, 3000)) return false;
    uint8_t data[8];
    profileWrite32(data, first);
    profileWrite32(data + 4, packet.value);
    if (profileCrc41(data, 8) != crc) return false;
    HardwareMetadata42 next;
    next.factory = Mac(data);
    next.sibling = data[6];
    next.position = data[7];
    next.known = true;
    if (!next.valid(logical)) return false;
    value = next;
    pending = false;
    return true;
  }
};
}  // namespace lasergame
