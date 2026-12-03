#pragma once
#include <ESP8266HTTPClient.h>
#include <ESP8266httpUpdate.h>
#include <EEPROM.h>
#include "settings.h"
#include "storage_commit.h"
#include "power_policy.h"
#include "home_ota.h"
namespace lasergame {
inline bool uploadBlink(uint32_t now,bool failed=false) {
  return !failed&&updateBlue49(now,true);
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
    home=false;
    token=job; strcpy(role,kind); self=id; active=true; started=millis();
    failed=committed=recoverable=false;failureCode=0;failureReports=0;lastFailureReport=0;error="";
    activityPin=ledPin;progressCallback=callback;
    if(activityPin>=0) {pinMode(activityPin,OUTPUT);blueUpdate49().start(activityPin,800);}
    WiFi.mode(WIFI_STA); WiFi.persistent(false);
    WiFi.config(IPAddress(192,168,4,uint8_t(job)),IPAddress(192,168,4,1),IPAddress(255,255,255,0));
    WiFi.setAutoReconnect(false);
    WiFi.begin(("LaserGame-"+String(main)).c_str(),LASERGAME_WIFI_PASSWORD,channel);
  }
  void beginHome(uint8_t main,const RadioReport47& image,const char* kind,uint8_t id,int ledPin=-1,ProgressCallback callback=nullptr){
    home=true;homeImage=image;homeMain=main;
    token=image.packet.value;strcpy(role,kind);self=id;active=true;started=millis();
    failed=committed=recoverable=false;failureCode=0;failureReports=0;error="";
    activityPin=ledPin;progressCallback=callback;
    if(activityPin>=0)blueUpdate49().start(activityPin,800);
    WiFi.persistent(false);WiFi.mode(WIFI_STA);WiFi.setAutoReconnect(false);WiFi.config(0U,0U,0U);
    if(!validReport47(image)||!*LASERGAME_HOME_SSID){failHome(-200,"Home update Wi-Fi is not configured");return;}
    WiFi.begin(LASERGAME_HOME_SSID,LASERGAME_HOME_PASSWORD);
  }
  void service() {
    if (!active) return;
    if(home){serviceHome();return;}
    if (failed) {blueUpdate49().stop();return;}
    if (WiFi.status()!=WL_CONNECTED) {
      if (elapsed(millis(),started,30000)) { blueUpdate49().stop();failed=true;recoverable=true;failureCode=-200;failureReports=3;error="Main update Wi-Fi unavailable"; }
      return;
    }
    // Only maintenance runs here. HTTPUpdate streams into separate OTA staging;
    // gameplay and ESP-NOW are stopped on this board, not the main gun.
    WiFiClient client; client.setTimeout(10000); HTTPClient http;
    const String url="http://192.168.4.1/api/firmware?kind="+String(role)+"&id="+String(self)+"&token="+String(token);
    http.begin(client,url); http.setAuthorization("admin",LASERGAME_PASSWORD); http.setTimeout(10000);
    ESPhttpUpdate.rebootOnUpdate(false); ESPhttpUpdate.setLedPin(-1);
    ESPhttpUpdate.onProgress([this](int done,int size){
      if(activityPin>=0)blueUpdate49().start(activityPin,100);
      if(progressCallback)progressCallback(uint32_t(done),uint32_t(size));
    });
    const auto result=ESPhttpUpdate.update(http);
    http.end();
    if (result==HTTP_UPDATE_OK) {
      committed=true;
      blueUpdate49().stop();
      if(recordFlashResult(token))ESP.restart();
      failed=true;error="Verified image, but job record failed; inspect through USB";Serial.println(error);return;
    }
    failureCode=ESPhttpUpdate.getLastError();
    if(Update.isRunning()&&Update.hasError())Update.end(false);
    failed=true;recoverable=!Update.isRunning()&&!storageGuard().failed;failureReports=3;
    blueUpdate49().stop();
    error="Firmware transfer failed; previous firmware retained";
    Serial.printf("Relay failure %d: %s\n",ESPhttpUpdate.getLastError(),ESPhttpUpdate.getLastErrorString().c_str());
  }
  bool nextFailureReport(uint32_t now,Packet& packet) {
    if(!failed||!failureReports||!elapsed(now,lastFailureReport,250))return false;
    packet=Packet(FlashFailure,token);packet.term=uint32_t(failureCode);
    --failureReports;lastFailureReport=now;return true;
  }
 private:
  bool home=false;uint8_t homeMain=0;RadioReport47 homeImage;
  void failHome(int32_t code,const char* message){
    if(Update.isRunning()&&!committed)Update.end(false);
    failed=true;recoverable=!committed&&!Update.isRunning()&&!storageGuard().failed;
    failureCode=code;failureReports=3;lastFailureReport=0;error=message;blueUpdate49().stop();
  }
  void serviceHome(){
    if(failed)return;
    if(WiFi.status()!=WL_CONNECTED){if(elapsed(millis(),started,30000))failHome(-200,"Home update Wi-Fi unavailable");return;}
    const IPAddress server(homeImage.extra[0],homeImage.extra[1],homeImage.extra[2],homeImage.extra[3]);
    const uint32_t mask=uint32_t(WiFi.subnetMask()),local=uint32_t(WiFi.localIP());
    if(!mask||(uint32_t(server)&mask)!=(local&mask)||uint32_t(server)==local){failHome(-202,"Update server is not on this home subnet");return;}
    const String url="http://"+server.toString()+":"+String(homeImage.packet.session())+"/ota/"+String(token)+"/"+role+"/"+String(self)+
      "?main="+String(homeMain)+"&term="+String(homeImage.packet.term);
    WiFiClient client;client.setTimeout(15000);HTTPClient http;http.setTimeout(15000);
    http.setFollowRedirects(HTTPC_DISABLE_FOLLOW_REDIRECTS);
    http.begin(client,url+"&manifest=1");http.setAuthorization("admin",LASERGAME_PASSWORD);
    if(http.GET()!=200||http.getSize()!=32){http.end();failHome(-203,"Update manifest unavailable");return;}
    const String md5=http.getString();http.end();
    if(md5.length()!=32){failHome(-203,"Invalid update manifest");return;}
    for(uint8_t i=0;i<32;++i)if(hexDigit(md5[i])<0){failHome(-203,"Invalid update digest");return;}
    http.begin(client,url);http.setAuthorization("admin",LASERGAME_PASSWORD);
    const char* headers[]={"x-MD5","X-LaserGame-Firmware"};http.collectHeaders(headers,2);
    const uint32_t size=profileRead32(homeImage.extra+4);
    if(http.GET()!=200||http.getSize()!=int(size)||http.header("x-MD5")!=md5||
       http.header("X-LaserGame-Firmware")!=String(profileRead16(homeImage.extra+8))){http.end();failHome(-204,"Update image identity mismatch");return;}
    if(ESP.getFreeHeap()<10608){http.end();failHome(-205,"Update staging memory unavailable");return;}
    if(!Update.begin(size,U_FLASH)||!Update.setMD5(md5.c_str())){http.end();failHome(-206,"Update staging unavailable");return;}
    blueUpdate49().start(activityPin,100);
    Update.onProgress([this](size_t done,size_t total){if(progressCallback)progressCallback(uint32_t(done),uint32_t(total));});
    const size_t written=Update.writeStream(http.getStream(),15000);http.end();
    if(written!=size||!Update.end()){failHome(-207,"Update transfer or digest verification failed");return;}
    committed=true;blueUpdate49().stop();
    if(recordFlashResult(token))ESP.restart();
    failHome(-208,"Verified image, but job record failed; inspect through USB");
  }
  uint8_t failureReports=0;uint32_t lastFailureReport=0;
  uint8_t self=0;
  int activityPin=-1;
  ProgressCallback progressCallback=nullptr;
  char role[8]={}; uint32_t started=0;
};
}
