#pragma once
#include <stdint.h>
#ifdef ARDUINO
#include <Arduino.h>
#include <Ticker.h>
#endif
namespace lasergame {
// Hardware-independent defaults; no flash writes or automatic radio sleep.
constexpr uint8_t kTargetLedBrightness = 180;
constexpr uint16_t kArenaBeaconMs = 250;
constexpr uint16_t kHttpIdleSeconds = 15;
constexpr uint32_t kLowPowerHeartbeat=2500,kLowPowerTimeout=8000,
                   kLowPowerPresence=3000,kLowPowerHealth=30000;
static_assert(kArenaBeaconMs >= 100&&kArenaBeaconMs<=60000, "ESP8266 beacon interval range");
static_assert(kHttpIdleSeconds>0&&kTargetLedBrightness>0, "Do not disable timeout or team indicators");
struct WakeHold {
  uint32_t started=0;bool holding=false,fired=false;
  bool poll(bool asleep,bool blue,bool black,uint32_t now){
    if(fired){if(!blue&&!black)holding=fired=false;return false;}
    if(!blue||!black){holding=fired=false;return false;}
    if(!asleep){if(holding)fired=true;return false;}
    if(!holding){holding=true;started=now;}
    if(uint32_t(now-started)<2000)return false;
    fired=true;return true;
  }
  bool consumed()const{return holding||fired;}
  uint8_t progress(uint32_t now)const{
    const uint32_t age=now-started;
    return !holding?0:fired||age>=2000?80:uint8_t(age*80/2000);
  }
};
struct DispatchReadFence {
  uint32_t at=0;bool waiting=false;
  void busy(uint32_t now){at=now;waiting=true;}
  void clear(){waiting=false;}
  bool active(uint32_t now)const{return waiting&&uint32_t(now-at)<1000;}
};
static_assert(sizeof(DispatchReadFence)<=8,"Dispatch fence RAM grew");
inline bool pairingGreen(uint32_t now,bool finalized,bool connecting){
  return finalized||(connecting&&((now/140)%2));
}
inline bool updateBlue(uint32_t now,bool receiving,bool joining=false){
  // Blue never means paired. Fast: image reception; slow: update Wi-Fi join.
  return receiving?bool((now/100)%2):joining?bool((now/800)%2):false;
}
#ifdef ARDUINO
// OTA blocks the sketch loop; chunk callbacks can alias a timestamp blink.
// Only this tiny GPIO timer runs during updates, with no radio/flash/UI work.
class UpdateBlueTicker {
 public:
  void idle(int8_t selected,bool on){
    if(idlePin>=0&&idlePin!=selected&&pin!=idlePin)digitalWrite(idlePin,LOW);
    idlePin=selected;idleOn=on;
    if(pin<0&&idlePin>=0)digitalWrite(idlePin,idleOn);
  }
  void start(int8_t selected,uint16_t interval){
    if(selected<0)return;
    if(pin==selected&&halfPeriod==interval)return;
    stop();pin=selected;halfPeriod=interval;level=false;digitalWrite(pin,LOW);
    ticker.attach_ms(interval,[this](){level=!level;digitalWrite(pin,level);});
  }
  void stop(){
    if(pin>=0){ticker.detach();digitalWrite(pin,LOW);pin=-1;halfPeriod=0;}
    if(idlePin>=0)digitalWrite(idlePin,idleOn);
  }
 private:
  Ticker ticker;int8_t pin=-1,idlePin=-1;uint16_t halfPeriod=0;bool level=false,idleOn=false;
};
inline UpdateBlueTicker& blueUpdate(){static UpdateBlueTicker indicator;return indicator;}
#endif
inline bool targetLedFrameDue(uint32_t now,uint32_t lastFrame,uint32_t lastIr){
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
