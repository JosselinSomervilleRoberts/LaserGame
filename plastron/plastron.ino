#define FASTLED_ESP8266_RAW_PIN_ORDER
#include <Arduino.h>
#define FASTLED_ALLOW_INTERRUPTS 0
#include <EEPROM.h>
#include <FastLED.h>
#include <IRrecv.h>
#include <IRremoteESP8266.h>
#include <ir_receiver.h>
#include <installed_image.h>
#include "report_schedule.h"
#include "power_policy.h"
#include <connection.h>
#include <device_config.h>
#include <flash_audit.h>
#include <hardware_metadata42.h>
#include <kit_control49.h>
#include <test_mode411.h>
#include <hits.h>
#include <maintenance.h>
#include <network_routes.h>
#include <main_lease410.h>
#include <radio.h>
#include <relay_receiver.h>
#include <report_delivery.h>
#include <update_mode.h>

constexpr uint16_t kLedPin = 4, kRecvPin = 2;
constexpr uint8_t kPowerLed = 14, kAliveLed = 12, kLinkLed = 13;
constexpr uint8_t kLedCount = 9;
static_assert(kLedCount <= 12, "Reassess IR timing before increasing the LED strip");
CRGB leds[kLedCount];
CRGB lastAppliedColor41;bool hasAppliedColor41=false;
// Enough for IR14 plus a few noise edges, not long household remote frames.
// A saved capture remains immutable while IRQ collection resumes immediately.
IRrecv irrecv(kRecvPin, 40, 15, true);
decode_results results;
lasergame::Radio radio;
lasergame::TargetConnection connection;
lasergame::HitDelivery hitDelivery;
lasergame::UnsafeIrConfirm49 unsafeConfirm49;
lasergame::Mac savedGun;
uint8_t savedPairRecord[24] = {};
lasergame::UpdateMode updateMode;
lasergame::MainRole mainRole;
lasergame::MainLease410 mainLease410;
lasergame::NetworkRoutes networkRoutes;
lasergame::RelayReceiver relayReceiver;
lasergame::LowPowerState410 power410;
lasergame::TestModeRuntime411 test411;
lasergame::TestHitDelivery411 testHit411;
bool testHadHit411=false;
bool targetTestMode411(){return test411.enabled()&&test411.state.main==mainRole.id&&test411.state.generation==mainRole.generation;}
bool powerLedsOff410=false;
const char imageIdentity[] PROGMEM = "LaserGame target " LASERGAME_FIRMWARE_VERSION " protocol5 scopedTelemetryV2 arena15V1 irTiming49 kitControls49 mainLease410 lowPowerControl410 deviceTools411 testMode411 homeOtaV1";
uint8_t selfId = 0;
uint8_t resetIdleHue49=0;
lasergame::TargetColourState411 idleColour411;
uint8_t targetIdleHue49(){return idleColour411.ticket?idleColour411.hue:resetIdleHue49;}
uint32_t lastLedUpdate = 0, lastHit = 0, lastTelemetry = 0;
uint32_t deathAnimationStarted = 0;
bool wasAlive = true, deathAnimation = false, hadHit = false;
uint32_t lastService = 0, maxServiceGap = 0;
uint32_t lastIrActivity = 0;
lasergame::ReportSchedule<9> reports41;
uint32_t teamColor41 = 0;
uint32_t colorToken41 = 0;
lasergame::Mac colorOwner41;
lasergame::ColorReceipt47 colorReceipt47;
uint32_t reportBoot47=0;
lasergame::MetadataDelivery47<5> metadataDelivery47;
lasergame::ReportDiscovery47 reportDiscovery47;
uint32_t reportingPeers47[lasergame::kPlayers]={};
uint32_t ownerScopeBoot47=0;bool reportingMainKnown47=false;
lasergame::Mac reportingOwner47;uint32_t reportingToken47=0;
bool reportingThroughGun47(){return !power410.on&&!test411.state.on()&&connection.online&&connection.paired&&!connection.pending&&connection.transactionPhase==3&&
  ownerScopeBoot47&&ownerScopeBoot47==metadataDelivery47.observerBoot(connection.gun.bytes[5]);}
void targetMetadataReport47(const lasergame::Packet& packet,uint32_t now){
  const int8_t slot=lasergame::targetMetadataSlot47(packet.idMessage);lasergame::RadioReport47 report;report.packet=packet;
  lasergame::profileWrite32(report.extra,reportBoot47);
  if(slot<0||!metadataDelivery47.next(slot,report,now))return;
  if(reportingThroughGun47())radio.sendReport(connection.gun,report);else radio.broadcastReport(report);
}
void targetHealth47(uint32_t now){
  const auto report=lasergame::healthReport47(
    min(uint32_t(radio.received),uint32_t(65535))|(min(uint32_t(radio.malformed+radio.overflow),uint32_t(65535))<<16),
    min(uint32_t(ESP.getFreeHeap()),uint32_t(65535))|(min(maxServiceGap,uint32_t(65535))<<16),now/1000,reportBoot47);
  if(reportingThroughGun47())radio.sendReport(connection.gun,report);
  else radio.broadcastReport(report);
  maxServiceGap=0;
}

void OnDataRecv(uint8_t* mac, uint8_t* data, uint8_t len) { radio.receive(mac, data, len); }

void savePairing() {
  if (!radio.ready) return;
  uint8_t record[24];
  connection.encodePairRecord(record);
  const uint8_t reservation =
      bool((connection.state | (connection.pending ? connection.proposedState : 0)) & (1 << 10));
  const lasergame::Mac current = connection.pending  ? savedGun
                                 : connection.paired ? connection.gun
                                                     : lasergame::Mac();
  if (current == savedGun && !memcmp(record, savedPairRecord, 24) && EEPROM.read(26) == reservation)
    return;
  EEPROM.write(26, reservation);
  for (uint8_t i = 0; i < 24; ++i) EEPROM.write(32 + i, record[i]);
  for (int i = 0; i < 6; ++i) EEPROM.write(12 + i, current.bytes[i]);
  if (!lasergame::commitStorage()) {
    radio.ready = false;
    connection.out.count = 0;
    Serial.println("Target pairing storage failed; restore through USB");
    return;
  }
  memcpy(savedPairRecord, record, 24);
  savedGun = current;
}

void showLeds(uint32_t now) {
  lasergame::blueUpdate49().idle(kLinkLed,power410.on);
  if(power410.on){
    // Keep red/green levels unchanged. Refresh black to clear a missed/later frame.
    lasergame::blueUpdate49().stop();
    if(!powerLedsOff410||lasergame::elapsed(now,lastLedUpdate,500)){
      fill_solid(leds,kLedCount,CRGB::Black);FastLED.show();powerLedsOff410=true;lastLedUpdate=now;
    }
    return;
  }
  powerLedsOff410=false;digitalWrite(kPowerLed,HIGH);
  if(targetTestMode411()){
    digitalWrite(kAliveLed,LOW);digitalWrite(kLinkLed,LOW);
    if(!lasergame::targetLedFrameDue49(now,lastLedUpdate,lastIrActivity))return;
    lastLedUpdate=now;
    const bool dark=testHadHit411&&!lasergame::elapsed(now,testHit411.started,lasergame::kTestDarkMs411);
    fill_solid(leds,kLedCount,dark?CRGB::Black:hasAppliedColor41?lastAppliedColor41:CRGB(CHSV(targetIdleHue49(),255,120)));
    FastLED.show();return;
  }
  const bool usable = connection.online && connection.paired && !connection.pending && connection.transactionPhase==3;
  const bool colorKnown =
      colorOwner41 == connection.gun && colorToken41 == connection.preparedToken;
  if(usable&&(connection.state&(1u<<8))&&colorKnown){
    lastAppliedColor41=CRGB(uint8_t(teamColor41>>16),uint8_t(teamColor41>>8),uint8_t(teamColor41));hasAppliedColor41=true;
  }
  const CRGB color=hasAppliedColor41?lastAppliedColor41:CRGB(CHSV(targetIdleHue49(),255,120));
  const bool alive = connection.state & (1 << 9);
  const bool lights = connection.state & (1 << 11);
  digitalWrite(kLinkLed, LOW);
  digitalWrite(kAliveLed, lasergame::pairingGreen49(now,usable,connection.pending||connection.paired));
  // Keep a nine-pixel frame atomic (~270 us), normally during an IR gap.
  // Under continuous noise, bound deferral to 100 ms rather than freeze LEDs.
  if (wasAlive && !alive) {
    deathAnimation = true;
    deathAnimationStarted = now;
  }
  wasAlive = alive;
  // Nonblocking animation: service IR and radio every loop.
  if (!lasergame::targetLedFrameDue49(now,lastLedUpdate,lastIrActivity)) return;
  lastLedUpdate = now;
  fill_solid(leds, kLedCount, CRGB::Black);
  if (!usable) {
    if (connection.position == 2 || (now / (connection.pending ? 140 : 400)) % 2)
      fill_solid(leds, kLedCount, color);
  } else if (deathAnimation && !alive && lights) {
    const uint32_t age = now - deathAnimationStarted;
    if (age < 200) {
      fill_solid(leds, kLedCount, color);
      for (auto& pixel : leds) pixel.nscale8(uint8_t(255 - age));
    } else
      deathAnimation = false;
  } else if (alive && lights) {
    deathAnimation = false;
    fill_solid(leds, kLedCount, color);
    const uint8_t phase=(now/50)%kLedCount;
    for (uint8_t gap = 0; gap < 5; ++gap) leds[(phase + gap) % kLedCount] = CRGB::Black;
  }
  FastLED.show();
}

lasergame::AckCode41 applyTargetTest411(const lasergame::Packet& packet){
  using namespace lasergame;
  if(packet.term!=mainRole.generation)return AckNotMain41;
  uint8_t bytes[kTestRecordBytes411];for(size_t i=0;i<sizeof(bytes);++i)bytes[i]=EEPROM.read(kTargetTestOffset411+i);
  TestModeState411 next;bool duplicate=false;const auto code=next.decode20(bytes)?next.check(mainRole.id,packet,duplicate):AckStorage41;
  if(code!=AckOk41)return code;
  const bool on=packet.value&1;bool wake=on&&(!next.on()||(packet.value&kTestWake411));
  if(on&&(connection.pending||hitDelivery.pending))return AckBusy41;
  if(!duplicate){
    if(wake){uint8_t power[kPowerRecordBytes410];for(size_t i=0;i<sizeof(power);++i)power[i]=EEPROM.read(kTargetPowerOffset410+i);
      const auto status=stagePowerOff411(power,mainRole.id,packet.term,packet.value>>8);
      // A later explicit per-device sleep choice wins over an older test entry.
      if(status==AckConflict41){LowPowerState410 newer;
        if(!newer.decode(power)||newer.main!=mainRole.id||newer.generation!=packet.term||newer.ticket<=uint32_t(packet.value>>8))return status;
        wake=false;
      }else if(status!=AckOk41)return status;
      if(wake)for(size_t i=0;i<sizeof(power);++i)EEPROM.write(kTargetPowerOffset410+i,power[i]);}
    next.main=mainRole.id;next.generation=packet.term;next.ticket=packet.value>>8;next.flags=uint8_t(packet.value);next.encode20(bytes);
    for(size_t i=0;i<sizeof(bytes);++i)EEPROM.write(kTargetTestOffset411+i,bytes[i]);
    uint8_t role[8];encodeMain(mainRole,role);for(size_t i=0;i<sizeof(role);++i)EEPROM.write(232+i,role[i]);
    // Explicit stopped test intent releases a stale round reservation, never
    // its saved owner, physical sibling, finalized pairing or full token.
    if(on)EEPROM.write(26,0);
    if(!commitStorage())return AckStorage41;
    mainRole.dirty=false;
    if(wake){uint8_t power[kPowerRecordBytes410];for(size_t i=0;i<sizeof(power);++i)power[i]=EEPROM.read(kTargetPowerOffset410+i);
      power410.decode(power);connection.lowPower=power410.on;if(!power410.on)irrecv.enableIRIn();}
  }
  const bool wasEnabled=targetTestMode411(),linksChange=wasEnabled!=next.on();
  const bool changed=test411.state.value()!=next.value()||test411.state.generation!=next.generation||(!wasEnabled&&next.on());
  test411.apply(next);
  if(changed){testHit411.clear();testHadHit411=false;unsafeConfirm49.reset();if(!power410.on)irrecv.resume();
    if(linksChange){connection.online=connection.accepted=false;connection.out.count=0;deathAnimation=false;wasAlive=true;}
    if(on){connection.state&=~uint32_t(1<<10);connection.proposedState&=~uint32_t(1<<10);connection.match=0;}
    reports41.mark(2,millis()-30000);}
  showLeds(millis());return AckOk41;
}
void handleTestIr411(uint32_t now){
  using namespace lasergame;
  if(testHit411.pending||(testHadHit411&&!elapsed(now,testHit411.started,kTestDarkMs411))){unsafeConfirm49.reset();return;}
  const auto& state=test411.state;Shot shot;uint32_t value=0;uint8_t shooter=0;
  if(state.unsafe()){
    uint16_t frame=0;if(!unsafeIrShape49(irrecv,results,frame,state.decoder())){unsafeConfirm49.reset();return;}
    const uint16_t scope=uint16_t(state.ticket)?uint16_t(state.ticket):1;
    if(!unsafeConfirm49.accept(frame,state.main,state.ticket,scope,now,state.decoder()==3))return;
    // Unsafe capture alone cannot name a player. Attribute only a complete
    // strict-CRC shot; never guess a shooter from damaged/erased fields.
    if(decodeIr14Strict(frame,shot)&&shot.weapon)shooter=shot.player;
  }else{
    unsafeConfirm49.reset();if(!decodeIrCapture44(irrecv,results,shot,value,state.repair(),state.decoder())||!shot.weapon)return;
    shooter=shot.player;
  }
  if(testHit411.begin(shooter,state,now))testHadHit411=true;
}
void handleIr(uint32_t now) {
  // decode() leaves results untouched when no capture is available. Never let
  // an old raw buffer become another hit on the next loop iteration.
  results = decode_results{};
  const bool decoded = irrecv.decode(&results);
  if(test411.state.on()){if(targetTestMode411()&&results.rawbuf)handleTestIr411(now);return;}
  // save_buffer=true rearms in decode(). A second resume() here would discard
  // any next frame that started while we were reading the immutable copy.
  // Unsafe remains unattributed, but noise pulses and household remote frames
  // are not shots. The receiver demodulates carrier; only envelope is measurable.
  const bool unsafe = connection.online && connection.match && (connection.state & (1u << 17)) &&
                      (connection.state & (1u << 9)) && (connection.state & (1u << 10));
  const uint8_t decoder=(connection.state>>18)&3;
  const bool rateReady=lasergame::elapsed(now,lastHit,600);
  if(!unsafe||decoder!=3||hitDelivery.pending||!rateReady)unsafeConfirm49.reset();
  if (unsafe && results.rawbuf) {
    uint16_t frame=0;const bool shaped=lasergame::unsafeIrShape49(irrecv,results,frame,decoder);
    if(!shaped){unsafeConfirm49.reset();return;}
    if (!hitDelivery.pending && rateReady&&unsafeConfirm49.accept(frame,connection.gun.bytes[5],connection.preparedToken,connection.match,now,decoder==3)) {
      hadHit = true; lastHit = now; hitDelivery.beginUnsafe(connection.position, now, connection.match);
    }
    return;
  }
  if (!decoded) return;
  lasergame::Shot shot;
  uint32_t value = 0;
  const bool valid = lasergame::decodeIrCapture44(irrecv, results, shot, value, bool(connection.state & (1u << 16)),decoder);
  if (!valid) return;
  if (shot.weapon == 0) {
    if (shot.channel && connection.readyToPair(now)) radio.tune(shot.channel);
    connection.pairFromIr(lasergame::gunMac(shot.player), now);
  } else if (connection.online && (connection.state & (1 << 9)) && (connection.state & (1 << 10)) &&
             shot.weapon != 0 && shot.player != connection.gun.bytes[5]) {
    if (hitDelivery.pending) return;  // Never overwrite an unacknowledged accepted IR event.
    hadHit = true;
    lastHit = now;
    hitDelivery.begin(value, connection.position, now, connection.match);
  }
}

void setup() {
  pinMode(kPowerLed, OUTPUT);
  pinMode(kAliveLed, OUTPUT);
  pinMode(kLinkLed, OUTPUT);
  digitalWrite(kPowerLed, HIGH);
  digitalWrite(kAliveLed, LOW);
  digitalWrite(kLinkLed, LOW);
  lasergame::initializeInstalledImage();
  Serial.begin(115200);
  Serial.println(F("Target build identity v1"));
  lasergame::beginFlashAudit();
  pinMode(kRecvPin, INPUT_PULLUP);
  EEPROM.begin(256);
  if (!lasergame::recoverStorage()) {
    Serial.println("Target configuration recovery failed");
    return;
  }
  uint8_t self[6], sibling[6], gun[6];
  for (int i = 0; i < 6; ++i) {
    self[i] = EEPROM.read(i);
    sibling[i] = EEPROM.read(6 + i);
    gun[i] = EEPROM.read(12 + i);
  }
  connection.position = EEPROM.read(24);
  selfId = self[5];
  connection.baseHue = EEPROM.read(25);
  resetIdleHue49=connection.baseHue;
  uint8_t resetBytes49[lasergame::kTargetResetBytes49];for(size_t i=0;i<sizeof(resetBytes49);++i)resetBytes49[i]=EEPROM.read(lasergame::kTargetResetOffset49+i);
  lasergame::TargetResetFence49 resetFence49;if(resetFence49.decode(resetBytes49)&&resetFence49.generation)resetIdleHue49=resetFence49.hue;
  {uint8_t bytes[lasergame::kTargetColourBytes411];for(size_t i=0;i<sizeof(bytes);++i)bytes[i]=EEPROM.read(lasergame::kTargetColourOffset411+i);idleColour411.decode(bytes);}
  connection.sibling = lasergame::Mac(sibling);
  if (!lasergame::isTarget(lasergame::Mac(self)) || !lasergame::isTarget(connection.sibling) ||
      lasergame::Mac(self) == connection.sibling ||
      (connection.position != 1 && connection.position != 2) || connection.baseHue % 16) {
    Serial.println(
        "Invalid target identity: restore a validated backup; do not reinitialize assembled "
        "equipment");
    return;
  }
  connection.state = lasergame::targetState(connection.baseHue, false, true, false, true);
  if (!lasergame::armStorageGuard()) {
    Serial.println("Storage guard identity validation failed");
    return;
  }
  if (EEPROM.read(26) == 1) connection.state |= 1 << 10;
  connection.restore(lasergame::Mac(gun));
  savedGun = connection.paired ? connection.gun : lasergame::Mac();
  uint8_t kindRecord[8];
  for (uint8_t i = 0; i < 8; ++i) kindRecord[i] = EEPROM.read(240 + i);
  const bool migrating = lasergame::identityAbsent(kindRecord);
  for (uint8_t i = 0; i < 24; ++i) savedPairRecord[i] = EEPROM.read(32 + i);
  if (migrating) {
    connection.encodePairRecord(savedPairRecord);
    for (uint8_t i = 0; i < 24; ++i) EEPROM.write(32 + i, savedPairRecord[i]);
  }
  // Kind and pairing metadata must become durable in the same checkpoint.
  if (!lasergame::migrateIdentity(lasergame::Mac(self), connection.position == 1
                                                            ? lasergame::FrontKind
                                                            : lasergame::BackKind)) {
    Serial.println("Target identity integrity error");
    return;
  }
  if (!migrating && !connection.restorePairRecord(savedPairRecord, millis())) {
    Serial.println("Target pairing record integrity error; restore through USB");
    return;
  }
  lasergame::loadRole(mainRole);
  lasergame::saveRole(mainRole);
  {uint8_t bytes[lasergame::kPowerRecordBytes410];for(size_t i=0;i<sizeof(bytes);++i)bytes[i]=EEPROM.read(lasergame::kTargetPowerOffset410+i);power410.decode(bytes);connection.lowPower=power410.on;}
  {uint8_t bytes[lasergame::kTestRecordBytes411];for(size_t i=0;i<sizeof(bytes);++i)bytes[i]=EEPROM.read(lasergame::kTargetTestOffset411+i);test411.load(bytes);}
  mainLease410.begin(mainRole,millis());
  Serial.print(FPSTR(imageIdentity));
  Serial.printf_P(PSTR(" ID=%u position=%u sibling=%u gun=%u\n"), selfId,
                connection.position, connection.sibling.bytes[5], connection.gun.bytes[5]);
  FastLED.addLeds<WS2812, kLedPin, GRB>(leds, kLedCount);
  FastLED.setBrightness(lasergame::kTargetLedBrightness);
  irrecv.setTolerance(35); // Wider timing tolerance, still protected by CRC and field validation.
  irrecv.enableIRIn();
  if(power410.on)irrecv.disableIRIn();
  if (!radio.begin(lasergame::Mac(self), OnDataRecv))
    Serial.println("ESP-NOW initialization failed");
  networkRoutes.begin(0);
  reports41.begin(selfId, millis());
  reportBoot47=os_random();if(!reportBoot47)reportBoot47=1;
}

void loop() {
  static uint32_t lastAuditDrops = 0;
  const uint32_t auditDrops = lasergame::droppedFlashAudit();
  if (auditDrops != lastAuditDrops) {
    Serial.printf("Storage audit dropped %lu events\n", static_cast<unsigned long>(auditDrops));
    lastAuditDrops = auditDrops;
  }
  lasergame::FlashAuditEvent storageEvent;
  if (lasergame::popFlashAudit(storageEvent)) {
    Serial.printf("Storage %s addr=0x%lx bytes=%lu caller=0x%lx phase=%u result=%u\n",
                  storageEvent.operation == 1 ? "erase" : "write",
                  static_cast<unsigned long>(storageEvent.address),
                  static_cast<unsigned long>(storageEvent.size),
                  static_cast<unsigned long>(storageEvent.caller), storageEvent.phase,
                  storageEvent.result);
    if (radio.ready && !relayReceiver.active && !maintenanceMode) {
      lasergame::Packet audit(lasergame::StorageAudit, storageEvent.caller);
      audit.inSession(uint16_t(min(storageEvent.size, uint32_t(65535))));
      audit.term = (storageEvent.address & 0xffffff) | (uint32_t(storageEvent.operation) << 24) |
                   (uint32_t(storageEvent.phase) << 28) | (uint32_t(storageEvent.result & 3) << 30);
      radio.broadcast(audit);
    }
  }
  if (relayReceiver.active) {
    relayReceiver.service();
    if (relayReceiver.failed && relayReceiver.recoverable) {
      relayReceiver.recoverable = false;
      if (radio.begin(lasergame::Mac(EEPROM.getConstDataPtr()), OnDataRecv)) {
        relayReceiver.active = false;
        connection.online = false;
        irrecv.enableIRIn();
        Serial.println("Update failed; previous firmware radio resumed without retry");
      }
    }
    delay(1);
    return;
  }
  if (maintenanceMode) {
    maintenance.handle();
    delay(1);
    return;
  }
  if (lasergame::storageGuard().failed) {
    radio.ready = false;
    digitalWrite(kLinkLed, LOW);
    digitalWrite(kAliveLed, LOW);
    digitalWrite(kPowerLed, bool((millis()/800)%2));
    delay(1);
    return;
  }
  if (!radio.ready) {
    delay(10);
    return;
  }
  const uint32_t now = millis();
  lasergame::Packet failureReport;
  if (relayReceiver.nextFailureReport(now, failureReport))
    radio.send(lasergame::gunMac(mainRole.id), failureReport);
  networkRoutes.service(
      radio, mainRole,
      connection.pending || connection.online || bool(connection.state & (1 << 10)));
  if (lastService) maxServiceGap = max(maxServiceGap, uint32_t(now - lastService));
  lastService = now;
  lasergame::Received event;
  uint8_t processed = 0;
  while (processed++ < 16 && radio.pop(event)) {
    if(event.packet.idMessage==lasergame::kTestState411){
      if(mainRole.controls(event.from,event.packet)&&lasergame::testStateShape411(event.packet)){
        const auto code=applyTargetTest411(event.packet);
        if(code!=lasergame::AckOk41||test411.acknowledgeAllowed())radio.send(event.from,lasergame::testStateAck411(event.packet,code));
      }
      continue;
    }
    if(event.packet.idMessage==lasergame::kTestHitAck411){testHit411.acknowledge(event.from,event.packet,mainRole);continue;}
    if(event.packet.idMessage==lasergame::kMetadataRequest47){
      if(lasergame::isGun(event.from)&&!event.packet.session()&&!event.packet.value&&(!event.packet.term||event.packet.term==reportBoot47))
        {metadataDelivery47.reconnect(event.from.bytes[5],now);targetHealth47(now);reports41.mark(1,now);}
      continue;
    }
    if(event.packet.idMessage==lasergame::kMetadataAck47){
      lasergame::RadioReport47 ack;ack.packet=event.packet;memcpy(ack.extra,event.extra,sizeof(ack.extra));
      metadataDelivery47.acknowledge(event.from,ack,reportBoot47);
      continue;
    }
    if(lasergame::isGun(event.from)&&(event.packet.idMessage==lasergame::kKitReport47||event.packet.idMessage==lasergame::kKitScope47||event.packet.idMessage==lasergame::Telemetry)){
      const uint8_t peer=event.from.bytes[5]-1;reportingPeers47[peer]=now?now:1;
      if(event.packet.idMessage==lasergame::kKitReport47||event.packet.idMessage==lasergame::kKitScope47){
        lasergame::RadioReport47 report;report.packet=event.packet;memcpy(report.extra,event.extra,sizeof(report.extra));
        const uint32_t boot=event.packet.idMessage==lasergame::kKitScope47?event.packet.term:lasergame::kitBoot47(report);
        if(metadataDelivery47.observerBoot(peer+1)!=boot){
          metadataDelivery47.reconnect(peer+1,now,boot);reportDiscovery47.need(peer+1,now);
          if(event.from==connection.gun||peer+1==mainRole.id)reportingMainKnown47=false;
          if(peer+1==mainRole.id){test411.ackCopies=0;reports41.mark(2,now-30000);}
        }
        if(event.from==connection.gun&&event.packet.idMessage==lasergame::kKitScope47&&event.packet.value==connection.preparedToken&&
           uint8_t(event.packet.session()>>(connection.position==2?8:0))==selfId&&
           uint8_t(event.packet.session()>>(connection.position==2?0:8))==connection.sibling.bytes[5])ownerScopeBoot47=boot;
        if(event.from==connection.gun&&!ownerScopeBoot47)reportDiscovery47.need(peer+1,now);
        if(event.packet.idMessage==lasergame::kKitReport47&&event.from==lasergame::gunMac(mainRole.id)&&
           metadataDelivery47.observerBoot(peer+1)==boot)mainLease410.kit(peer+1,now);
      }
    }
    if (event.packet.idMessage == lasergame::MainClaim && lasergame::isGun(event.from) &&
        event.packet.reserved[0] == lasergame::kProtocolVersion && event.packet.value >= 1 &&
        event.packet.value <= lasergame::kPlayers)
      {mainLease410.claim(event.from,event.packet,0,mainRole,now,
         connection.reservedForRound()||updateMode.pending||relayReceiver.active);
        if(event.packet.value==mainRole.id&&event.packet.term==mainRole.generation){reportingMainKnown47=true;reportDiscovery47.clear();}}
    networkRoutes.observeMain(event.from, event.packet, mainRole, now);
    if(event.packet.idMessage==lasergame::kKitReset49){
      if(!mainRole.controls(event.from,event.packet)||!lasergame::kitResetShape49(event.packet))continue;
      uint8_t bytes[lasergame::kTargetResetBytes49];for(size_t i=0;i<sizeof(bytes);++i)bytes[i]=EEPROM.read(lasergame::kTargetResetOffset49+i);
      lasergame::TargetResetFence49 fence;bool duplicate=false;
      auto status=!lasergame::storageGuard().failed&&fence.decode(bytes)?fence.check(mainRole.id,event.packet,duplicate):lasergame::AckStorage41;
      if(status==lasergame::AckOk41&&!duplicate){
        uint8_t power[lasergame::kPowerRecordBytes410],test[lasergame::kTestRecordBytes411],colour[lasergame::kTargetColourBytes411];
        for(size_t i=0;i<sizeof(power);++i)power[i]=EEPROM.read(lasergame::kTargetPowerOffset410+i);
        for(size_t i=0;i<sizeof(test);++i)test[i]=EEPROM.read(lasergame::kTargetTestOffset411+i);
        for(size_t i=0;i<sizeof(colour);++i)colour[i]=EEPROM.read(lasergame::kTargetColourOffset411+i);
        const uint32_t ticket=event.packet.value>>8;lasergame::TargetColourState411 nextColour;bool colourDuplicate=false;
        auto colourPacket=event.packet;colourPacket.idMessage=lasergame::kTargetColourCommand411;colourPacket.inSession(lasergame::kTargetColourScope411);
        status=lasergame::stagePowerOff411(power,mainRole.id,event.packet.term,ticket);
        if(status==lasergame::AckOk41)status=lasergame::stageTestOff411(test,mainRole.id,event.packet.term,ticket);
        if(status==lasergame::AckOk41)status=nextColour.decode(colour)?nextColour.check(mainRole.id,colourPacket,colourDuplicate):lasergame::AckStorage41;
        if(status!=lasergame::AckOk41){radio.send(event.from,lasergame::kitResetAck49(event.packet,status));continue;}
        nextColour.main=mainRole.id;nextColour.generation=event.packet.term;nextColour.ticket=ticket;nextColour.hue=uint8_t(event.packet.value);nextColour.encode(colour);
        fence.generation=event.packet.term;fence.ticket=event.packet.value>>8;fence.main=mainRole.id;fence.hue=uint8_t(event.packet.value);
        fence.encode(bytes);for(size_t i=0;i<sizeof(bytes);++i)EEPROM.write(lasergame::kTargetResetOffset49+i,bytes[i]);
        for(size_t i=0;i<sizeof(power);++i)EEPROM.write(lasergame::kTargetPowerOffset410+i,power[i]);
        for(size_t i=0;i<sizeof(test);++i)EEPROM.write(lasergame::kTargetTestOffset411+i,test[i]);
        for(size_t i=0;i<sizeof(colour);++i)EEPROM.write(lasergame::kTargetColourOffset411+i,colour[i]);
        uint8_t role[8];lasergame::encodeMain(mainRole,role);for(size_t i=0;i<sizeof(role);++i)EEPROM.write(232+i,role[i]);
        connection.unpair();connection.match=0;connection.out.count=0;
        hitDelivery=lasergame::HitDelivery();unsafeConfirm49.reset();deathAnimation=false;wasAlive=true;
        colorToken41=teamColor41=0;colorOwner41=lasergame::Mac();colorReceipt47=lasergame::ColorReceipt47();
        uint8_t pair[24];connection.encodePairRecord(pair);EEPROM.write(26,0);
        for(size_t i=0;i<sizeof(pair);++i)EEPROM.write(32+i,pair[i]);for(size_t i=0;i<6;++i)EEPROM.write(12+i,0);
        if(!lasergame::commitStorage())status=lasergame::AckStorage41;
        else{
          mainRole.dirty=false;memcpy(savedPairRecord,pair,sizeof(pair));savedGun=lasergame::Mac();resetIdleHue49=fence.hue;idleColour411=nextColour;
          power410.decode(power);connection.lowPower=false;test411.state.decode20(test);test411.stop();testHit411=lasergame::TestHitDelivery411();testHadHit411=false;hasAppliedColor41=false;
          irrecv.enableIRIn();showLeds(millis());
        }
      }
      radio.send(event.from,lasergame::kitResetAck49(event.packet,status));continue;
    }
    if(event.packet.idMessage==lasergame::kTargetColourCommand411){
      if(!mainRole.controls(event.from,event.packet)||!lasergame::targetColourShape411(event.packet))continue;
      uint8_t bytes[lasergame::kTargetColourBytes411];for(size_t i=0;i<sizeof(bytes);++i)bytes[i]=EEPROM.read(lasergame::kTargetColourOffset411+i);
      lasergame::TargetColourState411 next;bool duplicate=false;auto code=next.decode(bytes)?next.check(mainRole.id,event.packet,duplicate):lasergame::AckStorage41;
      if(code==lasergame::AckOk41&&!duplicate){
        if(connection.reservedForRound())code=lasergame::AckBusy41;
        else{
          next.main=mainRole.id;next.generation=event.packet.term;next.ticket=event.packet.value>>8;next.hue=uint8_t(event.packet.value);next.encode(bytes);
          for(size_t i=0;i<sizeof(bytes);++i)EEPROM.write(lasergame::kTargetColourOffset411+i,bytes[i]);
          uint8_t role[8];lasergame::encodeMain(mainRole,role);for(size_t i=0;i<sizeof(role);++i)EEPROM.write(232+i,role[i]);
          if(!lasergame::commitStorage())code=lasergame::AckStorage41;else{mainRole.dirty=false;idleColour411=next;hasAppliedColor41=false;showLeds(now);}
        }
      }
      radio.send(event.from,lasergame::targetColourAck411(event.packet,code));continue;
    }
    if(event.packet.idMessage==lasergame::kLowPowerCommand410){
      if(!mainRole.controls(event.from,event.packet)||!lasergame::lowPowerShape410(event.packet))continue;
      uint8_t bytes[lasergame::kPowerRecordBytes410];for(size_t i=0;i<sizeof(bytes);++i)bytes[i]=EEPROM.read(lasergame::kTargetPowerOffset410+i);
      lasergame::LowPowerState410 next;bool duplicate=false;auto code=next.decode(bytes)?next.check(mainRole.id,event.packet,duplicate):lasergame::AckStorage41;
      if(code==lasergame::AckOk41&&!duplicate){
        if((event.packet.value&1)&&(connection.reservedForRound()||connection.pending))code=lasergame::AckBusy41;
        else{
          next.main=mainRole.id;next.generation=event.packet.term;next.ticket=event.packet.value>>8;next.on=event.packet.value&1;next.encode(bytes);
          for(size_t i=0;i<sizeof(bytes);++i)EEPROM.write(lasergame::kTargetPowerOffset410+i,bytes[i]);
          uint8_t role[8];lasergame::encodeMain(mainRole,role);for(size_t i=0;i<sizeof(role);++i)EEPROM.write(232+i,role[i]);
          if(!lasergame::commitStorage())code=lasergame::AckStorage41;
          else{mainRole.dirty=false;power410=next;connection.lowPower=next.on;if(next.on){irrecv.disableIRIn();powerLedsOff410=false;}else irrecv.enableIRIn();showLeds(millis());}
        }
      }
      radio.send(event.from,lasergame::lowPowerAck410(event.packet,code));continue;
    }
    if(event.packet.idMessage==lasergame::BuildProbe){
      const auto& packet=event.packet;
      if(mainRole.controls(event.from,packet)&&!connection.reservedForRound()&&!packet.session()&&
         packet.value&&packet.value<=65535&&lasergame::installedImage().fingerprint){
        const uint64_t tag=lasergame::installedImage().fingerprint;
        lasergame::Packet reply(lasergame::BuildIdentity,uint32_t(tag));reply.term=uint32_t(tag>>32);
        reply.inSession(uint16_t(packet.value));radio.send(event.from,reply);
      }
      continue;
    }
    if(event.packet.idMessage==lasergame::kHomeOta){
      lasergame::RadioReport47 image;image.packet=event.packet;memcpy(image.extra,event.extra,sizeof(image.extra));
      if(!mainRole.controls(event.from,event.packet)||!lasergame::validReport47(image)||!lasergame::passwordConfigured()||
         test411.state.on()||connection.pending||relayReceiver.active||event.packet.value==lasergame::lastFlashResult()||event.packet.value==relayReceiver.token)continue;
      // Main already fenced the stopped round; retain owner/sibling/full token.
      connection.state&=~uint32_t(1<<10);connection.proposedState&=~uint32_t(1<<10);savePairing();
      lasergame::saveRole(mainRole);if(mainRole.dirty||lasergame::storageGuard().failed)continue;
      irrecv.disableIRIn();esp_now_deinit();radio.ready=false;fill_solid(leds,kLedCount,CRGB::Black);FastLED.show();
      relayReceiver.beginHome(mainRole.id,image,"target",selfId,kLinkLed);return;
    }
    if(event.packet.idMessage==lasergame::RelayUpdate&&mainRole.controls(event.from,event.packet)&&
       event.packet.session()==lasergame::kRelayStoppedAssertion&&event.packet.value&&event.packet.value<=0xffffff&&
       uint8_t(event.packet.value)>=20&&uint8_t(event.packet.value)<=51&&lasergame::passwordConfigured()){
      // An explicit operator/Main stop fence, not a heartbeat or timeout.
      // Retain owner, sibling and token; clear only the stale round reservation.
      connection.state&=~uint32_t(1<<10);connection.proposedState&=~uint32_t(1<<10);
      savePairing();if(lasergame::storageGuard().failed)continue;
    }
    if(event.packet.idMessage==lasergame::RelayUpdate&&mainRole.controls(event.from,event.packet)&&
       connection.reservedForRound()&&event.packet.value&&event.packet.value<=0xffffff){
      lasergame::Packet refusal(lasergame::FlashFailure,event.packet.value);refusal.term=uint32_t(-210);
      radio.send(lasergame::gunMac(mainRole.id),refusal);continue;
    }
    if (event.packet.idMessage == lasergame::RelayUpdate &&
        mainRole.controls(event.from, event.packet) && !connection.reservedForRound() &&
        event.packet.value && event.packet.value <= 0xffffff && uint8_t(event.packet.value) >= 20 &&
        uint8_t(event.packet.value) <= 51 && lasergame::passwordConfigured()) {
      lasergame::saveRole(mainRole);
      if (mainRole.dirty) {
        Serial.println("Main role storage failed");
        return;
      }
      irrecv.disableIRIn();
      esp_now_deinit();
      radio.ready = false;
      fill_solid(leds, kLedCount, CRGB::Black);
      FastLED.show();
      digitalWrite(kAliveLed, LOW);
      relayReceiver.begin(mainRole.id, radio.channel, event.packet.value, "target", selfId,
                          kLinkLed);
      return;
    }
    updateMode.owner = lasergame::gunMac(mainRole.id);
    const uint8_t reply =
        mainRole.controls(event.from, event.packet)
            ? updateMode.receive(event.from, event.packet, connection.reservedForRound(),
                                 lasergame::passwordConfigured(), now)
            : 0;
    if (reply)
      radio.broadcast(lasergame::Packet(lasergame::MaintenanceReply,
                                        lasergame::updateReply(event.packet.value, reply)));
    if (event.packet.reserved[0] == lasergame::kProtocolVersion && event.from == connection.gun &&
        event.packet.idMessage == lasergame::HitAck &&
        (!hitDelivery.unsafe || event.packet.session()==hitDelivery.match))
      hitDelivery.acknowledge(event.packet.value, event.packet.term);
    colorReceipt47.scope(connection.gun,connection.preparedToken,connection.online&&connection.paired&&!connection.pending);
    if(event.packet.idMessage==lasergame::kColorReport47){
      lasergame::RadioReport47 report,ack;report.packet=event.packet;memcpy(report.extra,event.extra,sizeof(report.extra));
      if(colorReceipt47.accept(event.from,report,ack)){
        const uint32_t boot=lasergame::profileRead32(report.extra);
        if(metadataDelivery47.observerBoot(event.from.bytes[5])!=boot){
          metadataDelivery47.reconnect(event.from.bytes[5],now,boot);reportDiscovery47.need(event.from.bytes[5],now);
        }
        teamColor41=colorReceipt47.value();colorToken41=connection.preparedToken;colorOwner41=event.from;radio.sendReport(event.from,ack);
      }
    }
    if(test411.state.on())continue;
    connection.receive(event.from, event.packet, now);
    if(hitDelivery.pending&&hitDelivery.match!=connection.match)hitDelivery.pending=false;
    savePairing();  // Persist phase/owner before an application commit echo leaves.
    radio.flush(connection.out);
  }
  lasergame::saveRole(mainRole);
  if (updateMode.pending && connection.reservedForRound()) {
    radio.send(lasergame::hostMac(),
               lasergame::Packet(lasergame::MaintenanceReply,
                                 lasergame::updateReply(updateMode.token, lasergame::UpdateBusy)));
    updateMode.pending = false;
  }
  if (updateMode.ready(now)) {
    updateMode.pending = false;
    irrecv.disableIRIn();
    esp_now_deinit();
    radio.ready = false;
    digitalWrite(kAliveLed, LOW);
    digitalWrite(kLinkLed, LOW);
    fill_solid(leds, kLedCount, CRGB::Black);
    FastLED.show();
    maintenanceMode = true;
    maintenance.begin("target", selfId, uint8_t(updateMode.token), mainRole.id, radio.channel,kLinkLed);
    return;
  }
  if(!test411.state.on())connection.tick(now);
  radio.flush(connection.out);
  static bool reportedOnline = false;
  if (reportedOnline != connection.online) {
    reportedOnline = connection.online;
    Serial.printf("Target %u link=%s gun=%u\n", selfId, reportedOnline ? "online" : "offline",
                  connection.gun.bytes[5]);
  }
  if(!test411.state.on())savePairing();
  if (!digitalRead(kRecvPin)) lastIrActivity = now;
  if(!power410.on)handleIr(now);
  if (connection.online&&!test411.state.on())
    hitDelivery.tick(connection.gun, connection.out, now);
  else
    hitDelivery.pending = false;
  radio.flush(connection.out);
  {lasergame::Packet packet;if(targetTestMode411()&&!power410.on&&testHit411.next(now,packet))radio.broadcast(packet);}
  showLeds(now);
  const uint32_t liveStatus =
      connection.baseHue |
      (uint32_t(connection.online && connection.paired && !connection.pending) << 8) |
      (uint32_t(connection.position == 2) << 9) | (uint32_t(connection.paired) << 10) |
      (uint32_t(connection.transactionPhase == 3 && connection.paired && !connection.pending)
       << 11) |
      (uint32_t(power410.on) << 12)|(uint32_t(targetTestMode411())<<13)|
      (uint32_t(targetTestMode411()&&testHadHit411&&!lasergame::elapsed(now,testHit411.started,lasergame::kTestDarkMs411))<<14)|
      (1u<<15)|(uint32_t(connection.gun.bytes[5]) << 16)|(uint32_t(targetIdleHue49())<<24);
  static lasergame::ChangeReport statusChanges;
  const bool throughGun=reportingThroughGun47();
  if(!reportingMainKnown47){
    uint8_t peer=mainRole.id;
    if(!power410.on&&lasergame::isGun(connection.gun)&&connection.online)peer=connection.gun.bytes[5];
    reportDiscovery47.need(peer,now);
  }
  uint8_t missing=0;if(reportDiscovery47.next(now,missing))radio.send(lasergame::gunMac(missing),lasergame::Packet(lasergame::kMetadataRequest47,0));
  if(throughGun){
    if(reportingOwner47!=connection.gun||reportingToken47!=connection.preparedToken){
      metadataDelivery47.reconnect(connection.gun.bytes[5],now);
      reportingOwner47=connection.gun;reportingToken47=connection.preparedToken;
    }
  }else reportingOwner47=lasergame::Mac();
  uint16_t reportingMask47=0;
  if(throughGun)reportingMask47=uint16_t(1)<<(connection.gun.bytes[5]-1);
  else for(uint8_t id=0;id<lasergame::kPlayers;++id)if(reportingPeers47[id]&&!lasergame::elapsed(now,reportingPeers47[id],4000))reportingMask47|=uint16_t(1)<<id;
  metadataDelivery47.scope(reportingMask47,now);
  const bool changedStatus = !throughGun&&statusChanges.due(liveStatus, now);
  if (changedStatus) {
    radio.broadcast(lasergame::Packet(lasergame::Telemetry, liveStatus));
    reports41.mark(0, now);
  }
  const uint16_t periods[9] = {uint16_t(power410.on?3000:750),uint16_t(power410.on?30000:10000),30000,0,250,250,250,250,250};
  uint8_t report;
  if (reports41.next(periods, now, report)) {
    switch (report) {
      case 0:
        if (!throughGun&&!changedStatus) radio.broadcast(lasergame::Packet(lasergame::Telemetry, liveStatus));
        break;
      case 1:
        targetHealth47(now);
        break;
      case 2:
        if(test411.reportReady()&&(!test411.state.on()||targetTestMode411()))radio.broadcast(lasergame::testStateReport411(test411,mainRole));
        break;
      case 4: {
        lasergame::Packet caps(lasergame::Capabilities,
                               30 | uint32_t(lasergame::passwordConfigured()));
        caps.inSession(mainRole.id);
        caps.term = mainRole.generation;
        targetMetadataReport47(caps,now);
        break;
      }
      case 5:
        targetMetadataReport47(lasergame::Packet(lasergame::Firmware, lasergame::kFirmwareCode),now);
        break;
      case 6: {
        const uint32_t token = lasergame::lastFlashResult();
        if (token) targetMetadataReport47(lasergame::Packet(lasergame::FlashResult, token),now);
        break;
      }
      case 7:
      case 8: {
        lasergame::HardwareMetadata42 metadata;
        metadata.factory = radio.factoryMac;
        metadata.known = radio.factoryKnown;
        metadata.sibling = connection.sibling.bytes[5];
        metadata.position = connection.position;
        lasergame::Packet packet;
        if (metadata.packet(report - 7, packet)) targetMetadataReport47(packet,now);
        break;
      }
    }
  }
  {static uint32_t value=UINT32_MAX,term=0,changedAt=0,at=0;static uint8_t owner=0;const uint32_t next=power410.value();
    const uint32_t generation=power410.ticket?power410.generation:mainRole.generation;const uint8_t main=power410.ticket?power410.main:mainRole.id;
    if(value!=next||term!=generation||owner!=main){value=next;term=generation;owner=main;changedAt=now;at=now-3000;}
    const uint32_t period=power410.on||!lasergame::elapsed(now,changedAt,20000)?3000:30000;
    if(power410.valid&&lasergame::elapsed(now,at,period)){at=now;lasergame::Packet report(lasergame::kLowPowerReport410,value);report.term=term;report.inSession(lasergame::kLowPowerScope410|owner);radio.broadcast(report);}}
  delay(1);
}
