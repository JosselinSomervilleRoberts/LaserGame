#pragma once
#include "ir14.h"

namespace lasergame {
// Even an all-one 14-bit frame (45.36 ms) retains the full 22.4-ms idle gap.
// 80-ms starts leave another 12 ms for the gun's networking/audio servicing.
constexpr uint32_t kIrCommandUs = 68000;
constexpr uint16_t kIrPulseUs = 560;
static_assert(16 * kIrPulseUs + 8 * kIrPulseUs + 14 * 4 * kIrPulseUs +
                  kIrPulseUs + 22400 <= kIrCommandUs,
              "IR14 command must retain the receiver's minimum idle gap");
template<class Sender> inline void sendIr14(Sender& sender, uint16_t frame) {
  if(!validIr14(frame))return; // Player0 remains reserved; zero is not a shot.
  sender.sendGeneric(8960, 4480, kIrPulseUs, 1680,
                     kIrPulseUs, kIrPulseUs, kIrPulseUs, 22400,
                     kIrCommandUs, frame, kIrBits, 38, true, 0, 33);
}
}  // namespace lasergame
