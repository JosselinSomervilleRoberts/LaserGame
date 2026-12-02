#pragma once
#include "protocol.h"

namespace lasergame {
constexpr uint16_t kIrBits44 = 14;
constexpr uint16_t kInvalidIr14=0;
inline bool validIr14(uint16_t frame){return frame&&frame<(1u<<kIrBits44);}
// MSB-first CRC over exactly nine bits: x^5 + x^4 + x^2 + 1,
// initial zero, no reflection/final XOR. HD=4 for this 14-bit codeword.
inline uint8_t irCrc5(uint16_t payload) {
  uint8_t crc = 0;
  for (int8_t bit = 8; bit >= 0; --bit) {
    const bool feedback = ((crc >> 4) ^ (payload >> bit)) & 1;
    crc = (crc << 1) & 31;
    if (feedback) crc ^= 0x15;
  }
  return crc;
}
inline uint16_t encodeIr14(bool pairing, uint8_t player, uint8_t teamOrChannel) {
  if (!validPlayer48(player) ||
      (pairing ? teamOrChannel < 1 || teamOrChannel > 13 : teamOrChannel >= kTeams)) return kInvalidIr14;
  const uint16_t payload = (uint16_t(pairing) << 8) | (uint16_t(player) << 4) | teamOrChannel;
  return (payload << 5) | irCrc5(payload);
}
inline bool decodeIr14Strict(uint64_t value, Shot& shot) {
  if (value >= (1u << kIrBits44)) return false;
  const uint16_t payload = uint16_t(value) >> 5;
  if ((value & 31) != irCrc5(payload)) return false;
  const bool pairing = payload & 256;
  const uint8_t player = (payload >> 4) & 15, field = payload & 15;
  if (!validPlayer48(player) || (pairing ? field < 1 || field > 13 : field >= kTeams))
    return false;
  Shot next;
  next.player = player;
  next.role = 1;
  next.weapon = pairing ? 0 : 1;
  next.team = pairing ? 0 : field;
  next.channel = pairing ? field : 0;
  // No sequence on IR. Canonical version3 and the transport delivery ACK retain
  // the zero-sequence same-shooter600-ms duplicate guard. Player0 stays invalid.
  shot = next;
  return true;
}
// HD=4 makes every single-bit neighbour unique. Two-bit errors remain rejected;
// three or more flipped bits can be miscorrected, so this is opt-in, not default.
// Pairing always remains strict and is never repaired from corrupted input.
inline bool decodeIr14(uint64_t value, Shot& shot, bool repair = false, bool* corrected = nullptr) {
  if(corrected)*corrected=false;
  if(decodeIr14Strict(value,shot))return true;
  if(!repair||value>=(1u<<kIrBits44))return false;
  for(uint8_t bit=0;bit<kIrBits44;++bit){Shot candidate;
    if(decodeIr14Strict(value^(1u<<bit),candidate)&&candidate.weapon){
      shot=candidate;if(corrected)*corrected=true;return true;
    }
  }
  return false;
}
}  // namespace lasergame
