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
  bool begin(const char* role, uint8_t id = 0) {
    if (!passwordConfigured()) { Serial.println("Set config/secrets.h to enable OTA"); return false; }
    WiFi.persistent(false);
    WiFi.mode(WIFI_AP);
    const String hostname = String("lasergame-") + role + "-" + (id ? String(id) : String(ESP.getChipId(), HEX));
    if (!WiFi.softAP(hostname.c_str(), LASERGAME_WIFI_PASSWORD, 1)) return false;
    ArduinoOTA.setHostname(hostname.c_str());
    ArduinoOTA.setPassword(LASERGAME_PASSWORD);
    ArduinoOTA.onError([](ota_error_t error) { Serial.printf("OTA error: %u\n", error); });
    ArduinoOTA.begin();
    web.on("/", HTTP_GET, [this, hostname](AsyncWebServerRequest* request) {
      if (!authorize(request)) return;
      request->send(200, "application/json", "{\"mode\":\"maintenance\",\"ap\":\"" + hostname + "\",\"otaPort\":8266,\"restart\":\"/restart\"}");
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
