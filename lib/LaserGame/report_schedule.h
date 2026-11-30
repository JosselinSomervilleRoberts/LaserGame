#pragma once
#include "protocol.h"
namespace lasergame {
// One due metadata report per serviced loop. Startup reports are staggered;
// changed gameplay state can mark its slot and bypass the background cadence.
template <uint8_t Count>
class ReportSchedule {
 public:
  static_assert(Count > 0 && Count <= 16, "Report mask capacity exceeded");
  void begin(uint8_t seed, uint32_t now) {
    started = now;
    offset = (seed % 17) * 17;
    initialized = 0;
    cursor = 0;
  }
  void mark(uint8_t slot, uint32_t now) {
    if (slot < Count) {
      last[slot] = now;
      initialized |= uint16_t(1) << slot;
    }
  }
  bool next(const uint16_t (&periods)[Count], uint32_t now, uint8_t& slot) {
    // A zero period disables that report. Round-robin selection emits at most
    // one metadata packet per pass, including when many deadlines coincide.
    for (uint8_t checked = 0; checked < Count; ++checked) {
      const uint8_t candidate = cursor;
      cursor = (cursor + 1) % Count;
      if (!periods[candidate]) continue;
      const bool seen = initialized & (uint16_t(1) << candidate);
      if (!elapsed(now, seen ? last[candidate] : started,
                   seen ? periods[candidate] : offset + uint32_t(candidate) * 120))
        continue;
      mark(candidate, now);
      slot = candidate;
      return true;
    }
    return false;
  }

 private:
  uint32_t last[Count] = {}, started = 0, offset = 0;
  uint16_t initialized = 0;
  uint8_t cursor = 0;
};
}  // namespace lasergame
