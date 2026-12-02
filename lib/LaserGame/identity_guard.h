#pragma once
#include "identity.h"
namespace lasergame {
class IdentityGuard {
  // Only immutable identity belongs here: gun colour/paired targets and target
  // owner may change, but a target's fixed sibling/base hue may not.
 public:
  bool armed = false, failed = false;
  bool arm(const uint8_t* data) {
    if (!data) return false;
    const Mac self(data);
    const bool gun = isGun(self);
    const Mac sibling(data + 6);
    if (!gun && (!isTarget(self) || !isTarget(sibling) || self == sibling ||
                 (data[24] != 1 && data[24] != 2) || data[25] % 16))
      return false;
    if (gun && data[30] != self.bytes[5]) return false;
    if (armed) return !failed && matches(data);
    for (uint8_t i = 0; i < 6; ++i) expected[i] = data[i];
    if (!gun)
      for (uint8_t i = 0; i < 6; ++i) expected[6 + i] = data[6 + i];
    expected[12] = gun ? data[30] : data[24];
    expected[13] = data[25];
    gunKind = gun;
    armed = true;
    return true;
  }
  bool matches(const uint8_t* data) const {
    if (!armed || !data) return false;
    for (uint8_t i = 0; i < 6; ++i)
      if (data[i] != expected[i]) return false;
    if (gunKind) return data[30] == expected[12];
    for (uint8_t i = 0; i < 6; ++i)
      if (data[6 + i] != expected[6 + i]) return false;
    return data[24] == expected[12] && data[25] == expected[13];
  }
  bool same(const IdentityGuard& other) const {
    if (!armed || !other.armed || gunKind != other.gunKind) return false;
    return gunKind ? !memcmp(expected, other.expected, 6) && expected[12] == other.expected[12]
                   : !memcmp(expected, other.expected, 14);
  }

 private:
  uint8_t expected[14] = {};
  bool gunKind = false;
};
}  // namespace lasergame
