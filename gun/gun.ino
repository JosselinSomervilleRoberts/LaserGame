#include <Arduino.h>
#include <ir14.h>
#include <ir_sender.h>
#include <audio_volume.h>
#include <DFPlayerMini_Fast.h>  // bibliotheque pour le DFPlayer
#include <EEPROM.h>
#include <ESP8266WiFi.h>
#include <IRremoteESP8266.h>
#include <IRsend.h>
#include <LiquidCrystal_I2C.h>
#include <ir_NEC.h>

#include "SoftwareSerial.h"  // pour les communications series avec le DFplayer
#include <installed_image.h>
#define EEPROM_SIZE 1152
#include "report_schedule.h"
#include <connection.h>
#include <console.h>
#include <device_config.h>
#include <espnow.h>
#include <game_profile.h>
#include <game_validation.h>
#include <hits.h>
#include <lcd41.h>
#include <maintenance.h>
#include <network_routes.h>
#include <main_lease410.h>
#include <test_mode411.h>
#include <radio.h>
#include <relay_receiver.h>
#include <report_schedule.h>
#include <runtime_state42.h>
#include <score_ledger.h>
#include <scoring.h>
#include <serial_console.h>
#include <settings_wire.h>
#include <sound_events.h>


#define TIME_IMMUNE 200
static_assert(kNecTick == lasergame::kIrPulseUs44 && kNecHdrMark == 8960 &&
                  kNecHdrSpace == 4480 && kNecOneSpace == 1680 && kNecZeroSpace == 560 &&
                  kNecMinGap == 22400 && lasergame::kIrCommandUs44 + 12000 == lasergame::kFireFloorMs42 * 1000u,
              "Recheck the firing floor against the installed NEC implementation");

const char imageIdentity[] PROGMEM = "LaserGame gun " LASERGAME_FIRMWARE_VERSION " protocol5 scopedTelemetryV2 arena15V1 irTiming49 healthScope49 dispatchMemory49 kitControls49 mainLease410 lowPowerControl410 metadataReconcile410 deviceTools411 testMode411 gunOnlyPower412 otaLifecycleV1 localWakeV1 homeOtaV1 standbyElectionV1 servicedFieldsV1";

// PINS DEFINITION
const uint8_t kIrLed = 12;             // D6
const uint8_t laser = 14;              // D5
const uint8_t led = 15;                // D8
const uint8_t buttons[] = {16, 2, 0};  // D0, D4, D3
const uint8_t df_player = 13;          // D7
// D1 et D2 utilisés pour la liaison I2C avec l'écran
// Le dernier bouton est sur l'entrée analogique A0

// Parametres pour l'affichage et le son
const int lcdColumns = 16;
const int lcdRows = 2;
uint8_t volume = lasergame::kDefaultVolume44;

// Définition des objets
IRsend irsend(kIrLed);  // Set the GPIO to be used to sending the message.
SoftwareSerial mySoftwareSerial(
    17, df_player);            // RX, TX ( wemos D2,D8 ou 4,15 GPIO )  ou Tx,RX ( Dfplayer )
DFPlayerMini_Fast myDFPlayer;  // init player

LiquidCrystal_I2C lcd(0x27, lcdColumns, lcdRows);

// Variables
bool buttonStates[4] = {false, false, false, false};

uint8_t addressSelf[] = {0x00, 0x00, 0x00, 0x00, 0x00, 0x00};
uint8_t addressCibleAvant[] = {0x84, 0xCC, 0xA8, 0x00, 0x00, 0x00};
uint8_t addressCibleArriere[] = {0x84, 0xCC, 0xA8, 0x00, 0x00, 0x00};
bool connectedCibleAvant = false;
bool connectedCibleArriere = false;

// Pour le jeu
int munitions = 40;
bool isReloading = false;
uint32_t timeStartedReloading = 0;
uint32_t timeReload[] = {2000, 1000, 3000};
int munitionsMax[] = {40, 3, 50};
uint32_t timeBetweenShots[] = {100, 1000, 0};
uint32_t timeLastShot = 0;
uint32_t timeLastBeingSemiShot = 0;
int weapon = 0;
bool equipeChosen = false;
uint8_t hue = 0;
uint8_t teamId = 0;
bool isImmune = false;
uint32_t timeStartedBeingImmune = 0;

// Stats
int vie = 0;
bool vivant = true;
uint32_t timeDeath = 0;
uint8_t player = 1;
uint8_t role = 1;  // 1 GUN Principal, 2 Secondaire
int respawnsRestants = 0;

// Etat du jeu
bool started = false;
uint32_t timeGameStarted = 0;

// Affichage
bool needRefreshAll = true;
bool needRefreshScore = false;
bool needRefreshWeapon = false;
bool needRefreshMunitions = false;

// Rules
bool r_friendlyFire = true;
uint32_t r_timeRespawn = 8000;
constexpr uint8_t kAliveValue42 = 1;
uint32_t r_timeGameDuration = 1200000;
uint8_t r_nbRespawns = 3;
bool light_on = true;

// ADMIN Mode
bool admin = false;
bool enteringCodeMenu = false;
bool inAdminMenu = false;
bool inCodeMenu = false;
uint8_t code[] = {2, 2, 2, 3, 0, 3, 2, 0, 3, 3, 2};

bool invincible = false;
bool munitions_illim = false;
bool rapidFire = false;

using lasergame::Packet;
Packet myData;
lasergame::Radio radio;
lasergame::GunConnection connection;
lasergame::HitReceiver hitReceiver;
lasergame::Scores scores;
lasergame::ScoreLedger scoreLedger41;
lasergame::ShotDedup shotDedup41;
uint16_t noticeRevision41[lasergame::kPlayers] = {};
lasergame::Console fieldConsole;
lasergame::SerialConsole usbConsole;
lasergame::NetworkRoutes networkRoutes;
lasergame::MainLease410 mainLease410;
lasergame::MainArenaFence410 mainArenaFence410;
lasergame::RuntimeState42 game42;
lasergame::TriggerGate42 triggerGate42;
lasergame::SetupJournal43 setupJournal43;
lasergame::TeamSetup43 setupJob43;
bool policyMigration43 = false, legacyActiveStopped43 = false, setupFinishedPersist43 = true;
uint32_t lastSetupReport43 = 0;
uint32_t lastIssuedTicket43 = 0;
lasergame::EpochClock& roundClock = game42.clock;
lasergame::RelayReceiver relayReceiver;
lasergame::UpdateMode updateMode;
lasergame::Mac savedTargets[2];
uint32_t savedCommitToken = 0;
uint32_t lastTelemetry = 0;
bool servicingNetwork = false;
uint32_t lastService = 0, maxServiceGap = 0, lastCreditReport = 0;
uint8_t creditPlayer = 1;
lasergame::ReportSchedule<3> reports41;
lasergame::DisplayState41 display41;
lasergame::LcdDiff41 lcdDiff41;
lasergame::SoundTracks41 soundTracks41;
lasergame::SoundEvents41 soundQueue41;
lasergame::TestShotConfirmation411 testConfirm411;
uint32_t testNoticeAt411=0;
uint8_t testNoticeTarget411=0;
bool needTeamSelection41 = false;
uint8_t menuMain41 = 0;
uint32_t menuTerm41 = 0;
const char* playerName41(uint8_t id);
const char* teamName41(uint8_t id);
bool confirmTeam41(uint8_t team);
void getRules41(int32_t* values);
bool applyRules41(const int32_t* values);
bool mainFrozen410(uint32_t now);
Packet mainAnnouncement410(uint32_t now);
void mainDescriptorSeen410(uint64_t id,uint16_t match,bool ended);
bool testModeEnabled411();
lasergame::AckCode41 applyGunTest411(const Packet& packet);
bool applyCheats41(bool invincibleValue, bool unlimitedValue, bool rapidValue);
void queueSound41(lasergame::SoundEvent41 event, uint32_t key = 0);
void combatNotice41(bool outgoing, bool killed, uint8_t side, uint8_t other, bool friendly = false);
void error41(const char* code, const char* text, bool unsafe = false);
void error41(const __FlashStringHelper* code, const __FlashStringHelper* text, bool unsafe = false);
void serviceDisplay41();
void serviceSound41();
void showUploadProgress(uint32_t done, uint32_t total);
void queueSound41(lasergame::SoundEvent41 event, uint32_t key) {
  const auto& rules = fieldConsole.arena.rules();
  if (!lasergame::soundEnabled42(event, rules.disableShootingSound(),
                                 rules.disableKillConfirmationSound()))
    return;
  soundQueue41.enqueue(event, millis(), key);
}
void cancelSound41(lasergame::SoundEvent41 event) { soundQueue41.cancel(event); }
void error41(const char* code, const char* text, bool unsafe) {
  if (display41.error(code, text, millis(), unsafe)) {
    if (unsafe) soundQueue41.clear();
    queueSound41(lasergame::SoundEvent41::Error);
  }
  needRefreshAll = true;
}
// Constant error text belongs in flash; copy only the two visible LCD lines.
void error41(const __FlashStringHelper* code, const __FlashStringHelper* text, bool unsafe) {
  char codeLine[17] = {}, textLine[17] = {};
  strncpy_P(codeLine, reinterpret_cast<PGM_P>(code), 16);
  strncpy_P(textLine, reinterpret_cast<PGM_P>(text), 16);
  error41(codeLine, textLine, unsafe);
}
void combatNotice41(bool outgoing, bool killed, uint8_t side, uint8_t other, bool friendly) {
  display41.notice(outgoing, killed, side, other, friendly, millis());
  needRefreshAll = true;
}
void serviceSound41() {
  if(fieldConsole.power410.on){soundQueue41.clear();return;}
  const auto& rules = fieldConsole.arena.rules();
  if (rules.disableShootingSound()) soundQueue41.cancel(lasergame::SoundEvent41::Shot);
  if (rules.disableKillConfirmationSound()) {
    soundQueue41.cancel(lasergame::SoundEvent41::HitConfirmed);
    soundQueue41.cancel(lasergame::SoundEvent41::FriendlyConfirmed);
  }
  lasergame::SoundCommand41 command;
  if (soundQueue41.next(millis(), soundTracks41, command)) {
    if (command.filename)
      myDFPlayer.playFromMP3Folder(command.index);
    else
      myDFPlayer.play(command.index);
  }
}
bool applySoundMap41(uint8_t mode, const uint8_t* tracks) {
  if (mode > 1 || !lasergame::SoundTracks41::permutation(tracks)) return false;
  soundQueue41.clear();
  soundTracks41.replace(tracks);
  if (mode == 1) soundTracks41.filenameMode(true);
  return true;
}
void drawFrame41(const lasergame::LcdFrame41& frame) {
  if (lcdDiff41.bankChanged(frame))
    for (uint8_t index = 0; index < 8; ++index) {
      uint8_t glyph[8];
      lasergame::lcdGlyph41(frame.bank, index, glyph, frame.spinnerPhase);
      lcd.createChar(index, glyph);
    }
  else if(lcdDiff41.spinnerChanged(frame)) {
    uint8_t glyph[8];lasergame::lcdGlyph41(frame.bank,5,glyph,frame.spinnerPhase);lcd.createChar(5,glyph);
  }
  for (uint8_t row = 0; row < 2; ++row) {
    uint8_t column = 0;
    while (column < 16) {
      if (!lcdDiff41.changed(frame, row, column)) {
        ++column;
        continue;
      }
      lcd.setCursor(column, row);
      do {
        lcd.write(uint8_t(frame.rows[row][column++]));
      } while (column < 16 && lcdDiff41.changed(frame, row, column));
    }
  }
  lcdDiff41.remember(frame);
}
void initDisplay41() {
  display41.boot(millis());
  needTeamSelection41 = !equipeChosen;
  lcdDiff41.invalidate();
}
void pairingChanged41() {
  needTeamSelection41 = true;
  if (display41.menu == lasergame::Menu41::Team) display41.closeMenu();
  display41.teamRequired = display41.teamTimedOut = false;
}
void syncDisplay41(uint32_t now) {
  display41.tick(now);
  if (equipeChosen && display41.teamRequired) {
    display41.confirmTeam();
    needTeamSelection41 = false;
  }
  if (display41.teamRequired && !connection.ready()) {
    if (display41.menu == lasergame::Menu41::Team) display41.closeMenu();
    display41.teamRequired = display41.teamTimedOut = false;
    needTeamSelection41 = true;
  }
  if (needTeamSelection41 && connection.ready() && !started && !testModeEnabled411()&&
      display41.menu == lasergame::Menu41::Closed && !display41.holdActive) {
    display41.requestTeam(teamId, now);
    needTeamSelection41 = false;
  }
  inCodeMenu = display41.menu == lasergame::Menu41::Passcode;
  inAdminMenu = display41.menu != lasergame::Menu41::Closed &&
                display41.menu != lasergame::Menu41::Team && !inCodeMenu;
  enteringCodeMenu = display41.holdActive;
}
bool uiBlocksActions41() {
  syncDisplay41(millis());
  return display41.blocksActions(millis());
}
bool blueButtonPressed() {
  static bool pressed = false;
  static uint32_t sampledAt = 0;
  const uint32_t now = millis();
  if (lasergame::elapsed(now, sampledAt, 20)) {
    pressed = analogRead(A0) >= 100;
    sampledAt = now;
  }
  return pressed;
}
void enterRequestedMaintenance() {
  if (!updateMode.ready(millis())) return;
  updateMode.pending = false;
  fieldConsole.end();
  esp_now_deinit();
  radio.ready = false;
  digitalWrite(laser, LOW);
  maintenanceMode = true;
  maintenance.begin("gun", player, uint8_t(updateMode.token), fieldConsole.role.id, radio.channel,led);
  lcd.clear();
  lcd.print("WiFi maintenance");
}

void persistScores() {
  if(!scores.encodePersistent(EEPROM.getDataPtr(),EEPROM.length())||
     !scoreLedger41.encodePersistent(EEPROM.getDataPtr(),EEPROM.length())){
    lasergame::storageGuard().failed=true;error41(F("Score storage"),F("Record blocked"),true);return;
  }
  EEPROM.write(230, lasergame::kScoreSchema);
  roundClock.encodePersistent(EEPROM.getDataPtr(), EEPROM.length(), scores.match);
  game42.match = scores.match;
  game42.started = started;
  game42.alive = vivant;
  game42.ammo = munitions;
  game42.budget = respawnsRestants;
  game42.cheats = (invincible ? 1 : 0) | (munitions_illim ? 2 : 0) | (rapidFire ? 4 : 0);
  game42.encode(EEPROM.getDataPtr(), EEPROM.length(), millis());
}

void deconnecter();
void publish(Packet packet);
bool setGlobalAdmin42(bool paused, bool clearCheats);
bool setPlayerAdmin42(uint8_t id, uint8_t action, uint32_t expected = 0);
bool reserveTicket43(uint32_t minimum, uint32_t& ticket);
lasergame::CommandResult41 assignTeamCommand43(const lasergame::ControlView41& c);
lasergame::CommandResult41 beginFfa43(const lasergame::ControlView41& c);
void publishAdmin42();
extern uint32_t descriptorRequestAt42;
extern uint8_t minimumClockEpoch42;
#include "runtime41.h"
#include "runtime42.h"
#include "runtime43.h"

void publish(Packet packet) {
  if(packet.idMessage==lasergame::RulesStatus)
    packet.term=uint32_t(r_friendlyFire)|4u|(uint32_t(fieldConsole.arena.rules().mode)<<1);
  packet.inSession(packet.idMessage == lasergame::Capabilities ? fieldConsole.role.id
                                                               : scores.match);
  const auto self = lasergame::Mac(addressSelf);
  if (packet.idMessage != lasergame::RulesStatus && packet.idMessage != lasergame::RoundClock &&
      packet.idMessage != lasergame::GunDetails && packet.idMessage != lasergame::StateReport42)
    packet.term = fieldConsole.role.generation;
  const int8_t slot=lasergame::metadataSlot47(packet.idMessage);
  if(slot>=0)publishMetadata47(packet,slot,millis());
  else{fieldConsole.observe({self,packet},millis());radio.broadcast(packet);}
}

void OnDataRecv(uint8_t* mac, uint8_t* data, uint8_t len) { radio.receive(mac, data, len); }

void deconnecter() {
  if (started) stopperPartie();
  hitReceiver = lasergame::HitReceiver();
  connection.unpair();
  for (int i = 0; i < 6; ++i) {
    EEPROM.write(6 + i, 0);
    EEPROM.write(12 + i, 0);
    addressCibleAvant[i] = addressCibleArriere[i] = 0;
  }
  uint8_t record[6];
  lasergame::encodeGunCommit(0, record);
  for (uint8_t i = 0; i < 6; ++i) EEPROM.write(18 + i, record[i]);
  EEPROM.write(624, 0);
  game42.encode(EEPROM.getDataPtr(), EEPROM.length(), millis());
  if (!lasergame::commitStorage()) {
    error41(F("Storage error"), F("Disconnect failed"), true);
    return;
  }
  savedCommitToken = 0;
  radio.flush(connection.out);
  savedTargets[0] = savedTargets[1] = lasergame::Mac();
  connectedCibleAvant = connectedCibleArriere = false;
  equipeChosen = false;
  needRefreshAll = true;
}

bool saveCommittedKit() {
  if (!connection.cacheCommitted) return true;
  const bool changed = savedTargets[0] != connection.peers[0].mac ||
                       savedTargets[1] != connection.peers[1].mac ||
                       savedCommitToken != connection.commitToken;
  if (!changed) return true;
  for (uint8_t slot = 0; slot < 2; ++slot)
    for (uint8_t i = 0; i < 6; ++i)
      EEPROM.write(6 + slot * 6 + i, connection.peers[slot].mac.bytes[i]);
  uint8_t record[6];
  lasergame::encodeGunCommit(connection.commitToken, record);
  for (uint8_t i = 0; i < 6; ++i) EEPROM.write(18 + i, record[i]);
  if (!lasergame::commitStorage()) {
    radio.ready = false;
    connection.out.count = 0;
    error41(F("Storage error"), F("Kit not saved"), true);
    return false;
  }
  savedTargets[0] = connection.peers[0].mac;
  savedTargets[1] = connection.peers[1].mac;
  savedCommitToken = connection.commitToken;
  return true;
}

void handleGameMessage(const lasergame::Received& event) {
  const Packet previous = myData;
  myData = event.packet;
  const uint8_t id = myData.idMessage;
  if (myData.reserved[0] != lasergame::kProtocolVersion ||
      (lasergame::isControl(id) &&
       (!fieldConsole.role.controls(event.from, myData) ||
        !lasergame::validControl(event.from, lasergame::gunMac(fieldConsole.role.id), myData)))) {
    myData = previous;
    return;
  }

  // A separate local packet prevents nested game sends from corrupting radio state.
  handleValidatedGameMessage(event);
  myData = previous;
}

void handleValidatedGameMessage(const lasergame::Received& event) {
  if(myData.idMessage==lasergame::kKitReset49){
    if(!lasergame::kitResetShape49(myData)||!fieldConsole.role.controls(event.from,myData))return;
    const uint32_t ticket=myData.value>>8;uint8_t receipt[lasergame::kTargetResetBytes49];for(size_t i=0;i<sizeof(receipt);++i)receipt[i]=EEPROM.read(lasergame::kGunResetOffset49+i);
    lasergame::TargetResetFence49 fence;bool duplicate=false;
    auto status=!lasergame::storageGuard().failed&&fence.decode(receipt)?fence.check(fieldConsole.role.id,myData,duplicate):lasergame::AckStorage41;
    if(status==lasergame::AckOk41&&!duplicate){
      if(ticket<=game42.localRevision)status=lasergame::AckConflict41;
      else if(started||(fieldConsole.descriptor42.valid()&&!fieldConsole.descriptor42.ended))status=lasergame::AckBusy41;
      else if(!resetGunState49(uint8_t(myData.value),ticket))status=lasergame::AckStorage41;
    }
    radio.send(event.from,lasergame::kitResetAck49(myData,status));return;
  }
  if(myData.idMessage==lasergame::kColorAck47){lasergame::RadioReport47 report;report.packet=myData;memcpy(report.extra,event.extra,sizeof(report.extra));colorDelivery47.acknowledge(event.from,report);return;}
  if(myData.idMessage==lasergame::kCreditAck47){
    const uint8_t shooter=myData.value>>8;
    if(shooter<1||shooter>lasergame::kPlayers)return;
    const auto given=scoreLedger41.given(shooter);
    const auto current=lasergame::creditReport47(scores.match,shooter,scores.credit(shooter),given.points,given.revision);
    creditDelivery47.acknowledge(event.from,myData,player,current);return;
  }
  if(myData.idMessage==lasergame::kCreditReport47){
    if(!lasergame::creditScope49(fieldConsole.descriptor42,event.from.bytes[5],player,
                               scores.match,myData.session(),true))return;
    lasergame::RadioReport47 report;report.packet=myData;memcpy(report.extra,event.extra,sizeof(report.extra));
    auto nextScores=scores;auto nextLedger=scoreLedger41;
    const auto result=lasergame::applyCredit47(event.from,player,report,nextScores,nextLedger);
    if(result==lasergame::CreditResult47::Invalid||lasergame::storageGuard().failed)return;
    if(result==lasergame::CreditResult47::Changed){scores=nextScores;scoreLedger41=nextLedger;persistScores();
      if(!lasergame::commitStorage()){error41(F("Storage error"),F("Credit blocked"),true);return;}needRefreshScore=true;}
    radio.send(event.from,lasergame::creditAck47(event.from.bytes[5],report));return;
  }
  if(myData.idMessage==lasergame::BuildProbe) {
    if(fieldConsole.role.controls(event.from,myData)&&!myData.session()&&myData.value&&myData.value<=65535&&lasergame::installedImage().fingerprint) {
      const auto value=lasergame::installedImage().fingerprint;Packet reply(lasergame::BuildIdentity,uint32_t(value));
      reply.term=uint32_t(value>>32);reply.inSession(uint16_t(myData.value));radio.send(event.from,reply);
    }
    return;
  }
  if (myData.idMessage == lasergame::TeamAssign43) {
    applyTeamAssignment43(event);
    return;
  }
  if (myData.idMessage == lasergame::PlayerState42 ||
      myData.idMessage == lasergame::GlobalState42) {
    applyAdminPacket42(event);
    return;
  }
  if ((myData.idMessage >= 40 && myData.idMessage <= 43) || myData.idMessage == 46 ||
      myData.idMessage == 60 || myData.idMessage == lasergame::TeamConfig)
    return;
  if(myData.idMessage==lasergame::kHomeOta){
    if(!fieldConsole.role.controls(event.from,myData)||started||connection.pairing||
       (fieldConsole.descriptor42.valid()&&!fieldConsole.descriptor42.ended)||!lasergame::passwordConfigured()||
       fieldConsole.test411.mode.state.on()||relayReceiver.active)return;
    lasergame::RadioReport47 image;image.packet=myData;memcpy(image.extra,event.extra,sizeof(image.extra));
    if(!lasergame::validReport47(image)||myData.value==lasergame::lastFlashResult()||myData.value==relayReceiver.token)return;
    lasergame::saveRole(fieldConsole.role);if(fieldConsole.role.dirty)return;
    fieldConsole.end();esp_now_deinit();radio.ready=false;digitalWrite(laser,LOW);
    relayReceiver.beginHome(fieldConsole.role.id,image,"gun",player,led,showUploadProgress);
    lcd.clear();lcd.print("Home WiFi update");return;
  }
  if (myData.idMessage == lasergame::RelayUpdate) {
    if (!fieldConsole.role.controls(event.from, myData) || started ||
        !lasergame::passwordConfigured() || !myData.value || myData.value > 0xffffff)
      return;
    if (player == fieldConsole.role.id) {
      fieldConsole.relaySelf = true;
      return;
    }
    if (uint8_t(myData.value) < 20 || uint8_t(myData.value) > 51) return;
    lasergame::saveRole(fieldConsole.role);
    if (fieldConsole.role.dirty) return;
    fieldConsole.end();
    esp_now_deinit();
    radio.ready = false;
    digitalWrite(laser, LOW);
    relayReceiver.begin(fieldConsole.role.id, radio.channel, myData.value, "gun", player, led,
                        showUploadProgress);
    lcd.clear();
    lcd.print("Updating");
    return;
  }
  if(myData.idMessage==lasergame::kLowPowerCommand410){
    if(!fieldConsole.role.controls(event.from,myData)||!lasergame::lowPowerShape410(myData))return;
    radio.send(event.from,lasergame::lowPowerAck410(myData,applyGunPower410(myData)));return;
  }
  if (myData.idMessage == lasergame::DisconnectKit) {
    if (!lasergame::teamAssignmentScope42(started, scores.match, myData.session()) ||
        (myData.value >> 8) <= game42.localRevision)
      return;
    game42.localRevision = myData.value >> 8;
    deconnecter();
    return;
  }
  if (myData.idMessage == lasergame::CheatsConfig) {
    if (!lasergame::teamAssignmentScope42(started, scores.match, myData.session()) ||
        (myData.value >> 8) <= game42.localRevision)
      return;
    game42.localRevision = myData.value >> 8;
    EEPROM.write(190, myData.value & 1 ? 1 : 0);
    EEPROM.write(191, myData.value & 2 ? 1 : 0);
    EEPROM.write(192, myData.value & 4 ? 1 : 0);
    game42.cheats = myData.value & 7;
    game42.encode(EEPROM.getDataPtr(), EEPROM.length(), millis());
    if (!lasergame::commitStorage()) {
      error41(F("Storage error"), F("Cheats blocked"), true);
      return;
    }
    invincible = myData.value & 1;
    munitions_illim = myData.value & 2;
    rapidFire = myData.value & 4;
    return;
  }
  if (myData.idMessage == lasergame::ClockAdjustment) {
    if (started && roundClock.adjustment(event.from, myData, fieldConsole.role.id,
                                         fieldConsole.role.generation, scores.match, millis())) {
      persistScores();
      if (!lasergame::commitStorage()) error41(F("Storage error"), F("Clock blocked"), true);
    }
    return;
  }
  if (myData.idMessage == lasergame::EnterMaintenance) {
    if (!fieldConsole.role.controls(event.from, myData)) return;
    updateMode.owner = lasergame::gunMac(fieldConsole.role.id);
    const uint8_t reply =
        updateMode.receive(event.from, myData, started, lasergame::passwordConfigured(), millis());
    if (reply) {
      const Packet ack(lasergame::MaintenanceReply, lasergame::updateReply(myData.value, reply));
      publish(ack);
    }
  } else if (myData.idMessage == lasergame::UnsafeHit46) {
    const int slot = connection.slot(event.from);
    if (slot < 0 || !connection.ready() || !connection.peers[slot].online ||
        myData.value != uint32_t(slot + 1) || myData.term > 255 ||
        !scores.match || myData.session()!=scores.match) return;
    Packet ack(lasergame::HitAck, myData.value); ack.term = myData.term;ack.inSession(myData.session());
    radio.send(event.from, ack);
    const bool firstDelivery=hitReceiver.firstUnsafe(slot,myData.value,myData.term,millis());
    if (!started || !vivant || !fieldConsole.arena.rules().unsafeIr() ||
        !fieldConsole.descriptor42.valid() || fieldConsole.descriptor42.mode!=1 ||
        game42.blocked() || invincible ||
        !firstDelivery ||
        (isImmune && !lasergame::elapsed(millis(), timeStartedBeingImmune, TIME_IMMUNE))) return;
    // Scores::died(0) counts the victim's death without indexing/crediting a
    // fabricated attacker. No earned credit or confirmation sound is sent.
    mourir(0, slot + 1, false, 0);
  } else if (myData.idMessage == 10) {  // On est touché
    lasergame::Shot shot;
    uint8_t target;
    const int slot = connection.slot(event.from);
    if (slot < 0 || !connection.peers[slot].online || !connection.ready() ||
        !lasergame::decodeHit(myData.value, shot, target) || target != slot + 1 ||
        myData.term > 255)
      return;
    Packet ack(lasergame::HitAck, myData.value);
    ack.term = myData.term;
    radio.send(event.from, ack);
    // Record the transport even while paused/immune: a lost ACK must not turn
    // a previously ignored capture into a new hit after the gate opens.
    const bool firstDelivery=hitReceiver.first(slot,myData.value,myData.term,millis());
    if (!started || !vivant || game42.blocked() || invincible || shot.player == player ||
        !fieldConsole.descriptor42.allTeams ||
        !(fieldConsole.descriptor42.participants & (1u << (shot.player - 1))) ||
        (!r_friendlyFire && shot.team == teamId) ||
        !firstDelivery ||
        (isImmune && !lasergame::elapsed(millis(), timeStartedBeingImmune, TIME_IMMUNE)) ||
        !shotDedup41.first(shot.player, shot.sequence, millis()))
      return;
    const bool killing = true, friendly = shot.team == teamId;
    auto nextLedger = scoreLedger41;
    if (!nextLedger.award(shot.player, target, killing, friendly, fieldConsole.arena.rules()) ||
        !nextLedger.death(target, fieldConsole.arena.rules())) {
      error41(F("Score limit"), F("Event rejected"));
      return;
    }
    scoreLedger41 = nextLedger;
    estTouche(shot.player, shot.weapon, shot.role, target, shot.team);
    if (lasergame::storageGuard().failed) return;
    {const auto given=scoreLedger41.given(shot.player);lasergame::RadioReport47 combined;
      if(creditDelivery47.next(scores.match,shot.player,scores.credit(shot.player),given.points,given.revision,millis(),combined))radio.sendReport(lasergame::gunMac(shot.player),combined);
    }
    lasergame::AcceptedNoticeValue notice;
    notice.shooter = shot.player;
    notice.victim = player;
    notice.position = target;
    notice.sequence = shot.sequence;
    notice.killing = killing;
    notice.friendly = friendly;
    notice.revision = scoreLedger41.given(shot.player).revision;
    Packet report;
    if (lasergame::encodeAcceptedNotice(notice, scores.match, report))
      radio.send(lasergame::gunMac(shot.player), report);
  }

  else if (myData.idMessage == lasergame::AcceptedNotice) {
    lasergame::AcceptedNoticeValue notice;
    if (!started || !lasergame::decodeAcceptedNotice(event.from, myData, scores.match, notice) ||
        notice.shooter != player || notice.revision <= noticeRevision41[notice.victim - 1] ||
        notice.revision < scoreLedger41.receivedRevision(notice.victim))
      return;
    noticeRevision41[notice.victim - 1] = notice.revision;
    queueSound41(notice.friendly ? lasergame::SoundEvent41::FriendlyConfirmed
                                 : lasergame::SoundEvent41::HitConfirmed,
                 uint32_t(notice.victim) << 16 | notice.revision);
    combatNotice41(true, notice.killing, notice.position, notice.victim, notice.friendly);
  }

  else if (myData.idMessage == lasergame::Game) {
    if (updateMode.pending && myData.value == 1) return;
    const bool idlePreparation=!started&&fieldConsole.descriptor42.valid();
    if (!lasergame::validGamePacket(myData, idlePreparation?fieldConsole.descriptor42.match:scores.match)) return;
    if(idlePreparation&&(myData.value&255)==0x82&&!fieldConsole.descriptor42.ended){
      const uint32_t ticket=myData.value>>8;
      if(ticket<=game42.localRevision)return;
      auto ended=fieldConsole.descriptor42;ended.ended=true;
      auto state=game42;state.localRevision=ticket;
      if(!ended.encode(EEPROM.getDataPtr(),EEPROM.length())||
         !state.encode(EEPROM.getDataPtr(),EEPROM.length(),millis())||!lasergame::commitStorage())
        error41(F("Storage error"),F("Stop blocked"),true);
      else {fieldConsole.descriptor42=ended;mainDescriptorSeen410(ended.id,ended.match,ended.ended);game42=state;}
      return; // Fence a delayed Start without changing old scores/lives.
    }
    if (!started && (myData.value & 255) == 0x81 && fieldConsole.descriptor42.valid() &&
        fieldConsole.descriptor42.allTeams && !fieldConsole.descriptor42.ended &&
        fieldConsole.descriptor42.preparedFor(fieldConsole.arena.rules()) &&
        fieldConsole.descriptor42.match == myData.session() &&
        (fieldConsole.descriptor42.participants & (1u << (player - 1))) && connection.ready() &&
        equipeChosen && fieldConsole.readyToStart41(player, millis()))
      startGame(myData.session(), myData.value >> 8);
    else if (started && (myData.value & 255) == 0x82 && myData.session() == scores.match) {
      if ((myData.value >> 8) > game42.localRevision) game42.localRevision = myData.value >> 8;
      stopperPartie();
    }
  }

  else if (myData.idMessage == 44) {  // changement de si le gilet s'allume ou non
    if (!lasergame::teamAssignmentScope42(started, scores.match, myData.session()) ||
        (myData.value >> 8) <= game42.localRevision)
      return;
    game42.localRevision = myData.value >> 8;
    if (myData.value & 1) {
      light_on = true;
      EEPROM.write(197, 1);
    } else {
      light_on = false;
      EEPROM.write(197, 0);
    }
    sendParametersCibles();
    EEPROM.write(231, light_on ? 1 : 0);
    game42.encode(EEPROM.getDataPtr(), EEPROM.length(), millis());
    lasergame::commitStorage();
  }
}

void startGame(uint16_t match, uint32_t baseline) {
  if (fieldConsole.power410.on || fieldConsole.test411.mode.state.on() || !match || maintenanceMode || updateMode.pending || fieldConsole.cache.busy() ||
      (fieldConsole.relayToken && fieldConsole.relayState < 4) || started || !equipeChosen ||
      !connection.ready())
    return;
  if (scores.match == match) return;  // A duplicate/old start cannot resurrect a stopped round.
  scores.reset(match);
  scoreLedger41.reset(match);
  shotDedup41.reset();
  memset(noticeRevision41, 0, sizeof(noticeRevision41));
  fieldConsole.lastMatch = match;
  display41.closeMenu();
  display41.clearResult();
  display41.teamRequired = false;
  inAdminMenu = inCodeMenu = enteringCodeMenu = false;
  triggerGate42.block();
  game42.begin(match, fieldConsole.arena.rules(), millis(), baseline);
  respawnsRestants = game42.budget;
  vie = 1;
  started = vivant = true;
  timeGameStarted = millis();
  isReloading = isImmune = false;
  munitions = munitionsMax[0];
  weapon = 0;
  EEPROM.write(100, 1);
  EEPROM.write(198, vie);
  EEPROM.write(199, respawnsRestants);
  persistScores();
  if (!lasergame::commitStorage()) {
    error41(F("Storage error"), F("Start blocked"), true);
    started=game42.started=false; // Never report a successful Start before its durable commit.
    return;
  }
  soundQueue41 = lasergame::SoundEvents41();
  if (!usbConsole.writing()) Serial.printf_P(PSTR("Match %04x started\n"), match);
  queueSound41(lasergame::SoundEvent41::Start);
  needRefreshAll = true;
  sendParametersCibles();
}

void recupererParametres() {
  // ADMIN rights
  admin = mainLease410.selfReady(player,fieldConsole.role);

  // Cheats
  invincible = EEPROM.read(190) == 1;
  munitions_illim = EEPROM.read(191) == 1;
  if (munitions_illim) munitions = munitionsMax[weapon];
  rapidFire = EEPROM.read(192) == 1;

  // Regles
  light_on = (EEPROM.read(197) != 0);
  bool erased = true;
  for (int i = 193; i <= 197; ++i) erased = erased && EEPROM.read(i) == 255;
  r_timeGameDuration = erased ? 1200000 : 60000UL * EEPROM.read(196);
  r_timeRespawn = erased ? 8000 : 1000UL * EEPROM.read(195);
  r_nbRespawns = erased ? 3 : EEPROM.read(193);

  if (connectedCibleAvant or connectedCibleArriere) sendParametersCibles();
}

void init_lcd() {
  lcd.init();
  lcd.backlight();
  lcd.clear();  // The next frame is the two-second player/version/role screen.
}

void init_df_player() {
  mySoftwareSerial.begin(9600);
  myDFPlayer.begin(mySoftwareSerial);
  volume = lasergame::savedVolume44(EEPROM.read(lasergame::kVolumeOffset44),
                                  EEPROM.read(lasergame::kVolumeOffset44 + 1));
  myDFPlayer.volume(volume);
  uint8_t tracks[28];
  for (uint8_t i = 0; i < 28; ++i) tracks[i] = EEPROM.read(201 + i);
  const uint8_t savedMode = EEPROM.read(229), mode = savedMode == 255 ? 0 : savedMode;
  if (!soundTracks41.load(tracks) || mode > 1) {
    soundTracks41.valid = false;
    error41(F("AudioError"), F("Check SD mapping"));
  } else if (mode == 1)
    soundTracks41.filenameMode(true);
}

void init_wifi() {
  for (int i = 0; i < 6; ++i) addressSelf[i] = EEPROM.read(i);
  if (!radio.begin(lasergame::Mac(addressSelf), OnDataRecv)) {
    lcd.clear();
    lcd.print("WiFi/ID error");
  }
}

void init_data() {
  player = EEPROM.read(30);
  if (player < 1 || player > lasergame::kPlayers ||
      lasergame::Mac(addressSelf) != lasergame::gunMac(player)) {
    radio.ready = false;
    player = 1;  // Safe indexing; provisioning is required before radio use.
    lcd.clear();
    lcd.print("Provision gun");
  }
  hue = EEPROM.read(99);
  const uint8_t savedTeam = EEPROM.read(249);
  const bool modern=lasergame::ArenaSettings::migrationDone48(EEPROM.getConstDataPtr(),EEPROM.length());
  teamId = savedTeam == 255 ? hue/32 : savedTeam & (modern?15:7);
  r_friendlyFire = savedTeam == 255 ? true : bool(savedTeam & (modern?16:8));
  equipeChosen = true;
  started = EEPROM.read(100) == 1;
  for (int i = 0; i < 6; ++i) {
    addressCibleAvant[i] = EEPROM.read(6 + i);
    addressCibleArriere[i] = EEPROM.read(12 + i);
  }
  connection.restore(0, lasergame::Mac(addressCibleAvant));
  connection.restore(1, lasergame::Mac(addressCibleArriere));
  savedTargets[0] = connection.peers[0].mac;
  savedTargets[1] = connection.peers[1].mac;
  if (EEPROM.read(230) == lasergame::kScoreSchema) {
    lasergame::Scores saved;
    if (saved.decodePersistent(EEPROM.getConstDataPtr(),EEPROM.length())) {
      scores = saved;
      fieldConsole.lastMatch = saved.match;
    }
  }
  recupererParametres();
}

void define_pins() {
  pinMode(laser, OUTPUT);
  pinMode(buttons[0], INPUT);
  pinMode(buttons[1], INPUT_PULLUP);
  pinMode(buttons[2], INPUT_PULLUP);
  pinMode(led, OUTPUT);
  digitalWrite(led, LOW);
}

void init_player() {
  respawnsRestants = scores.match ? EEPROM.read(199) : r_nbRespawns;
  vie = scores.match ? min(int(EEPROM.read(198)), int(kAliveValue42)) : kAliveValue42;
  // A reboot preserves health/returns. Countdown stays unknown until a live
  // participant in this match supplies it; do not start a fresh full-duration game.
  munitions = started && !munitions_illim ? 0 : munitionsMax[weapon];
  vivant = vie > 0;
  game42.started = started;
  game42.alive = vivant;
  game42.match = scores.match;
  game42.ammo = munitions;
  game42.budget = respawnsRestants;
  game42.cheats = (invincible ? 1 : 0) | (munitions_illim ? 2 : 0) | (rapidFire ? 4 : 0);
  if ((!memcmp(EEPROM.getConstDataPtr() + 640, "ST42", 4) ||
       !memcmp(EEPROM.getConstDataPtr() + 640, "ST43", 4)) &&
      !game42.decode(EEPROM.getConstDataPtr(), EEPROM.length(), fieldConsole.arena.rules(),
                     millis())) {
    error41(F("State error"), F("USB repair needed"), true);
    return;
  }
  if (started || legacyActiveStopped43) game42.shotsKnown = false;
  if ((!memcmp(EEPROM.getConstDataPtr() + 680, "GM42", 4) ||
       !memcmp(EEPROM.getConstDataPtr() + 680, "GM43", 4)) &&
      !fieldConsole.descriptor42.decode(EEPROM.getConstDataPtr(), EEPROM.length()))
    error41(F("Match error"), F("USB repair needed"), true);
  fieldConsole.globalKnown42 = true;
  fieldConsole.globalRevision42 = game42.globalRevision;
  fieldConsole.globalPaused42 = game42.globalPaused;
  timeDeath = timeGameStarted = millis();
}

void setup() {
  lasergame::settingsMemoryPermit41()=[](size_t bytes){return ESP.getFreeHeap()>=bytes+6512;};
  reportBoot47=os_random();if(!reportBoot47)reportBoot47=1;
  EEPROM.begin(EEPROM_SIZE);
  // A maximum LG1 request exceeds the core's default 256-byte RX buffer.
  Serial.setRxBufferSize(1024);
  Serial.begin(115200);
  lasergame::initializeInstalledImage();
  define_pins();
  irsend.begin();
  init_lcd();
  if (!lasergame::recoverStorage()) {
    error41(F("Storage error"), F("USB repair needed"), true);
    return;
  }
  // Maintenance is requested through the console; normal boots start gameplay
  // networking directly. USB remains the recovery path if radio is unavailable.
  init_wifi();
  init_df_player();
  init_data();
  if (!radio.ready) {
    error41(F("Config/RF error"), F("USB repair needed"), true);
    return;
  }
  const bool extensionAbsent =
      lasergame::ArenaSettings::persistentAbsent(EEPROM.getConstDataPtr(), EEPROM.length());
  if (!loadExtension41()) {
    radio.ready = false;
    error41(F("Profile error"), F("USB repair needed"), true);
    return;
  }
  if (extensionAbsent && started) {
    started = false;
    EEPROM.write(100, 0);
  }
  uint8_t kindRecord[8];
  for (uint8_t i = 0; i < 8; ++i) kindRecord[i] = EEPROM.read(240 + i);
  const bool migrating = lasergame::identityAbsent(kindRecord);
  if (migrating && started) {
    // An old-protocol round cannot resume on v5. Keep identity, kit, rules,
    // health and score storage; only release its incompatible running flag.
    started = false;
    EEPROM.write(100, 0);
    Serial.println(F("Legacy round stopped for protocol migration"));
  }
  uint8_t commitRecord[6];
  for (uint8_t i = 0; i < 6; ++i) commitRecord[i] = EEPROM.read(18 + i);
  if (migrating) {
    lasergame::encodeGunCommit(0, commitRecord);
    for (uint8_t i = 0; i < 6; ++i) EEPROM.write(18 + i, commitRecord[i]);
  }
  // Kind and pairing metadata must become durable in the same checkpoint.
  if (!lasergame::migrateIdentity(lasergame::Mac(addressSelf), lasergame::GunKind)) {
    radio.ready = false;
    error41(F("Identity error"), F("USB repair needed"), true);
    return;
  }
  if ((extensionAbsent||profileMigration48) && !lasergame::commitStorage()) {
    radio.ready = false;
    error41(F("Storage error"), F("Migration failed"), true);
    return;
  }
  if (!lasergame::decodeGunCommit(commitRecord, savedCommitToken)) {
    radio.ready = false;
    error41(F("Pair data error"), F("USB repair needed"), true);
    return;
  }
  connection.restoreCommitToken(savedCommitToken);
  lasergame::loadRole(fieldConsole.role);
  if (policyMigration43) {
    if (player == fieldConsole.role.id && !fieldConsole.role.claim(player)) {
      error41(F("Main epoch full"), F("USB repair needed"), true);
      radio.ready = false;
      return;
    }
    uint8_t roleRecord[8];
    lasergame::encodeMain(fieldConsole.role, roleRecord);
    for (uint8_t i = 0; i < 8; ++i) EEPROM.write(232 + i, roleRecord[i]);
    setupJournal43.phase = 0;
    setupJournal43.encode(EEPROM.getDataPtr(), EEPROM.length());
    if (!lasergame::commitStorage()) {
      error41(F("Storage error"), F("Policy not saved"), true);
      radio.ready = false;
      return;
    }
    fieldConsole.role.dirty = false;
  }
  lasergame::saveRole(fieldConsole.role);
  if (lasergame::storageGuard().failed) {
    radio.ready = false;
    error41(F("Storage error"), F("USB repair needed"), true);
    return;
  }
  const bool importedOwner410=player==fieldConsole.role.id;
  mainLease410.begin(fieldConsole.role,millis());
  fieldConsole.mainOwnershipReady410=false;
  admin = false; // A saved Main is not proof another live Main is absent.
  if (extensionAbsent && importedOwner410) {
    // Canonical Main revisions supersede independently imported legacy rules.
    auto next = fieldConsole.arena;
    uint8_t bytes[lasergame::kSettingsBufferBytes41];
    for (uint8_t kind = 1; kind <= 3; ++kind) {
      const auto dataset = lasergame::SettingsDataset(kind);
      const size_t size=next.encodeDataset(dataset,bytes,sizeof(bytes));
      if(size!=lasergame::settingsSize41(dataset)||!next.apply(dataset,bytes,size,2)){
        radio.ready=false;error41(F("Profile migration"),F("Dataset invalid"),true);return;
      }
    }
    if (!saveArena41(next)) {
      radio.ready = false;
      return;
    }
  }
  init_player();
  fieldConsole.beginLocal(lasergame::Mac(addressSelf));
  fieldConsole.commandHandler41 = handleCommand41;
  fieldConsole.mainChangeBlocked410=[](){return mainFrozen410(millis());};
  fieldConsole.commandError41 = commandError41;
  fieldConsole.descriptorAction42 = descriptorAction42;
  fieldConsole.reserveTicket43 = reserveTicket43;
  fieldConsole.policyMigrated43 = policyMigration43;
  fieldConsole.setup43 = setupJob43.state;
  fieldConsole.setupMain43 = fieldConsole.role.id;
  fieldConsole.setupGeneration43 = fieldConsole.role.generation;
  fieldConsole.commandRadio41(radio);
  fieldConsole.testApply411=applyGunTest411;
  Serial.print(FPSTR(imageIdentity));
  Serial.printf_P(PSTR(" ID=%u main=%u\n"), player, fieldConsole.role.id);
  if (radio.ready) fieldConsole.begin(lasergame::Mac(addressSelf));
  networkRoutes.begin(player);
  initDisplay41();
  reports41.begin(player, millis());
  {uint8_t bytes[lasergame::kPowerRecordBytes410];for(size_t i=0;i<sizeof(bytes);++i)bytes[i]=EEPROM.read(lasergame::kGunPowerOffset410+i);
    fieldConsole.power410.decode(bytes);fieldConsole.powerExpected410=fieldConsole.power410.value();if(fieldConsole.power410.on)gunPowerHardware410();}
  {uint8_t bytes[lasergame::kTestRecordBytes411];for(size_t i=0;i<sizeof(bytes);++i)bytes[i]=EEPROM.read(lasergame::kGunTestOffset411+i);fieldConsole.test411.mode.load(bytes);}
}

void sendParametersCibles() {
  connection.match = started ? scores.match : 0;
  connection.state = lasergame::targetState(hue, equipeChosen, vivant, started, light_on, teamId, fieldConsole.arena.rules().irCorrection(), fieldConsole.arena.rules().unsafeIr(),fieldConsole.arena.rules().irDecoder());
  connection.lowPower=fieldConsole.power410.on;if(connection.lowPower)connection.state|=lasergame::kLowPowerStateBit410;
  for (auto& peer : connection.peers) peer.lastPing = millis() - lasergame::kHeartbeatMs;
}

void chooseRules() {
  if (!admin) {
    error41(F("Main only"), F("Rules rejected"));
    return;
  }
  int32_t values[lasergame::DisplayState41::ruleCount];
  getRules41(values);
  if (!display41.openRules(values, millis())) {
    error41(F("Rule error"), F("Invalid settings"));
    return;
  }
  menuMain41 = fieldConsole.role.id;
  menuTerm41 = fieldConsole.role.generation;
  needRefreshAll = true;
}

bool checkButtonPressed(int i) {
  if (i < 0 || i >= 4) return false;

  bool state = false;

  if (i == 0)
    state = blueButtonPressed();
  else if (i == 1)
    state = digitalRead(buttons[i - 1]);
  else if (i < 4)
    state = not(digitalRead(buttons[i - 1]));

  buttonStates[i] = state;
  return state;
}

bool checkButtonPress(int i) {
  if (i < 0 || i >= 4) return false;

  bool prevState = buttonStates[i];
  bool state = checkButtonPressed(i);
  return (not(prevState) && state);
}

void startReload() {
  if (munitions_illim || game42.unlimited(fieldConsole.arena.rules())) return;
  if (isReloading || !started || !vivant || game42.blocked() || !connection.ready() ||
      uiBlocksActions41())
    return;

  isReloading = true;
  timeStartedReloading = millis();
  game42.reload(fieldConsole.arena.rules(), millis());
  queueSound41(lasergame::SoundEvent41::Reload);
}

void finishReload() {
  if (not(isReloading)) return;

  isReloading = false;
  cancelSound41(lasergame::SoundEvent41::Reload);
  munitions = munitionsMax[weapon];
  game42.ammo = munitions;
  game42.timer.cancel();
  game42.action = lasergame::ActionKind42::None;
  needRefreshMunitions = true;
}

bool testModeEnabled411(){const auto& mode=fieldConsole.test411.mode;
  return !started&&mode.enabled()&&mode.state.main==fieldConsole.role.id&&mode.state.generation==fieldConsole.role.generation;}
void testGunLinks411(){
  for(auto& peer:connection.peers){peer.online=peer.validated=peer.prepared=peer.commitReady=peer.committed=false;
    peer.challenge=peer.challengeStarted=0;peer.lastRetry=millis()-lasergame::kRetryMs;}
  connectedCibleAvant=connectedCibleArriere=false;connection.out.count=0;
}
lasergame::AckCode41 applyGunTest411(const Packet& packet){
  using namespace lasergame;
  if(packet.term!=fieldConsole.role.generation)return AckNotMain41;
  uint8_t bytes[kTestRecordBytes411];for(size_t i=0;i<sizeof(bytes);++i)bytes[i]=EEPROM.read(kGunTestOffset411+i);
  TestModeState411 next;bool duplicate=false;auto code=next.decode20(bytes)?next.check(fieldConsole.role.id,packet,duplicate):AckStorage41;
  if(code!=AckOk41)return code;
  const bool on=packet.value&1;bool wake=on&&(!next.on()||(packet.value&kTestWake411));
  if(on&&(started||(fieldConsole.descriptor42.valid()&&!fieldConsole.descriptor42.ended)||
     connection.pairing||connection.pairRequested||updateMode.pending||fieldConsole.cache.busy()||relayReceiver.active))return AckBusy41;
  if(!duplicate){
    if(wake){uint8_t power[kPowerRecordBytes410];for(size_t i=0;i<sizeof(power);++i)power[i]=EEPROM.read(kGunPowerOffset410+i);
      code=stagePowerOff411(power,fieldConsole.role.id,packet.term,packet.value>>8);
      if(code==AckConflict41){LowPowerState410 newer;
        if(!newer.decode(power)||newer.main!=fieldConsole.role.id||newer.generation!=packet.term||newer.ticket<=uint32_t(packet.value>>8))return code;
        wake=false;
      }else if(code!=AckOk41)return code;
      if(wake)for(size_t i=0;i<sizeof(power);++i)EEPROM.write(kGunPowerOffset410+i,power[i]);}
    next.main=fieldConsole.role.id;next.generation=packet.term;next.ticket=packet.value>>8;next.flags=uint8_t(packet.value);next.encode20(bytes);
    for(size_t i=0;i<sizeof(bytes);++i)EEPROM.write(kGunTestOffset411+i,bytes[i]);
    uint8_t role[8];encodeMain(fieldConsole.role,role);for(size_t i=0;i<sizeof(role);++i)EEPROM.write(232+i,role[i]);
    if(!commitStorage())return AckStorage41;
    fieldConsole.role.dirty=false;
    if(wake){uint8_t power[kPowerRecordBytes410];for(size_t i=0;i<sizeof(power);++i)power[i]=EEPROM.read(kGunPowerOffset410+i);
      fieldConsole.power410.decode(power);fieldConsole.powerExpected410=fieldConsole.power410.value();gunPowerHardware410();}
  }
  const bool wasEnabled=testModeEnabled411(),linksChange=wasEnabled!=next.on();
  const bool changed=fieldConsole.test411.mode.state.value()!=next.value()||fieldConsole.test411.mode.state.generation!=next.generation||(!wasEnabled&&next.on());
  fieldConsole.test411.mode.apply(next);
  if(changed){testConfirm411.clear();testNoticeTarget411=0;testNoticeAt411=0;triggerGate42.block();display41.closeMenu();
    display41.teamRequired=display41.teamTimedOut=false;if(linksChange)testGunLinks411();needRefreshAll=true;reports41.mark(2,millis()-30000);}
  return AckOk41;
}
void shoot() {
  if(testModeEnabled411()){
    if(fieldConsole.power410.on||uiBlocksActions41()||!lasergame::validPlayer48(player))return;
    const uint32_t now=millis();if(!lasergame::elapsed(now,timeLastShot,max(uint32_t(lasergame::kFireFloorMs42),uint32_t(fieldConsole.arena.rules().fireIntervalMs))))return;
    const uint16_t frame=lasergame::encodeIr14(false,player,teamId);if(!lasergame::validIr14(frame))return;
    queueSound41(lasergame::SoundEvent41::Shot);
    lasergame::sendIr14(irsend,frame);
    timeLastShot=now;testConfirm411.shot(millis());return; // No ammo, shot ledger, score or clock mutation.
  }
  if (uiBlocksActions41() || (started && (!connection.ready() || !vivant || game42.blocked())))
    return;
  if(!started&&fieldConsole.test411.mode.state.on())return; // Dormant cached testing must not initiate ordinary pairing.
  if (!started) {
    const uint32_t pairShotAt = millis();
    if (!lasergame::elapsed(pairShotAt, timeLastShot, lasergame::kFireFloorMs42)) return;
    connection.requestPairing(millis());
    queueSound41(lasergame::SoundEvent41::Shot);
    lasergame::sendIr14(irsend, lasergame::encodeIr14(true, player, radio.channel));
    timeLastShot = pairShotAt;
    return;  // Pairing sounds like a shot, but consumes no ammunition.
  }
  game42.ammo = munitions;
  game42.cheats = (invincible ? 1 : 0) | (munitions_illim ? 2 : 0) | (rapidFire ? 4 : 0);
  const uint32_t shotAt = millis();
  if (munitions > 0 || munitions_illim || fieldConsole.arena.rules().unlimitedAmmo()) {
    if (!game42.canFire(fieldConsole.arena.rules(), shotAt)) return;
    queueSound41(lasergame::SoundEvent41::Shot);
    lasergame::sendIr14(irsend, lasergame::encodeIr14(false, player, teamId));
    game42.shotCompleted(fieldConsole.arena.rules(), shotAt);
    munitions = game42.ammo;
    timeLastShot = shotAt;
    isReloading = false;
    cancelSound41(lasergame::SoundEvent41::Reload);
    needRefreshMunitions = true;
  } else {
    queueSound41(lasergame::SoundEvent41::Empty);
  }
}

void estTouche(uint8_t playerShoot, uint8_t weaponShoot, uint8_t roleShoot, uint8_t typeCibleShoot,
               uint8_t equipeShoot) {
  if (playerShoot < 1 || playerShoot > lasergame::kPlayers || weaponShoot < 1 || weaponShoot > 3 ||
      roleShoot < 1 || roleShoot > 2 || typeCibleShoot < 1 || typeCibleShoot > 2 || equipeShoot >= lasergame::kTeams)
    return;
  if (not(vivant)) return;

  if (not(started)) return;

  if (player != playerShoot) {  // Si on ne s'est pas tiré dessus
    // On enregistre l'equipe du joueur

    // Si on a été touché par un allié mais que on a pas friendlyFire d'activé, le tir n'est pas
    // comptabilisé

    if (!r_friendlyFire && equipeShoot == teamId) return;

    // On gere l'immunité (pour ne pas perdre toutes ses vies d un coup)
    if (isImmune) {
      if (lasergame::elapsed(millis(), timeStartedBeingImmune, TIME_IMMUNE)) isImmune = false;
    }
    if (isImmune) return;

    // pour regen plus tard
    timeLastBeingSemiShot = millis();

    mourir(playerShoot, typeCibleShoot, equipeShoot == teamId, roleShoot);
  } else if (!usbConsole.writing())
    Serial.println(F("Tir sur soi meme"));
}

void mourir(uint8_t playerShoot, uint8_t typeCibleShoot, bool shooterAllie, uint8_t roleShoot) {
  triggerGate42.block();
  (void)roleShoot;
  scores.died(playerShoot, shooterAllie);
  needRefreshScore = needRefreshAll = true;

  // pour l'état du joueur
  isReloading = false;
  vie = 0;
  vivant = false;
  timeDeath = millis();
  game42.kill(fieldConsole.arena.rules(), millis());
  respawnsRestants = game42.budget;
  munitions = game42.ammo;
  soundQueue41.clear();
  persistScores();

  // La musique
  if (respawnsRestants > 0) {
    EEPROM.write(198, 0);
    if (!lasergame::commitStorage()) {
      error41(F("Storage error"), F("Death not saved"), true);
      return;
    }
    queueSound41(lasergame::SoundEvent41::Death);
  } else {
    EEPROM.write(199, 0);
    EEPROM.write(198, 0);
    if (!lasergame::commitStorage()) {
      error41(F("Storage error"), F("Death not saved"), true);
      return;
    }
    queueSound41(lasergame::SoundEvent41::Out);
  }

  sendParametersCibles();
  combatNotice41(false, true, typeCibleShoot, playerShoot, shooterAllie);
}

void revivre() {
  if (started && !vivant && respawnsRestants > 0 && !game42.blocked()) {
    queueSound41(lasergame::SoundEvent41::Respawn);

    vivant = true;
    isImmune = true;
    timeStartedBeingImmune = millis();
    if (!fieldConsole.arena.rules().livesMode()) respawnsRestants=255;
    else respawnsRestants -= 1;
    vie = kAliveValue42;
    munitions = munitionsMax[weapon];
    game42.alive = true;
    game42.budget = respawnsRestants;
    game42.ammo = munitions;
    game42.action = lasergame::ActionKind42::None;
    game42.timer.cancel();
    sendParametersCibles();
    needRefreshAll = true;

    EEPROM.write(199, respawnsRestants);
    EEPROM.write(198, vie);
    persistScores();
    lasergame::commitStorage();
  }
}

void gererAttenteDeConnexion() {
  // Pairing is on the LCD; steady blue identifies a powered low-power gun.
  lasergame::blueUpdate49().idle(led,fieldConsole.power410.on);
}

void affichage() {
  const uint32_t now = millis();
  syncDisplay41(now);
  lasergame::DisplayView41 view;
  view.gun = player;
  for(uint8_t id=1;id<=lasergame::kPlayers;++id)if(fieldConsole.readyToStart41(id,now))++view.readyPlayers;
  view.main = fieldConsole.role.id==player&&!mainLease410.selfReady(player,fieldConsole.role)?
    mainLease410.incumbent(now):fieldConsole.role.id;
  view.team = teamId;
  view.name = playerName41(player);
  view.teamName = teamName41(display41.teamRequired ? display41.teamDraft : teamId);
  view.otherName = display41.noticeOther ? playerName41(display41.noticeOther) : "UNKNOWN";
  view.playing = started;
  view.gameActive = started || (fieldConsole.descriptor42.valid() && !fieldConsole.descriptor42.ended) || fieldConsole.fleet.runningMatch(now);
  view.canPauseGame = fieldConsole.descriptor42.valid() && !fieldConsole.descriptor42.ended;
  view.gamePaused = game42.globalPaused;
  view.livesMode =
      fieldConsole.descriptor42.valid() && fieldConsole.descriptor42.match == scores.match
          ? fieldConsole.descriptor42.mode == 1
          : fieldConsole.arena.rules().livesMode();
  view.front = connectedCibleAvant;
  view.back = connectedCibleArriere;
  view.frontOnline = connection.peers[0].online;
  view.backOnline = connection.peers[1].online;
  view.frontLowPower = view.frontOnline && connection.peers[0].lowPower;
  view.backLowPower = view.backOnline && connection.peers[1].lowPower;
  view.frontId = savedTargets[0].bytes[5];
  view.backId = savedTargets[1].bytes[5];
  view.clockKnown = roundClock.known;
  view.remainingMs = roundClock.left(now);
  view.untimed = !roundClock.timed;
  view.ammo = uint8_t(max(0, min(99, munitions)));
  view.capacity = uint8_t(max(1, min(99, munitionsMax[weapon])));
  view.respawns = max(0, respawnsRestants);
  view.score = scoreLedger41.points();
  view.alive = vivant;
  view.reloading = isReloading;
  view.paused = game42.adminPaused || game42.globalPaused;
  view.disabled = game42.disabled;
  const uint32_t duration = isReloading ? timeReload[weapon] : r_timeRespawn;
  view.actionMs = game42.timer.left(now);
  view.actionTotalMs = duration;
  view.home = WiFi.status() == WL_CONNECTED;
  const WiFiMode_t mode = WiFi.getMode();
  view.ap = mode == WIFI_AP || mode == WIFI_AP_STA;
  view.mainLink = networkRoutes.mainFresh(fieldConsole.role, now);
  const bool cache = fieldConsole.cache.busy();
  view.transfer = cache || (fieldConsole.relayToken && fieldConsole.relayState >= 1 &&
                            fieldConsole.relayState <= 3 && !fieldConsole.relaySelf);
  char transferTitle[17] = {};
  if (view.transfer) {
    view.transferTotal = cache ? fieldConsole.cache.expected : fieldConsole.relayBytes;
    view.transferDone = cache ? fieldConsole.cache.received : fieldConsole.relayTransferred;
    if (cache)
      snprintf(transferTitle, sizeof(transferTitle), "Receive");
    else
      snprintf(transferTitle, sizeof(transferTitle), "%s %c%u",
               fieldConsole.relayState == 3   ? "Reboot"
               : fieldConsole.relayState == 1 ? "Wait"
                                              : "Send",
               lasergame::isGun(fieldConsole.relayDevice) ? 'G' : 'T',
               fieldConsole.relayDevice.bytes[5]);
    view.transferTitle = transferTitle;
  }
  if(testModeEnabled411()&&!display41.blocksActions(now)&&!view.transfer){
    lasergame::LcdFrame41 frame;char title[17];snprintf(title,sizeof(title),"TEST MODE G%u",player);
    lasergame::lcdText41(frame.rows[0],title);
    if(testNoticeTarget411&&!lasergame::elapsed(now,testNoticeAt411,2000)){snprintf(title,sizeof(title),"HIT TARGET %u",testNoticeTarget411);lasergame::lcdText41(frame.rows[1],title);}
    else lasergame::lcdLiteral41(frame.rows[1],LASERGAME_DISPLAY_LITERAL("UNLIMITED AMMO"));
    drawFrame41(frame);
  }else drawFrame41(lasergame::formatLcd41(display41, view, now));
  needRefreshAll = needRefreshScore = needRefreshWeapon = needRefreshMunitions = false;
}
void serviceDisplay41() { if(!fieldConsole.power410.on)affichage(); }

bool mainFrozen410(uint32_t now){
  return started||mainArenaFence410.active()||(fieldConsole.descriptor42.valid()&&!fieldConsole.descriptor42.ended)||
    fieldConsole.fleet.anyPlaying(now)||connection.pairing||fieldConsole.startJob44.active()||
    fieldConsole.setupBusy43()||fieldConsole.cache.busy()||fieldConsole.homeJobs.busy()||relayReceiver.active||updateMode.pending||
    (fieldConsole.relayToken&&fieldConsole.relayState>=1&&fieldConsole.relayState<=3);
}
void mainDescriptorSeen410(uint64_t id,uint16_t match,bool ended){mainArenaFence410.descriptor(id,match,ended);}
Packet mainAnnouncement410(uint32_t now){
  Packet claim(lasergame::MainClaim,fieldConsole.role.id);claim.term=fieldConsole.role.generation;
  const auto session=mainLease410.session(player,fieldConsole.role,now,mainFrozen410(now));
  if(session)claim.inSession(session);
  else if(mainLease410.held(now))claim.inSession(lasergame::kMainLeaseTag410|lasergame::kMainFrozen410);
  return claim;
}
void commitMainLease410(lasergame::MainLease410::Change change,uint32_t now){
  if(change==lasergame::MainLease410::None)return;
  if(fieldConsole.role.dirty)lasergame::saveRole(fieldConsole.role);
  if(fieldConsole.role.dirty||lasergame::storageGuard().failed)return;
  if(change==lasergame::MainLease410::Renew)mainLease410.committed(player,fieldConsole.role,now);
  metadataDelivery47.invalidate(4);needRefreshAll=true;
  // Retain one paced plain discovery/OTA claim for assembled older boards.
  if(fieldConsole.role.id!=player||mainLease410.selfReady(player,fieldConsole.role))radio.broadcast(mainAnnouncement410(now));
}

void verifierConnexion() {
  if (lasergame::storageGuard().failed) {
    radio.ready = false;
    digitalWrite(laser, LOW);
    return;
  }
  if (maintenanceMode) {
    maintenance.handle();
    return;
  }
  if (servicingNetwork) return;
  if (!radio.ready) return;
  servicingNetwork = true;
  fieldConsole.cache.service();
  fieldConsole.serviceHttpWrites();
  usbConsole.service(fieldConsole);
  // Preserve menu/broadcast payloads while handling incoming game events.
  const Packet previous = myData;
  uint32_t now = millis();
  Packet failureReport;
  if(game42.normalizeScoreBudget(fieldConsole.arena.rules(),now))persistState42();
  if (relayReceiver.nextFailureReport(now, failureReport))
    radio.send(lasergame::gunMac(fieldConsole.role.id), failureReport);
  const uint8_t previousChannel = radio.channel;
  if(!networkRoutes.scanning&&lasergame::elapsed(now,radio.tunedAt,1500))
    commitMainLease410(mainLease410.tick(player,fieldConsole.role,now,lasergame::mainElectionBlocked(mainFrozen410(now),fieldConsole.power410.on,player,fieldConsole.role)),now);
  if(fieldConsole.role.id!=player&&networkRoutes.homeConnected())networkRoutes.leaveHome(radio);
  networkRoutes.service(radio, fieldConsole.role,
                        started || mainArenaFence410.active() || (fieldConsole.descriptor42.valid() && !fieldConsole.descriptor42.ended) ||
                            fieldConsole.fleet.runningMatch(now) || connection.pairing ||
                            (fieldConsole.relayToken && fieldConsole.relayState < 4) ||
                            fieldConsole.cache.busy()||fieldConsole.homeJobs.busy(),mainLease410.selfReady(player,fieldConsole.role));
  static bool homeCacheErrorShown=false;
  if(networkRoutes.homeCacheError&&!homeCacheErrorShown){homeCacheErrorShown=true;error41(F("Home cache error"),F("Not saved"),lasergame::storageGuard().failed);}
  if (previousChannel != radio.channel) {
    for (auto& peer : connection.peers) {
      peer.online = peer.prepared = peer.commitReady = peer.committed = false;
      peer.challenge = peer.challengeStarted = 0;
    }
    connectedCibleAvant = connectedCibleArriere = false;
    for (auto& device : fieldConsole.fleet.devices)
      if (device.seen && device.mac != lasergame::Mac(addressSelf)) {
        device.lastSeen = now - 4000;
        device.hasStatus=false;
        if(lasergame::isGun(device.mac))device.gun().hasClock=device.gun().hasAction=false;
      }
  }
  fieldConsole.networkBusy = networkRoutes.scanning;
  fieldConsole.mainReady = !networkRoutes.scanning && lasergame::elapsed(now, radio.tunedAt, 1500)&&
    (fieldConsole.role.id!=player||mainLease410.selfReady(player,fieldConsole.role));
  fieldConsole.mainOwnershipReady410=fieldConsole.role.id!=player||mainLease410.selfReady(player,fieldConsole.role);
  fieldConsole.serviceRelay(now);
  admin = mainLease410.selfReady(player,fieldConsole.role);
  if (fieldConsole.role.dirty) {
    lasergame::saveRole(fieldConsole.role);
    if(!fieldConsole.role.dirty){
      commitMainLease410(mainLease410.tick(player,fieldConsole.role,millis(),lasergame::mainElectionBlocked(mainFrozen410(millis()),fieldConsole.power410.on,player,fieldConsole.role)),millis());
      if(fieldConsole.role.id!=player||mainLease410.selfReady(player,fieldConsole.role))radio.broadcast(mainAnnouncement410(millis()));
    }
  }
  serviceDescriptor42(now);
  if (started && roundClock.expired(now) && admin) endMatch42();
  if (!game42.blocked() && game42.timer.active && !game42.timer.left(now)) {
    if (isReloading)
      finishReload();
    else if (!vivant)
      revivre();
  }
  if (lasergame::storageGuard().failed) {
    radio.ready = false;
    connection.out.count = 0;
    servicingNetwork = false;
    error41(F("Storage error"), F("Game state blocked"), true);
    return;
  }
  if (lastService) maxServiceGap = max(maxServiceGap, uint32_t(now - lastService));
  lastService = now;
  lasergame::Received event;
  serviceMetadata47(now);
  uint8_t processed = 0;
  bool discoveryReplied47=false;
  while (processed++ < 16 && radio.pop(event)) {
    // Local publishers/persistence can advance millis within this pass. Never
    // feed an older loop timestamp back into presence/diagnostic expiry.
    now = millis();
    if(event.packet.idMessage==lasergame::kTestState411){
      if(fieldConsole.role.controls(event.from,event.packet)&&lasergame::testStateShape411(event.packet)){
        const auto code=applyGunTest411(event.packet);
        if(code!=lasergame::AckOk41||fieldConsole.test411.mode.acknowledgeAllowed())radio.send(event.from,lasergame::testStateAck411(event.packet,code));
      }
      continue;
    }
    if(event.packet.idMessage==lasergame::kTestHit411){
      // Main also observes unattributed test captures for diagnostics; they
      // never produce an invented shooter confirmation or competitive event.
      fieldConsole.observe(event,now);
      if(testModeEnabled411()&&!fieldConsole.power410.on){bool duplicate=false;
        if(testConfirm411.accept(event.from,event.packet,player,fieldConsole.test411.mode.state,now,duplicate)){
          radio.send(event.from,lasergame::testHitAck411(event.packet));
          if(!duplicate){testNoticeTarget411=event.from.bytes[5];testNoticeAt411=now;needRefreshAll=true;
            queueSound41(lasergame::SoundEvent41::HitConfirmed,event.packet.value^(uint32_t(event.from.bytes[5])<<24));}
        }
      }
      continue;
    }
    if(event.packet.idMessage==lasergame::kMainProbe410){
      const auto changed=mainLease410.probe(event.from,event.packet,player,fieldConsole.role,now,mainFrozen410(now));
      commitMainLease410(changed,now);
      if(lasergame::validMainProbe410(event.from,event.packet)&&mainLease410.selfReady(player,fieldConsole.role))radio.send(event.from,mainAnnouncement410(now));
      continue;
    }
    if(event.packet.idMessage==lasergame::kMetadataRequest47){
      // Discovery is read-only. Unknown boot is allowed; stale writes/ACKs are
      // still scoped. Do not invalidate every metadata report for one query.
      if(!discoveryReplied47&&(lasergame::isTarget(event.from)||lasergame::isGun(event.from))&&
         !event.packet.session()&&!event.packet.value&&(!event.packet.term||event.packet.term==reportBoot47)){
        discoveryReplied47=true;
        // An explicit Main reconciliation uses unknown-boot read-only resync.
        // Re-arm only that observer; ordinary boot-bound discovery stays quiet.
        if(!event.packet.term&&event.from==lasergame::gunMac(fieldConsole.role.id))
          metadataDelivery47.reconnect(fieldConsole.role.id,now);
        const auto& state=fieldConsole.reporting47;const uint8_t self=player-1;
        if(state.kitSequence47[self])radio.sendReport(event.from,lasergame::kitScope47(connection.commitToken,reportBoot47,
          state.kitSequence47[self],state.kitTargets47[self][0],state.kitTargets47[self][1]));
        if(fieldConsole.role.id!=player||mainLease410.selfReady(player,fieldConsole.role))radio.send(event.from,mainAnnouncement410(now));
      }
      continue;
    }
    if(event.packet.idMessage==lasergame::kMetadataAck47){
      lasergame::RadioReport47 ack;ack.packet=event.packet;memcpy(ack.extra,event.extra,sizeof(ack.extra));
      metadataDelivery47.acknowledge(event.from,ack,reportBoot47);
      continue;
    }
    if(lasergame::ownMetadata47(event.packet.idMessage)){
      const uint32_t boot=fieldConsole.fleet.reportBoot47(fieldConsole.reporting47,event.from);
      if(boot&&!lasergame::profileRead32(event.extra))continue; // Legacy reports remain discoverable only on legacy boots.
      if(lasergame::profileRead32(event.extra)){
      if(boot!=lasergame::profileRead32(event.extra)){
        if(lasergame::isGun(event.from))reportDiscovery47.need(event.from.bytes[5],now);
        else if(lasergame::isTarget(event.from))radio.send(event.from,Packet(lasergame::kMetadataRequest47,0));
        continue; // Learn a fresh scope/health report, never accept an old boot.
      }
      if(event.packet.idMessage==lasergame::RulesStatus){
        auto* device=fieldConsole.fleet.find(event.from);const uint32_t revision=lasergame::profileRead32(event.extra+4);
        if(!device||revision<device->gun().rulesRevision)continue;
        device->gun().rulesRevision=revision;
      }
      }
    }
    const uint32_t previousReportBoot47=fieldConsole.fleet.reportBoot47(fieldConsole.reporting47,event.from);
    if(event.packet.idMessage==lasergame::kHealthReport47&&lasergame::isTarget(event.from)){
      const int slot=connection.slot(event.from);
      if(slot>=0&&connection.peers[slot].online&&connection.peers[slot].committed&&
         !lasergame::elapsed(now,connection.peers[slot].lastSeen,lasergame::kTimeoutMs)){
        lasergame::RadioReport47 report;report.packet=event.packet;memcpy(report.extra,event.extra,sizeof(report.extra));
        if(lasergame::validReport47(report)&&!report.packet.session()&&
           fieldConsole.fleet.receiveHealth47(event.from,report,now,fieldConsole.reporting47)){
          report.packet.inSession(event.from.bytes[5]);lasergame::profileWrite32(report.extra+8,reportBoot47);
          radio.broadcastReport(report);
        }
      }
    }
    if (setupJob43.state.busy && setupJob43.acknowledge(event.from, event.packet, now))
      publishSetup43();
    const auto* beforeReport=fieldConsole.fleet.find(event.from);
    if(event.packet.idMessage==lasergame::Uptime&&lasergame::isGun(event.from)&&beforeReport&&
       beforeReport->hasUptime&&event.packet.value<beforeReport->uptime)creditDelivery47.disconnect(event.from.bytes[5]);
    fieldConsole.observe(event, now);
    if(lasergame::isTarget(event.from)&&metadataAccepted47(event)){
      const int slot=connection.slot(event.from),index=lasergame::targetMetadataSlot47(event.packet.idMessage);
      if(slot>=0&&index>=0&&connection.peers[slot].online&&connection.peers[slot].validated){
        if(targetMetadataSource47[slot]!=event.from.bytes[5]){targetMetadataKnown47[slot]=0;targetMetadataSource47[slot]=event.from.bytes[5];}
        targetMetadataKnown47[slot]|=1<<index;
        if(event.packet.idMessage==lasergame::FactoryEnd42)targetMetadataKnown47[slot]|=24;
      }
    }
    if(event.packet.idMessage==lasergame::kKitScope47&&metadataAccepted47(event)){
      reportDiscovery47.received(event.from.bytes[5]);
      if(previousReportBoot47!=event.packet.term){
        if(event.from==lasergame::gunMac(fieldConsole.role.id)){fieldConsole.test411.mode.ackCopies=0;reports41.mark(2,now-30000);}
        metadataDelivery47.reconnect(event.from.bytes[5],now,event.packet.term);creditDelivery47.disconnect(event.from.bytes[5]);
      }
    }
    if(event.packet.idMessage==lasergame::kKitReport47&&lasergame::isGun(event.from)&&event.from!=lasergame::Mac(addressSelf)){
      lasergame::RadioReport47 report;report.packet=event.packet;memcpy(report.extra,event.extra,sizeof(report.extra));
      if(lasergame::kitBoot47(report)!=fieldConsole.fleet.reportBoot47(fieldConsole.reporting47,event.from)||
         lasergame::kitToken47(report)!=fieldConsole.reporting47.kitToken47[event.from.bytes[5]-1])
        reportDiscovery47.need(event.from.bytes[5],now);
    }
    if(event.packet.idMessage==lasergame::MainClaim)
      commitMainLease410(mainLease410.claim(event.from,event.packet,player,fieldConsole.role,now,mainFrozen410(now)),now);
    if(event.packet.idMessage==lasergame::kKitReport47&&lasergame::isGun(event.from)){
      const auto* accepted=fieldConsole.fleet.find(event.from);
      if(accepted&&accepted->statusFresh(now)&&accepted->statusAt==now){
        mainLease410.kit(event.from.bytes[5],now);
        const auto& descriptor=fieldConsole.descriptor42;
        if((accepted->status&(1u<<10))&&event.packet.session()&&
           !(descriptor.valid()&&descriptor.ended&&descriptor.match==event.packet.session()))
          mainArenaFence410.playing(event.packet.session(),descriptor.valid()&&!descriptor.ended&&descriptor.match==event.packet.session()?descriptor.id:0);
      }
    }
    networkRoutes.observeMain(event.from, event.packet, fieldConsole.role, now);
    admin = mainLease410.selfReady(player,fieldConsole.role);
    observeSettings41(event, now);
    observeState42(event, now);
    fieldConsole.observeCommand41(event, millis());
    fieldConsole.forwarded(event, now);
    if(event.packet.idMessage==lasergame::kHealthReport47&&lasergame::isTarget(event.from)&&
       previousReportBoot47!=fieldConsole.fleet.reportBoot47(fieldConsole.reporting47,event.from)&&fieldConsole.fleet.reportBoot47(fieldConsole.reporting47,event.from)){
      const int slot=connection.slot(event.from);if(slot>=0){targetMetadataKnown47[slot]=0;for(uint8_t index=0;index<5;++index)metadataDelivery47.invalidate(13+slot*5+index);}
      Packet request(lasergame::kMetadataRequest47,0);request.term=fieldConsole.fleet.reportBoot47(fieldConsole.reporting47,event.from);radio.send(event.from,request);
    }
    if(lasergame::metadataSlot47(event.packet.idMessage)>=0||event.packet.idMessage==lasergame::kTargetMetadata47){
      const uint32_t boot=fieldConsole.fleet.reportBoot47(fieldConsole.reporting47,event.from);
      if(boot&&metadataAccepted47(event)){
        lasergame::RadioReport47 report;report.packet=event.packet;memcpy(report.extra,event.extra,sizeof(report.extra));
        radio.sendReport(event.from,lasergame::metadataAck47(report,boot,reportBoot47));
      }
    }
    const auto* clockPeer = fieldConsole.fleet.find(event.from);
    if (started && lasergame::isGun(event.from) && event.from != lasergame::Mac(addressSelf) &&
        clockPeer && clockPeer->statusFresh(now) && (clockPeer->status & (1 << 10)) &&
        clockPeer->match == scores.match && clockPeer->gun().hasRules &&
        clockPeer->firmware >= lasergame::kMinimumGunFirmware) {
      const uint8_t previousEpoch = roundClock.epoch;
      if (roundClock.resync(scores.match, event.packet, now, roundClock.timed,
                            game42.globalRevision) &&
          previousEpoch != roundClock.epoch) {
        persistScores();
        lasergame::commitStorage();
      }
    }
    const uint32_t previousPair = connection.pairRevision;
    const bool previousOnline[2] = {connection.peers[0].online, connection.peers[1].online};
    if(started||!fieldConsole.test411.mode.state.on())connection.receive(event.from, event.packet, now);
    for(uint8_t slot=0;slot<2;++slot)if(previousOnline[slot]&&!connection.peers[slot].online){colorDelivery47.disconnect(slot);targetMetadataKnown47[slot]=0;}
    for (uint8_t slot = 0; slot < 2; ++slot)
      if (!previousOnline[slot] && connection.peers[slot].online) {
        // A revalidated target may have restarted its eight-bit delivery counter.
        hitReceiver.seen[slot] = false;
        hitReceiver.sequences[slot] = 0;
      }
    if (previousPair != connection.pairRevision) {
      hitReceiver = lasergame::HitReceiver();
      if (!started) {
        setLocalTeam41(teamId, false);
        pairingChanged41();
      }
      if (!saveCommittedKit()) {
        servicingNetwork = false;
        return;
      }
    }
    if (connection.finalized() && !saveCommittedKit()) {
      servicingNetwork = false;
      return;
    }
    radio.flush(connection.out);
    handleGameMessage(event);
    if(relayReceiver.active){servicingNetwork=false;return;} // Do not process queued gameplay after leaving radio.
    if (lasergame::storageGuard().failed) {
      radio.ready = false;
      connection.out.count = 0;
      servicingNetwork = false;
      error41(F("Storage error"), F("Game state blocked"), true);
      return;
    }
  }
  {lasergame::Mac destination;Packet probe;
    if(mainLease410.nextProbe(millis(),reportBoot47,lasergame::mainElectionBlocked(mainFrozen410(millis()),fieldConsole.power410.on,player,fieldConsole.role),destination,probe))radio.send(destination,probe);}
  connection.match = started ? scores.match : 0;
  connection.state = lasergame::targetState(hue, equipeChosen, vivant, started, light_on, teamId, fieldConsole.arena.rules().irCorrection(), fieldConsole.arena.rules().unsafeIr(),fieldConsole.arena.rules().irDecoder());
  connection.lowPower=fieldConsole.power410.on;if(connection.lowPower)connection.state|=lasergame::kLowPowerStateBit410;
  if(started||!fieldConsole.test411.mode.state.on())connection.tick(now);
  radio.flush(connection.out);
  bool changed = false;
  for (int slot = 0; slot < 2; ++slot) {
    auto& peer = connection.peers[slot];
    const bool identityKnown =
        peer.paired || (slot == 1 && connection.peers[0].paired && peer.mac.valid() &&
                        peer.mac == connection.expectedBack);
    if (!connection.pairing && identityKnown && peer.mac != savedTargets[slot]) {
      savedTargets[slot] = peer.mac;
      for (int i = 0; i < 6; ++i) EEPROM.write(6 + slot * 6 + i, peer.mac.bytes[i]);
      changed = true;
    }
    memcpy(slot == 0 ? addressCibleAvant : addressCibleArriere, peer.mac.bytes, 6);
  }
  if (changed) lasergame::commitStorage();
  now = millis();
  const bool frontReady = connection.peers[0].online && connection.peers[0].committed;
  const bool backReady = connection.peers[1].online && connection.peers[1].committed;
  if (connectedCibleAvant != frontReady || connectedCibleArriere != backReady) {
    needRefreshAll = true;
    if (!usbConsole.writing())
      Serial.printf_P(PSTR("Links: front=%u rear=%u\n"), connection.peers[0].online,
                    connection.peers[1].online);
  }
  connectedCibleAvant = frontReady;
  connectedCibleArriere = backReady;
  const bool creditWindow=creditDelivery47.maySend(started,scores.match,now);
  const uint32_t liveStatus = lasergame::teamHue48(teamId) | (uint32_t(connectedCibleAvant) << 8) |
                              (uint32_t(connectedCibleArriere) << 9) | (uint32_t(started) << 10) |
                              (uint32_t(vivant) << 11) | (uint32_t(light_on) << 12) |
                              (uint32_t(teamId) << 13) | (uint32_t(uint8_t(munitions)) << 17) |
                              (uint32_t(uint8_t(respawnsRestants)) << 24);
  static lasergame::ChangeReport statusChanges;
  static uint32_t reportedStatus47=0;
  const bool urgentStatus=((liveStatus^reportedStatus47)&~(0x7fu<<17))!=0;
  const bool changedStatus = statusChanges.due(liveStatus,now,urgentStatus?100:500);
  const uint32_t actionLeft = game42.timer.left(now);
  const uint8_t actionFlags =
      (isReloading ? lasergame::ActionReloading41 : 0) |
      (equipeChosen ? lasergame::ActionTeamConfirmed41 : 0) |
      (lasergame::isTarget(savedTargets[0]) || lasergame::isTarget(savedTargets[1])
           ? lasergame::ActionHasSavedKit41
           : 0) |
      lasergame::ActionKnown41 | (game42.disabled ? 32 : 0) | (game42.adminPaused ? 64 : 0) |
      (game42.shotsKnown ? 128 : 0);
  const uint32_t detailValue =
      (uint32_t(munitionsMax[0]) << 8) | (uint32_t(actionFlags) << 16) |
      (uint32_t((invincible ? 1 : 0) | (munitions_illim ? 2 : 0) | (rapidFire ? 4 : 0)) << 24);
  static lasergame::ChangeReport detailChanges;
  const bool changedDetails=detailChanges.due(detailValue,now);
  if(changedStatus||changedDetails){
    publishKit47(liveStatus,detailValue,actionLeft,now);reportedStatus47=liveStatus;reports41.mark(0,now);
  }
  if(!fieldConsole.power410.on)publishStats47(now);
  publishPower410(now);
  const uint16_t periods[3]={uint16_t(fieldConsole.power410.on?3000:750),uint16_t(fieldConsole.power410.on?30000:10000),uint16_t(started?1000:30000)};
  uint8_t report;
  if(reports41.next(periods,now,report)){
    if(report==0&&!changedStatus&&!changedDetails){
      publishKit47(liveStatus,detailValue,actionLeft,now);reportedStatus47=liveStatus;statusChanges.mark(liveStatus,now);
    }else if(report==1)publishHealth47(now);
    else if(report==2){
      if(started&&roundClock.known)publish(roundClock.report(scores.match,now,game42.globalRevision));
      else if(fieldConsole.test411.mode.reportReady()&&(!fieldConsole.test411.mode.state.on()||testModeEnabled411())){
        const auto state=lasergame::testStateReport411(fieldConsole.test411.mode,fieldConsole.role);
        fieldConsole.observe({lasergame::Mac(addressSelf),state},now);radio.broadcast(state);
      }
    }
  }
  // Spread cumulative kill-credit reports across loops; a missed packet heals.
  if (creditWindow && lasergame::elapsed(now, lastCreditReport, 50)) {
    const auto* recipient=fieldConsole.fleet.find(lasergame::gunMac(creditPlayer));
    if(recipient&&recipient->firmware>=lasergame::kMinimumGunFirmware&&
       (fieldConsole.descriptor42.ended||fieldConsole.descriptor42.mode==fieldConsole.arena.rules().mode)&&
       lasergame::creditScope49(fieldConsole.descriptor42,player,creditPlayer,scores.match,
                               recipient->match,recipient->statusFresh(now)&&recipient->online(now))){
      const auto given=scoreLedger41.given(creditPlayer);lasergame::RadioReport47 report;
      if(creditDelivery47.next(scores.match,creditPlayer,scores.credit(creditPlayer),given.points,given.revision,now,report))radio.sendReport(recipient->mac,report);
    }else creditDelivery47.disconnect(creditPlayer);
    creditPlayer = creditPlayer % lasergame::kPlayers + 1;
    lastCreditReport = now;
  }
  if(creditDelivery47.takeFailures()&&started)error41(F("Score reply pending"),F("Background retry"));
  serviceSetup43(now);
  serviceSettings41(now);
  serviceTargetColor41(now);
  fieldConsole.serviceCommand41(millis());
  lasergame::Outgoing command;
  if (fieldConsole.next(millis(), command)) {
    fieldConsole.observe({lasergame::Mac(addressSelf), command.packet}, millis());
    if (command.to == lasergame::Mac(addressSelf))
      handleGameMessage({lasergame::Mac(addressSelf), command.packet});
    else
      radio.send(command.to, command.packet);
  }
  myData = previous;
  servicingNetwork = false;
  serviceStartOutcome44(millis());
  if(display41.result==lasergame::RoundResult49::Pending&&!started&&
     !lasergame::storageGuard().failed&&lasergame::elapsed(millis(),display41.resultAt,fieldConsole.descriptor42.mode?2000:14000)){
    const auto result=fieldConsole.roundOutcome49(player,millis());
    if(display41.resolveResult(result,millis())){
      if(result==lasergame::RoundResult49::Win)queueSound41(lasergame::SoundEvent41::Win,uint32_t(fieldConsole.descriptor42.id));
      else if(result==lasergame::RoundResult49::Lose)queueSound41(lasergame::SoundEvent41::Lose,uint32_t(fieldConsole.descriptor42.id));
      needRefreshAll=true;
    }
  }
  enterRequestedMaintenance();
}

void drawHold(const char* title, uint8_t units, bool first) {
  (void)first;
  lasergame::DisplayView41 view;
  view.transfer = true;
  if (display41.mode(millis(), view) == lasergame::DisplayMode41::Error)
    drawFrame41(lasergame::formatLcd41(display41, view, millis()));
  else {
    lasergame::LcdFrame41 frame;
    lasergame::lcdBar41(frame, title, units);
    drawFrame41(frame);
  }
}
void showUploadProgress(uint32_t done, uint32_t total) {
  lasergame::blueUpdate49().start(led,100);
  const uint8_t percent = total ? uint8_t(min(uint64_t(100), uint64_t(done) * 100 / total)) : 0;
  char title[17];
  snprintf(title, sizeof(title), "Updating %3u%%", unsigned(percent));
  drawHold(title, lasergame::lcdProgress41(done, total), false);
}
bool handleWakeHold(){
  static lasergame::WakeHold hold;
  const bool asleep=fieldConsole.power410.on,blue=blueButtonPressed(),black=!digitalRead(buttons[2]);
  if(hold.poll(asleep,blue,black,millis())){
    const auto code=wakeGunFromButtons();
    if(code==lasergame::AckOk41){display41.closeMenu();needRefreshAll=true;}
    else error41(F("Wake failed"),F("Release/retry"),lasergame::storageGuard().failed);
  }
  const bool consumed=asleep||hold.consumed();
  if(consumed){buttonStates[0]=blue;buttonStates[3]=black;}
  return consumed;
}
bool handleDisconnectHold() {
  const uint32_t now = millis();
  const bool blue = blueButtonPressed(), red = !digitalRead(buttons[1]),
             black = !digitalRead(buttons[2]);
  const bool pressed = blue && (red != black), wasActive = display41.holdActive;
  const bool done = display41.hold(pressed, now);
  if (!display41.holdActive) {
    if (wasActive) needRefreshAll = true;
    return false;
  }
  digitalWrite(laser, LOW);
  buttonStates[0] = true;
  if (red) buttonStates[2] = true;
  if (black) buttonStates[3] = true;
  if (done) {
    display41.openMenu(now);
    menuMain41 = fieldConsole.role.id;
    menuTerm41 = fieldConsole.role.generation;
  }
  syncDisplay41(now);
  serviceDisplay41();
  return true;
}
bool handleMainControls() {
  const uint32_t now = millis();
  syncDisplay41(now);
  if (display41.menu == lasergame::Menu41::Closed) {
    if (display41.teamRequired && display41.teamTimedOut && connection.ready() &&
        checkButtonPress(1)) {
      display41.requestTeam(teamId, now);
      serviceDisplay41();
      return true;
    }
    return false;
  }
  if(display41.menu!=lasergame::Menu41::Passcode&&checkButtonPress(2)){
    display41.closeMenu();display41.teamRequired=false;needRefreshAll=true;serviceDisplay41();return true;
  }
  digitalWrite(laser, LOW);
  if (display41.menu == lasergame::Menu41::Passcode) {
    menuCode();
    serviceDisplay41();
    return true;
  }
  if (display41.menu != lasergame::Menu41::Team &&
      (menuMain41 != fieldConsole.role.id || menuTerm41 != fieldConsole.role.generation)) {
    error41(F("Main changed"), F("Reopen the menu"));
    serviceDisplay41();
    return true;
  }
  const bool blue = checkButtonPress(0), black = checkButtonPress(3), trigger = checkButtonPress(1),
             red = checkButtonPress(2);
  if (blue || black || trigger || red) display41.touch(now);
  if (display41.menu == lasergame::Menu41::Team) {
    if (blue)
      display41.browse(1, lasergame::kTeams, now);
    else if (black)
      display41.browse(-1, lasergame::kTeams, now);
    if (trigger) {
      if (confirmTeam41(display41.teamDraft)) {
        if (equipeChosen) {
          display41.confirmTeam();
          needTeamSelection41 = false;
        }
      } else
        error41(F("Team rejected"), F("Check connection"));
    }
  } else if (display41.menu == lasergame::Menu41::Volume) {
    if (blue) display41.editVolume(1, now);
    else if (black) display41.editVolume(-1, now);
    if (trigger && setVolume44(display41.volumeDraft)) display41.closeMenu();
    if (red) display41.closeMenu();  // Cancel the draft; never persist every button press.
  } else if (display41.menu == lasergame::Menu41::RuleValue) {
    const bool active=started||(fieldConsole.descriptor42.valid()&&!fieldConsole.descriptor42.ended)||fieldConsole.fleet.runningMatch(now);
    if(!display41.ruleAvailable(display41.selection,active)){display41.finishRuleEdit(false,now);display41.browseRules(1,active,now);serviceDisplay41();return true;}
    if (blue)
      display41.editRule(1, now);
    else if (black)
      display41.editRule(-1, now);
    if (trigger || red) display41.finishRuleEdit(trigger, now);
  } else if (display41.menu == lasergame::Menu41::Rules) {
    const bool active = started || (fieldConsole.descriptor42.valid() && !fieldConsole.descriptor42.ended) || fieldConsole.fleet.runningMatch(now);
    if(!display41.ruleAvailable(display41.selection,active))display41.browseRules(1,active,now);
    if (!admin) {
      error41(F("Main only"), F("Rules rejected"));
    } else {
      if (blue)
        display41.browseRules(1, active, now);
      else if (black)
        display41.browseRules(-1, active, now);
      if (trigger) {
        if (display41.selection < lasergame::DisplayState41::ruleCount)
          display41.beginRuleEdit(now);
        else if (display41.selection == lasergame::DisplayState41::ruleCount) {
          if (applyRules41(display41.rules))
            display41.closeMenu();
          else
            error41(F("Rules rejected"), F("Check Main/state"));
        } else {
          display41.openMenu(now);
          display41.selection = 2;
        }
      }
      if (red) {
        display41.openMenu(now);
        display41.selection = 2;
      }
    }
  } else if (display41.menu == lasergame::Menu41::Cheats) {
    if (!admin) {
      error41(F("Main only"), F("Cheats rejected"));
    } else {
      if (blue)
        display41.browse(1, 5, now);
      else if (black)
        display41.browse(-1, 5, now);
      if (trigger) {
        if (display41.selection < 3)
          display41.cheats[display41.selection] = !display41.cheats[display41.selection];
        else if (display41.selection == 3) {
          if (applyCheats41(display41.cheats[0], display41.cheats[1], display41.cheats[2]))
            display41.closeMenu();
          else
            error41(F("Cheats rejected"), F("Check Main/state"));
        } else {
          display41.openMenu(now);
          display41.selection = 3;
        }
      }
      if (red) {
        display41.openMenu(now);
        display41.selection = 3;
      }
    }
  } else {
    const bool active = started || (fieldConsole.descriptor42.valid() && !fieldConsole.descriptor42.ended) || fieldConsole.fleet.runningMatch(now);
    const bool canPause = fieldConsole.descriptor42.valid() && !fieldConsole.descriptor42.ended;
    if(!display41.syncMainMenu(active,game42.globalPaused,canPause)){triggerGate42.block();serviceDisplay41();return true;}
    const uint8_t count = lasergame::DisplayState41::menuCount(admin,active,canPause);
    if(display41.selection>=count)display41.selection=count-1;
    if (blue)
      display41.browse(1, count, now);
    else if (black)
      display41.browse(-1, count, now);
    if (red)
      display41.closeMenu();
    else if (trigger) {
      const lasergame::MenuAction41 action =
          lasergame::DisplayState41::action(display41.selection, admin, active, game42.globalPaused, canPause);
      switch (action) {
        case lasergame::MenuAction41::Disconnect:
          display41.closeMenu();
          display41.teamRequired = display41.teamTimedOut = needTeamSelection41 = false;
          soundQueue41.clear();
          deconnecter();
          break;
        case lasergame::MenuAction41::BecomeMain:
          display41.openPasscode(now);
          break;
        case lasergame::MenuAction41::Volume:
          display41.openVolume(volume, now);
          break;
        case lasergame::MenuAction41::Start:
          if (fieldConsole.requestMatch("start").status == 202)
            display41.closeMenu();
          else
            error41(F("Start blocked"), F("Check ready kits"));
          break;
        case lasergame::MenuAction41::Stop:
          if (fieldConsole.requestMatch("stop").status == 202)
            display41.closeMenu();
          else
            error41(F("Stop blocked"), F("Check Main/state"));
          break;
        case lasergame::MenuAction41::Rules:
          chooseRules();
          break;
        case lasergame::MenuAction41::Cheats:
          chooseCheats();
          break;
        case lasergame::MenuAction41::Pause:
        case lasergame::MenuAction41::Resume:
          if (setGlobalAdmin42(action == lasergame::MenuAction41::Pause, false))
            display41.closeMenu();
          else
            error41(F("Pause blocked"), F("Check Main/state"));
          break;
        default:
          display41.closeMenu();
          break;
      }
    }
  }
  syncDisplay41(now);
  serviceDisplay41();
  return true;
}
bool showTransferStatus() {
  const bool active =
      fieldConsole.cache.busy() || (fieldConsole.relayToken && fieldConsole.relayState >= 1 &&
                                    fieldConsole.relayState <= 3 && !fieldConsole.relaySelf);
  if (!active) {lasergame::blueUpdate49().stop();return false;}
  digitalWrite(laser, LOW);
  if(fieldConsole.cache.receiving)lasergame::blueUpdate49().start(led,100);else lasergame::blueUpdate49().stop();
  serviceDisplay41();
  return true;
}
bool serviceMainFlash() {
  static bool failed = false;
  if (failed) {
    lasergame::blueUpdate49().stop();
    serviceDisplay41();
    return true;
  }
  if (!fieldConsole.relaySelf || !fieldConsole.relayToken ||
      !lasergame::elapsed(millis(), fieldConsole.relayAt, 3000))
    return false;
  static File image;
  static bool began = false;
  if (!began) {
    lasergame::ImageMeta meta;
    if (!fieldConsole.cache.metadata("gun", meta) || meta.bytes > ESP.getFreeSketchSpace()) {
      fieldConsole.relayState = 4;
      fieldConsole.relayError = "No safe OTA staging space";
      fieldConsole.relaySelf = false;
      return false;
    }
    fieldConsole.end();
    esp_now_deinit();
    radio.ready = false;
    digitalWrite(laser, LOW);
    Update.onProgress(showUploadProgress);
    if (!Update.begin(meta.bytes, U_FLASH) || !Update.setMD5(meta.md5)) {
      fieldConsole.relayState = 4;
      fieldConsole.relayError = "Flash initialization failed";
      failed = true;
      error41(F("Update failed"), F("USB repair needed"), true);
      serviceDisplay41();
      return true;
    }
    image = fieldConsole.cache.open("gun");
    began = true;
    lcd.clear();
    lcd.print("Updating main");
  }
  uint8_t chunk[1024];
  const size_t count = image.read(chunk, sizeof(chunk));
  if (count && Update.write(chunk, count) != count) {
    Update.end(false);
    image.close();
    failed = true;
    fieldConsole.relayState = 4;
    fieldConsole.relayError = "Flash write failed";
    error41(F("Update failed"), F("USB repair needed"), true);
    serviceDisplay41();
    return true;
  }
  if (!count) {
    image.close();
    if (Update.end(true)) {
      lasergame::blueUpdate49().stop();
      if (lasergame::recordFlashResult(fieldConsole.relayToken)) ESP.restart();
      fieldConsole.relayError = "Verified image, but job record failed";
    } else
      fieldConsole.relayError = "Flash verification failed";
    failed = true;
    fieldConsole.relayState = 4;
    error41(F("Update failed"), F("USB repair needed"), true);
    serviceDisplay41();
  }
  return true;
}

void serviceHomeSelfUpdate(){
  if(fieldConsole.homeSelfRequested&&!relayReceiver.active){
    auto* job=fieldConsole.homeSelfRequested;fieldConsole.homeSelfRequested=nullptr;
    if(fieldConsole.role.id!=player||job->image.packet.term!=fieldConsole.role.generation||started||connection.pairing||
       (fieldConsole.descriptor42.valid()&&!fieldConsole.descriptor42.ended)||fieldConsole.test411.mode.state.on()){
      fieldConsole.homeJobs.fail(*job);return;
    }
    const auto image=job->image;
    fieldConsole.end();esp_now_deinit();radio.ready=false;digitalWrite(laser,LOW);
    relayReceiver.beginHome(fieldConsole.role.id,image,"gun",player,led,showUploadProgress);
  }
}
bool serviceReceiverUpdate() {
  static bool shown = false;
  if (!relayReceiver.active) {
    shown = false;
    return false;
  }
  relayReceiver.service();
  if (relayReceiver.failed && relayReceiver.recoverable && !relayReceiver.committed &&
      !lasergame::storageGuard().failed) {
    relayReceiver.recoverable = false;  // One network recovery attempt, never another flash.
    const lasergame::Mac self(EEPROM.getConstDataPtr());
    for (auto& peer : connection.peers) {
      peer.online = peer.prepared = peer.commitReady = peer.committed = false;
      peer.challenge = peer.challengeStarted = 0;
    }
    connectedCibleAvant = connectedCibleArriere = false;
    if (radio.begin(self, OnDataRecv) && fieldConsole.resume(self)) {
      needRefreshAll = true;
      error41(F("Update failed"), F("Old code restored"));
      relayReceiver.active = false;
      shown = false;
      Serial.println(F("Update failed; previous firmware radio/API resumed without retry"));
    } else {
      radio.ready = false;
      fieldConsole.end();
    }
  }
  if (relayReceiver.failed && relayReceiver.active && !shown) {
    error41(F("Update failed"), F("USB repair needed"), true);
    shown = true;
  }
  if (relayReceiver.failed) serviceDisplay41();
  delay(1);
  return true;
}

void loop() {
  serviceSetup43(millis());
  serviceHomeSelfUpdate();
  if (serviceReceiverUpdate()) {
    triggerGate42.block();
    return;
  }
  if (serviceMainFlash()) {
    triggerGate42.block();
    serviceSound41();
    delay(1);
    return;
  }
  enterRequestedMaintenance();
  if (maintenanceMode) {
    triggerGate42.block();
    maintenance.handle();
    delay(1);
    return;
  }
  if (!radio.ready) {
    triggerGate42.block();
    fieldConsole.serviceCommand41(millis());
    usbConsole.service(fieldConsole);
    digitalWrite(laser, LOW);
    serviceDisplay41();
    serviceSound41();
    delay(4);
    return;
  }
  verifierConnexion();
  if (lasergame::storageGuard().failed) {
    triggerGate42.block();
    radio.ready = false;
    digitalWrite(laser, LOW);
    error41(F("Storage error"), F("USB repair needed"), true);
    serviceDisplay41();
    serviceSound41();
    delay(4);
    return;
  }
  if (showTransferStatus()) {
    triggerGate42.block();
    serviceSound41();
    delay(1);
    return;
  }
  if (handleWakeHold() || handleDisconnectHold() || handleMainControls()) {
    triggerGate42.block();
    digitalWrite(laser, LOW);
    serviceSound41();
    delay(4);
    return;
  }
  const bool blocked = fieldConsole.power410.on || uiBlocksActions41() || (started && game42.blocked()) || updateMode.pending ||
                       fieldConsole.cache.busy() ||
                       (fieldConsole.relayToken && fieldConsole.relayState < 4);
  digitalWrite(laser, !blocked && (!started || vivant) && (!started || connection.ready()) &&
                          checkButtonPressed(2));
  gererAttenteDeConnexion();
  const bool triggerDown = checkButtonPressed(1),
             reload = checkButtonPress(3) || checkButtonPress(0);
  const bool ammoAvailable = munitions > 0 || game42.unlimited(fieldConsole.arena.rules());
  const bool repeat = fieldConsole.arena.rules().holdToFire()&&
      (testModeEnabled411()||(started&&ammoAvailable&&!isReloading));
  const bool trigger = triggerGate42.poll(
      triggerDown, !blocked && (!started || (vivant && connection.ready())), repeat);
  // Held firing uses the same physical interval and completed-transmission counter.
  if (!blocked && trigger &&
      lasergame::elapsed(
          millis(), timeLastShot,
          (!started&&!testModeEnabled411()) || rapidFire ? uint32_t(lasergame::kFireFloorMs42) : max(uint32_t(lasergame::kFireFloorMs42), timeBetweenShots[0])))
    shoot();
  else if (!blocked && reload)
    startReload();
  serviceDisplay41();
  serviceSound41();
  delay(4);
}

void menuCode() {
  const uint32_t now = millis();
  display41.tick(now);
  if (display41.menu != lasergame::Menu41::Passcode) return;
  if (checkButtonPress(2)) display41.appendCode(2, now);
  if (checkButtonPress(3)) display41.appendCode(3, now);
  if (checkButtonPress(0)) display41.appendCode(0, now);
  if (checkButtonPress(1)) {
    if (!display41.matches(code, sizeof(code)))
      error41(F("Wrong code"), F("Try again"));
    else if(mainFrozen410(now))
      error41(F("Main locked"),F("Stop game/update"));
    else if (!admin && !fieldConsole.role.claim(player))
      error41(F("Main rejected"), F("Check generation"));
    else {
      lasergame::saveRole(fieldConsole.role);
      if (fieldConsole.role.dirty)
        error41(F("Storage error"), F("Main not saved"), true);
      else {
        commitMainLease410(mainLease410.tick(player,fieldConsole.role,millis(),false),millis());
        admin = mainLease410.selfReady(player,fieldConsole.role);
        display41.openMenu(now);
        menuMain41 = fieldConsole.role.id;
        menuTerm41 = fieldConsole.role.generation;
      }
    }
    needRefreshAll = true;
  }
}

void stopperPartie() {
  const bool wasStarted=started;
  triggerGate42.block();
  game42.stop();
  started = false;
  isReloading = false;
  soundQueue41.clear();
  digitalWrite(laser, LOW);
  sendParametersCibles();

  // Reset cheats and rights
  admin = mainLease410.selfReady(player,fieldConsole.role);
  invincible = false;
  munitions_illim = false;
  rapidFire = false;

  // ARRETER LA PARTIE
  EEPROM.write(100, 0);

  // ADMIN rights
  EEPROM.write(189, admin);

  // Cheats
  EEPROM.write(190, invincible);
  EEPROM.write(191, munitions_illim);
  EEPROM.write(192, rapidFire);

  persistScores();
  if(!lasergame::commitStorage()){error41(F("Storage error"),F("Stop not saved"),true);return;}
  if(wasStarted){display41.beginResult(millis());queueSound41(lasergame::SoundEvent41::Stop);}
  needRefreshAll = true;
}

void chooseCheats() {
  if (!admin) {
    error41(F("Main only"), F("Cheats rejected"));
    return;
  }
  display41.openCheats(invincible, munitions_illim, rapidFire, millis());
  menuMain41 = fieldConsole.role.id;
  menuTerm41 = fieldConsole.role.generation;
  needRefreshAll = true;
}
