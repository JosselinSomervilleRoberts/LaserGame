#include <Arduino.h>
#include <ESP8266WebServer.h>
#include <radio.h>
#include <fleet.h>
#include <settings.h>
#include <dashboard.h>

lasergame::Radio radio;
lasergame::Fleet fleet;
ESP8266WebServer web(80);
struct PendingCommand {
  lasergame::Mac to;
  lasergame::Packet packet;
  uint8_t remaining = 0;
  uint32_t lastSend = 0;
} commands[lasergame::kPlayers];

void OnDataRecv(uint8_t* mac, uint8_t* data, uint8_t len) { radio.receive(mac, data, len); }

bool authorize() {
  web.sendHeader("Cache-Control", "no-store");
  if (web.authenticate("admin", LASERGAME_PASSWORD)) return true;
  web.requestAuthentication();
  return false;
}

String macString(const lasergame::Mac& mac) {
  char text[18];
  snprintf(text, sizeof(text), "%02x:%02x:%02x:%02x:%02x:%02x",
           mac.bytes[0],mac.bytes[1],mac.bytes[2],mac.bytes[3],mac.bytes[4],mac.bytes[5]);
  return String(text);
}

void devicesApi() {
  if (!authorize()) return;
  const uint32_t now = millis();
  String json;
  json.reserve(6000);
  json = "{\"uptime\":" + String(now / 1000) + ",\"sendErrors\":" + String(radio.sendErrors) +
         ",\"malformed\":" + String(radio.malformed) + ",\"overflow\":" + String(radio.overflow) + ",\"devices\":[";
  bool first = true;
  for (const auto& device : fleet.devices) {
    if (!device.seen) continue;
    if (!first) json += ',';
    first = false;
    const bool gun = lasergame::isGun(device.mac);
    const uint32_t status = device.status;
    json += "{\"mac\":\"" + macString(device.mac) + "\",\"kind\":\"" + (gun ? "gun" : "target") +
            "\",\"id\":" + String(device.mac.bytes[5]) + ",\"online\":" + (device.online(now) ? "true" : "false") +
            ",\"age\":" + String(uint32_t(now - device.lastSeen) / 1000) + ",\"hue\":" + String(uint8_t(status));
    if (gun) {
      json += ",\"front\":" + String(bool(status & (1 << 8))) + ",\"back\":" + String(bool(status & (1 << 9))) +
              ",\"playing\":" + String(bool(status & (1 << 10))) + ",\"alive\":" + String(bool(status & (1 << 11))) +
              ",\"lights\":" + String(bool(status & (1 << 12))) + ",\"ammo\":" + String((status >> 16) & 255) +
              ",\"respawns\":" + String(status >> 24);
    } else {
      json += ",\"linked\":" + String(bool(status & (1 << 8))) + ",\"position\":\"" +
              (status & (1 << 9) ? "Back" : "Front") + "\",\"paired\":" + String(bool(status & (1 << 10))) +
              ",\"gun\":" + String((status >> 16) & 255);
    }
    json += '}';
  }
  json += "]}";
  web.send(200, "application/json", json);
}

void controlApi() {
  if (!authorize()) return;
  // Non-simple header rejects cross-origin forms/fetches; no CORS is enabled.
  if (web.header("X-LaserGame-Control") != "1") { web.send(403, "text/plain", "Missing control header"); return; }
  uint8_t player;
  if (!lasergame::parsePlayer(web.arg("player").c_str(), player)) { web.send(400, "text/plain", "Invalid player"); return; }
  const String action = web.arg("action");
  lasergame::Packet packet;
  if (action == "start") packet = lasergame::Packet(lasergame::Game, 1);
  else if (action == "stop") packet = lasergame::Packet(lasergame::Game, 2);
  else if (action == "lights-on") packet = lasergame::Packet(lasergame::LightsRule, 1);
  else if (action == "lights-off") packet = lasergame::Packet(lasergame::LightsRule, 0);
  else { web.send(400, "text/plain", "Unknown action"); return; }
  const auto mac = lasergame::gunMac(player);
  if (!fleet.canControl(mac, millis(), action == "start")) { web.send(409, "text/plain", "Gun offline or targets not ready"); return; }
  auto& command = commands[player - 1];
  if (command.remaining) { web.send(409, "text/plain", "Command already pending"); return; }
  command.to = mac;
  command.packet = packet;
  command.remaining = 3;
  command.lastSend = millis() - 250;
  // A queued radio command is not an application acknowledgement.
  web.send(202, "text/plain", "Command queued. Watch the reported device state for confirmation.");
}

void setup() {
  Serial.begin(115200);
  if (!lasergame::passwordConfigured()) {
    Serial.println("Set config/secrets.h before starting the gateway");
    return;
  }
  if (!radio.begin(lasergame::gatewayMac(), OnDataRecv)) return;
  WiFi.mode(WIFI_AP_STA);
  if (!WiFi.softAP("LaserGame-Control", LASERGAME_PASSWORD, lasergame::kChannel)) { radio.ready = false; return; }
  web.collectHeaders("X-LaserGame-Control");
  web.on("/", HTTP_GET, []() { if (authorize()) web.send_P(200, "text/html", kDashboard); });
  web.on("/api/devices", HTTP_GET, devicesApi);
  web.on("/api/control", HTTP_POST, controlApi);
  web.onNotFound([]() { if (authorize()) web.send(404, "text/plain", "Not found"); });
  web.begin();
  Serial.println("Connect to LaserGame-Control; open http://192.168.4.1 (admin / configured password)");
}

void loop() {
  if (!radio.ready) { delay(10); return; }
  lasergame::Received event;
  uint8_t processed = 0;
  while (processed++ < 16 && radio.pop(event)) fleet.receive(event.from, event.packet, millis());
  for (auto& command : commands) {
    if (command.remaining && lasergame::elapsed(millis(), command.lastSend, 250)) {
      radio.send(command.to, command.packet);
      --command.remaining;
      command.lastSend = millis();
    }
  }
  web.handleClient();
  delay(1);
}
