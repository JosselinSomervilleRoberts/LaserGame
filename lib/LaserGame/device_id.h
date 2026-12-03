#pragma once
#include <stddef.h>
#include <stdint.h>

namespace lasergame {
inline bool parseDeviceId(const char* text, uint8_t& id) {
  if (!text || !*text) return false;
  uint16_t value = 0;
  size_t length = 0;
  for (; text[length]; ++length) {
    if (length >= 3 || text[length] < '0' || text[length] > '9') return false;
    value = value * 10 + (text[length] - '0');
  }
  if (!value || value > 254 || (length > 1 && text[0] == '0')) return false;
  id = value;
  return true;
}
}
