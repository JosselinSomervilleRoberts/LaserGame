#define FASTLED_ESP8266_RAW_PIN_ORDER
#include <Arduino.h>
#include <FastLED.h>
#include <IRremoteESP8266.h>
#include <IRrecv.h>
#include <EEPROM.h>
#include <radio.h>
#include <connection.h>
#include <hits.h>
#include <maintenance.h>
#include <update_mode.h>
#include <device_config.h>
#include <network_routes.h>
#include <relay_receiver.h>

constexpr uint16_t kLedPin = 4, kRecvPin = 2;
constexpr uint8_t kPowerLed = 14, kAliveLed = 12, kLinkLed = 13;
constexpr uint8_t kLedCount = 9;
CRGB leds[kLedCount];
IRrecv irrecv(kRecvPin);
decode_results results;
lasergame::Radio radio;
lasergame::TargetConnection connection;
lasergame::HitDelivery hitDelivery;
lasergame::Mac savedGun;
uint8_t savedPairRecord[24]={};
lasergame::UpdateMode updateMode;
lasergame::MainRole mainRole;
lasergame::NetworkRoutes networkRoutes;
lasergame::RelayReceiver relayReceiver;
const char imageIdentity[]="LaserGame target 4.0 protocol5";
uint8_t selfId = 0;
uint32_t lastLedUpdate = 0, lastHit = 0, lastTelemetry = 0;
uint32_t deathAnimationStarted = 0;
bool wasAlive = true, deathAnimation = false, hadHit = false;
uint8_t currentLed = 0;
uint32_t lastService = 0, maxServiceGap = 0;

void OnDataRecv(uint8_t* mac, uint8_t* data, uint8_t len) {
  radio.receive(mac, data, len);
}

void savePairing() {
  if (!radio.ready) return;
  uint8_t record[24];connection.encodePairRecord(record);
  const uint8_t reservation=bool((connection.state | (connection.pending?connection.proposedState:0))&(1<<10));
  const lasergame::Mac current = connection.pending ? savedGun : connection.paired ? connection.gun : lasergame::Mac();
  if (current==savedGun && !memcmp(record,savedPairRecord,24) && EEPROM.read(26)==reservation) return;
  EEPROM.write(26,reservation);
  for(uint8_t i=0;i<24;++i) EEPROM.write(32+i,record[i]);
  for (int i = 0; i < 6; ++i) EEPROM.write(12+i,current.bytes[i]);
  if (!EEPROM.commit()) {
    radio.ready=false;connection.out.count=0;
    Serial.println("Target pairing storage failed; restore through USB");return;
  }
  memcpy(savedPairRecord,record,24);
  savedGun = current;
}

void showLeds(uint32_t now) {
  const bool usable=connection.online&&connection.paired&&!connection.pending;
  const uint8_t hue = usable ? uint8_t(connection.state) : connection.baseHue;
  const bool alive = connection.state & (1 << 9);
  const bool lights = connection.state & (1 << 11);
  digitalWrite(kLinkLed,usable);
  digitalWrite(kAliveLed,usable&&alive);
  if (wasAlive && !alive) {
    deathAnimation = true;
    deathAnimationStarted = now;
  }
  wasAlive = alive;
  // Nonblocking animation: service IR and radio every loop.
  if (!lasergame::elapsed(now, lastLedUpdate, 50)) return;
  lastLedUpdate = now;
  fill_solid(leds, kLedCount, CRGB::Black);
  if (!usable) {
    if (connection.position == 1 && alive && lights && (now / (connection.pending ? 140 : 400)) % 2)
      fill_solid(leds, kLedCount, CHSV(hue,255,120));
  } else if (deathAnimation && !alive && lights) {
    const uint32_t age = now - deathAnimationStarted;
    if (age < 200) fill_solid(leds, kLedCount, CHSV(hue,180,255 - age));
    else deathAnimation = false;
  } else if (alive && lights) {
    deathAnimation = false;
    fill_solid(leds, kLedCount, CHSV(hue,255,180));
    leds[currentLed] = CRGB::Black;
    currentLed = (currentLed + 1) % kLedCount;
  }
  FastLED.show();
}

void handleIr(uint32_t now) {
  if (!irrecv.decode(&results)) return;
  lasergame::Shot shot;
  // Custom NEC frames lack the standard address/complement pattern.
  const bool valid = (results.decode_type == NEC || results.decode_type == NEC_LIKE) &&
                     results.bits == 32 && !results.repeat &&
                     lasergame::decodeShot(results.value, shot);
  const uint32_t value = uint32_t(results.value);
  irrecv.resume();
  if (!valid) return;
  if (shot.weapon == 0) {
    if (shot.channel && connection.readyToPair(now)) radio.tune(shot.channel);
    connection.pairFromIr(lasergame::gunMac(shot.player), now);
  } else if (connection.online && (connection.state & (1 << 9)) &&
             (connection.state & (1 << 10)) && shot.weapon != 0 &&
             shot.player != connection.gun.bytes[5]) {
    if (hadHit && !lasergame::elapsed(now, lastHit, 200)) return;
    hadHit = true;
    lastHit = now;
    hitDelivery.begin(value, connection.position, now);
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(kPowerLed, OUTPUT);
  pinMode(kAliveLed, OUTPUT);
  pinMode(kLinkLed, OUTPUT);
  digitalWrite(kPowerLed, HIGH);
  digitalWrite(kAliveLed, LOW);
  digitalWrite(kLinkLed, LOW);
  pinMode(kRecvPin, INPUT_PULLUP);
  EEPROM.begin(256);
  uint8_t self[6], sibling[6], gun[6];
  for (int i = 0; i < 6; ++i) {
    self[i] = EEPROM.read(i);
    sibling[i] = EEPROM.read(6 + i);
    gun[i] = EEPROM.read(12 + i);
  }
  connection.position = EEPROM.read(24);
  selfId = self[5];
  connection.baseHue = EEPROM.read(25);
  connection.sibling = lasergame::Mac(sibling);
  if (!lasergame::isTarget(lasergame::Mac(self)) || !lasergame::isTarget(connection.sibling) ||
      lasergame::Mac(self) == connection.sibling ||
      (connection.position != 1 && connection.position != 2) || connection.baseHue % 32) {
    Serial.println("Invalid target identity: restore a validated backup; do not reinitialize assembled equipment");
    return;
  }
  connection.state = lasergame::targetState(connection.baseHue, false, true, false, true);
  if (EEPROM.read(26)==1) connection.state|=1<<10;
  connection.restore(lasergame::Mac(gun));
  savedGun = connection.paired ? connection.gun : lasergame::Mac();
  uint8_t kindRecord[8];for(uint8_t i=0;i<8;++i)kindRecord[i]=EEPROM.read(240+i);
  const bool migrating=lasergame::identityAbsent(kindRecord);
  if (!lasergame::migrateIdentity(lasergame::Mac(self),connection.position==1?lasergame::FrontKind:lasergame::BackKind)) { Serial.println("Target identity integrity error"); return; }
  for(uint8_t i=0;i<24;++i)savedPairRecord[i]=EEPROM.read(32+i);
  if(migrating) {
    connection.encodePairRecord(savedPairRecord);
    for(uint8_t i=0;i<24;++i)EEPROM.write(32+i,savedPairRecord[i]);
    if(!EEPROM.commit()){Serial.println("Target migration storage failed");return;}
  } else if(!connection.restorePairRecord(savedPairRecord,millis())) {
    Serial.println("Target pairing record integrity error; restore through USB");return;
  }
  lasergame::loadRole(mainRole); lasergame::saveRole(mainRole);
  Serial.printf("%s ID=%u position=%u sibling=%u gun=%u\n", imageIdentity, selfId, connection.position, connection.sibling.bytes[5], connection.gun.bytes[5]);
  FastLED.addLeds<WS2812, kLedPin, GRB>(leds, kLedCount);
  irrecv.enableIRIn();
  if (!radio.begin(lasergame::Mac(self), OnDataRecv)) Serial.println("ESP-NOW initialization failed");
  networkRoutes.begin(0);
}

void loop() {
  if (relayReceiver.active) { relayReceiver.service(); delay(1); return; }
  if (maintenanceMode) { maintenance.handle(); delay(1); return; }
  if (!radio.ready) { delay(10); return; }
  const uint32_t now = millis();
  networkRoutes.service(radio,mainRole,connection.pending || connection.online || bool(connection.state&(1<<10)));
  if (lastService) maxServiceGap = max(maxServiceGap, uint32_t(now - lastService));
  lastService = now;
  lasergame::Received event;
  uint8_t processed = 0;
  while (processed++ < 16 && radio.pop(event)) {
    if (event.packet.idMessage==lasergame::MainClaim && lasergame::isGun(event.from) && event.packet.reserved[0]==lasergame::kProtocolVersion && event.packet.value>=1 && event.packet.value<=9) mainRole.accept(uint8_t(event.packet.value),event.packet.term);
    if (event.packet.idMessage==lasergame::RelayUpdate && mainRole.controls(event.from,event.packet) && !connection.reservedForRound() &&
        event.packet.value && event.packet.value<=0xffffff && uint8_t(event.packet.value)>=20 && uint8_t(event.packet.value)<=51 && lasergame::passwordConfigured()) {
      lasergame::saveRole(mainRole);if(mainRole.dirty){Serial.println("Main role storage failed");return;}
      irrecv.disableIRIn(); esp_now_deinit(); radio.ready=false;
      fill_solid(leds,kLedCount,CRGB::Black); FastLED.show();
      relayReceiver.begin(mainRole.id,radio.channel,event.packet.value,"target",selfId); return;
    }
    updateMode.owner=lasergame::gunMac(mainRole.id);
    const uint8_t reply = mainRole.controls(event.from,event.packet) ? updateMode.receive(event.from, event.packet, connection.reservedForRound(), lasergame::passwordConfigured(), now) : 0;
    if (reply) radio.broadcast(lasergame::Packet(lasergame::MaintenanceReply, lasergame::updateReply(event.packet.value, reply)));
    if (event.from == connection.gun && event.packet.idMessage == lasergame::HitAck)
      hitDelivery.acknowledge(event.packet.value);
    connection.receive(event.from, event.packet, now);
    savePairing(); // Persist phase/owner before an application commit echo leaves.
    radio.flush(connection.out);
  }
  lasergame::saveRole(mainRole);
  if (updateMode.pending && connection.reservedForRound()) {
    radio.send(lasergame::hostMac(), lasergame::Packet(lasergame::MaintenanceReply, lasergame::updateReply(updateMode.token, lasergame::UpdateBusy)));
    updateMode.pending = false;
  }
  if (updateMode.ready(now)) {
    updateMode.pending = false;
    irrecv.disableIRIn(); esp_now_deinit(); radio.ready = false;
    digitalWrite(kAliveLed, LOW); digitalWrite(kLinkLed, HIGH);
    fill_solid(leds, kLedCount, CRGB::Black); FastLED.show();
    maintenanceMode = true; maintenance.begin("target",selfId,uint8_t(updateMode.token),mainRole.id,radio.channel);
    return;
  }
  connection.tick(now);
  radio.flush(connection.out);
  static bool reportedOnline = false;
  if (reportedOnline != connection.online) {
    reportedOnline = connection.online;
    Serial.printf("Target %u link=%s gun=%u\n", selfId, reportedOnline ? "online" : "offline", connection.gun.bytes[5]);
  }
  savePairing();
  handleIr(now);
  if (connection.online) hitDelivery.tick(connection.gun, connection.out, now);
  else hitDelivery.pending = false;
  radio.flush(connection.out);
  showLeds(now);
  if (lasergame::elapsed(now,lastTelemetry,150)) {
    static uint8_t report=0;
    switch(report) {
      case 0: radio.broadcast(lasergame::Packet(lasergame::Telemetry,connection.baseHue|
        (uint32_t(connection.online&&connection.paired&&!connection.pending)<<8)|(uint32_t(connection.position==2)<<9)|
        (uint32_t(connection.paired)<<10)|(uint32_t(connection.transactionPhase==3&&connection.paired&&!connection.pending)<<11)|
        (uint32_t(connection.gun.bytes[5])<<16)));break;
      case 1: radio.broadcast(lasergame::Packet(lasergame::Diagnostics,min(uint32_t(radio.received),uint32_t(65535))|
        (min(uint32_t(radio.malformed+radio.overflow),uint32_t(65535))<<16)));break;
      case 2: radio.broadcast(lasergame::Packet(lasergame::Resources,min(uint32_t(ESP.getFreeHeap()),uint32_t(65535))|
        (min(maxServiceGap,uint32_t(65535))<<16)));maxServiceGap=0;break;
      case 3: radio.broadcast(lasergame::Packet(lasergame::Uptime,now/1000));break;
      case 4: {lasergame::Packet caps(lasergame::Capabilities,14|uint32_t(lasergame::passwordConfigured()));caps.inSession(mainRole.id);caps.term=mainRole.generation;radio.broadcast(caps);break;}
      case 5: radio.broadcast(lasergame::Packet(lasergame::Firmware,400));break;
      case 6: {const uint32_t token=lasergame::lastFlashResult();if(token)radio.broadcast(lasergame::Packet(lasergame::FlashResult,token));break;}
    }
    report=(report+1)%7;lastTelemetry=now;
  }
  delay(1);
}
