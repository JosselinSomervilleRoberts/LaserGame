#pragma once
#include "game_profile.h"
namespace lasergame {
struct GameDescriptor42 {
  uint64_t id = 0;
  uint16_t match = 0, participants = 0;
  uint8_t mode = 0;
  bool ended = false, allTeams = true;
  bool valid() const {
    return id && validPlayer48(uint8_t(id >> 56)) &&
           uint32_t((id >> 24) & UINT32_MAX) && uint32_t(id & 0xffffff) && match && participants &&
           !(participants & ~uint16_t((1u<<kPlayers)-1u)) && mode <= 1;
  }
  bool same(const GameDescriptor42& other) const {
    return id == other.id && match == other.match && participants == other.participants &&
           mode == other.mode && allTeams == other.allTeams;
  }
  bool preparedFor(const GameRules& rules)const{return valid()&&rules.valid()&&mode==rules.mode;}
  void bytes(uint8_t (&b)[12]) const {
    profileWrite32(b, uint32_t(id));
    profileWrite32(b + 4, uint32_t(id >> 32));
    profileWrite16(b + 8, participants);
    b[10] = mode;
    b[11] = (ended ? 1 : 0) | (allTeams ? 2 : 0);
  }
  bool encode(uint8_t* eeprom, size_t size) const {
    if (!valid() || !eeprom || size < 704) return false;
    uint8_t b[24] = {};
    memcpy(b, "GM43", 4);
    profileWrite32(b + 4, uint32_t(id));
    profileWrite32(b + 8, uint32_t(id >> 32));
    profileWrite16(b + 12, match);
    profileWrite16(b + 14, participants);
    b[16] = mode;
    b[17] = (ended ? 1 : 0) | (allTeams ? 2 : 0);
    profileWrite32(b + 20, profileCrc41(b, 20));
    memcpy(eeprom + 680, b, 24);
    return true;
  }
  bool decode(const uint8_t* eeprom, size_t size) {
    if (!eeprom || size < 704) return false;
    const uint8_t* b = eeprom + 680;
    const bool legacy = !memcmp(b, "GM42", 4);
    if ((!legacy && memcmp(b, "GM43", 4)) || (b[17] & ~uint8_t(legacy ? 1 : 3)) || b[18] || b[19] ||
        profileRead32(b + 20) != profileCrc41(b, 20))
      return false;
    GameDescriptor42 next;
    next.id = uint64_t(profileRead32(b + 4)) | (uint64_t(profileRead32(b + 8)) << 32);
    next.match = profileRead16(b + 12);
    next.participants = profileRead16(b + 14);
    next.mode = b[16];
    next.ended = b[17] & 1;
    next.allTeams = !legacy && bool(b[17] & 2);
    if (!next.valid() || (legacy&&(uint8_t(next.id>>56)>9||(next.participants&~uint16_t(511))))) return false;
    *this = next;
    return true;
  }
};
class DescriptorReceiver42 {
 public:
  void cancel() {
    pending = false;
    mask = 0;
  }
  bool receive(const Mac& from, const Packet& packet, uint8_t main, uint32_t term, uint32_t now,
               const GameDescriptor42& current, GameDescriptor42& candidate,
               uint8_t requestedPeer = 0, bool replaceIdle = false) {
    if (pending && elapsed(now, at, 3000)) cancel();
    if (!isGun(from) || packet.reserved[0] != 5 || !term || packet.term != term ||
        from != gunMac(requestedPeer ? requestedPeer : main) || !packet.session())
      return false;
    if (packet.idMessage == DescriptorBegin42) {
      if (pending && source == from && generation == term && match == packet.session() &&
          profileRead32(data) == packet.value)
        return false;
      source = from;
      generation = term;
      match = packet.session();
      at = now;
      pending = true;
      mask = 1;
      profileWrite32(data, packet.value);
      return false;
    }
    if (!pending || source != from || generation != term || match != packet.session()) return false;
    if (packet.idMessage == DescriptorEnd42) {
      profileWrite32(data + 4, packet.value);
      mask |= 2;
      return false;
    }
    if (packet.idMessage == DescriptorState42) {
      profileWrite16(data + 8, packet.value);
      data[10] = packet.value >> 16;
      data[11] = (packet.value >> 24) & 3;
      if (packet.value >> 26) {
        cancel();
        return false;
      }
      mask |= 4;
      return false;
    }
    if (packet.idMessage != DescriptorCommit42 || mask != 7 ||
        packet.value != profileCrc41(data, 12))
      return false;
    GameDescriptor42 next;
    next.id = uint64_t(profileRead32(data)) | (uint64_t(profileRead32(data + 4)) << 32);
    next.participants = profileRead16(data + 8);
    next.mode = data[10];
    next.ended = data[11] & 1;
    next.allTeams = data[11] & 2;
    next.match = match;
    if (!next.valid() ||
        (current.id == next.id && (!current.same(next) || (current.ended && !next.ended))) ||
        (current.valid() && !current.ended && current.id != next.id && !replaceIdle))
      return false;
    candidate = next;
    cancel();
    return true;
  }

 private:
  Mac source;
  uint32_t generation = 0, at = 0;
  uint16_t match = 0;
  uint8_t data[12] = {}, mask = 0;
  bool pending = false;
};
inline bool nextGameId42(uint8_t* eeprom, size_t size, uint8_t origin, uint32_t generation,
                         uint64_t& id) {
  if (!eeprom || size < 748 || !validPlayer48(origin) || !generation) return false;
  const uint8_t* stored = eeprom + 740;
  bool zero = true, ff = true;
  for (uint8_t i = 0; i < 8; ++i) {
    zero = zero && !stored[i];
    ff = ff && stored[i] == 255;
  }
  const uint32_t previous = zero || ff ? 0 : profileRead32(stored);
  if ((!zero && !ff && profileRead32(stored + 4) != profileCrc41(stored, 4)) ||
      previous >= 0xffffff)
    return false;
  profileWrite32(eeprom + 740, previous + 1);
  profileWrite32(eeprom + 744, profileCrc41(eeprom + 740, 4));
  id = (uint64_t(origin) << 56) | (uint64_t(generation) << 24) | (previous + 1);
  return true;
}
inline bool descriptorPacket42(const GameDescriptor42& value, uint8_t index, uint32_t generation,
                               Packet& packet) {
  if (!value.valid() || index > 3 || !generation) return false;
  uint8_t data[12];
  value.bytes(data);
  const uint32_t fields[] = {uint32_t(value.id), uint32_t(value.id >> 32),
                             uint32_t(value.participants) | (uint32_t(value.mode) << 16) |
                                 (uint32_t(value.ended) << 24) | (uint32_t(value.allTeams) << 25),
                             profileCrc41(data, 12)};
  packet = Packet(DescriptorBegin42 + index, fields[index]);
  packet.term = generation;
  packet.inSession(value.match);
  return true;
}
}  // namespace lasergame
