#pragma once
#include <ESP8266HTTPClient.h>
#include <ESP8266httpUpdate.h>
#include <EEPROM.h>
#include "settings.h"
#include "storage_commit.h"
namespace lasergame {
inline bool uploadBlink(uint32_t now,bool failed=false) {
  return failed ? now%2000<600 && (now/100)%2 : (now/250)%2;
}
inline bool recordFlashResult(uint32_t token) {
  if(!token||token>0xffffff)return false;
  EEPROM.put(250,token);return lasergame::commitStorage();
}
inline uint32_t lastFlashResult() {
  uint32_t token=0; EEPROM.get(250,token);
  return token && token<=0xffffff ? token : 0;
}
class RelayReceiver {
 public:
  using ProgressCallback=void(*)(uint32_t,uint32_t);
  bool active=false, failed=false;
  bool committed=false,recoverable=false;
  int32_t failureCode=0;
  uint32_t token=0;
  const char* error="";
  void begin(uint8_t main,uint8_t channel,uint32_t job,const char* kind,uint8_t id,int ledPin=-1,ProgressCallback callback=nullptr) {
    token=job; strcpy(role,kind); self=id; active=true; started=millis();
    failed=committed=recoverable=false;failureCode=0;failureReports=0;lastFailureReport=0;error="";
    activityPin=ledPin;progressCallback=callback;
    if(activityPin>=0) {pinMode(activityPin,OUTPUT);digitalWrite(activityPin,HIGH);}
    WiFi.mode(WIFI_STA); WiFi.persistent(false);
    WiFi.config(IPAddress(192,168,4,uint8_t(job)),IPAddress(192,168,4,1),IPAddress(255,255,255,0));
    WiFi.setAutoReconnect(false);
    WiFi.begin(("LaserGame-"+String(main)).c_str(),LASERGAME_WIFI_PASSWORD,channel);
  }
  void service() {
    if (!active) return;
    if(activityPin>=0)digitalWrite(activityPin,uploadBlink(millis(),failed));
    if (failed) return;
    if (WiFi.status()!=WL_CONNECTED) {
      if (elapsed(millis(),started,30000)) { failed=true;recoverable=true;failureCode=-200;failureReports=3;error="Main update Wi-Fi unavailable"; }
      return;
    }
    // Only maintenance runs here. HTTPUpdate streams into separate OTA staging;
    // gameplay and ESP-NOW are stopped on this board, not the main gun.
    WiFiClient client; client.setTimeout(10000); HTTPClient http;
    const String url="http://192.168.4.1/api/firmware?kind="+String(role)+"&id="+String(self)+"&token="+String(token);
    http.begin(client,url); http.setAuthorization("admin",LASERGAME_PASSWORD); http.setTimeout(10000);
    ESPhttpUpdate.rebootOnUpdate(false); ESPhttpUpdate.setLedPin(-1);
    ESPhttpUpdate.onProgress([this](int done,int size){
      if(activityPin>=0)digitalWrite(activityPin,uploadBlink(millis()));
      if(progressCallback)progressCallback(uint32_t(done),uint32_t(size));
    });
    const auto result=ESPhttpUpdate.update(http);
    http.end();
    if (result==HTTP_UPDATE_OK) {
      committed=true;
      if(activityPin>=0)digitalWrite(activityPin,LOW);
      if(recordFlashResult(token))ESP.restart();
      failed=true;error="Verified image, but job record failed; inspect through USB";Serial.println(error);return;
    }
    failureCode=ESPhttpUpdate.getLastError();
    if(Update.isRunning()&&Update.hasError())Update.end(false);
    failed=true;recoverable=!Update.isRunning()&&!storageGuard().failed;failureReports=3;
    error="Firmware transfer failed; previous firmware retained";
    Serial.printf("Relay failure %d: %s\n",ESPhttpUpdate.getLastError(),ESPhttpUpdate.getLastErrorString().c_str());
  }
  bool nextFailureReport(uint32_t now,Packet& packet) {
    if(!failed||!failureReports||!elapsed(now,lastFailureReport,250))return false;
    packet=Packet(FlashFailure,token);packet.term=uint32_t(failureCode);
    --failureReports;lastFailureReport=now;return true;
  }
 private:
  uint8_t failureReports=0;uint32_t lastFailureReport=0;
  uint8_t self=0;
  int activityPin=-1;
  ProgressCallback progressCallback=nullptr;
  char role[8]={}; uint32_t started=0;
};
}
