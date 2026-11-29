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
#include "main_role.h"
#include "image_cache.h"
#include "game_validation.h"
#include "relay_receiver.h"
#include "deferred_response.h"

namespace lasergame {
struct RadioEvent { Mac from; uint32_t at = 0, value = 0; uint8_t id = 0; uint16_t match = 0; };
struct ApiResult { uint16_t status; String body; };
class RelayImageResponse : public AsyncAbstractResponse {
 public:
  RelayImageResponse(File image,uint32_t bytes,uint32_t& sent): file(image),progress(sent) {
    _code=200;_contentType="application/octet-stream";_contentLength=bytes;
    _sendContentLength=true;_chunked=false;
  }
  bool _sourceValid() const override { return bool(file); }
  size_t _fillBuffer(uint8_t* buffer,size_t capacity) override {
    const size_t count=file.read(buffer,min(capacity,size_t(1024)));progress+=count;return count;
  }
 private:
  File file; uint32_t& progress;
};
class Console {
 public:
  MainRole role;
  ImageCache cache;
  uint8_t selfId=0;
  uint32_t relayToken=0, relayAt=0;
  Mac relayDevice;
  uint8_t relayState=0;
  uint32_t relayTransferred=0,relayBytes=0;
  bool relaySelf=false;
  const char* relayError="";
  Fleet fleet;
  CommandQueue commands;
  bool enabled = false;
  uint16_t currentMatch = 0;
  uint16_t lastMatch = 0;
  uint32_t lastStart = 0;
  bool localEnabled = false;
  bool networkBusy = false;
  bool mainReady = false;
  uint32_t httpRequests=0,httpReplies=0;
  void serviceHttpWrites() {
    if(!pendingHttpWrite)return;
    auto* response=pendingHttpWrite;httpWriteRunning=true;
    const ApiResult result=pendingHttpRoute==0?imageAction(pendingHttpFields):pendingHttpRoute==1?chunkAction(pendingHttpFields):
      dispatchAction(pendingHttpFields.get("kind"),pendingHttpFields.get("id"),pendingHttpFields.get("recovery")&&!strcmp(pendingHttpFields.get("recovery"),"1"));
    if(pendingHttpWrite==response)response->complete(result.status,result.body);
    // A disconnect may have deleted the request while flash or TCP yielded.
    if(pendingHttpWrite==response)pendingHttpWrite=nullptr;
    httpWriteRunning=false;
  }
  void beginLocal(const Mac& self) { selfId=self.bytes[5]; host=self; localEnabled = isGun(self) && passwordConfigured(); }
  ApiResult localRequest(const LocalRequest& request) {
    if (!localEnabled) return apiError(503, "USB API disabled on this gun");
    if (strcmp(request.password, LASERGAME_PASSWORD)) return apiError(401, "Incorrect API password");
    uint8_t page=0;
    if (!strcmp(request.method, "GET") && snapshotPage(request.path,page) && !*request.body) {
      const uint32_t capacity = snapshotCapacity(page);
      if (ESP.getFreeHeap() < capacity + 6000) return apiError(503, "Host memory low");
      StreamString output;
      if (!output.reserve(capacity)) return apiError(503, "Host memory low");
      writeSnapshot(output,page);
      return {200, output};
    }
    if (strcmp(request.method, "POST")) return apiError(404, "Not found");
    FormFields fields;
    if (!parseForm(request.body, fields)) return apiError(400, "Invalid request");
    if (!strcmp(request.path, "/api/control")) return controlAction(fields.get("player"), fields.get("action"));
    if (!strcmp(request.path, "/api/match")) return matchAction(fields.get("action"));
    if (!strcmp(request.path, "/api/maintenance")) return maintenanceAction(fields.get("kind"), fields.get("id"));
    if (!strcmp(request.path, "/api/session")) {
      if (relayBusy() || cache.busy()) return apiError(409,"Finish the update before changing main");
      if (!mainReady) return apiError(409,"Main/channel discovery in progress");
      if (strcmp(fields.get("action") ? fields.get("action") : "", "main")) return apiError(400,"Invalid session action");
      if (!role.claim(selfId)) return apiError(409,"Main generation exhausted");
      return {202,"{\"queued\":true}"};
    }
    if (!strcmp(request.path, "/api/config")) return configAction(fields.get("player"),fields.get("rule"),fields.get("value"));
    if (!strcmp(request.path, "/api/image")) return imageAction(fields);
    if (!strcmp(request.path, "/api/chunk")) return chunkAction(fields);
    if (!strcmp(request.path, "/api/dispatch")) return dispatchAction(fields.get("kind"),fields.get("id"),fields.get("recovery") && !strcmp(fields.get("recovery"),"1"));
    return apiError(404, "Not found");
  }
  void end() { server.end(); enabled = false; localEnabled = false; }
  bool begin(const Mac& self) {
    if (!isGun(self) || !passwordConfigured()) return false;
    const String ssid = "LaserGame-" + String(self.bytes[5]);
    if (WiFi.getMode() != WIFI_AP_STA || !WiFi.softAPDhcpServer().isRunning() || WiFi.softAPIP() != IPAddress(192,168,4,1)) {
      Serial.println("API error: AP/DHCP service not ready"); return false;
    }
    host = self;
    server.on("/", HTTP_GET, [this](AsyncWebServerRequest* request) {
      if (!authorize(request)) return;
      request->send(200, "application/json", "{\"apiVersion\":1,\"protocol\":5,\"authMode\":\"wifi\",\"devices\":\"/api/devices\"}");
    });
    server.on("/api/devices", HTTP_GET, [this](AsyncWebServerRequest* request) {
      httpSnapshot(request,0);
    });
    for (uint8_t page=1;page<4;++page) server.on(("/api/devices/"+String(page)).c_str(),HTTP_GET,[this,page](AsyncWebServerRequest* request){httpSnapshot(request,page);});
    server.on("/api/control", HTTP_POST, [this](AsyncWebServerRequest* request) { httpControl(request, 0); });
    server.on("/api/match", HTTP_POST, [this](AsyncWebServerRequest* request) { httpControl(request, 1); });
    server.on("/api/maintenance", HTTP_POST, [this](AsyncWebServerRequest* request) { httpControl(request, 2); });
    server.on("/api/config", HTTP_POST, [this](AsyncWebServerRequest* request) { httpControl(request, 3); });
    server.on("/api/image", HTTP_POST, [this](AsyncWebServerRequest* request) { httpImage(request,0); });
    server.on("/api/chunk", HTTP_POST, [this](AsyncWebServerRequest* request) { httpImage(request,1); });
    server.on("/api/dispatch", HTTP_POST, [this](AsyncWebServerRequest* request) { httpImage(request,2); });
    server.on("/api/firmware",HTTP_GET,[this](AsyncWebServerRequest* request) {
      if (!privateAuthorize(request)) return;
      const String kind=request->hasParam("kind")?request->getParam("kind")->value():"";
      const String id=request->hasParam("id")?request->getParam("id")->value():"";
      const String token=request->hasParam("token")?request->getParam("token")->value():"";
      ImageMeta meta;
      if (!relayToken || relayState!=1 || token!=String(relayToken) || id!=String(relayDevice.bytes[5]) ||
          kind!=(isGun(relayDevice)?"gun":"target") || !cache.metadata(kind.c_str(),meta)) {
        request->send(409,"text/plain","No matching update job"); return;
      }
      relayState=2;
      auto* response=new RelayImageResponse(cache.open(kind.c_str()),meta.bytes,relayTransferred);
      response->addHeader("x-MD5",meta.md5); response->addHeader("x-LaserGame-Token",String(relayToken));
      request->send(response);
    });
    cache.begin();
    if (cache.mounted) {
      File journal=LittleFS.open("/lg-job.bin","r");
      uint32_t record[3]={};
      if (journal && journal.read(reinterpret_cast<uint8_t*>(record),sizeof(record))==sizeof(record) && record[0] && record[0]<=0xffffff) {
        relayToken=record[0]; relayDevice=gunMac(record[2]&255); if (record[2]&256) relayDevice.bytes[4]=0x50;
        relayState=relayDevice==host && lastFlashResult()==relayToken && role.generation==record[1] ? 5 : 4;
        relayError=relayState==4 ? "Main restarted during a previous update; inspect the receiver before retrying" : "";
      }
    }
    server.onNotFound([this](AsyncWebServerRequest* request) {
      if (authorize(request)) request->send(404, "text/plain", "Not found");
    });
    server.begin(); enabled = true;
    Serial.printf("Game API: %s / http://192.168.4.1 (Wi-Fi access)\n", ssid.c_str());
    return true;
  }
  void observe(const Received& event, uint32_t now) {
    fleet.receive(event.from, event.packet, now);
    if(event.packet.idMessage==FlashResult && event.packet.reserved[0]==kProtocolVersion &&
        event.packet.value && event.packet.value<=0xffffff) {
      auto* device=fleet.find(event.from);if(device)device->lastFlashToken=event.packet.value;
      if(relayState==2 && event.packet.value==relayToken && event.from==relayDevice)relayState=3;
    }
    if (event.packet.idMessage == MaintenanceReply && event.from == updateDevice &&
        event.packet.reserved[0] == kProtocolVersion && (event.packet.value >> 8) == updateToken) updateStatus = event.packet.value & 255;
    const auto* reported = fleet.find(event.from);
    if (event.packet.idMessage == Telemetry && reported && isGun(event.from) &&
        reported->protocol == kProtocolVersion && reported->match && (reported->status & (1 << 10))) lastMatch = reported->match;
    if (!enabled || event.packet.idMessage == Ping || event.packet.idMessage == Pong ||
        event.packet.idMessage==MainClaim || event.packet.idMessage==RulesStatus ||
        (event.packet.idMessage >= Telemetry && event.packet.idMessage <= Firmware && event.packet.idMessage != KillCredit)) return;
    if (event.packet.idMessage == KillCredit || event.packet.idMessage==FlashResult) {
      for (int i = 0; i < eventCount; ++i) {
        const auto& previous = events[(eventHead + 20 - 1 - i) % 20];
        if (previous.from == event.from && previous.id == event.packet.idMessage && previous.value == event.packet.value && previous.match == event.packet.session()) return;
      }
    }
    events[eventHead] = {event.from, now, event.packet.value, event.packet.idMessage, event.packet.session()};
    eventHead = (eventHead + 1) % 20;
    if (eventCount < 20) ++eventCount;
  }
  bool next(uint32_t now, Outgoing& outgoing) {
    commands.cancelStale(role.id,role.generation);
    if (!commands.next(now,outgoing)) return false;

    if (selfId!=role.id && isControl(outgoing.packet.idMessage)) {
      outgoing.packet.value=(uint32_t(outgoing.to.bytes[5])<<28)|(uint32_t(outgoing.packet.idMessage)<<20)|outgoing.packet.value;
      outgoing.packet.idMessage=ForwardControl; outgoing.to=gunMac(role.id);
    }
    return true;
  }
  bool queueCommand(uint8_t player,Packet packet,uint32_t now) {
    packet.term=role.generation;return commands.add(player,packet,now,role.id);
  }
  bool queueDevice(const Mac& device,Packet packet,uint32_t now) {
    packet.term=role.generation;return commands.addDevice(device,packet,now,role.id);
  }
  void forwarded(const Received& event, uint32_t now) {
    if (selfId!=role.id || !isGun(event.from) || event.packet.term!=role.generation || event.packet.reserved[0]!=kProtocolVersion || event.packet.idMessage!=ForwardControl) return;
    const uint8_t target=event.packet.value>>28, id=(event.packet.value>>20)&255;
    Packet packet(id,event.packet.value&0xfffff); packet.inSession(event.packet.session());
    if (!isControl(id) || !fleet.canControl(gunMac(target),now,id==Game && packet.value==1)) return;
    if (id==Game && packet.value==1 && !packet.session()) packet.inSession(matchForStart(now));
    if (id!=Game && id!=BaseReturn && fleet.anyPlaying(now)) return;
    queueCommand(target,packet,now);
  }
  uint16_t matchForStart(uint32_t now) {
    if (selfId!=role.id) return 0;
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
  void serviceRelay(uint32_t now) {
    if (relayToken && relayState>=1 && relayState<=3 && elapsed(now,relayAt,180000)) {
      relayState=4; relayError="No verified firmware recovery; remaining devices were not updated";
    }
    if (relayToken && relayState==3) {
      const auto* device=fleet.find(relayDevice);
      if (device && device->online(now) && device->firmware==400) relayState=5;
    }
  }
  void metrics(const Radio& radio, uint32_t gap) {
    rx = radio.received; queued = radio.queued; delivered = radio.delivered;
    sendErrors = radio.sendErrors; deliveryErrors = radio.deliveryErrors;
    invalid = radio.malformed; overflow = radio.overflow; serviceGap = gap;
  }
  ApiResult requestMatch(const char* action) { return matchAction(action); }
  ApiResult requestPlayer(uint8_t player,const char* action) { return controlAction(String(player).c_str(),action); }
 private:
  AsyncWebServer server{80};
  DeferredApiResponse* pendingHttpWrite=nullptr;
  FormFields pendingHttpFields;
  uint8_t pendingHttpRoute=0;
  bool httpWriteRunning=false;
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
    ++httpRequests;
    const IPAddress peer = request->client()->remoteIP();
    if (arenaClient(peer[0], peer[1], peer[2], peer[3])) return true;
    if (WiFi.status()==WL_CONNECTED && (uint32_t(peer)&uint32_t(WiFi.subnetMask()))==
        (uint32_t(WiFi.localIP())&uint32_t(WiFi.subnetMask()))) return true;
    request->send(403, "text/plain", "Join the host gun Wi-Fi first");
    return false;
  }
  bool privateAuthorize(AsyncWebServerRequest* request) {
    if (!authorize(request)) return false;
    if (request->authenticate("admin",LASERGAME_PASSWORD)) return true;
    request->requestAuthentication(AsyncAuthType::AUTH_BASIC,"LaserGame"); return false;
  }
  static bool snapshotPage(const char* path,uint8_t& page) {
    if (!strcmp(path,"/api/devices")) { page=0; return true; }
    if (strlen(path)==14 && !strncmp(path,"/api/devices/",13) && path[13]>='1' && path[13]<='3') { page=path[13]-'0'; return true; }
    return false;
  }
  void httpSnapshot(AsyncWebServerRequest* request,uint8_t page) {
    if (!authorize(request)) return;
    const uint32_t capacity=snapshotCapacity(page);
    if (ESP.getFreeHeap()<capacity+6000) {request->send(503,"text/plain","Host memory low");return;}
    auto* response=request->beginResponseStream("application/json",capacity);writeSnapshot(*response,page);
    response->addHeader("Cache-Control","no-store");response->addHeader("Connection","close");++httpReplies;request->send(response);
  }
  uint32_t snapshotCapacity(uint8_t page) const {
    uint32_t capacity = 1536 + (page?0:uint32_t(eventCount) * 128);
    uint8_t index=0;
    for (const auto& device : fleet.devices) if (device.seen && index++/8==page) capacity += 768;
    return capacity;
  }
  uint8_t pageCount() const { uint8_t count=0;for(const auto& d:fleet.devices)if(d.seen)++count;return max(uint8_t(1),uint8_t((count+7)/8)); }
  static ApiResult apiError(uint16_t status, const char* message) {
    return {status, String("{\"error\":{\"code\":\"API_ERROR\",\"message\":\"") + message + "\"}}"};
  }
  static String macString(const Mac& mac) {
    char text[18];
    snprintf(text, sizeof(text), "%02x:%02x:%02x:%02x:%02x:%02x",
             mac.bytes[0],mac.bytes[1],mac.bytes[2],mac.bytes[3],mac.bytes[4],mac.bytes[5]);
    return String(text);
  }
  void writeSnapshot(Print& json,uint8_t page=0) const {
    const uint32_t now = millis();
    json.print("{\"apiVersion\":1,\"firmware\":\"4.0\",\"radioIdentity\":{\"transportRole\":"+String(esp_now_get_self_role())+",\"station\":\""+WiFi.macAddress()+"\",\"ap\":\""+WiFi.softAPmacAddress()+"\"},\"httpEnabled\":"+String(enabled?"true":"false")+",\"httpRequests\":"+String(httpRequests)+",\"httpReplies\":"+String(httpReplies)+",\"mainReady\":"+String(mainReady?"true":"false")+",\"lastFlashToken\":"+String(lastFlashResult())+",\"mainPlayer\":"+String(role.id)+",\"mainTerm\":"+String(role.generation)+",\"channel\":"+String(wifi_get_channel())+
      ",\"home\":{\"connected\":"+(WiFi.status()==WL_CONNECTED?String("true"):String("false"))+",\"ip\":\""+WiFi.localIP().toString()+"\"},\"authMode\":\"wifi\",\"usbApiVersion\":1,\"ap\":{\"ip\":\"" + WiFi.softAPIP().toString() +
      "\",\"dhcp\":" + (WiFi.softAPDhcpServer().isRunning()?"true":"false") + ",\"clients\":" + String(WiFi.softAPgetStationNum()) +
      "},\"demo\":false,\"hostPlayer\":" + String(selfId) +
      ",\"page\":"+String(page)+",\"pages\":"+String(pageCount())+",\"protocol\":5,\"relay\":{\"token\":"+String(relayToken)+",\"state\":"+String(relayState)+",\"sent\":"+String(relayTransferred)+",\"bytes\":"+String(relayBytes)+",\"error\":\""+relayError+"\"},\"cache\":{\"receiving\":"+(cache.receiving?String("true"):String("false"))+",\"initializing\":"+String(cache.initializing?"true":"false")+",\"error\":\""+cache.error+"\",\"received\":"+String(cache.received)+",\"total\":"+String(cache.expected)+"},\"match\":" + String(fleet.runningMatch(now) ? fleet.runningMatch(now) : lastMatch) +
      ",\"uptime\":" + String(now / 1000) + ",\"heap\":" + String(ESP.getFreeHeap()) +
      ",\"rx\":" + String(rx) + ",\"queued\":" + String(queued) + ",\"delivered\":" + String(delivered) +
      ",\"sendErrors\":" + String(sendErrors) + ",\"deliveryErrors\":" + String(deliveryErrors) +
      ",\"malformed\":" + String(invalid) + ",\"overflow\":" + String(overflow) +
      ",\"serviceGap\":" + String(serviceGap) + ",\"registryDrops\":" + String(fleet.dropped) + ",\"devices\":[");
    bool first = true;
    uint8_t deviceIndex=0;
    for (const auto& device : fleet.devices) {
      if (!device.seen) continue;
      if (deviceIndex++/8!=page) continue;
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
        ",\"sharedUpdateReady\":" + (((device.capabilities & 8) && !elapsed(now, device.capabilitiesAt, 4000)) ? "true" : "false") +
        ",\"controlReady\":"+String(device.readyForMain(role.id,role.generation,now)?"true":"false")+
        ",\"firmwareCode\":"+String(device.firmware)+
        ",\"uptime\":" + (uptimeFresh ? String(device.uptime) : "null") +
        ",\"rx\":" + (diagnosticsFresh ? String(device.rx) : "null") +
        ",\"drops\":" + (diagnosticsFresh ? String(device.drops) : "null") +
        ",\"heap\":" + (resourcesFresh ? String(device.heap) : "null") +
        ",\"gap\":" + (resourcesFresh ? String(device.gap) : "null"));
      if (gun) {
        json.print(",\"team\":"+String((value>>13)&7)+",\"remainingMs\":"+(device.hasClock && !elapsed(now,device.clockAt,4000)?String(device.remaining>uint32_t(now-device.clockAt)?device.remaining-uint32_t(now-device.clockAt):0):String("null")));
        if (device.hasRules) json.print(",\"usedBaseReturns\":"+(device.rulesMatch==device.match && !elapsed(now,device.rulesAt,4000)?String(device.usedBaseReturns):String("null"))+",\"friendlyFire\":"+String(device.friendlyFire?"true":"false")+",\"rules\":{\"respawns\":"+String(device.rules&255)+",\"returns\":"+String((device.rules>>8)&255)+",\"respawn\":"+String((device.rules>>16)&255)+",\"minutes\":"+String(device.rules>>24)+"}");
        json.print(",\"front\":" + String(fresh && (value & (1 << 8))) + ",\"back\":" + String(fresh && (value & (1 << 9))) +
          ",\"playing\":" + String(fresh && (value & (1 << 10))) + ",\"alive\":" + String(fresh && (value & (1 << 11))) +
          ",\"lights\":" + String(bool(value & (1 << 12))) + ",\"ammo\":" + (fresh ? String((value >> 16) & 255) : "null") +
          ",\"respawns\":" + (fresh ? String(value >> 24) : "null") + ",\"score\":" + (device.scoreKnown() ? String(device.score) : "null") +
          ",\"kills\":" + (device.scoreKnown() ? String(device.kills) : "null") +
          ",\"deaths\":" + (device.scoreKnown() ? String(device.deaths) : "null") +
          ",\"scoreFresh\":" + (device.scoreFresh(now) ? "true" : "false"));
      } else {
        json.print(",\"finalized\":"+String(value&(1<<11)?"true":"false"));
        json.print(",\"linked\":" + String(fresh && (value & (1 << 8))) + ",\"position\":\"" +
          (value & (1 << 9) ? "Back" : "Front") + "\",\"paired\":" + String(bool(value & (1 << 10))) +
          ",\"gun\":" + String((value >> 16) & 255));
      }
      json.print('}');
    }
    json.print("],\"events\":[");
    for (int i = 0; i < (page?0:eventCount); ++i) {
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
      route == 1 ? matchAction(action.c_str()) : route == 2 ? maintenanceAction(kind.c_str(), id.c_str()) :
        configAction(player.c_str(),param("rule").c_str(),param("value").c_str());
    request->send(result.status, "application/json", result.body);
  }
  void httpImage(AsyncWebServerRequest* request,uint8_t route) {
    if (!privateAuthorize(request)) return;
    if (!request->hasHeader("X-LaserGame-Control") || request->getHeader("X-LaserGame-Control")->value()!="1" || request->contentLength()>256) {
      request->send(400,"text/plain","Invalid image request"); return;
    }
    FormFields fields;
    for (size_t i=0;i<request->params();++i) {
      auto* p=request->getParam(i); if (!p->isPost() || p->isFile()) continue;
      if (fields.count==3 || p->name().length()>11 || p->value().length()>192) { request->send(400,"text/plain","Invalid fields"); return; }
      strcpy(fields.keys[fields.count],p->name().c_str()); strcpy(fields.values[fields.count++],p->value().c_str());
    }
    if(pendingHttpWrite || httpWriteRunning){request->send(503,"text/plain","A flash write is pending");return;}
    auto* response=new DeferredApiResponse();
    pendingHttpFields=fields;pendingHttpRoute=route;pendingHttpWrite=response;
    request->onDisconnect([this,response](){if(pendingHttpWrite==response)pendingHttpWrite=nullptr;});
    request->send(response);
  }
  bool relayBusy() const { return relayToken && relayState!=4 && relayState!=5; }
  ApiResult imageAction(const FormFields& fields) {
    if (selfId!=role.id) return apiError(409,"Connect to the main gun for firmware dispatch");
    const char* action=fields.get("action");
    if(action && !strcmp(action,"abort")) {
      if(relayBusy())return apiError(409,"Programming cannot be cancelled blindly");
      cache.cancel();return {200,"{\"cancelled\":true}"};
    }
    if (fleet.anyPlaying(millis()) || relayBusy()) return apiError(409,"Stop games and finish the current update first");
    const bool okay=action && !strcmp(action,"finish") ? cache.finish() : cache.start(fields.get("kind"),fields.get("size"),fields.get("md5"));
    return okay?ApiResult{200,"{\"cached\":"+String(cache.initializing?"false":"true")+",\"initializing\":"+String(cache.initializing?"true":"false")+"}"}:apiError(409,cache.error);
  }
  ApiResult chunkAction(const FormFields& fields) {
    if (selfId!=role.id || fleet.anyPlaying(millis()) || relayBusy()) return apiError(409,"Image upload is unavailable");
    if (!cache.chunk(fields.get("offset"),fields.get("data"))) return apiError(409,cache.error);
    return {200,"{\"received\":"+String(cache.received)+"}"};
  }
  ApiResult dispatchAction(const char* kind,const char* idText,bool recovery=false) {
    if (selfId!=role.id || fleet.anyPlaying(millis()) || cache.busy() || relayBusy()) return apiError(409,"Firmware dispatch is unavailable");
    uint8_t id; ImageMeta image;
    if (!ImageCache::kindValid(kind) || !parseDeviceId(idText,id) || (!strcmp(kind,"gun") && id>kPlayers) || !cache.metadata(kind,image)) return apiError(400,"No verified role image or invalid identity");
    Mac target=gunMac(id); if (!strcmp(kind,"target")) target.bytes[4]=0x50;
    const auto* device=fleet.find(target);
    if(recovery && (!isGun(target)||target==host))return apiError(400,"Recovery is only for a known other gun station ID");
    if(!recovery && (!device || !device->online(millis()) || device->protocol!=kProtocolVersion || !(device->capabilities&8))) return apiError(409,"Install relay firmware on this device by USB first");
    if(!recovery && !device->readyForMain(role.id,role.generation,millis()))return apiError(409,"Waiting for the device to synchronize Main");
    // Explicit authenticated bootstrap only: old AP+STA COMBO guns report
    // from their AP MAC, so they cannot enter the station-identity registry.
    // No firmware is served until the selected ID pulls its bound job token.
    const uint8_t address=recovery?51:maintenanceAddress(uint8_t(device-fleet.devices),target==host);
    uint32_t token;
    do {token=(os_random()&0xffff00)|address;}while((device&&token==device->lastFlashToken) || (target==host&&token==lastFlashResult()));
    const uint32_t record[3]={token,role.generation,id|(uint32_t(!strcmp(kind,"target"))<<8)};
    File journal=LittleFS.open("/lg-job.bin","w");
    if (!journal || journal.write(reinterpret_cast<const uint8_t*>(record),sizeof(record))!=sizeof(record)) return apiError(503,"Cannot journal update job");
    journal.close();
    if (!queueDevice(target,Packet(RelayUpdate,token),millis())) return apiError(409,"Command pending");
    relayDevice=target; relayToken=token; relayAt=millis(); relayState=1; relayError=""; relaySelf=target==host;
    relayTransferred=0;relayBytes=image.bytes;
    return {202,"{\"token\":"+String(token)+",\"kind\":\""+kind+"\",\"id\":"+String(id)+"}"};
  }
  ApiResult configAction(const char* playerText,const char* rule,const char* valueText) {
    uint8_t player; uint32_t value=0;
    if (!parsePlayer(playerText,player) || !rule || !valueText || (strcmp(valueText,"0") && !requestId(valueText,value))) return apiError(400,"Invalid configuration");
    if (fleet.anyPlaying(millis()) || cache.busy() || relayBusy()) return apiError(409,"Configuration changes are lobby-only");
    uint8_t message=0;
    if (!strcmp(rule,"respawns")) message=Respawns;
    else if (!strcmp(rule,"returns")) message=Deaths;
    else if (!strcmp(rule,"respawn")) message=RespawnTime;
    else if (!strcmp(rule,"minutes")) message=Duration;
    else if (!strcmp(rule,"team")) message=TeamConfig;
    Packet packet(message,value); packet.term=role.generation;
    if (!message || !validControl(gunMac(role.id),gunMac(role.id),packet) || !fleet.canControl(gunMac(player),millis(),false)) return apiError(400,"Invalid rule or gun unavailable");
    if (!queueCommand(player,packet,millis())) return apiError(409,"Command pending");
    return {202,"{\"queued\":true}"};
  }
  ApiResult maintenanceAction(const char* kindText, const char* idText) {
    if(selfId!=role.id || cache.busy() || relayBusy()) return apiError(409,"Use the current Main and finish other updates first");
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
    const bool shared = device->capabilities & 4;
    const uint8_t address = maintenanceAddress(uint8_t(device - fleet.devices), mac == host);
    const uint32_t token = shared ? ((os_random() & 0xffff00) | address) : ((os_random() & 0xffffff) | 1);
    if (!queueDevice(mac, Packet(EnterMaintenance, token), millis())) {
      return apiError(409, "Command pending");
    }
    updateDevice = mac; updateToken = token; updateAt = millis(); updateStatus = 0;
    return {202, "{\"token\":" + String(token) + ",\"kind\":\"" + kind +
      "\",\"id\":" + String(id) + ",\"shared\":" + (shared ? "true" : "false") +
      ",\"ip\":\"192.168.4." + String(shared ? address : 1) + "\",\"ap\":\"" +
      (shared ? "LaserGame-" + String(selfId) : "lasergame-" + kind + "-" + String(id)) + "\"}"};
  }
  ApiResult controlAction(const char* playerText, const char* actionText) {
    if (!playerText || !actionText) return apiError(400, "Invalid request");
    uint8_t player;
    if (!parsePlayer(playerText, player)) return apiError(400, "Invalid player");
    const String action = actionText;
    const bool start = action == "start";
    uint8_t previousReturns=0;
    if (start && (updateTransition() || relayBusy() || cache.busy())) return apiError(409, "Firmware update in progress");
    if (start && networkBusy) return apiError(409,"Channel discovery in progress");
    Packet packet;
    if (start) packet = Packet(Game, 1).inSession(matchForStart(millis()));
    else if (action == "stop") {
      const auto* device = fleet.find(gunMac(player));
      packet = Packet(Game, 2).inSession(device ? device->match : 0);
    } else if (action == "lights-on") packet = Packet(LightsRule, 1);
    else if (action == "lights-off") packet = Packet(LightsRule, 0);
    else if(action=="base-return") {
      const auto* device=fleet.find(gunMac(player));
      if(!device || !device->hasRules || device->rulesMatch!=device->match || elapsed(millis(),device->rulesAt,4000) || !baseReturnAllowed(bool(device->status&(1<<10)),bool(device->status&(1<<11)),
          (device->status&0x300)==0x300,device->hasClock && !elapsed(millis(),device->clockAt,4000),device->status>>24,
          device->usedBaseReturns,(device->rules>>8)&255)) return apiError(409,"No base return available; finish clock/link recovery first");
      previousReturns=device->usedBaseReturns;packet=Packet(BaseReturn,uint32_t(previousReturns)+1).inSession(device->match);
    }
    else return apiError(400, "Unknown action");
    if (action.startsWith("lights-") && fleet.anyPlaying(millis())) return apiError(409,"Light-rule changes are lobby-only");
    if (!fleet.canControl(gunMac(player), millis(), start)) return apiError(409, "Gun not ready");
    if (!queueCommand(player, packet, millis())) return apiError(409, "Command pending");
    return {202, "{\"queued\":true,\"player\":" + String(player) +
      ",\"action\":\"" + action + "\",\"match\":" + String(packet.session()) +
      (action=="base-return"?",\"previousReturns\":"+String(previousReturns):String())+"}"};
  }
  ApiResult matchAction(const char* actionText) {
    if (!actionText) return apiError(400, "Invalid request");
    const String action = actionText;
    const bool start = action == "start";
    if (start && (updateTransition() || relayBusy() || cache.busy())) return apiError(409, "Firmware update in progress");
    if (start && networkBusy) return apiError(409,"Channel discovery in progress");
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
      queueCommand(player, Packet(Game, start ? 1 : 2).inSession(start ? session : device->match), millis());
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
