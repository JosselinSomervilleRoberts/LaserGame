#pragma once
#include <ESP8266HTTPClient.h>
#include <ESP8266httpUpdate.h>
#include <EEPROM.h>
#include "settings.h"
namespace lasergame {
inline void recordFlashResult(uint32_t token) {
  EEPROM.put(250,token); EEPROM.commit();
}
inline uint32_t lastFlashResult() {
  uint32_t token=0; EEPROM.get(250,token);
  return token && token<=0xffffff ? token : 0;
}
class RelayReceiver {
 public:
  bool active=false, failed=false;
  uint32_t token=0;
  const char* error="";
  void begin(uint8_t main,uint8_t channel,uint32_t job,const char* kind,uint8_t id) {
    token=job; strcpy(role,kind); self=id; active=true; started=millis();
    WiFi.mode(WIFI_STA); WiFi.persistent(false);
    WiFi.config(IPAddress(192,168,4,uint8_t(job)),IPAddress(192,168,4,1),IPAddress(255,255,255,0));
    WiFi.setAutoReconnect(false);
    WiFi.begin(("LaserGame-"+String(main)).c_str(),LASERGAME_WIFI_PASSWORD,channel);
  }
  void service() {
    if (!active || failed) return;
    if (WiFi.status()!=WL_CONNECTED) {
      if (elapsed(millis(),started,30000)) { failed=true; error="Main update Wi-Fi unavailable"; }
      return;
    }
    // Only maintenance runs here. HTTPUpdate streams into separate OTA staging;
    // gameplay and ESP-NOW are stopped on this board, not the main gun.
    WiFiClient client; HTTPClient http;
    const String url="http://192.168.4.1/api/firmware?kind="+String(role)+"&id="+String(self)+"&token="+String(token);
    http.begin(client,url); http.setAuthorization("admin",LASERGAME_PASSWORD); http.setTimeout(10000);
    ESPhttpUpdate.rebootOnUpdate(false); ESPhttpUpdate.setLedPin(-1);
    const auto result=ESPhttpUpdate.update(http);
    http.end();
    if (result==HTTP_UPDATE_OK) { recordFlashResult(token); ESP.restart(); }
    failed=true; error="Firmware transfer failed; power cycle to retry, or use USB recovery";
    Serial.printf("Relay failure %d: %s\n",ESPhttpUpdate.getLastError(),ESPhttpUpdate.getLastErrorString().c_str());
  }
 private:
  uint8_t self=0;
  char role[8]={}; uint32_t started=0;
};
}
