#pragma once
#include <ESP8266WiFi.h>
#include <ESPAsyncWebServer.h>
#include <ArduinoOTA.h>
#include "settings.h"
#include "access_point.h"
#include "update_mode.h"
#include "power_policy.h"

namespace lasergame {
class Maintenance {
 public:
  bool enabled = false;
  AsyncWebServer web{80};
  bool begin(const char* role, uint8_t id = 0, uint8_t address = 0, uint8_t main = LASERGAME_HOST_PLAYER, uint8_t channel = 1,int8_t ledPin=-1) {
    if (!passwordConfigured()) { Serial.println("Set config/secrets.h to enable OTA"); return false; }
    WiFi.persistent(false);
    const String hostname = String("lasergame-") + role + "-" + (id ? String(id) : String(ESP.getChipId(), HEX));
    const bool host = !strcmp(role, "gun") && id == main;
    const bool shared = (host && address == 1) || (address >= 20 && address <= 51);
    sharedClient = shared && !host;
    const String ap = shared ? "LaserGame-" + String(main) : hostname;
    if (sharedClient) {
      WiFi.mode(WIFI_STA);
      if (!WiFi.config(IPAddress(192,168,4,address),IPAddress(192,168,4,1),IPAddress(255,255,255,0))) return false;
      WiFi.setAutoReconnect(true);
      WiFi.begin(ap.c_str(), LASERGAME_WIFI_PASSWORD, channel);
    } else {
      WiFi.mode(host && shared ? WIFI_AP_STA : WIFI_AP);
      if (!startAccessPoint(ap, shared ? 4 : 1,channel)) return false;
    }
    wifi_set_sleep_type(NONE_SLEEP_T);
    ArduinoOTA.setHostname(hostname.c_str());
    ArduinoOTA.setPassword(LASERGAME_PASSWORD);
    ArduinoOTA.onStart([this,ledPin]() { uploading = true;blueUpdate49().start(ledPin,100); });
    ArduinoOTA.onEnd([this]() { blueUpdate49().stop();uploading = false; idleAt = millis(); });
    ArduinoOTA.onError([this](ota_error_t error) { blueUpdate49().stop();uploading = false; idleAt = millis(); Serial.printf("OTA error: %u\n", error); });
    const String roleName(role);
    web.on("/", HTTP_GET, [this, hostname, ap, roleName, id, shared](AsyncWebServerRequest* request) {
      if (!authorize(request)) return;
      idleAt = millis();
      request->send(200, "application/json", "{\"mode\":\"maintenance\",\"hostname\":\"" + hostname + "\",\"ap\":\"" + ap +
        "\",\"role\":\"" + roleName + "\",\"id\":" + String(id) + ",\"shared\":" + (shared ? "true" : "false") +
        ",\"ip\":\"" + (sharedClient ? WiFi.localIP() : WiFi.softAPIP()).toString() + "\",\"otaPort\":8266,\"restart\":\"/restart\"}");
    });
    web.on("/restart", HTTP_POST, [this](AsyncWebServerRequest* request) {
      if (!authorize(request)) return;
      if (uploading) { request->send(409, "text/plain", "Upload in progress"); return; }
      if (!request->hasHeader("X-LaserGame-Control") || request->getHeader("X-LaserGame-Control")->value() != "1") {
        request->send(403, "text/plain", "Missing control header"); return;
      }
      request->send(200, "text/plain", "Restarting");
      restartRequested = millis();
    });
    enabled = true; waitingAt = idleAt = millis();
    Serial.printf("Maintenance: %s on %s\n", hostname.c_str(), ap.c_str());
    return true;
  }
  void handle() {
    if (!enabled) return;
    const bool connected = !sharedClient || WiFi.status() == WL_CONNECTED;
    if (maintenanceExpired(millis(),waitingAt,idleAt,connected,uploading)) {blueUpdate49().stop();ESP.restart();}
    if (!connected) {
      return;
    }
    waitingAt = millis();
    if (!ready) { ArduinoOTA.begin(); web.begin(); ready = true; }
    ArduinoOTA.handle();
    if (restartRequested && uint32_t(millis() - restartRequested) >= 200) {blueUpdate49().stop();ESP.restart();}
  }
 private:
  uint32_t restartRequested = 0;
  uint32_t waitingAt = 0;
  uint32_t idleAt = 0;
  bool sharedClient = false, ready = false, uploading = false;
  bool authorize(AsyncWebServerRequest* request) {
    if (request->authenticate("admin", LASERGAME_PASSWORD)) return true;
    request->requestAuthentication(AsyncAuthType::AUTH_BASIC, "LaserGame");
    return false;
  }
};
} // namespace lasergame
lasergame::Maintenance maintenance;
bool maintenanceMode = false;
