#pragma once
#include <stdint.h>
namespace lasergame {
// The game API trusts clients on the password-protected arena AP only.
inline bool arenaClient(uint8_t a, uint8_t b, uint8_t c, uint8_t d) {
  return a == 192 && b == 168 && c == 4 && d >= 2 && d <= 254;
}
} // namespace lasergame
