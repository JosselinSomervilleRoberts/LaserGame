#pragma once
#include "protocol.h"
namespace lasergame {
enum DeviceKind : uint8_t { GunKind = 1, FrontKind = 2, BackKind = 3 };
inline bool identityValid(const uint8_t* b, const Mac& self, uint8_t kind) {
  uint8_t check = 0xa7; for (uint8_t i = 0; i < 7; ++i) check ^= b[i];
  return b[0] == 0x4c && b[1] == 0x47 && b[2] == 1 && b[3] == kind &&
    b[4] == self.bytes[5] && b[5] == self.bytes[4] && b[6] == 0 && b[7] == check;
}
inline void encodeIdentity(const Mac& self, uint8_t kind, uint8_t* b) {
  b[0]=0x4c; b[1]=0x47; b[2]=1; b[3]=kind; b[4]=self.bytes[5]; b[5]=self.bytes[4]; b[6]=0;
  b[7]=0xa7; for (uint8_t i=0;i<7;++i) b[7]^=b[i];
}
inline bool identityAbsent(const uint8_t* b) {
  for (uint8_t i=0;i<8;++i) if (b[i] != 0xff && b[i] != 0) return false;
  return true;
}
}
