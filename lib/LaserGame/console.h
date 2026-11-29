#pragma once
#include <ESPAsyncWebServer.h>
#include "radio.h"
#include "fleet.h"
#include "commands.h"
#include "update_mode.h"
#include "access_point.h"
#include "local_api.h"
#include "http_access.h"
#include <StreamString.h>

namespace lasergame {
struct RadioEvent { Mac from; uint32_t at = 0, value = 0; uint8_t id = 0; uint16_t match = 0; };
struct ApiResult { uint16_t status; String body; };
class Console {
 public:
  Fleet fleet;
  CommandQueue commands;
  bool enabled = false;
  uint16_t currentMatch = 0;
  uint16_t lastMatch = 0;
  uint32_t lastStart = 0;
  bool localEnabled = false;
  void beginLocal(const Mac& self) { localEnabled = self == hostMac() && passwordConfigured(); }
  ApiResult localRequest(const LocalRequest& request) {
    if (!localEnabled) return apiError(503, "USB API disabled on this gun");
    if (strcmp(request.password, LASERGAME_PASSWORD)) return apiError(401, "Incorrect API password");
    if (!strcmp(request.method, "GET") && !strcmp(request.path, "/api/devices") && !*request.body) {
      const uint32_t capacity = snapshotCapacity();
      if (ESP.getFreeHeap() < capacity + 10000) return apiError(503, "Host memory low");
      StreamString output;
      if (!output.reserve(capacity)) return apiError(503, "Host memory low");
      writeSnapshot(output);
      return {200, output};
    }
    if (strcmp(request.method, "POST")) return apiError(404, "Not found");
    FormFields fields;
    if (!parseForm(request.body, fields)) return apiError(400, "Invalid request");
    if (!strcmp(request.path, "/api/control")) return controlAction(fields.get("player"), fields.get("action"));
    if (!strcmp(request.path, "/api/match")) return matchAction(fields.get("action"));
    if (!strcmp(request.path, "/api/maintenance")) return maintenanceAction(fields.get("kind"), fields.get("id"));
    return apiError(404, "Not found");
  }
  void end() { server.end(); enabled = false; localEnabled = false; }
  bool begin(const Mac& self) {
    if (self != hostMac() || !passwordConfigured()) return false;
    const String ssid = "LaserGame-" + String(LASERGAME_HOST_PLAYER);
    if (WiFi.getMode() != WIFI_AP_STA || !WiFi.softAPDhcpServer().isRunning() || WiFi.softAPIP() != IPAddress(192,168,4,1)) {
      Serial.println("API error: AP/DHCP service not ready"); return false;
    }
    host = self;
    server.on("/", HTTP_GET, [this](AsyncWebServerRequest* request) {
      if (!authorize(request)) return;
      request->send(200, "application/json", "{\"apiVersion\":1,\"protocol\":4,\"authMode\":\"wifi\",\"devices\":\"/api/devices\",\"controls\":\"/api/control\",\"matches\":\"/api/match\",\"maintenance\":\"/api/maintenance\"}");
    });
    server.on("/api/devices", HTTP_GET, [this](AsyncWebServerRequest* request) {
      if (!authorize(request)) return;
      const uint32_t capacity = snapshotCapacity();
      if (ESP.getFreeHeap() < capacity + 10000) { request->send(503, "text/plain", "Host memory low"); return; }
      auto* response = request->beginResponseStream("application/json", capacity);
      writeSnapshot(*response);
      response->addHeader("Cache-Control", "no-store");
      response->addHeader("Connection", "close");
      request->send(response);
    });
    server.on("/api/control", HTTP_POST, [this](AsyncWebServerRequest* request) { httpControl(request, 0); });
    server.on("/api/match", HTTP_POST, [this](AsyncWebServerRequest* request) { httpControl(request, 1); });
    server.on("/api/maintenance", HTTP_POST, [this](AsyncWebServerRequest* request) { httpControl(request, 2); });
    server.onNotFound([this](AsyncWebServerRequest* request) {
      if (authorize(request)) request->send(404, "text/plain", "Not found");
    });
    server.begin(); enabled = true;
    Serial.printf("Game API: %s / http://192.168.4.1 (Wi-Fi access)\n", ssid.c_str());
    return true;
  }
  void observe(const Received& event, uint32_t now) {
    fleet.receive(event.from, event.packet, now);
    if (event.packet.idMessage == MaintenanceReply && event.from == updateDevice &&
        event.packet.reserved[0] == kProtocolVersion && (event.packet.value >> 8) == updateToken) updateStatus = event.packet.value & 255;
    const auto* reported = fleet.find(event.from);
    if (event.packet.idMessage == Telemetry && reported && isGun(event.from) &&
        reported->protocol == kProtocolVersion && reported->match && (reported->status & (1 << 10))) lastMatch = reported->match;
    if (!enabled || event.packet.idMessage == Ping || event.packet.idMessage == Pong ||
        (event.packet.idMessage >= Telemetry && event.packet.idMessage <= Capabilities && event.packet.idMessage != KillCredit)) return;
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
  Mac updateDevice;
  uint32_t updateToken = 0, updateAt = 0;
  uint8_t updateStatus = 0;
  bool updateTransition() const {
    return updateToken && (updateStatus == 0 || updateStatus == UpdateAccepted) && !elapsed(millis(), updateAt, 6000);
  }
  bool authorize(AsyncWebServerRequest* request) {
    const IPAddress peer = request->client()->remoteIP();
    if (arenaClient(peer[0], peer[1], peer[2], peer[3])) return true;
    request->send(403, "text/plain", "Join the host gun Wi-Fi first");
    return false;
  }
  uint32_t snapshotCapacity() const {
    uint32_t capacity = 1024 + uint32_t(eventCount) * 128;
    for (const auto& device : fleet.devices) if (device.seen) capacity += 640;
    return capacity;
  }
  static ApiResult apiError(uint16_t status, const char* message) {
    return {status, String("{\"error\":{\"code\":\"API_ERROR\",\"message\":\"") + message + "\"}}"};
  }
  static String macString(const Mac& mac) {
    char text[18];
    snprintf(text, sizeof(text), "%02x:%02x:%02x:%02x:%02x:%02x",
             mac.bytes[0],mac.bytes[1],mac.bytes[2],mac.bytes[3],mac.bytes[4],mac.bytes[5]);
    return String(text);
  }
  void writeSnapshot(Print& json) const {
    const uint32_t now = millis();
    json.print("{\"apiVersion\":1,\"firmware\":\"3.5\",\"authMode\":\"wifi\",\"usbApiVersion\":1,\"ap\":{\"ip\":\"" + WiFi.softAPIP().toString() +
      "\",\"dhcp\":" + (WiFi.softAPDhcpServer().isRunning()?"true":"false") + ",\"clients\":" + String(WiFi.softAPgetStationNum()) +
      "},\"demo\":false,\"hostPlayer\":" + String(LASERGAME_HOST_PLAYER) +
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
        ",\"updateReady\":" + (((device.capabilities & 3) == 3 && !elapsed(now, device.capabilitiesAt, 4000)) ? "true" : "false") +
        ",\"sharedUpdateReady\":" + ((device.capabilities == 7 && !elapsed(now, device.capabilitiesAt, 4000)) ? "true" : "false") +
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
    json.print("],\"update\":");
    if (updateToken) {
      const String kind = isGun(updateDevice) ? "gun" : "target";
      const char* state = updateStatus == UpdateAccepted ? "accepted" : updateStatus == UpdateBusy ? "busy" :
                          updateStatus == UpdateDisabled ? "disabled" : elapsed(now, updateAt, 6000) ? "timeout" : "queued";
      json.print("{\"token\":" + String(updateToken) + ",\"state\":\"" + state + "\",\"kind\":\"" + kind +
                 "\",\"id\":" + String(updateDevice.bytes[5]) + ",\"ap\":\"lasergame-" + kind + "-" + String(updateDevice.bytes[5]) + "\"}");
    } else json.print("null");
    json.print('}');
  }
  void httpControl(AsyncWebServerRequest* request, uint8_t route) {
    if (!authorize(request)) return;
    if (!request->hasHeader("X-LaserGame-Control") || request->getHeader("X-LaserGame-Control")->value() != "1") {
      request->send(403, "text/plain", "Missing control header"); return;
    }
    if (request->contentLength() > 256) { request->send(400, "text/plain", "Invalid request"); return; }
    const auto param = [request](const char* key) -> String {
      return request->hasParam(key, true) ? request->getParam(key, true)->value() : String();
    };
    const String action = param("action"), player = param("player"), kind = param("kind"), id = param("id");
    const ApiResult result = route == 0 ? controlAction(player.c_str(), action.c_str()) :
      route == 1 ? matchAction(action.c_str()) : maintenanceAction(kind.c_str(), id.c_str());
    request->send(result.status, "application/json", result.body);
  }
  ApiResult maintenanceAction(const char* kindText, const char* idText) {
    if (!kindText || !idText) return apiError(400, "Invalid device");
    uint8_t id;
    const String kind = kindText;
    if (!parseDeviceId(idText, id) ||
        (kind != "gun" && kind != "target") || (kind == "gun" && id > kPlayers)) {
      return apiError(400, "Invalid device");
    }
    Mac mac = gunMac(id);
    if (kind == "target") mac.bytes[4] = 0x50;
    const auto* device = fleet.find(mac);
    if (!device || !device->online(millis()) || device->protocol != kProtocolVersion) {
      return apiError(409, "Device offline or outdated");
    }
    if ((device->capabilities & 3) != 3 || elapsed(millis(), device->capabilitiesAt, 4000)) {
      return apiError(409, "Remote update unavailable: install current firmware and configure its OTA password first");
    }
    if (fleet.anyPlaying(millis())) return apiError(409, "Stop the match before updating");
    if (updateToken && !updateStatus && !elapsed(millis(), updateAt, 6000)) {
      return apiError(409, "Update request pending");
    }
    const bool shared = device->capabilities == 7;
    const uint8_t address = maintenanceAddress(uint8_t(device - fleet.devices), mac == hostMac());
    const uint32_t token = shared ? ((os_random() & 0xffff00) | address) : ((os_random() & 0xffffff) | 1);
    if (!commands.addDevice(mac, Packet(EnterMaintenance, token), millis())) {
      return apiError(409, "Command pending");
    }
    updateDevice = mac; updateToken = token; updateAt = millis(); updateStatus = 0;
    return {202, "{\"token\":" + String(token) + ",\"kind\":\"" + kind +
      "\",\"id\":" + String(id) + ",\"shared\":" + (shared ? "true" : "false") +
      ",\"ip\":\"192.168.4." + String(shared ? address : 1) + "\",\"ap\":\"" +
      (shared ? "LaserGame-" + String(LASERGAME_HOST_PLAYER) : "lasergame-" + kind + "-" + String(id)) + "\"}"};
  }
  ApiResult controlAction(const char* playerText, const char* actionText) {
    if (!playerText || !actionText) return apiError(400, "Invalid request");
    uint8_t player;
    if (!parsePlayer(playerText, player)) return apiError(400, "Invalid player");
    const String action = actionText;
    const bool start = action == "start";
    if (start && updateTransition()) return apiError(409, "Device is entering update mode");
    Packet packet;
    if (start) packet = Packet(Game, 1).inSession(matchForStart(millis()));
    else if (action == "stop") {
      const auto* device = fleet.find(gunMac(player));
      packet = Packet(Game, 2).inSession(device ? device->match : 0);
    } else if (action == "lights-on") packet = Packet(LightsRule, 1);
    else if (action == "lights-off") packet = Packet(LightsRule, 0);
    else return apiError(400, "Unknown action");
    if (!fleet.canControl(gunMac(player), millis(), start)) return apiError(409, "Gun not ready");
    if (!commands.add(player, packet, millis())) return apiError(409, "Command pending");
    return {202, "{\"queued\":true,\"player\":" + String(player) +
      ",\"action\":\"" + action + "\",\"match\":" + String(packet.session()) + "}"};
  }
  ApiResult matchAction(const char* actionText) {
    if (!actionText) return apiError(400, "Invalid request");
    const String action = actionText;
    const bool start = action == "start";
    if (start && updateTransition()) return apiError(409, "Device is entering update mode");
    if (!start && action != "stop") return apiError(400, "Unknown action");
    if (start && fleet.runningMatch(millis())) return apiError(409, "Stop the current match first");
    uint8_t selected[kPlayers], count = 0;
    for (uint8_t player = 1; player <= kPlayers; ++player) {
      const auto* device = fleet.find(gunMac(player));
      if (!device || !fleet.canControl(gunMac(player), millis(), start) || (!start && !(device->status & (1 << 10)))) continue;
      if (commands.items[player - 1].remaining) return apiError(409, "Command pending");
      selected[count++] = player;
    }
    if (!count) return apiError(409, "No eligible guns");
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
    return {202, "{\"queued\":true,\"action\":\"" + action +
                  "\",\"match\":" + String(session) + ",\"players\":" + ids + "}"};
  }
};
} // namespace lasergame
