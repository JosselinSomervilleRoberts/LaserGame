#pragma once
#include <stddef.h>
#include <stdint.h>
namespace lasergame {
constexpr uint8_t kDefaultVolume = 22, kMaxVolume = 30, kVolumeMarker = 0x56;
constexpr size_t kVolumeOffset = 254;  // Last two legacy gun bytes, not the relay token.
inline uint8_t savedVolume(uint8_t value, uint8_t marker) {
  return marker == kVolumeMarker && value <= kMaxVolume ? value : kDefaultVolume;
}
}  // namespace lasergame
