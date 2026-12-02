#pragma once
#include <IRrecv.h>
#include <ir_NEC.h>
#include "ir14.h"

namespace lasergame {
// Call only on a freshly captured result from IRrecv::decode(). The pinned
// library reports custom short NEC as UNKNOWN/hash. decodeNEC is private in
// production; use its public mark/space matchers with the pinned NEC constants.
inline bool decodeIrCapture44(IRrecv& receiver, const decode_results& capture,
                              Shot& shot, uint32_t& canonical, bool repair = false) {
  if (capture.overflow || capture.repeat || !capture.rawbuf) return false;
  const uint16_t required = kStartOffset + 2 + kIrBits44 * 2 + 1;
  if (capture.rawlen < required) return false;
  uint16_t offset = kStartOffset;
  const uint8_t tolerance=receiver.getTolerance();
  if (!receiver.matchMark(capture.rawbuf[offset++], kNecHdrMark,tolerance,0) ||
      !receiver.matchSpace(capture.rawbuf[offset++], kNecHdrSpace,tolerance,0)) return false;
  uint16_t value = 0;
  for (uint8_t bit = 0; bit < kIrBits44; ++bit) {
    if (!receiver.matchMark(capture.rawbuf[offset++], kNecBitMark,tolerance,0)) return false;
    const uint16_t space = capture.rawbuf[offset++];
    const bool one = receiver.matchSpace(space, kNecOneSpace,tolerance,0);
    if (!one && !receiver.matchSpace(space, kNecZeroSpace,tolerance,0)) return false;
    value = (value << 1) | one;
  }
  if (!receiver.matchMark(capture.rawbuf[offset++], kNecBitMark,tolerance,0)) return false;
  // The capture timeout may omit the final gap. If present, require a clean
  // NEC minimum gap (and not another data space).
  const uint32_t minimumGap = 15000u * (100u - receiver.getTolerance()) / 100u;
  if (offset < capture.rawlen && uint32_t(capture.rawbuf[offset]) * kRawTick < minimumGap)
    return false;
  if (!decodeIr14(value, shot, repair)) return false;
  canonical = encodeShot(shot.player, shot.weapon, shot.role, shot.team, shot.channel, 0);
  return canonical != 0;
}
}  // namespace lasergame
