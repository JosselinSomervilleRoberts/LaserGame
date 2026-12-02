#pragma once
#include "local_api.h"
#include "protocol.h"
namespace lasergame {
// A compact build identifier, not authentication. Full MD5 still verifies OTA.
inline uint64_t firmwareFingerprint(const char* md5) {
  if (!md5 || strlen(md5)!=32) return 0;
  uint64_t value=0;
  for(uint8_t i=0;i<32;++i) {
    const int digit=hexDigit(md5[i]);if(digit<0)return 0;
    if(i<16) value|=uint64_t(digit)<<(8*(i/2)+(i%2?0:4));
  }
  return value;
}
struct GunBuildIdentity {
  uint64_t fingerprint=0;
  // The pending probe and its accepted identity are mutually exclusive.
  union{uint32_t at=0;uint32_t probeAt;};
  uint16_t firmware=0;
  uint16_t nonce=0;
  uint32_t mainTerm=0;
  uint8_t attempts=0;
  bool pending=false;
};
}
