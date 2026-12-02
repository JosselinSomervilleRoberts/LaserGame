#pragma once
#include <Arduino.h>
#include "firmware_identity.h"
namespace lasergame {
struct InstalledImage {
  uint32_t bytes=0;
  uint64_t fingerprint=0;
  char md5[33]={};
};
inline InstalledImage& installedImage() {static InstalledImage image;return image;}
// Called once during setup, never from a receive/TCP callback or each poll.
inline bool initializeInstalledImage() {
  auto& image=installedImage();const uint32_t bytes=ESP.getSketchSize();
  if(bytes<4096||bytes>900000)return false;
  const String md5=ESP.getSketchMD5();const uint64_t fingerprint=firmwareFingerprint(md5.c_str());
  if(!fingerprint)return false;
  memcpy(image.md5,md5.c_str(),33);image.fingerprint=fingerprint;image.bytes=bytes;
  return true;
}
}
