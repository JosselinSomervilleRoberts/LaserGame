#pragma once
#include <ESP8266WiFi.h>
#include <ESP8266WebServer.h>
#include <ArduinoOTA.h>
#include "settings.h"

namespace lasergame {
class Maintenance {
 public:
  bool enabled = false;
  ESP8266WebServer web{80};
  bool begin(const char* role) {
    if (!passwordConfigured()) {
      Serial.println("Set LASERGAME_PASSWORD in config/secrets.h before enabling Wi-Fi maintenance");
      return false;
    }
    WiFi.persistent(false);
    WiFi.mode(WIFI_AP);
    const String hostname = String("lasergame-") + role + "-" + String(ESP.getChipId(), HEX);
    if (!WiFi.softAP(hostname.c_str(), LASERGAME_PASSWORD, 1)) return false;
    ArduinoOTA.setHostname(hostname.c_str());
    ArduinoOTA.setPassword(LASERGAME_PASSWORD);
    ArduinoOTA.onStart([]() { Serial.println("OTA update started; gameplay disabled"); });
    ArduinoOTA.onError([](ota_error_t error) { Serial.printf("OTA error: %u\n", error); });
    ArduinoOTA.begin();
    web.collectHeaders("X-LaserGame-Control");
    web.on("/", HTTP_GET, [this, hostname]() {
      if (!web.authenticate("admin", LASERGAME_PASSWORD)) { web.requestAuthentication(); return; }
      web.send(200, "text/html", String("<!doctype html><meta name='viewport' content='width=device-width'><title>LaserGame maintenance</title><style>body{font:17px system-ui;background:#f4f2ec;color:#202924;max-width:600px;margin:12vh auto;padding:24px}h1{font-size:36px}code{background:#e5e4dc;padding:3px}button{padding:12px 20px;border:0;background:#205a43;color:white;border-radius:6px}</style><p>LaserGame / Maintenance</p><h1>") + hostname + "</h1><p>Gameplay is disabled. Upload the matching firmware with PlatformIO's espota uploader to <code>192.168.4.1</code>. Use the same password for OTA.</p><p>First installation requires USB. Restart without the maintenance gesture to play.</p><button onclick=\"fetch('/restart',{method:'POST',headers:{'X-LaserGame-Control':'1'}}).then(r=>r.text()).then(t=>this.textContent=t)\">Restart device</button>");
    });
    web.on("/restart", HTTP_POST, [this]() {
      if (web.header("X-LaserGame-Control") != "1") { web.send(403, "text/plain", "Missing control header"); return; }
      if (!web.authenticate("admin", LASERGAME_PASSWORD)) { web.requestAuthentication(); return; }
      web.send(200, "text/plain", "Restarting");
      restartRequested = millis();
    });
    web.begin();
    enabled = true;
    Serial.printf("Maintenance AP: %s / 192.168.4.1\n", hostname.c_str());
    return true;
  }
  void handle() {
    if (!enabled) return;
    web.handleClient();
    ArduinoOTA.handle();
    if (restartRequested && uint32_t(millis() - restartRequested) >= 200) ESP.restart();
  }
 private:
  uint32_t restartRequested = 0;
};
} // namespace lasergame
lasergame::Maintenance maintenance;
bool maintenanceMode = false;
