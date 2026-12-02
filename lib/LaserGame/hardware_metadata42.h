#pragma once
#include "game_profile.h"
namespace lasergame {
// ESP8266 OTP layout from the pinned framework's bundled esptool.py
// ESP8266ROM.read_mac(). Interface MACs can already be application-overridden.
inline bool factoryMacFromOtp49(uint32_t mac0,uint32_t mac1,uint32_t mac3,uint32_t chip,Mac& out){
  const uint32_t tail=((mac1&65535u)<<8)|(mac0>>24);
  if(!chip||(chip&0xffffffu)!=tail)return false;
  uint32_t oui=mac3&0xffffffu;
  if(!mac3){
    const uint8_t index=mac1>>16;
    if(index>1)return false;
    oui=index?0xacd074u:0x18fe34u;
  }
  if(!oui)return false;
  const uint8_t bytes[]={uint8_t(oui>>16),uint8_t(oui>>8),uint8_t(oui),uint8_t(mac1>>8),uint8_t(mac1),uint8_t(mac0>>24)};
  const Mac candidate(bytes);
  if(!candidate.valid()||(bytes[0]&1)||isGun(candidate)||isTarget(candidate))return false;
  out=candidate;return true;
}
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
  // Stage either word so a reordered End is useful. Bit 9 of source records
  // the staged half; kind/ID use the low 9 bits, with no additional fleet RAM.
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
    const bool end=packet.idMessage==FactoryEnd42;
    if (value.known) {
      uint8_t data[8];
      value.bytes(data);
      // Immutable, fully verified metadata can ACK either exact duplicate
      // directly; a lost ACK never requires opening another transaction.
      return (source&511)==key&&value.valid(logical)&&packet.term==profileCrc41(data,8)&&
             packet.value==profileRead32(data+(end?4:0));
    }
    if(pending&&elapsed(now,at,3000)){
      pending=false;
      // Keep expiry a terminal boundary; a late End does not extend the old
      // transaction. A following retry can start either ordered half afresh.
      if(end)return false;
    }
    if(!pending){
      first = packet.value;
      crc = packet.term;
      at = now;
      pending = true;
      source = key|(end?512:0);
      return false;
    }
    if((source&511)!=key||crc!=packet.term||bool(source&512)==end)return false;
    uint8_t data[8];
    profileWrite32(data,end?first:packet.value);
    profileWrite32(data+4,end?packet.value:first);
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
