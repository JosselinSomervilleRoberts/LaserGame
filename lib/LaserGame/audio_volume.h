#pragma once
#include <stddef.h>
#include <stdint.h>
namespace lasergame {
constexpr uint8_t kDefaultVolume44 = 22, kMaxVolume44 = 30, kVolumeMarker44 = 0x56;
constexpr size_t kVolumeOffset44 = 254;  // Last two legacy gun bytes, not the relay token.
inline uint8_t savedVolume44(uint8_t value, uint8_t marker) {
  return marker == kVolumeMarker44 && value <= kMaxVolume44 ? value : kDefaultVolume44;
}
}  // namespace lasergame
