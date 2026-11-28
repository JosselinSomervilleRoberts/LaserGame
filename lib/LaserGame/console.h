#pragma once
#include <ESPAsyncWebServer.h>
#include "radio.h"
#include "fleet.h"
#include "commands.h"
#include "dashboard.h"

namespace lasergame {
struct RadioEvent { Mac from; uint32_t at = 0, value = 0; uint8_t id = 0; uint16_t match = 0; };
class Console {
 public:
  Fleet fleet;
  CommandQueue commands;
  bool enabled = false;
  uint16_t currentMatch = 0;
  uint16_t lastMatch = 0;
  uint32_t lastStart = 0;
  bool begin(const Mac& self) {
    if (self != hostMac() || !passwordConfigured()) return false;
    WiFi.mode(WIFI_AP_STA);
    const String ssid = "LaserGame-" + String(LASERGAME_HOST_PLAYER);
    if (!WiFi.softAP(ssid.c_str(), LASERGAME_PASSWORD, kChannel, false, 2)) return false;
    host = self;
    server.on("/", HTTP_GET, [this](AsyncWebServerRequest* request) {
      if (!authorize(request)) return;
      auto* response = request->beginResponse_P(200, "text/html", kDashboard);
      response->addHeader("Cache-Control", "no-store");
      request->send(response);
    });
    server.on("/api/devices", HTTP_GET, [this](AsyncWebServerRequest* request) {
      if (!authorize(request)) return;
      uint32_t capacity = 1024 + uint32_t(eventCount) * 128;
      for (const auto& device : fleet.devices) if (device.seen) capacity += 420;
      if (ESP.getFreeHeap() < capacity + 10000) { request->send(503, "text/plain", "Host memory low"); return; }
      auto* response = request->beginResponseStream("application/json", capacity);
      writeSnapshot(*response);
      response->addHeader("Cache-Control", "no-store");
      response->addHeader("Connection", "close");
      request->send(response);
    });
    server.on("/api/control", HTTP_POST, [this](AsyncWebServerRequest* request) { control(request); });
    server.on("/api/match", HTTP_POST, [this](AsyncWebServerRequest* request) { matchControl(request); });
    server.onNotFound([this](AsyncWebServerRequest* request) {
      if (authorize(request)) request->send(404, "text/plain", "Not found");
    });
    server.begin(); enabled = true;
    Serial.printf("Dashboard: %s / http://192.168.4.1 (admin)\n", ssid.c_str());
    return true;
  }
  void observe(const Received& event, uint32_t now) {
    fleet.receive(event.from, event.packet, now);
    const auto* reported = fleet.find(event.from);
    if (event.packet.idMessage == Telemetry && reported && isGun(event.from) &&
        reported->protocol == kProtocolVersion && reported->match && (reported->status & (1 << 10))) lastMatch = reported->match;
    if (!enabled || event.packet.idMessage == Ping || event.packet.idMessage == Pong ||
        (event.packet.idMessage >= Telemetry && event.packet.idMessage <= Uptime && event.packet.idMessage != KillCredit)) return;
    if (event.packet.idMessage == KillCredit) {
      for (int i = 0; i < eventCount; ++i) {
        const auto& previous = events[(eventHead + 20 - 1 - i) % 20];
        if (previous.from == event.from && previous.id == KillCredit && previous.value == event.packet.value && previous.match == event.packet.session()) return;
      }
    }
    events[eventHead] = {event.from, now, event.packet.value, event.packet.idMessage, event.packet.session()};
    eventHead = (eventHead + 1) % 20;
    if (eventCount < 20) ++eventCount;
  }
  bool next(uint32_t now, Outgoing& outgoing) { return commands.next(now, outgoing); }
  uint16_t matchForStart(uint32_t now) {
    const uint16_t running = fleet.runningMatch(now);
    if (running) currentMatch = running;
    else if (!currentMatch || elapsed(now, lastStart, 10000)) {
      uint16_t next;
      bool used;
      do {
        next = uint16_t(os_random());
        used = !next || next == currentMatch;
        for (const auto& device : fleet.devices) used = used || (device.seen && device.match == next);
      } while (used);
      currentMatch = next;
    }
    lastStart = now;
    lastMatch = currentMatch;
    return currentMatch;
  }
  void metrics(const Radio& radio, uint32_t gap) {
    rx = radio.received; queued = radio.queued; delivered = radio.delivered;
    sendErrors = radio.sendErrors; deliveryErrors = radio.deliveryErrors;
    invalid = radio.malformed; overflow = radio.overflow; serviceGap = gap;
  }
 private:
  AsyncWebServer server{80};
  Mac host;
  RadioEvent events[20];
  uint8_t eventHead = 0, eventCount = 0;
  uint32_t rx = 0, queued = 0, delivered = 0, sendErrors = 0, deliveryErrors = 0;
  uint32_t invalid = 0, overflow = 0, serviceGap = 0;
  bool authorize(AsyncWebServerRequest* request) {
    if (request->authenticate("admin", LASERGAME_PASSWORD)) return true;
    request->requestAuthentication(AsyncAuthType::AUTH_BASIC, "LaserGame");
    return false;
  }
  static String macString(const Mac& mac) {
    char text[18];
    snprintf(text, sizeof(text), "%02x:%02x:%02x:%02x:%02x:%02x",
             mac.bytes[0],mac.bytes[1],mac.bytes[2],mac.bytes[3],mac.bytes[4],mac.bytes[5]);
    return String(text);
  }
  void writeSnapshot(Print& json) const {
    const uint32_t now = millis();
    json.print("{\"demo\":false,\"hostPlayer\":" + String(LASERGAME_HOST_PLAYER) +
      ",\"protocol\":4,\"match\":" + String(fleet.runningMatch(now) ? fleet.runningMatch(now) : lastMatch) +
      ",\"uptime\":" + String(now / 1000) + ",\"heap\":" + String(ESP.getFreeHeap()) +
      ",\"rx\":" + String(rx) + ",\"queued\":" + String(queued) + ",\"delivered\":" + String(delivered) +
      ",\"sendErrors\":" + String(sendErrors) + ",\"deliveryErrors\":" + String(deliveryErrors) +
      ",\"malformed\":" + String(invalid) + ",\"overflow\":" + String(overflow) +
      ",\"serviceGap\":" + String(serviceGap) + ",\"registryDrops\":" + String(fleet.dropped) + ",\"devices\":[");
    bool first = true;
    for (const auto& device : fleet.devices) {
      if (!device.seen) continue;
      if (!first) json.print(',');
      first = false;
      const bool gun = isGun(device.mac), fresh = device.statusFresh(now);
      const bool diagnosticsFresh = device.hasDiagnostics && !elapsed(now, device.diagnosticsAt, 4000);
      const bool resourcesFresh = device.hasResources && !elapsed(now, device.resourcesAt, 4000);
      const bool uptimeFresh = device.hasUptime && !elapsed(now, device.uptimeAt, 4000);
      const uint32_t value = device.status;
      json.print("{\"mac\":\"" + macString(device.mac) + "\",\"kind\":\"" + (gun ? "gun" : "target") +
        "\",\"id\":" + String(device.mac.bytes[5]) + ",\"online\":" + (device.online(now) ? "true" : "false") +
        ",\"age\":" + String(uint32_t(now - device.lastSeen) / 1000) + ",\"hue\":" + String(uint8_t(value)) +
        ",\"protocol\":" + String(device.protocol) + ",\"match\":" + String(device.match) +
        ",\"statusFresh\":" + (fresh ? "true" : "false") +
        ",\"uptime\":" + (uptimeFresh ? String(device.uptime) : "null") +
        ",\"rx\":" + (diagnosticsFresh ? String(device.rx) : "null") +
        ",\"drops\":" + (diagnosticsFresh ? String(device.drops) : "null") +
        ",\"heap\":" + (resourcesFresh ? String(device.heap) : "null") +
        ",\"gap\":" + (resourcesFresh ? String(device.gap) : "null"));
      if (gun) {
        json.print(",\"front\":" + String(fresh && (value & (1 << 8))) + ",\"back\":" + String(fresh && (value & (1 << 9))) +
          ",\"playing\":" + String(fresh && (value & (1 << 10))) + ",\"alive\":" + String(fresh && (value & (1 << 11))) +
          ",\"lights\":" + String(bool(value & (1 << 12))) + ",\"ammo\":" + (fresh ? String((value >> 16) & 255) : "null") +
          ",\"respawns\":" + (fresh ? String(value >> 24) : "null") + ",\"score\":" + (device.scoreKnown() ? String(device.score) : "null") +
          ",\"kills\":" + (device.scoreKnown() ? String(device.kills) : "null") +
          ",\"deaths\":" + (device.scoreKnown() ? String(device.deaths) : "null") +
          ",\"scoreFresh\":" + (device.scoreFresh(now) ? "true" : "false"));
      } else {
        json.print(",\"linked\":" + String(fresh && (value & (1 << 8))) + ",\"position\":\"" +
          (value & (1 << 9) ? "Back" : "Front") + "\",\"paired\":" + String(bool(value & (1 << 10))) +
          ",\"gun\":" + String((value >> 16) & 255));
      }
      json.print('}');
    }
    json.print("],\"events\":[");
    for (int i = 0; i < eventCount; ++i) {
      if (i) json.print(',');
      const auto& event = events[(eventHead + 20 - 1 - i) % 20];
      json.print("{\"at\":" + String(event.at) + ",\"from\":\"" + macString(event.from) +
              "\",\"id\":" + String(event.id) + ",\"match\":" + String(event.match) + ",\"value\":" + String(event.value) + '}');
    }
    json.print("]}");
  }
  void control(AsyncWebServerRequest* request) {
    if (!authorize(request)) return;
    if (!request->hasHeader("X-LaserGame-Control") || request->getHeader("X-LaserGame-Control")->value() != "1") {
      request->send(403, "text/plain", "Missing control header"); return;
    }
    if (request->contentLength() > 256 || !request->hasParam("player", true) || !request->hasParam("action", true)) {
      request->send(400, "text/plain", "Invalid request"); return;
    }
    uint8_t player;
    if (!parsePlayer(request->getParam("player", true)->value().c_str(), player)) {
      request->send(400, "text/plain", "Invalid player"); return;
    }
    const String action = request->getParam("action", true)->value();
    const bool start = action == "start";
    Packet packet;
    if (start) packet = Packet(Game, 1).inSession(matchForStart(millis()));
    else if (action == "stop") {
      const auto* device = fleet.find(gunMac(player));
      packet = Packet(Game, 2).inSession(device ? device->match : 0);
    } else if (action == "lights-on") packet = Packet(LightsRule, 1);
    else if (action == "lights-off") packet = Packet(LightsRule, 0);
    else { request->send(400, "text/plain", "Unknown action"); return; }
    if (!fleet.canControl(gunMac(player), millis(), start)) { request->send(409, "text/plain", "Gun not ready"); return; }
    if (!commands.add(player, packet, millis())) { request->send(409, "text/plain", "Command pending"); return; }
    request->send(202, "application/json", "{\"queued\":true,\"player\":" + String(player) +
      ",\"action\":\"" + action + "\",\"match\":" + String(packet.session()) + "}");
  }
  void matchControl(AsyncWebServerRequest* request) {
    if (!authorize(request)) return;
    if (!request->hasHeader("X-LaserGame-Control") || request->getHeader("X-LaserGame-Control")->value() != "1") {
      request->send(403, "text/plain", "Missing control header"); return;
    }
    if (request->contentLength() > 256 || !request->hasParam("action", true)) {
      request->send(400, "text/plain", "Invalid request"); return;
    }
    const String action = request->getParam("action", true)->value();
    const bool start = action == "start";
    if (!start && action != "stop") { request->send(400, "text/plain", "Unknown action"); return; }
    if (start && fleet.runningMatch(millis())) { request->send(409, "text/plain", "Stop the current match first"); return; }
    uint8_t selected[kPlayers], count = 0;
    for (uint8_t player = 1; player <= kPlayers; ++player) {
      const auto* device = fleet.find(gunMac(player));
      if (!device || !fleet.canControl(gunMac(player), millis(), start) || (!start && !(device->status & (1 << 10)))) continue;
      if (commands.items[player - 1].remaining) { request->send(409, "text/plain", "Command pending"); return; }
      selected[count++] = player;
    }
    if (!count) { request->send(409, "text/plain", "No eligible guns"); return; }
    if (start) currentMatch = 0;
    const uint16_t session = start ? matchForStart(millis()) : 0;
    String ids = "[";
    for (uint8_t i = 0; i < count; ++i) {
      const uint8_t player = selected[i];
      const auto* device = fleet.find(gunMac(player));
      commands.add(player, Packet(Game, start ? 1 : 2).inSession(start ? session : device->match), millis());
      if (i) ids += ',';
      ids += String(player);
    }
    ids += ']';
    if (!start) currentMatch = 0;
    request->send(202, "application/json", "{\"queued\":true,\"action\":\"" + action +
                  "\",\"match\":" + String(session) + ",\"players\":" + ids + "}");
  }
};
} // namespace lasergame
