#pragma once
#include <stdint.h>
namespace lasergame {
// Hardware-independent defaults; no flash writes or automatic radio sleep.
constexpr uint8_t kTargetLedBrightness = 180;
constexpr uint16_t kArenaBeaconMs = 250;
constexpr uint16_t kHttpIdleSeconds = 15;
static_assert(kArenaBeaconMs >= 100&&kArenaBeaconMs<=60000, "ESP8266 beacon interval range");
static_assert(kHttpIdleSeconds>0&&kTargetLedBrightness>0, "Do not disable timeout or team indicators");
struct DispatchReadFence49 {
  uint32_t at=0;bool waiting=false;
  void busy(uint32_t now){at=now;waiting=true;}
  void clear(){waiting=false;}
  bool active(uint32_t now)const{return waiting&&uint32_t(now-at)<1000;}
};
static_assert(sizeof(DispatchReadFence49)<=8,"Dispatch fence RAM grew");
inline bool targetLedFrameDue49(uint32_t now,uint32_t lastFrame,uint32_t lastIr){
  // Normal NEC gaps get priority. Continuous noise cannot freeze a nine-pixel
  // (~270-us) LED frame forever; animation position is computed from time.
  return uint32_t(now-lastFrame)>=50&&(uint32_t(now-lastIr)>=20||uint32_t(now-lastFrame)>=100);
}

template<class Client>
inline void boundApiClient(Client* client){
  if(!client)return;
  client->setNoDelay(true);
  // The native timer runs even with a full send window, unlike response _ack.
  // ESPAsyncTCP updates its RX activity on ACKs too: long, progressing images
  // remain connected. Preserve the existing native ACK timeout.
  client->setRxTimeout(kHttpIdleSeconds);
}
}
