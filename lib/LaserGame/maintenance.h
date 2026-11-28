#pragma once
#include <ESP8266WiFi.h>
#include <ESPAsyncWebServer.h>
#include <ArduinoOTA.h>
#include "settings.h"

namespace lasergame {
class Maintenance {
 public:
  bool enabled = false;
  AsyncWebServer web{80};
  bool begin(const char* role) {
    if (!passwordConfigured()) { Serial.println("Set config/secrets.h to enable OTA"); return false; }
    WiFi.persistent(false);
    WiFi.mode(WIFI_AP);
    const String hostname = String("lasergame-") + role + "-" + String(ESP.getChipId(), HEX);
    if (!WiFi.softAP(hostname.c_str(), LASERGAME_PASSWORD, 1)) return false;
    ArduinoOTA.setHostname(hostname.c_str());
    ArduinoOTA.setPassword(LASERGAME_PASSWORD);
    ArduinoOTA.onError([](ota_error_t error) { Serial.printf("OTA error: %u\n", error); });
    ArduinoOTA.begin();
    web.on("/", HTTP_GET, [this, hostname](AsyncWebServerRequest* request) {
      if (!authorize(request)) return;
      request->send(200, "text/html", String("<!doctype html><html lang='en'><meta name='viewport' content='width=device-width'><title>LaserGame maintenance</title><style>:root{color-scheme:dark}body{font:15px system-ui;background:#141415;color:#ededed;max-width:640px;margin:12vh auto;padding:24px}h1{font-size:28px;font-weight:500}p{color:#a1a1a6;line-height:1.7}code{background:#232325;padding:4px}button{font:inherit;padding:12px 20px;border:0;background:#ededed;color:#141415;border-radius:8px}</style><p>LaserGame / Maintenance</p><h1>") + hostname + "</h1><p>Gameplay is off. Upload the matching firmware with espota to <code>192.168.4.1:8266</code>. Use the configured password.</p><p>Restart without the maintenance gesture to resume gameplay.</p><button onclick=\"fetch('/restart',{method:'POST',headers:{'X-LaserGame-Control':'1'}}).then(r=>r.text()).then(t=>this.textContent=t)\">Restart</button></html>");
    });
    web.on("/restart", HTTP_POST, [this](AsyncWebServerRequest* request) {
      if (!authorize(request)) return;
      if (!request->hasHeader("X-LaserGame-Control") || request->getHeader("X-LaserGame-Control")->value() != "1") {
        request->send(403, "text/plain", "Missing control header"); return;
      }
      request->send(200, "text/plain", "Restarting");
      restartRequested = millis();
    });
    web.begin(); enabled = true;
    Serial.printf("Maintenance: %s / 192.168.4.1\n", hostname.c_str());
    return true;
  }
  void handle() {
    if (!enabled) return;
    ArduinoOTA.handle();
    if (restartRequested && uint32_t(millis() - restartRequested) >= 200) ESP.restart();
  }
 private:
  uint32_t restartRequested = 0;
  bool authorize(AsyncWebServerRequest* request) {
    if (request->authenticate("admin", LASERGAME_PASSWORD)) return true;
    request->requestAuthentication(AsyncAuthType::AUTH_BASIC, "LaserGame");
    return false;
  }
};
} // namespace lasergame
lasergame::Maintenance maintenance;
bool maintenanceMode = false;
