#pragma once
#include <Arduino.h>
#include <ESP8266WiFi.h>
#include <espnow.h>
#include <EEPROM.h>
#include <eagle_soc.h>
#include "protocol.h"
#include "hardware_metadata.h"
#include "radio_reports.h"
#include "access_point.h"
#include "storage_commit.h"

namespace lasergame {
struct Received {
  Mac from;Packet packet;uint8_t extra[kRadioExtraBytes]={};
  Received()=default;Received(const Mac& mac,const Packet& value):from(mac),packet(value){}
};
static_assert(sizeof(Received)<=32,"RX queue RAM budget changed");
class Radio {
 public:
  static constexpr uint8_t kTxPeerCache=6; // Cache, not a limit on the 40-device registry.
  static constexpr uint8_t kTxPerPeer=4; // Allow handshake bursts, not unbounded SDK queues.
  static uint8_t registeredPeerCount(){uint8_t n=0;if(active())for(uint8_t i=0;i<kTxPeerCache;++i)if(esp_now_is_peer_exist(active()->peers[i].bytes))++n;return n;}
  volatile uint32_t malformed = 0, overflow = 0;
  volatile uint32_t received = 0, delivered = 0, deliveryErrors = 0;
  uint32_t sendErrors = 0;
  uint32_t queued = 0;
  bool ready = false;
  Mac factoryMac;
  bool factoryKnown=false,factoryCaptured=false;
  uint8_t channel = kChannel;
  uint32_t tunedAt=0;
  bool begin(const Mac& self, esp_now_recv_cb_t callback) {
    if(!factoryCaptured){
      factoryCaptured=true;
      factoryKnown=factoryMacFromOtp(READ_PERI_REG(0x3ff00050),READ_PERI_REG(0x3ff00054),
                                      READ_PERI_REG(0x3ff0005c),ESP.getChipId(),factoryMac);
    }
    head=tail=0;
    memset(inFlight,0,sizeof(inFlight));
    WiFi.persistent(false);
    const bool apiHost = isGun(self) && passwordConfigured();
    if(isGun(self)&&!armStorageGuard())return false;
    WiFi.mode(apiHost ? WIFI_AP_STA : WIFI_STA);
    WiFi.disconnect();
    wifi_set_sleep_type(NONE_SLEEP_T);
    if (!self.valid() || !wifi_set_macaddr(STATION_IF, const_cast<uint8_t*>(self.bytes))) return false;
    const uint8_t storedChannel = EEPROM.read(248);
    channel = storedChannel >= 1 && storedChannel <= 13 ? storedChannel : kChannel;
    wifi_set_channel(channel);
    // Establish the AP/netif/DHCP service before ESP-NOW initializes. Do not
    // switch the radio mode underneath an already-running ESP-NOW instance.
    if (apiHost && !startAccessPoint("LaserGame-" + String(self.bytes[5]), 4, channel)) return false;
    if (esp_now_init() != 0) return false;
    // ESP8266 AP+STA COMBO transmits from the soft-AP interface. The game
    // identity is the station MAC; force station TX without changing Wi-Fi.
    if (esp_now_set_self_role(isGun(self) ? ESP_NOW_ROLE_CONTROLLER : ESP_NOW_ROLE_COMBO) != 0) {
      esp_now_deinit(); return false;
    }
    active() = this;
    esp_now_register_send_cb([](uint8_t* mac, uint8_t status) {
      if (!active()) return;
      if(mac)for(uint8_t i=0;i<kTxPeerCache;++i)if(active()->peers[i]==Mac(mac)&&active()->inFlight[i]){--active()->inFlight[i];break;}
      if (status == 0) ++active()->delivered;
      else ++active()->deliveryErrors;
    });
    esp_now_register_recv_cb(callback);
    ready = true;
    tunedAt=millis();
    return true;
  }
  void receive(uint8_t* mac, uint8_t* data, uint8_t len) {
    RadioReport report;
    if (!mac || !decodeReport(data,len,report)||
        (extendedReport(report.packet.idMessage)&&
         (report.packet.idMessage==kColorAck||report.packet.idMessage==kColorPreviewReply?!isTarget(Mac(mac)):
          report.packet.idMessage==kHealthReport||ownMetadata(report.packet.idMessage)?
            (!isGun(Mac(mac))&&(!isTarget(Mac(mac))||ownMetadata(report.packet.idMessage)&&targetMetadataSlot(report.packet.idMessage)<0)):!isGun(Mac(mac))))) { ++malformed; return; }
    ++received;
    const uint8_t next = (head + 1) % 32;
    if (next == tail) { ++overflow; return; }
    inbox[head] = Received(Mac(mac),report.packet);memcpy(inbox[head].extra,report.extra,sizeof(report.extra));
    head = next;
  }
  bool pop(Received& result) {
    // ESP8266 receive callbacks run cooperatively; no work here yields.
    if (tail == head) return false;
    result = inbox[tail];
    tail = (tail + 1) % 32;
    return true;
  }
  bool send(const Mac& to, const Packet& packet) {
    return sendBytes(to,reinterpret_cast<const uint8_t*>(&packet),sizeof(packet));
  }
  bool sendReport(const Mac& to,const RadioReport& report){
    if(!validReport(report))return false;uint8_t bytes[24];report.bytes(bytes);return sendBytes(to,bytes,report.size());
  }
  bool sendBytes(const Mac& to,const uint8_t* data,size_t length){
    if(!data||(length!=12&&length!=16&&length!=20&&length!=24))return false;
    const bool broadcast = !memcmp(to.bytes,broadcastBytes,6);
    if (!ready || (!to.valid() && !broadcast)) return false;
    auto* address = const_cast<uint8_t*>(to.bytes);
    // Bound registered peers too: repeated re-pairing must not exhaust the SDK.
    int tracked = -1, oldest = -1;const uint32_t now=millis();
    ++sendClock;
    for (int i = 0; i < kTxPeerCache; ++i) {
      if(inFlight[i]&&elapsed(now,txAt[i],1500))inFlight[i]=0;
      if (peers[i] == to) tracked = i;
      if((!inFlight[i]||elapsed(now,txAt[i],1500))&&(oldest<0||!peers[i].valid()||uint32_t(sendClock-used[i])>uint32_t(sendClock-used[oldest])))oldest=i;
    }
    if (tracked < 0) {
      if(oldest<0){++sendErrors;return false;} // Never evict an in-flight peer.
      tracked = oldest;
      if (peers[tracked].valid() || !memcmp(peers[tracked].bytes,broadcastBytes,6)) esp_now_del_peer(peers[tracked].bytes);
      peers[tracked] = to;
      inFlight[tracked]=0;
    }
    used[tracked] = sendClock;
    if (!esp_now_is_peer_exist(address) && esp_now_add_peer(address, ESP_NOW_ROLE_COMBO, channel, nullptr, 0) != 0) {
      ++sendErrors;
      return false;
    }
    uint8_t copy[24];memcpy(copy,data,length);
    if(inFlight[tracked]>=kTxPerPeer){++sendErrors;return false;}
    if(!inFlight[tracked])txAt[tracked]=now;
    ++inFlight[tracked];
    if (esp_now_send(address,copy,length) != 0) {
      if(inFlight[tracked])--inFlight[tracked];
      ++sendErrors;
      return false;
    }
    ++queued;
    return true;
  }
  void flush(Outbox& out) {
    for (uint8_t i = 0; i < out.count; ++i) send(out.items[i].to, out.items[i].packet);
    out.count = 0;
  }
  void broadcast(const Packet& packet) {
    const uint8_t b[6] = {255,255,255,255,255,255}; send(Mac(b),packet);
  }
  void broadcastReport(const RadioReport& report){const uint8_t b[6]={255,255,255,255,255,255};sendReport(Mac(b),report);}
  void tune(uint8_t next) {
    if (next < 1 || next > 13) return;
    if(next==channel) {
      // An async Wi-Fi scan can move the physical radio without changing our
      // cached channel. Restore it even when the selected channel is unchanged.
      if(wifi_get_channel()!=next) {wifi_set_channel(next);tunedAt=millis();}
      return;
    }
    for (auto& peer : peers) { if (peer.valid()) esp_now_del_peer(peer.bytes); peer = Mac(); }
    memset(inFlight,0,sizeof(inFlight));
    esp_now_del_peer(const_cast<uint8_t*>(broadcastBytes));
    head=tail=0; // Old-channel application echoes cannot establish a fresh link.
    channel = next; wifi_set_channel(next);tunedAt=millis();
    if (EEPROM.read(248) != next) { EEPROM.write(248,next); if(!lasergame::commitStorage())ready=false; }
  }
 private:
  const uint8_t broadcastBytes[6] = {255,255,255,255,255,255};
  static Radio*& active() { static Radio* instance = nullptr; return instance; }
  Received inbox[32];
  volatile uint8_t head = 0, tail = 0;
  Mac peers[kTxPeerCache];
  uint32_t used[kTxPeerCache] = {}, txAt[kTxPeerCache] = {}, sendClock = 0;
  uint8_t inFlight[kTxPeerCache]={};
};
} // namespace lasergame
