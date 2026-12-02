#pragma once
#include <stdint.h>
namespace lasergame {
// Hardware-independent defaults; no flash writes or automatic radio sleep.
constexpr uint8_t kTargetLedBrightness = 180;
constexpr uint16_t kArenaBeaconMs = 250;
constexpr uint16_t kHttpIdleSeconds = 15;
static_assert(kArenaBeaconMs >= 100&&kArenaBeaconMs<=60000, "ESP8266 beacon interval range");
static_assert(kHttpIdleSeconds>0&&kTargetLedBrightness>0, "Do not disable timeout or team indicators");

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
