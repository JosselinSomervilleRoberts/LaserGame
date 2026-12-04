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
#include <hardware_metadata.h>
#include <kit_control.h>
#include <test_mode.h>
#include <hits.h>
#include <network_routes.h>
#include <main_lease.h>
#include <radio.h>
#include <home_receiver.h>
#include <report_delivery.h>
#include <target_color_preview.h>

constexpr uint16_t kLedPin = 4, kRecvPin = 2;
constexpr uint8_t kPowerLed = 14, kAliveLed = 12, kLinkLed = 13;
constexpr uint8_t kLedCount = 9;
static_assert(kLedCount <= 12, "Reassess IR timing before increasing the LED strip");
CRGB leds[kLedCount];
CRGB lastAppliedColor;bool hasAppliedColor=false;
// Enough for IR14 plus a few noise edges, not long household remote frames.
// A saved capture remains immutable while IRQ collection resumes immediately.
IRrecv irrecv(kRecvPin, 40, 15, true);
decode_results results;
lasergame::Radio radio;
lasergame::TargetConnection connection;
lasergame::HitDelivery hitDelivery;
lasergame::UnsafeIrConfirm unsafeConfirm;
lasergame::Mac savedGun;
uint8_t savedPairRecord[24] = {};
lasergame::MainRole mainRole;
lasergame::MainLease mainLease410;
lasergame::NetworkRoutes networkRoutes;
lasergame::HomeReceiver homeReceiver;
lasergame::LowPowerState lowPowerState;
lasergame::TestModeRuntime testController;
lasergame::TestHitDelivery testHit;
bool testHadHit=false;
bool targetTestMode(){return testController.enabled()&&testController.state.main==mainRole.id&&testController.state.generation==mainRole.generation;}
bool powerLedsOff=false;
const char imageIdentity[] PROGMEM = "LaserGame target " LASERGAME_FIRMWARE_VERSION " protocol5 scopedTelemetryV2 arena15V1 irTiming49 kitControls49 mainLease410 lowPowerControl410 deviceTools411 testMode411 homeOtaV1";
uint8_t selfId = 0;
uint8_t resetIdleHue=0;
lasergame::TargetColourState idleColour;
uint8_t targetIdleHue(){return idleColour.ticket?idleColour.hue:resetIdleHue;}
uint32_t lastLedUpdate = 0, lastHit = 0, lastTelemetry = 0;
uint32_t deathAnimationStarted = 0;
bool wasAlive = true, deathAnimation = false, deathAnimationVisible = false, hadHit = false;
uint32_t lastService = 0, maxServiceGap = 0;
uint32_t lastIrActivity = 0;
lasergame::ReportSchedule<9> reports;
uint32_t teamColor = 0;
uint32_t colorToken = 0;
lasergame::Mac colorOwner;
lasergame::ColorReceipt colorReceipt;
lasergame::TargetColorPreview targetPreview;
uint32_t reportBoot=0;
lasergame::MetadataDelivery<5> metadataDelivery;
lasergame::ReportDiscovery reportDiscovery;
uint32_t reportingPeers[lasergame::kPlayers]={};
uint32_t ownerScopeBoot=0;bool reportingMainKnown=false;
lasergame::Mac reportingOwner;uint32_t reportingToken=0;
bool reportingThroughGun(){return !lowPowerState.on&&!connection.gunLowPower&&!testController.state.on()&&connection.online&&connection.paired&&!connection.pending&&connection.transactionPhase==3&&
  ownerScopeBoot&&ownerScopeBoot==metadataDelivery.observerBoot(connection.gun.bytes[5]);}
void targetMetadataReport(const lasergame::Packet& packet,uint32_t now){
  const int8_t slot=lasergame::targetMetadataSlot(packet.idMessage);lasergame::RadioReport report;report.packet=packet;
  lasergame::profileWrite32(report.extra,reportBoot);
  if(slot<0||!metadataDelivery.next(slot,report,now))return;
  if(reportingThroughGun())radio.sendReport(connection.gun,report);else radio.broadcastReport(report);
}
void targetHealth(uint32_t now){
  const auto report=lasergame::healthReport(
    min(uint32_t(radio.received),uint32_t(65535))|(min(uint32_t(radio.malformed+radio.overflow),uint32_t(65535))<<16),
    min(uint32_t(ESP.getFreeHeap()),uint32_t(65535))|(min(maxServiceGap,uint32_t(65535))<<16),now/1000,reportBoot);
  if(reportingThroughGun())radio.sendReport(connection.gun,report);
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

uint32_t targetCurrentRgb(){
  if(connection.online&&connection.paired&&!connection.pending&&connection.transactionPhase==3&&
     (connection.state&(1u<<8))&&colorOwner==connection.gun&&colorToken==connection.preparedToken)return teamColor;
  const CRGB color=hasAppliedColor?lastAppliedColor:CRGB(CHSV(targetIdleHue(),255,120));
  return (uint32_t(color.r)<<16)|(uint32_t(color.g)<<8)|color.b;
}
void showLeds(uint32_t now) {
  targetPreview.scope(connection.gun,connection.preparedToken,ownerScopeBoot,
    connection.online&&connection.paired&&!connection.pending&&connection.transactionPhase==3&&
      ownerScopeBoot&&ownerScopeBoot==metadataDelivery.observerBoot(connection.gun.bytes[5]),
    !(connection.state&(1u<<10))&&!lowPowerState.on&&!testController.state.on());
  lasergame::blueUpdate().idle(kLinkLed,lowPowerState.on);
  if(lowPowerState.on){
    // Keep red/green levels unchanged. Refresh black to clear a missed/later frame.
    lasergame::blueUpdate().stop();
    if(!powerLedsOff||lasergame::elapsed(now,lastLedUpdate,500)){
      fill_solid(leds,kLedCount,CRGB::Black);FastLED.show();powerLedsOff=true;lastLedUpdate=now;
    }
    return;
  }
  powerLedsOff=false;digitalWrite(kPowerLed,HIGH);
  if(targetTestMode()){
    digitalWrite(kAliveLed,LOW);digitalWrite(kLinkLed,LOW);
    if(!lasergame::targetLedFrameDue(now,lastLedUpdate,lastIrActivity))return;
    lastLedUpdate=now;
    const bool dark=testHadHit&&!lasergame::elapsed(now,testHit.started,lasergame::kTestDarkMs);
    fill_solid(leds,kLedCount,dark?CRGB::Black:hasAppliedColor?lastAppliedColor:CRGB(CHSV(targetIdleHue(),255,120)));
    FastLED.show();return;
  }
  const bool usable = connection.online && connection.paired && !connection.pending && connection.transactionPhase==3;
  const bool colorKnown =
      colorOwner == connection.gun && colorToken == connection.preparedToken;
  if(usable&&(connection.state&(1u<<8))&&colorKnown){
    lastAppliedColor=CRGB(uint8_t(teamColor>>16),uint8_t(teamColor>>8),uint8_t(teamColor));hasAppliedColor=true;
  }
  const uint32_t previewColor=targetPreview.value();
  const CRGB color=targetPreview.active(now)?CRGB(uint8_t(previewColor>>16),uint8_t(previewColor>>8),uint8_t(previewColor)):
    hasAppliedColor?lastAppliedColor:CRGB(CHSV(targetIdleHue(),255,120));
  const bool playing = connection.state & (1 << 10);
  const bool alive = !playing || (connection.state & (1 << 9));
  const bool lights = connection.state & (1 << 11);
  digitalWrite(kLinkLed, LOW);
  digitalWrite(kAliveLed, lasergame::pairingGreen(now,usable,connection.pending||connection.paired));
  // Keep a nine-pixel frame atomic (~270 us), normally during an IR gap.
  // Under continuous noise, bound deferral to 100 ms rather than freeze LEDs.
  if (!playing || !lights) deathAnimation = false; // A retained death is not lobby darkness.
  if (playing && wasAlive && !alive) {
    deathAnimation = lights;
    deathAnimationVisible = false;
  }
  wasAlive = alive;
  // Nonblocking animation: service IR and radio every loop.
  if (!lasergame::targetLedFrameDue(now,lastLedUpdate,lastIrActivity)) return;
  lastLedUpdate = now;
  fill_solid(leds, kLedCount, CRGB::Black);
  if (!usable && !playing) {
    if ((!connection.paired || lights) &&
        (connection.position == 2 || (now / (connection.pending ? 140 : 400)) % 2))
      fill_solid(leds, kLedCount, color);
  } else if (deathAnimation && !alive && lights) {
    // Start the white interval at the first rendered frame, not while an IR
    // capture is deferring LEDs. Never block radio/IR for the visual effect.
    if(!deathAnimationVisible){deathAnimationStarted=now;deathAnimationVisible=true;}
    const uint32_t age = now - deathAnimationStarted;
    if (age < 100) {
      fill_solid(leds, kLedCount, CRGB(255,255,255));
    } else
      deathAnimation = false;
  } else if (alive && lights) {
    deathAnimation = false;
    fill_solid(leds, kLedCount, color);
    if(!playing){
      const uint8_t phase=(now/50)%kLedCount;
      for (uint8_t gap = 0; gap < 5; ++gap) leds[(phase + gap) % kLedCount] = CRGB::Black;
    }
  }
  FastLED.show();
}

lasergame::AckCode applyTargetTest(const lasergame::Packet& packet){
  using namespace lasergame;
  if(packet.term!=mainRole.generation)return AckNotMain;
  uint8_t bytes[kTestRecordBytes];for(size_t i=0;i<sizeof(bytes);++i)bytes[i]=EEPROM.read(kTargetTestOffset+i);
  TestModeState next;bool duplicate=false;const auto code=next.decode20(bytes)?next.check(mainRole.id,packet,duplicate):AckStorage;
  if(code!=AckOk)return code;
  const bool on=packet.value&1;bool wake=on&&(!next.on()||(packet.value&kTestWake));
  if(on&&(connection.pending||hitDelivery.pending))return AckBusy;
  if(!duplicate){
    if(wake){uint8_t power[kPowerRecordBytes];for(size_t i=0;i<sizeof(power);++i)power[i]=EEPROM.read(kTargetPowerOffset+i);
      const auto status=stagePowerOff(power,mainRole.id,packet.term,packet.value>>8);
      // A later explicit per-device sleep choice wins over an older test entry.
      if(status==AckConflict){LowPowerState newer;
        if(!newer.decode(power)||newer.main!=mainRole.id||newer.generation!=packet.term||newer.ticket<=uint32_t(packet.value>>8))return status;
        wake=false;
      }else if(status!=AckOk)return status;
      if(wake)for(size_t i=0;i<sizeof(power);++i)EEPROM.write(kTargetPowerOffset+i,power[i]);}
    next.main=mainRole.id;next.generation=packet.term;next.ticket=packet.value>>8;next.flags=uint8_t(packet.value);next.encode20(bytes);
    for(size_t i=0;i<sizeof(bytes);++i)EEPROM.write(kTargetTestOffset+i,bytes[i]);
    uint8_t role[8];encodeMain(mainRole,role);for(size_t i=0;i<sizeof(role);++i)EEPROM.write(232+i,role[i]);
    // Explicit stopped test intent releases a stale round reservation, never
    // its saved owner, physical sibling, finalized pairing or full token.
    if(on)EEPROM.write(26,0);
    if(!commitStorage())return AckStorage;
    mainRole.dirty=false;
    if(wake){uint8_t power[kPowerRecordBytes];for(size_t i=0;i<sizeof(power);++i)power[i]=EEPROM.read(kTargetPowerOffset+i);
      lowPowerState.decode(power);connection.lowPower=lowPowerState.on;if(!lowPowerState.on)irrecv.enableIRIn();}
  }
  const bool wasEnabled=targetTestMode(),linksChange=wasEnabled!=next.on();
  const bool changed=testController.state.value()!=next.value()||testController.state.generation!=next.generation||(!wasEnabled&&next.on());
  testController.apply(next);
  if(changed){testHit.clear();testHadHit=false;unsafeConfirm.reset();if(!lowPowerState.on)irrecv.resume();
    if(linksChange){connection.online=connection.accepted=false;connection.out.count=0;deathAnimation=false;wasAlive=true;}
    if(on){connection.state&=~uint32_t(1<<10);connection.proposedState&=~uint32_t(1<<10);connection.match=0;}
    reports.mark(2,millis()-30000);}
  showLeds(millis());return AckOk;
}
void handleTestIr(uint32_t now){
  using namespace lasergame;
  if(testHit.pending||(testHadHit&&!elapsed(now,testHit.started,kTestDarkMs))){unsafeConfirm.reset();return;}
  const auto& state=testController.state;Shot shot;uint32_t value=0;uint8_t shooter=0;
  if(state.unsafe()){
    uint16_t frame=0;if(!unsafeIrShape(irrecv,results,frame,state.decoder())){unsafeConfirm.reset();return;}
    const uint16_t scope=uint16_t(state.ticket)?uint16_t(state.ticket):1;
    if(!unsafeConfirm.accept(frame,state.main,state.ticket,scope,now,state.decoder()==3))return;
    // Unsafe capture alone cannot name a player. Attribute only a complete
    // strict-CRC shot; never guess a shooter from damaged/erased fields.
    if(decodeIr14Strict(frame,shot)&&shot.weapon)shooter=shot.player;
  }else{
    unsafeConfirm.reset();if(!decodeIrCapture(irrecv,results,shot,value,state.repair(),state.decoder())||!shot.weapon)return;
    shooter=shot.player;
  }
  if(testHit.begin(shooter,state,now))testHadHit=true;
}
void handleIr(uint32_t now) {
  // decode() leaves results untouched when no capture is available. Never let
  // an old raw buffer become another hit on the next loop iteration.
  results = decode_results{};
  const bool decoded = irrecv.decode(&results);
  if(testController.state.on()){if(targetTestMode()&&results.rawbuf)handleTestIr(now);return;}
  // save_buffer=true rearms in decode(). A second resume() here would discard
  // any next frame that started while we were reading the immutable copy.
  // Unsafe remains unattributed, but noise pulses and household remote frames
  // are not shots. The receiver demodulates carrier; only envelope is measurable.
  const bool unsafe = connection.online && connection.match && (connection.state & (1u << 17)) &&
                      (connection.state & (1u << 9)) && (connection.state & (1u << 10));
  const uint8_t decoder=(connection.state>>18)&3;
  const bool rateReady=lasergame::elapsed(now,lastHit,600);
  if(!unsafe||decoder!=3||hitDelivery.pending||!rateReady)unsafeConfirm.reset();
  if (unsafe && results.rawbuf) {
    uint16_t frame=0;const bool shaped=lasergame::unsafeIrShape(irrecv,results,frame,decoder);
    if(!shaped){unsafeConfirm.reset();return;}
    if (!hitDelivery.pending && rateReady&&unsafeConfirm.accept(frame,connection.gun.bytes[5],connection.preparedToken,connection.match,now,decoder==3)) {
      hadHit = true; lastHit = now; hitDelivery.beginUnsafe(connection.position, now, connection.match);
    }
    return;
  }
  if (!decoded) return;
  lasergame::Shot shot;
  uint32_t value = 0;
  const bool valid = lasergame::decodeIrCapture(irrecv, results, shot, value, bool(connection.state & (1u << 16)),decoder);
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
  resetIdleHue=connection.baseHue;
  uint8_t resetBytes[lasergame::kTargetResetBytes];for(size_t i=0;i<sizeof(resetBytes);++i)resetBytes[i]=EEPROM.read(lasergame::kTargetResetOffset+i);
  lasergame::TargetResetFence resetFence;if(resetFence.decode(resetBytes)&&resetFence.generation)resetIdleHue=resetFence.hue;
  {uint8_t bytes[lasergame::kTargetColourBytes];for(size_t i=0;i<sizeof(bytes);++i)bytes[i]=EEPROM.read(lasergame::kTargetColourOffset+i);idleColour.decode(bytes);}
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
  {uint8_t bytes[lasergame::kPowerRecordBytes];for(size_t i=0;i<sizeof(bytes);++i)bytes[i]=EEPROM.read(lasergame::kTargetPowerOffset+i);lowPowerState.decode(bytes);connection.lowPower=lowPowerState.on;}
  {uint8_t bytes[lasergame::kTestRecordBytes];for(size_t i=0;i<sizeof(bytes);++i)bytes[i]=EEPROM.read(lasergame::kTargetTestOffset+i);testController.load(bytes);}
  mainLease410.begin(mainRole,millis());
  Serial.print(FPSTR(imageIdentity));
  Serial.printf_P(PSTR(" ID=%u position=%u sibling=%u gun=%u\n"), selfId,
                connection.position, connection.sibling.bytes[5], connection.gun.bytes[5]);
  FastLED.addLeds<WS2812, kLedPin, GRB>(leds, kLedCount);
  FastLED.setBrightness(lasergame::kTargetLedBrightness);
  irrecv.setTolerance(35); // Wider timing tolerance, still protected by CRC and field validation.
  irrecv.enableIRIn();
  if(lowPowerState.on)irrecv.disableIRIn();
  if (!radio.begin(lasergame::Mac(self), OnDataRecv))
    Serial.println("ESP-NOW initialization failed");
  networkRoutes.begin(0);
  reports.begin(selfId, millis());
  reportBoot=os_random();if(!reportBoot)reportBoot=1;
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
    if (radio.ready && !homeReceiver.active) {
      lasergame::Packet audit(lasergame::StorageAudit, storageEvent.caller);
      audit.inSession(uint16_t(min(storageEvent.size, uint32_t(65535))));
      audit.term = (storageEvent.address & 0xffffff) | (uint32_t(storageEvent.operation) << 24) |
                   (uint32_t(storageEvent.phase) << 28) | (uint32_t(storageEvent.result & 3) << 30);
      radio.broadcast(audit);
    }
  }
  if (homeReceiver.active) {
    homeReceiver.service();
    if (homeReceiver.failed && homeReceiver.recoverable) {
      homeReceiver.recoverable = false;
      if (radio.begin(lasergame::Mac(EEPROM.getConstDataPtr()), OnDataRecv)) {
        homeReceiver.active = false;
        connection.online = false;
        irrecv.enableIRIn();
        Serial.println("Update failed; previous firmware radio resumed without retry");
      }
    }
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
  if (homeReceiver.nextFailureReport(now, failureReport))
    radio.send(lasergame::gunMac(mainRole.id), failureReport);
  networkRoutes.service(
      radio, mainRole,
      lowPowerState.on || connection.pending || connection.online || bool(connection.state & (1 << 10)));
  if (lastService) maxServiceGap = max(maxServiceGap, uint32_t(now - lastService));
  lastService = now;
  lasergame::Received event;
  uint8_t processed = 0;
  while (processed++ < 16 && radio.pop(event)) {
    if(event.packet.idMessage==lasergame::kTestState){
      if(mainRole.controls(event.from,event.packet)&&lasergame::testStateShape(event.packet)){
        const auto code=applyTargetTest(event.packet);
        if(code!=lasergame::AckOk||testController.acknowledgeAllowed())radio.send(event.from,lasergame::testStateAck(event.packet,code));
      }
      continue;
    }
    if(event.packet.idMessage==lasergame::kTestHitAck){testHit.acknowledge(event.from,event.packet,mainRole);continue;}
    if(event.packet.idMessage==lasergame::kMetadataRequest){
      if(lasergame::isGun(event.from)&&!event.packet.session()&&!event.packet.value&&(!event.packet.term||event.packet.term==reportBoot))
        {metadataDelivery.reconnect(event.from.bytes[5],now);targetHealth(now);reports.mark(1,now);
          if(lowPowerState.valid){lasergame::Packet power(lasergame::kLowPowerReport,lowPowerState.value());
            power.term=lowPowerState.ticket?lowPowerState.generation:mainRole.generation;
            power.inSession(lasergame::kLowPowerScope|(lowPowerState.ticket?lowPowerState.main:mainRole.id));
            radio.send(event.from,power); // Report the saved receipt; never upgrade scope or write.
          }
        }
      continue;
    }
    if(event.packet.idMessage==lasergame::kMetadataAck){
      lasergame::RadioReport ack;ack.packet=event.packet;memcpy(ack.extra,event.extra,sizeof(ack.extra));
      metadataDelivery.acknowledge(event.from,ack,reportBoot);
      continue;
    }
    if(lasergame::isGun(event.from)&&(event.packet.idMessage==lasergame::kKitReport||event.packet.idMessage==lasergame::kKitScope||event.packet.idMessage==lasergame::Telemetry)){
      const uint8_t peer=event.from.bytes[5]-1;reportingPeers[peer]=now?now:1;
      if(event.packet.idMessage==lasergame::kKitReport||event.packet.idMessage==lasergame::kKitScope){
        lasergame::RadioReport report;report.packet=event.packet;memcpy(report.extra,event.extra,sizeof(report.extra));
        const uint32_t boot=event.packet.idMessage==lasergame::kKitScope?event.packet.term:lasergame::kitBoot(report);
        if(metadataDelivery.observerBoot(peer+1)!=boot){
          metadataDelivery.reconnect(peer+1,now,boot);reportDiscovery.need(peer+1,now);
          if(event.from==connection.gun||peer+1==mainRole.id)reportingMainKnown=false;
          if(peer+1==mainRole.id){testController.ackCopies=0;reports.mark(2,now-30000);}
        }
        if(event.from==connection.gun&&event.packet.idMessage==lasergame::kKitScope&&event.packet.value==connection.preparedToken&&
           uint8_t(event.packet.session()>>(connection.position==2?8:0))==selfId&&
           uint8_t(event.packet.session()>>(connection.position==2?0:8))==connection.sibling.bytes[5])ownerScopeBoot=boot;
        if(event.from==connection.gun&&!ownerScopeBoot)reportDiscovery.need(peer+1,now);
        if(event.packet.idMessage==lasergame::kKitReport&&event.from==lasergame::gunMac(mainRole.id)&&
           metadataDelivery.observerBoot(peer+1)==boot)mainLease410.kit(peer+1,now);
      }
    }
    if (event.packet.idMessage == lasergame::MainClaim && lasergame::isGun(event.from) &&
        event.packet.reserved[0] == lasergame::kProtocolVersion && event.packet.value >= 1 &&
        event.packet.value <= lasergame::kPlayers)
      {mainLease410.claim(event.from,event.packet,0,mainRole,now,
         connection.reservedForRound()||homeReceiver.active);
        if(event.packet.value==mainRole.id&&event.packet.term==mainRole.generation){reportingMainKnown=true;reportDiscovery.clear();}}
    networkRoutes.observeMain(event.from, event.packet, mainRole, now);
    if(event.packet.idMessage==lasergame::kKitReset){
      if(!mainRole.controls(event.from,event.packet)||!lasergame::kitResetShape(event.packet))continue;
      uint8_t bytes[lasergame::kTargetResetBytes];for(size_t i=0;i<sizeof(bytes);++i)bytes[i]=EEPROM.read(lasergame::kTargetResetOffset+i);
      lasergame::TargetResetFence fence;bool duplicate=false;
      auto status=!lasergame::storageGuard().failed&&fence.decode(bytes)?fence.check(mainRole.id,event.packet,duplicate):lasergame::AckStorage;
      if(status==lasergame::AckOk&&!duplicate){
        uint8_t power[lasergame::kPowerRecordBytes],test[lasergame::kTestRecordBytes],colour[lasergame::kTargetColourBytes];
        for(size_t i=0;i<sizeof(power);++i)power[i]=EEPROM.read(lasergame::kTargetPowerOffset+i);
        for(size_t i=0;i<sizeof(test);++i)test[i]=EEPROM.read(lasergame::kTargetTestOffset+i);
        for(size_t i=0;i<sizeof(colour);++i)colour[i]=EEPROM.read(lasergame::kTargetColourOffset+i);
        const uint32_t ticket=event.packet.value>>8;lasergame::TargetColourState nextColour;bool colourDuplicate=false;
        auto colourPacket=event.packet;colourPacket.idMessage=lasergame::kTargetColourCommand;colourPacket.inSession(lasergame::kTargetColourScope);
        status=lasergame::stagePowerOff(power,mainRole.id,event.packet.term,ticket);
        if(status==lasergame::AckOk)status=lasergame::stageTestOff(test,mainRole.id,event.packet.term,ticket);
        if(status==lasergame::AckOk)status=nextColour.decode(colour)?nextColour.check(mainRole.id,colourPacket,colourDuplicate):lasergame::AckStorage;
        if(status!=lasergame::AckOk){radio.send(event.from,lasergame::kitResetAck(event.packet,status));continue;}
        nextColour.main=mainRole.id;nextColour.generation=event.packet.term;nextColour.ticket=ticket;nextColour.hue=uint8_t(event.packet.value);nextColour.encode(colour);
        fence.generation=event.packet.term;fence.ticket=event.packet.value>>8;fence.main=mainRole.id;fence.hue=uint8_t(event.packet.value);
        fence.encode(bytes);for(size_t i=0;i<sizeof(bytes);++i)EEPROM.write(lasergame::kTargetResetOffset+i,bytes[i]);
        for(size_t i=0;i<sizeof(power);++i)EEPROM.write(lasergame::kTargetPowerOffset+i,power[i]);
        for(size_t i=0;i<sizeof(test);++i)EEPROM.write(lasergame::kTargetTestOffset+i,test[i]);
        for(size_t i=0;i<sizeof(colour);++i)EEPROM.write(lasergame::kTargetColourOffset+i,colour[i]);
        uint8_t role[8];lasergame::encodeMain(mainRole,role);for(size_t i=0;i<sizeof(role);++i)EEPROM.write(232+i,role[i]);
        connection.unpair();connection.match=0;connection.out.count=0;
        hitDelivery=lasergame::HitDelivery();unsafeConfirm.reset();deathAnimation=false;wasAlive=true;
        colorToken=teamColor=0;colorOwner=lasergame::Mac();colorReceipt=lasergame::ColorReceipt();
        uint8_t pair[24];connection.encodePairRecord(pair);EEPROM.write(26,0);
        for(size_t i=0;i<sizeof(pair);++i)EEPROM.write(32+i,pair[i]);for(size_t i=0;i<6;++i)EEPROM.write(12+i,0);
        if(!lasergame::commitStorage())status=lasergame::AckStorage;
        else{
          mainRole.dirty=false;memcpy(savedPairRecord,pair,sizeof(pair));savedGun=lasergame::Mac();resetIdleHue=fence.hue;idleColour=nextColour;
          lowPowerState.decode(power);connection.lowPower=false;testController.state.decode20(test);testController.stop();testHit=lasergame::TestHitDelivery();testHadHit=false;hasAppliedColor=false;
          irrecv.enableIRIn();showLeds(millis());
        }
      }
      radio.send(event.from,lasergame::kitResetAck(event.packet,status));continue;
    }
    if(event.packet.idMessage==lasergame::kTargetColourCommand){
      if(!mainRole.controls(event.from,event.packet)||!lasergame::targetColourShape(event.packet))continue;
      uint8_t bytes[lasergame::kTargetColourBytes];for(size_t i=0;i<sizeof(bytes);++i)bytes[i]=EEPROM.read(lasergame::kTargetColourOffset+i);
      lasergame::TargetColourState next;bool duplicate=false;auto code=next.decode(bytes)?next.check(mainRole.id,event.packet,duplicate):lasergame::AckStorage;
      if(code==lasergame::AckOk&&!duplicate){
        if(connection.reservedForRound())code=lasergame::AckBusy;
        else{
          next.main=mainRole.id;next.generation=event.packet.term;next.ticket=event.packet.value>>8;next.hue=uint8_t(event.packet.value);next.encode(bytes);
          for(size_t i=0;i<sizeof(bytes);++i)EEPROM.write(lasergame::kTargetColourOffset+i,bytes[i]);
          uint8_t role[8];lasergame::encodeMain(mainRole,role);for(size_t i=0;i<sizeof(role);++i)EEPROM.write(232+i,role[i]);
          if(!lasergame::commitStorage())code=lasergame::AckStorage;else{mainRole.dirty=false;idleColour=next;hasAppliedColor=false;targetPreview.clear();showLeds(now);}
        }
      }
      radio.send(event.from,lasergame::targetColourAck(event.packet,code));continue;
    }
    if(event.packet.idMessage==lasergame::kLowPowerCommand){
      if(!mainRole.controls(event.from,event.packet)||!lasergame::lowPowerShape(event.packet))continue;
      uint8_t bytes[lasergame::kPowerRecordBytes];for(size_t i=0;i<sizeof(bytes);++i)bytes[i]=EEPROM.read(lasergame::kTargetPowerOffset+i);
      lasergame::LowPowerState next;bool duplicate=false;auto code=next.decode(bytes)?next.check(mainRole.id,event.packet,duplicate):lasergame::AckStorage;
      if(code==lasergame::AckOk&&!duplicate){
        if((event.packet.value&1)&&(connection.reservedForRound()||connection.pending))code=lasergame::AckBusy;
        else{
          next.main=mainRole.id;next.generation=event.packet.term;next.ticket=event.packet.value>>8;next.on=event.packet.value&1;next.encode(bytes);
          for(size_t i=0;i<sizeof(bytes);++i)EEPROM.write(lasergame::kTargetPowerOffset+i,bytes[i]);
          uint8_t role[8];lasergame::encodeMain(mainRole,role);for(size_t i=0;i<sizeof(role);++i)EEPROM.write(232+i,role[i]);
          if(!lasergame::commitStorage())code=lasergame::AckStorage;
          else{mainRole.dirty=false;lowPowerState=next;connection.lowPower=next.on;if(next.on){irrecv.disableIRIn();powerLedsOff=false;}else irrecv.enableIRIn();showLeds(millis());}
        }
      }
      radio.send(event.from,lasergame::lowPowerAck(event.packet,code));continue;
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
      lasergame::RadioReport image;image.packet=event.packet;memcpy(image.extra,event.extra,sizeof(image.extra));
      if(!mainRole.controls(event.from,event.packet)||!lasergame::validReport(image)||!lasergame::passwordConfigured()||
         testController.state.on()||connection.pending||homeReceiver.active||event.packet.value==lasergame::lastFlashResult()||event.packet.value==homeReceiver.token)continue;
      // Main already fenced the stopped round; retain owner/sibling/full token.
      connection.state&=~uint32_t(1<<10);connection.proposedState&=~uint32_t(1<<10);savePairing();
      lasergame::saveRole(mainRole);if(mainRole.dirty||lasergame::storageGuard().failed)continue;
      irrecv.disableIRIn();esp_now_deinit();radio.ready=false;fill_solid(leds,kLedCount,CRGB::Black);FastLED.show();
      homeReceiver.begin(mainRole.id,image,"target",selfId,kLinkLed);return;
    }

    if (event.packet.reserved[0] == lasergame::kProtocolVersion && event.from == connection.gun &&
        event.packet.idMessage == lasergame::HitAck &&
        (!hitDelivery.unsafe || event.packet.session()==hitDelivery.match))
      hitDelivery.acknowledge(event.packet.value, event.packet.term);
    colorReceipt.scope(connection.gun,connection.preparedToken,connection.online&&connection.paired&&!connection.pending);
    if(event.packet.idMessage==lasergame::kColorPreview){
      targetPreview.scope(connection.gun,connection.preparedToken,ownerScopeBoot,
        connection.online&&connection.paired&&!connection.pending&&connection.transactionPhase==3&&
          ownerScopeBoot&&ownerScopeBoot==metadataDelivery.observerBoot(connection.gun.bytes[5]),
        !(connection.state&(1u<<10))&&!lowPowerState.on&&!testController.state.on());
      lasergame::RadioReport request,reply;request.packet=event.packet;memcpy(request.extra,event.extra,sizeof(request.extra));
      if(targetPreview.accept(event.from,request,targetCurrentRgb(),now,reply))radio.sendReport(event.from,reply);
      continue;
    }
    if(event.packet.idMessage==lasergame::kColorReport){
      lasergame::RadioReport report,ack;report.packet=event.packet;memcpy(report.extra,event.extra,sizeof(report.extra));
      if(colorReceipt.accept(event.from,report,ack)){
        const uint32_t boot=lasergame::profileRead32(report.extra);
        if(metadataDelivery.observerBoot(event.from.bytes[5])!=boot){
          metadataDelivery.reconnect(event.from.bytes[5],now,boot);reportDiscovery.need(event.from.bytes[5],now);
        }
        teamColor=colorReceipt.value();colorToken=connection.preparedToken;colorOwner=event.from;targetPreview.clear();radio.sendReport(event.from,ack);
      }
    }
    if(testController.state.on())continue;
    connection.receive(event.from, event.packet, now);
    if(hitDelivery.pending&&hitDelivery.match!=connection.match)hitDelivery.pending=false;
    savePairing();  // Persist phase/owner before an application commit echo leaves.
    radio.flush(connection.out);
  }
  lasergame::saveRole(mainRole);

  if(!testController.state.on())connection.tick(now);
  radio.flush(connection.out);
  static bool reportedOnline = false;
  if (reportedOnline != connection.online) {
    reportedOnline = connection.online;
    Serial.printf("Target %u link=%s gun=%u\n", selfId, reportedOnline ? "online" : "offline",
                  connection.gun.bytes[5]);
  }
  if(!testController.state.on())savePairing();
  if (!digitalRead(kRecvPin)) lastIrActivity = now;
  if(!lowPowerState.on)handleIr(now);
  if (connection.online&&!testController.state.on())
    hitDelivery.tick(connection.gun, connection.out, now);
  else
    hitDelivery.pending = false;
  radio.flush(connection.out);
  {lasergame::Packet packet;if(targetTestMode()&&!lowPowerState.on&&testHit.next(now,packet))radio.broadcast(packet);}
  showLeds(now);
  const uint32_t liveStatus =
      connection.baseHue |
      (uint32_t(connection.online && connection.paired && !connection.pending) << 8) |
      (uint32_t(connection.position == 2) << 9) | (uint32_t(connection.paired) << 10) |
      (uint32_t(connection.transactionPhase == 3 && connection.paired && !connection.pending)
       << 11) |
      (uint32_t(lowPowerState.on) << 12)|(uint32_t(targetTestMode())<<13)|
      (uint32_t(targetTestMode()&&testHadHit&&!lasergame::elapsed(now,testHit.started,lasergame::kTestDarkMs))<<14)|
      (1u<<15)|(uint32_t(connection.gun.bytes[5]) << 16)|(uint32_t(targetIdleHue())<<24);
  static lasergame::ChangeReport statusChanges;
  const bool throughGun=reportingThroughGun();
  if(!reportingMainKnown){
    uint8_t peer=mainRole.id;
    if(!lowPowerState.on&&lasergame::isGun(connection.gun)&&connection.online)peer=connection.gun.bytes[5];
    reportDiscovery.need(peer,now);
  }
  uint8_t missing=0;if(reportDiscovery.next(now,missing))radio.send(lasergame::gunMac(missing),lasergame::Packet(lasergame::kMetadataRequest,0));
  if(throughGun){
    if(reportingOwner!=connection.gun||reportingToken!=connection.preparedToken){
      metadataDelivery.reconnect(connection.gun.bytes[5],now);
      reportingOwner=connection.gun;reportingToken=connection.preparedToken;
    }
  }else reportingOwner=lasergame::Mac();
  uint16_t reportingMask=0;
  if(throughGun)reportingMask=uint16_t(1)<<(connection.gun.bytes[5]-1);
  else for(uint8_t id=0;id<lasergame::kPlayers;++id)if(reportingPeers[id]&&!lasergame::elapsed(now,reportingPeers[id],4000))reportingMask|=uint16_t(1)<<id;
  metadataDelivery.scope(reportingMask,now);
  const bool changedStatus = !throughGun&&statusChanges.due(liveStatus, now);
  if (changedStatus) {
    radio.broadcast(lasergame::Packet(lasergame::Telemetry, liveStatus));
    reports.mark(0, now);
  }
  const uint16_t periods[9] = {uint16_t(lowPowerState.on?3000:750),uint16_t(lowPowerState.on?30000:10000),30000,0,250,250,250,250,250};
  uint8_t report;
  if (reports.next(periods, now, report)) {
    switch (report) {
      case 0:
        if (!throughGun&&!changedStatus) radio.broadcast(lasergame::Packet(lasergame::Telemetry, liveStatus));
        break;
      case 1:
        targetHealth(now);
        break;
      case 2:
        if(testController.reportReady()&&(!testController.state.on()||targetTestMode()))radio.broadcast(lasergame::testStateReport(testController,mainRole));
        break;
      case 4: {
        lasergame::Packet caps(lasergame::Capabilities,
                               30 | uint32_t(lasergame::passwordConfigured()));
        caps.inSession(mainRole.id);
        caps.term = mainRole.generation;
        targetMetadataReport(caps,now);
        break;
      }
      case 5:
        targetMetadataReport(lasergame::Packet(lasergame::Firmware, lasergame::kFirmwareCode),now);
        break;
      case 6: {
        const uint32_t token = lasergame::lastFlashResult();
        if (token) targetMetadataReport(lasergame::Packet(lasergame::FlashResult, token),now);
        break;
      }
      case 7:
      case 8: {
        lasergame::HardwareMetadata metadata;
        metadata.factory = radio.factoryMac;
        metadata.known = radio.factoryKnown;
        metadata.sibling = connection.sibling.bytes[5];
        metadata.position = connection.position;
        lasergame::Packet packet;
        if (metadata.packet(report - 7, packet)) targetMetadataReport(packet,now);
        break;
      }
    }
  }
  {static uint32_t value=UINT32_MAX,term=0,changedAt=0,at=0;static uint8_t owner=0;const uint32_t next=lowPowerState.value();
    const uint32_t generation=lowPowerState.ticket?lowPowerState.generation:mainRole.generation;const uint8_t main=lowPowerState.ticket?lowPowerState.main:mainRole.id;
    if(value!=next||term!=generation||owner!=main){value=next;term=generation;owner=main;changedAt=now;at=now-3000;}
    const uint32_t period=lowPowerState.on||!lasergame::elapsed(now,changedAt,20000)?3000:30000;
    if(lowPowerState.valid&&lasergame::elapsed(now,at,period)){at=now;lasergame::Packet report(lasergame::kLowPowerReport,value);report.term=term;report.inSession(lasergame::kLowPowerScope|owner);radio.broadcast(report);}}
  delay(1);
}
