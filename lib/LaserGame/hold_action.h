#pragma once
#include <stdint.h>
namespace lasergame {
class HoldAction {
 public:
  bool active = false, fired = false;
  uint32_t started = 0;
  bool update(bool pressed, uint32_t now) {
    if (!pressed) { active = fired = false; return false; }
    if (!active) { active = true; started = now; }
    if (!fired && uint32_t(now - started) >= 2000) { fired = true; return true; }
    return false;
  }
  uint8_t progress(uint32_t now) const {
    if (!active) return 0;
    const uint32_t age = uint32_t(now - started);
    return fired || age >= 2000 ? 80 : uint8_t(age * 80 / 2000);
  }
};
} // namespace lasergame
