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
#include <lcd.h>
#include <network_routes.h>
#include <main_lease.h>
#include <test_mode.h>
#include <radio.h>
#include <home_receiver.h>
#include <report_schedule.h>
#include <runtime_state.h>
#include <score_ledger.h>
#include <scoring.h>
#include <serial_console.h>
#include <settings_wire.h>
#include <sound_events.h>
#include "team_preview.h"

#define TIME_IMMUNE 200
static_assert(kNecTick == lasergame::kIrPulseUs && kNecHdrMark == 8960 &&
                  kNecHdrSpace == 4480 && kNecOneSpace == 1680 && kNecZeroSpace == 560 &&
                  kNecMinGap == 22400 && lasergame::kIrCommandUs + 12000 == lasergame::kFireFloorMs * 1000u,
              "Recheck the firing floor against the installed NEC implementation");

const char imageIdentity[] PROGMEM = "LaserGame gun " LASERGAME_FIRMWARE_VERSION " protocol5 scopedTelemetryV2 arena15V1 irTiming49 healthScope49 kitControls49 mainLease410 lowPowerControl410 deviceTools411 testMode411 gunOnlyPower412 otaLifecycleV1 localWakeV1 homeOtaV1 standbyElectionV1 servicedFieldsV1 metadataRecoveryV1";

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
uint8_t volume = lasergame::kDefaultVolume;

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
constexpr uint8_t kAliveValue = 1;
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
lasergame::ScoreLedger scoreLedger;
lasergame::ShotDedup shotDedup;
uint16_t noticeRevision[lasergame::kPlayers] = {};
lasergame::Console fieldConsole;
lasergame::SerialConsole usbConsole;
lasergame::NetworkRoutes networkRoutes;
lasergame::MainLease mainLease410;
lasergame::MainArenaFence mainArenaFence;
lasergame::RuntimeState gameState;
lasergame::TriggerGate triggerGate;
lasergame::SetupJournal setupJournal;
lasergame::TeamSetup setupJob;
bool policyMigration = false, legacyActiveStopped = false, setupFinishedPersist = true;
uint32_t lastSetupReport = 0;
uint32_t lastIssuedTicket = 0;
lasergame::EpochClock& roundClock = gameState.clock;
lasergame::HomeReceiver homeReceiver;
lasergame::Mac savedTargets[2];
uint32_t savedCommitToken = 0;
uint32_t lastTelemetry = 0;
bool servicingNetwork = false;
uint32_t lastService = 0, maxServiceGap = 0, lastCreditReport = 0;
uint8_t creditPlayer = 1;
lasergame::ReportSchedule<3> reports;
lasergame::DisplayState display;
lasergame::WakeHold wakeHold;
lasergame::GunTeamPreview teamPreview;
lasergame::LcdDiff lcdDiff;
lasergame::SoundTracks soundTracks;
lasergame::SoundEvents soundQueue;
lasergame::TestShotConfirmation testConfirm;
uint32_t testNoticeAt=0;
uint8_t testNoticeTarget=0;
bool needTeamSelection = false;
uint8_t menuMain = 0;
uint32_t menuTerm = 0;
const char* playerName41(uint8_t id);
const char* teamName41(uint8_t id);
bool confirmTeam41(uint8_t team);
void openTeamSelection(uint32_t now, bool reopened = false);
void serviceTeamPreview(uint32_t now);
void getRules(int32_t* values);
bool applyRules(const int32_t* values);
bool mainFrozen(uint32_t now);
Packet mainAnnouncement(uint32_t now);
void mainDescriptorSeen(uint64_t id,uint16_t match,bool ended);
bool testModeEnabled();
lasergame::AckCode applyGunTest(const Packet& packet);
bool applyCheats(bool invincibleValue, bool unlimitedValue, bool rapidValue);
void queueSound(lasergame::SoundEvent event, uint32_t key = 0);
void combatNotice(bool outgoing, bool killed, uint8_t side, uint8_t other, bool friendly = false);
void showError(const char* code, const char* text, bool unsafe = false);
void showError(const __FlashStringHelper* code, const __FlashStringHelper* text, bool unsafe = false);
void serviceDisplay();
void serviceSound();
void showUploadProgress(uint32_t done, uint32_t total);
void queueSound(lasergame::SoundEvent event, uint32_t key) {
  const auto& rules = fieldConsole.arena.rules();
  if (!lasergame::soundEnabled(event, rules.disableShootingSound(),
                                 rules.disableKillConfirmationSound()))
    return;
  soundQueue.enqueue(event, millis(), key);
}
void cancelSound(lasergame::SoundEvent event) { soundQueue.cancel(event); }
void showError(const char* code, const char* text, bool unsafe) {
  if (display.error(code, text, millis(), unsafe)) {
    if (unsafe) soundQueue.clear();
    queueSound(lasergame::SoundEvent::Error);
  }
  needRefreshAll = true;
}
// Constant error text belongs in flash; copy only the two visible LCD lines.
void showError(const __FlashStringHelper* code, const __FlashStringHelper* text, bool unsafe) {
  char codeLine[17] = {}, textLine[17] = {};
  strncpy_P(codeLine, reinterpret_cast<PGM_P>(code), 16);
  strncpy_P(textLine, reinterpret_cast<PGM_P>(text), 16);
  showError(codeLine, textLine, unsafe);
}
void combatNotice(bool outgoing, bool killed, uint8_t side, uint8_t other, bool friendly) {
  display.notice(outgoing, killed, side, other, friendly, millis());
  needRefreshAll = true;
}
void serviceSound() {
  if(fieldConsole.lowPowerState.on){soundQueue.clear();return;}
  const auto& rules = fieldConsole.arena.rules();
  if (rules.disableShootingSound()) soundQueue.cancel(lasergame::SoundEvent::Shot);
  if (rules.disableKillConfirmationSound()) {
    soundQueue.cancel(lasergame::SoundEvent::HitConfirmed);
    soundQueue.cancel(lasergame::SoundEvent::FriendlyConfirmed);
  }
  lasergame::SoundCommand command;
  if (soundQueue.next(millis(), soundTracks, command)) {
    if (command.filename)
      myDFPlayer.playFromMP3Folder(command.index);
    else
      myDFPlayer.play(command.index);
  }
}
bool applySoundMap(uint8_t mode, const uint8_t* tracks) {
  if (mode > 1 || !lasergame::SoundTracks::permutation(tracks)) return false;
  soundQueue.clear();
  soundTracks.replace(tracks);
  if (mode == 1) soundTracks.filenameMode(true);
  return true;
}
void drawFrame(const lasergame::LcdFrame& frame) {
  if (lcdDiff.bankChanged(frame))
    for (uint8_t index = 0; index < 8; ++index) {
      uint8_t glyph[8];
      lasergame::lcdGlyph(frame.bank, index, glyph, frame.spinnerPhase);
      lcd.createChar(index, glyph);
    }
  else if(lcdDiff.spinnerChanged(frame)) {
    uint8_t glyph[8];lasergame::lcdGlyph(frame.bank,5,glyph,frame.spinnerPhase);lcd.createChar(5,glyph);
  }
  for (uint8_t row = 0; row < 2; ++row) {
    uint8_t column = 0;
    while (column < 16) {
      if (!lcdDiff.changed(frame, row, column)) {
        ++column;
        continue;
      }
      lcd.setCursor(column, row);
      do {
        lcd.write(uint8_t(frame.rows[row][column++]));
      } while (column < 16 && lcdDiff.changed(frame, row, column));
    }
  }
  lcdDiff.remember(frame);
}
void initDisplay() {
  display.boot(millis());
  needTeamSelection = !equipeChosen;
  lcdDiff.invalidate();
}
void pairingChanged() {
  teamPreview.close(millis());
  needTeamSelection = true;
  if (display.menu == lasergame::Menu41::Team) display.closeMenu();
  display.teamRequired = display.teamTimedOut = display.teamReopened = display.teamPending = false;
}
void syncDisplay(uint32_t now) {
  display.tick(now);
  if (display.teamApplied(equipeChosen,teamId)) {
    display.confirmTeam();
    needTeamSelection = false;
  }
  const bool active = started || (fieldConsole.gameDescriptor.valid() && !fieldConsole.gameDescriptor.ended) ||
    fieldConsole.fleet.runningMatch(now);
  if (display.teamRequired && (!connection.ready() || active || testModeEnabled())) {
    if (display.menu == lasergame::Menu41::Team) display.closeMenu();
    display.teamRequired = display.teamTimedOut = display.teamReopened = display.teamPending = false;
    needTeamSelection = true;
  }
  if (needTeamSelection && !equipeChosen && connection.ready() && !active && !testModeEnabled()&&
      display.menu == lasergame::Menu41::Closed && !display.holdActive) {
    openTeamSelection(now);
    needTeamSelection = false;
  }
  inCodeMenu = display.menu == lasergame::Menu41::Passcode;
  inAdminMenu = display.menu != lasergame::Menu41::Closed &&
                display.menu != lasergame::Menu41::Team && !inCodeMenu;
  enteringCodeMenu = display.holdActive;
}
bool uiBlocksActions() {
  syncDisplay(millis());
  return display.blocksActions(millis());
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

void persistScores() {
  if(!scores.encodePersistent(EEPROM.getDataPtr(),EEPROM.length())||
     !scoreLedger.encodePersistent(EEPROM.getDataPtr(),EEPROM.length())){
    lasergame::storageGuard().failed=true;showError(F("Score storage"),F("Record blocked"),true);return;
  }
  EEPROM.write(230, lasergame::kScoreSchema);
  roundClock.encodePersistent(EEPROM.getDataPtr(), EEPROM.length(), scores.match);
  gameState.match = scores.match;
  gameState.started = started;
  gameState.alive = vivant;
  gameState.ammo = munitions;
  gameState.budget = respawnsRestants;
  gameState.cheats = (invincible ? 1 : 0) | (munitions_illim ? 2 : 0) | (rapidFire ? 4 : 0);
  gameState.encode(EEPROM.getDataPtr(), EEPROM.length(), millis());
}

void deconnecter();
void publish(Packet packet);
bool setGlobalAdmin(bool paused, bool clearCheats);
bool setPlayerAdmin(uint8_t id, uint8_t action, uint32_t expected = 0);
bool reserveTicket(uint32_t minimum, uint32_t& ticket);
lasergame::CommandResult assignTeamCommand(const lasergame::ControlView& c);
lasergame::CommandResult beginFfa(const lasergame::ControlView& c);
void publishAdmin();
extern uint32_t descriptorRequestAt;
extern uint8_t minimumClockEpoch;
#include "runtime_services.h"
#include "runtime_game.h"
#include "runtime_teams.h"

void openTeamSelection(uint32_t now, bool reopened) {
  display.requestTeam(teamId, now, reopened);
}
void serviceTeamPreview(uint32_t now) {
  syncDisplay(now);
  const bool active = display.menu == lasergame::Menu41::Team && connection.ready() &&
    !fieldConsole.lowPowerState.on && !testModeEnabled() && !homeReceiver.active && !fieldConsole.homeJobs.busy();
  if (!active) teamPreview.close(now);
  else {
    lasergame::Mac targets[2];
    for(uint8_t i=0;i<2;++i){const auto& peer=connection.peers[i];
      const auto* device=fieldConsole.fleet.find(peer.mac);
      if(peer.online&&peer.committed&&!peer.lowPower&&device&&device->firmware>=417)targets[i]=peer.mac;
    }
    if(!teamPreview.running()||!teamPreview.matches(targets,connection.commitToken,reportBoot))
      teamPreview.begin(targets,connection.commitToken,reportBoot,now);
    uint32_t color;
    if(teamPreview.takeCurrent(color)){
      display.selection=display.teamDraft=lasergame::nearestLedTeam(fieldConsole.arena,color,teamId);
      needRefreshAll=true;
      teamPreview.set(fieldConsole.arena.team(display.teamDraft)->color(),now);
    } else if(!teamPreview.querying()||teamPreview.queryExpired(now))
      teamPreview.set(fieldConsole.arena.team(display.teamDraft)->color(),now);
  }
  lasergame::Mac destination;lasergame::RadioReport report;
  if(teamPreview.next(now,destination,report))radio.sendReport(destination,report);
}

void publish(Packet packet) {
  if(packet.idMessage==lasergame::RulesStatus)
    packet.term=uint32_t(r_friendlyFire)|4u|(uint32_t(fieldConsole.arena.rules().mode)<<1);
  packet.inSession(packet.idMessage == lasergame::Capabilities ? fieldConsole.role.id
                                                               : scores.match);
  const auto self = lasergame::Mac(addressSelf);
  if (packet.idMessage != lasergame::RulesStatus && packet.idMessage != lasergame::RoundClock &&
      packet.idMessage != lasergame::GunDetails && packet.idMessage != lasergame::StateReport)
    packet.term = fieldConsole.role.generation;
  const int8_t slot=lasergame::metadataSlot(packet.idMessage);
  if(slot>=0)publishMetadata(packet,slot,millis());
  else{fieldConsole.observe({self,packet},millis());radio.broadcast(packet);}
}

void OnDataRecv(uint8_t* mac, uint8_t* data, uint8_t len) { radio.receive(mac, data, len); }

void deconnecter() {
  if (started&&!stopperPartie()) return;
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
  gameState.encode(EEPROM.getDataPtr(), EEPROM.length(), millis());
  if (!lasergame::commitStorage()) {
    showError(F("Storage error"), F("Disconnect failed"), true);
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
    showError(F("Storage error"), F("Kit not saved"), true);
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
  if(myData.idMessage==lasergame::kColorPreviewReply){
    lasergame::RadioReport report;report.packet=myData;memcpy(report.extra,event.extra,sizeof(report.extra));
    teamPreview.acknowledge(event.from,report);return;
  }
  if(myData.idMessage==lasergame::kKitReset){
    if(!lasergame::kitResetShape(myData)||!fieldConsole.role.controls(event.from,myData))return;
    const uint32_t ticket=myData.value>>8;uint8_t receipt[lasergame::kTargetResetBytes];for(size_t i=0;i<sizeof(receipt);++i)receipt[i]=EEPROM.read(lasergame::kGunResetOffset+i);
    lasergame::TargetResetFence fence;bool duplicate=false;
    auto status=!lasergame::storageGuard().failed&&fence.decode(receipt)?fence.check(fieldConsole.role.id,myData,duplicate):lasergame::AckStorage;
    if(status==lasergame::AckOk&&!duplicate){
      if(ticket<=gameState.localRevision)status=lasergame::AckConflict;
      else if(started||(fieldConsole.gameDescriptor.valid()&&!fieldConsole.gameDescriptor.ended))status=lasergame::AckBusy;
      else if(!resetGunState(uint8_t(myData.value),ticket))status=lasergame::AckStorage;
    }
    radio.send(event.from,lasergame::kitResetAck(myData,status));return;
  }
  if(myData.idMessage==lasergame::kColorAck){lasergame::RadioReport report;report.packet=myData;memcpy(report.extra,event.extra,sizeof(report.extra));colorDelivery.acknowledge(event.from,report);return;}
  if(myData.idMessage==lasergame::kCreditAck){
    const uint8_t shooter=myData.value>>8;
    if(shooter<1||shooter>lasergame::kPlayers)return;
    const auto given=scoreLedger.given(shooter);
    const auto current=lasergame::creditReport(scores.match,shooter,scores.credit(shooter),given.points,given.revision);
    creditDelivery.acknowledge(event.from,myData,player,current);return;
  }
  if(myData.idMessage==lasergame::kCreditReport){
    if(!lasergame::creditScope(fieldConsole.gameDescriptor,event.from.bytes[5],player,
                               scores.match,myData.session(),true))return;
    lasergame::RadioReport report;report.packet=myData;memcpy(report.extra,event.extra,sizeof(report.extra));
    auto nextScores=scores;auto nextLedger=scoreLedger;
    const auto result=lasergame::applyCredit(event.from,player,report,nextScores,nextLedger);
    if(result==lasergame::CreditResult::Invalid||lasergame::storageGuard().failed)return;
    if(result==lasergame::CreditResult::Changed){scores=nextScores;scoreLedger=nextLedger;persistScores();
      if(!lasergame::commitStorage()){showError(F("Storage error"),F("Credit blocked"),true);return;}needRefreshScore=true;}
    radio.send(event.from,lasergame::creditAck(event.from.bytes[5],report));return;
  }
  if(myData.idMessage==lasergame::BuildProbe) {
    if(fieldConsole.role.controls(event.from,myData)&&!myData.session()&&myData.value&&myData.value<=65535&&lasergame::installedImage().fingerprint) {
      const auto value=lasergame::installedImage().fingerprint;Packet reply(lasergame::BuildIdentity,uint32_t(value));
      reply.term=uint32_t(value>>32);reply.inSession(uint16_t(myData.value));radio.send(event.from,reply);
    }
    return;
  }
  if (myData.idMessage == lasergame::TeamAssign) {
    applyTeamAssignment(event);
    return;
  }
  if (myData.idMessage == lasergame::PlayerState ||
      myData.idMessage == lasergame::GlobalState) {
    applyAdminPacket(event);
    return;
  }
  if ((myData.idMessage >= 40 && myData.idMessage <= 43) || myData.idMessage == 46 ||
      myData.idMessage == 60 || myData.idMessage == lasergame::TeamConfig)
    return;
  if(myData.idMessage==lasergame::kHomeOta){
    if(!fieldConsole.role.controls(event.from,myData)||started||connection.pairing||
       (fieldConsole.gameDescriptor.valid()&&!fieldConsole.gameDescriptor.ended)||!lasergame::passwordConfigured()||
       fieldConsole.testController.mode.state.on()||homeReceiver.active)return;
    lasergame::RadioReport image;image.packet=myData;memcpy(image.extra,event.extra,sizeof(image.extra));
    if(!lasergame::validReport(image)||myData.value==lasergame::lastFlashResult()||myData.value==homeReceiver.token)return;
    lasergame::saveRole(fieldConsole.role);if(fieldConsole.role.dirty)return;
    fieldConsole.end();esp_now_deinit();radio.ready=false;digitalWrite(laser,LOW);
    homeReceiver.begin(fieldConsole.role.id,image,"gun",player,led,showUploadProgress);
    lcd.clear();lcd.print("Home WiFi update");return;
  }

  if(myData.idMessage==lasergame::kLowPowerCommand){
    if(!fieldConsole.role.controls(event.from,myData)||!lasergame::lowPowerShape(myData))return;
    radio.send(event.from,lasergame::lowPowerAck(myData,applyGunPower(myData)));return;
  }
  if (myData.idMessage == lasergame::DisconnectKit) {
    if (!lasergame::teamAssignmentScope(started, scores.match, myData.session()) ||
        (myData.value >> 8) <= gameState.localRevision)
      return;
    gameState.localRevision = myData.value >> 8;
    deconnecter();
    return;
  }
  if (myData.idMessage == lasergame::CheatsConfig) {
    if (!lasergame::teamAssignmentScope(started, scores.match, myData.session()) ||
        (myData.value >> 8) <= gameState.localRevision)
      return;
    gameState.localRevision = myData.value >> 8;
    EEPROM.write(190, myData.value & 1 ? 1 : 0);
    EEPROM.write(191, myData.value & 2 ? 1 : 0);
    EEPROM.write(192, myData.value & 4 ? 1 : 0);
    gameState.cheats = myData.value & 7;
    gameState.encode(EEPROM.getDataPtr(), EEPROM.length(), millis());
    if (!lasergame::commitStorage()) {
      showError(F("Storage error"), F("Cheats blocked"), true);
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
      if (!lasergame::commitStorage()) showError(F("Storage error"), F("Clock blocked"), true);
    }
    return;
  }
  if (myData.idMessage == lasergame::UnsafeHit) {
    const int slot = connection.slot(event.from);
    if (slot < 0 || !connection.ready() || !connection.peers[slot].online ||
        myData.value != uint32_t(slot + 1) || myData.term > 255 ||
        !scores.match || myData.session()!=scores.match) return;
    Packet ack(lasergame::HitAck, myData.value); ack.term = myData.term;ack.inSession(myData.session());
    radio.send(event.from, ack);
    const bool firstDelivery=hitReceiver.firstUnsafe(slot,myData.value,myData.term,millis());
    if (!started || !vivant || !fieldConsole.arena.rules().unsafeIr() ||
        !fieldConsole.gameDescriptor.valid() || fieldConsole.gameDescriptor.mode!=1 ||
        gameState.blocked() || invincible ||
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
    if (!started || !vivant || gameState.blocked() || invincible || shot.player == player ||
        !fieldConsole.gameDescriptor.allTeams ||
        !(fieldConsole.gameDescriptor.participants & (1u << (shot.player - 1))) ||
        (!r_friendlyFire && shot.team == teamId) ||
        !firstDelivery ||
        (isImmune && !lasergame::elapsed(millis(), timeStartedBeingImmune, TIME_IMMUNE)) ||
        !shotDedup.first(shot.player, shot.sequence, millis()))
      return;
    const bool killing = true, friendly = shot.team == teamId;
    auto nextLedger = scoreLedger;
    if (!nextLedger.award(shot.player, target, killing, friendly, fieldConsole.arena.rules()) ||
        !nextLedger.death(target, fieldConsole.arena.rules())) {
      showError(F("Score limit"), F("Event rejected"));
      return;
    }
    scoreLedger = nextLedger;
    estTouche(shot.player, shot.weapon, shot.role, target, shot.team);
    if (lasergame::storageGuard().failed) return;
    {const auto given=scoreLedger.given(shot.player);lasergame::RadioReport combined;
      if(creditDelivery.next(scores.match,shot.player,scores.credit(shot.player),given.points,given.revision,millis(),combined))radio.sendReport(lasergame::gunMac(shot.player),combined);
    }
    lasergame::AcceptedNoticeValue notice;
    notice.shooter = shot.player;
    notice.victim = player;
    notice.position = target;
    notice.sequence = shot.sequence;
    notice.killing = killing;
    notice.friendly = friendly;
    notice.revision = scoreLedger.given(shot.player).revision;
    Packet report;
    if (lasergame::encodeAcceptedNotice(notice, scores.match, report))
      radio.send(lasergame::gunMac(shot.player), report);
  }

  else if (myData.idMessage == lasergame::AcceptedNotice) {
    lasergame::AcceptedNoticeValue notice;
    if (!started || !lasergame::decodeAcceptedNotice(event.from, myData, scores.match, notice) ||
        notice.shooter != player || notice.revision <= noticeRevision[notice.victim - 1] ||
        notice.revision < scoreLedger.receivedRevision(notice.victim))
      return;
    noticeRevision[notice.victim - 1] = notice.revision;
    queueSound(notice.friendly ? lasergame::SoundEvent::FriendlyConfirmed
                                 : lasergame::SoundEvent::HitConfirmed,
                 uint32_t(notice.victim) << 16 | notice.revision);
    combatNotice(true, notice.killing, notice.position, notice.victim, notice.friendly);
  }

  else if (myData.idMessage == lasergame::Game) {
    const bool idlePreparation=!started&&fieldConsole.gameDescriptor.valid();
    if (!lasergame::validGamePacket(myData, idlePreparation?fieldConsole.gameDescriptor.match:scores.match)) return;
    if(idlePreparation&&(myData.value&255)==0x82&&!fieldConsole.gameDescriptor.ended){
      const uint32_t ticket=myData.value>>8;
      if(ticket<=gameState.localRevision)return;
      auto ended=fieldConsole.gameDescriptor;ended.ended=true;
      auto state=gameState;state.localRevision=ticket;
      if(!ended.encode(EEPROM.getDataPtr(),EEPROM.length())||
         !state.encode(EEPROM.getDataPtr(),EEPROM.length(),millis())||!lasergame::commitStorage())
        showError(F("Storage error"),F("Stop blocked"),true);
      else {fieldConsole.gameDescriptor=ended;mainDescriptorSeen(ended.id,ended.match,ended.ended);gameState=state;}
      return; // Fence a delayed Start without changing old scores/lives.
    }
    if (!started && (myData.value & 255) == 0x81 && fieldConsole.gameDescriptor.valid() &&
        fieldConsole.gameDescriptor.allTeams && !fieldConsole.gameDescriptor.ended &&
        fieldConsole.gameDescriptor.preparedFor(fieldConsole.arena.rules()) &&
        fieldConsole.gameDescriptor.match == myData.session() &&
        (fieldConsole.gameDescriptor.participants & (1u << (player - 1))) && connection.ready() &&
        equipeChosen && fieldConsole.readyToStart(player, millis()))
      startGame(myData.session(), myData.value >> 8);
    else if (started && (myData.value & 255) == 0x82 && myData.session() == scores.match) {
      auto ended=fieldConsole.gameDescriptor;
      const bool terminal=ended.valid()&&ended.match==scores.match;
      if(terminal)ended.ended=true;
      stopperPartie(myData.value>>8,terminal?&ended:nullptr);
    }
  }

  else if (myData.idMessage == 44) {  // changement de si le gilet s'allume ou non
    if (!lasergame::teamAssignmentScope(started, scores.match, myData.session()) ||
        (myData.value >> 8) <= gameState.localRevision)
      return;
    gameState.localRevision = myData.value >> 8;
    if (myData.value & 1) {
      light_on = true;
      EEPROM.write(197, 1);
    } else {
      light_on = false;
      EEPROM.write(197, 0);
    }
    sendParametersCibles();
    EEPROM.write(231, light_on ? 1 : 0);
    gameState.encode(EEPROM.getDataPtr(), EEPROM.length(), millis());
    lasergame::commitStorage();
  }
}

void startGame(uint16_t match, uint32_t baseline) {
  if (fieldConsole.lowPowerState.on || fieldConsole.homeJobs.busy() || fieldConsole.testController.mode.state.on() || !match ||
      started || !equipeChosen ||
      !connection.ready())
    return;
  if (scores.match == match) return;  // A duplicate/old start cannot resurrect a stopped round.
  scores.reset(match);
  scoreLedger.reset(match);
  shotDedup.reset();
  memset(noticeRevision, 0, sizeof(noticeRevision));
  fieldConsole.lastMatch = match;
  display.closeMenu();
  display.clearResult();
  display.teamRequired = false;
  inAdminMenu = inCodeMenu = enteringCodeMenu = false;
  triggerGate.block();
  gameState.begin(match, fieldConsole.arena.rules(), millis(), baseline);
  respawnsRestants = gameState.budget;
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
    showError(F("Storage error"), F("Start blocked"), true);
    started=gameState.started=false; // Never report a successful Start before its durable commit.
    return;
  }
  soundQueue = lasergame::SoundEvents();
  if (!usbConsole.writing()) Serial.printf_P(PSTR("Match %04x started\n"), match);
  queueSound(lasergame::SoundEvent::Start);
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
  lcd.noBacklight(); // Stay unlit until configuration proves normal power.
  lcd.clear();  // The next frame is the two-second player/version/role screen.
}

void init_df_player() {
  mySoftwareSerial.begin(9600);
  myDFPlayer.begin(mySoftwareSerial);
  volume = lasergame::savedVolume(EEPROM.read(lasergame::kVolumeOffset),
                                  EEPROM.read(lasergame::kVolumeOffset + 1));
  myDFPlayer.volume(volume);
  uint8_t tracks[28];
  for (uint8_t i = 0; i < 28; ++i) tracks[i] = EEPROM.read(201 + i);
  const uint8_t savedMode = EEPROM.read(229), mode = savedMode == 255 ? 0 : savedMode;
  if (!soundTracks.load(tracks) || mode > 1) {
    soundTracks.valid = false;
    showError(F("AudioError"), F("Check SD mapping"));
  } else if (mode == 1)
    soundTracks.filenameMode(true);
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
  const bool modern=lasergame::ArenaSettings::migrationDone(EEPROM.getConstDataPtr(),EEPROM.length());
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
  vie = scores.match ? min(int(EEPROM.read(198)), int(kAliveValue)) : kAliveValue;
  // A reboot preserves health/returns. Countdown stays unknown until a live
  // participant in this match supplies it; do not start a fresh full-duration game.
  munitions = started && !munitions_illim ? 0 : munitionsMax[weapon];
  vivant = vie > 0;
  gameState.started = started;
  gameState.alive = vivant;
  gameState.match = scores.match;
  gameState.ammo = munitions;
  gameState.budget = respawnsRestants;
  gameState.cheats = (invincible ? 1 : 0) | (munitions_illim ? 2 : 0) | (rapidFire ? 4 : 0);
  if ((!memcmp(EEPROM.getConstDataPtr() + 640, "ST42", 4) ||
       !memcmp(EEPROM.getConstDataPtr() + 640, "ST43", 4)) &&
      !gameState.decode(EEPROM.getConstDataPtr(), EEPROM.length(), fieldConsole.arena.rules(),
                     millis())) {
    showError(F("State error"), F("USB repair needed"), true);
    return;
  }
  if (started || legacyActiveStopped) gameState.shotsKnown = false;
  if ((!memcmp(EEPROM.getConstDataPtr() + 680, "GM42", 4) ||
       !memcmp(EEPROM.getConstDataPtr() + 680, "GM43", 4)) &&
      !fieldConsole.gameDescriptor.decode(EEPROM.getConstDataPtr(), EEPROM.length()))
    showError(F("Match error"), F("USB repair needed"), true);
  fieldConsole.globalKnown = true;
  fieldConsole.globalRevision42 = gameState.globalRevision;
  fieldConsole.globalPaused42 = gameState.globalPaused;
  timeDeath = timeGameStarted = millis();
}

void setup() {
  lasergame::settingsMemoryPermit()=[](size_t bytes){return ESP.getFreeHeap()>=bytes+6512;};
  reportBoot=os_random();if(!reportBoot)reportBoot=1;
  EEPROM.begin(EEPROM_SIZE);
  // A maximum LG1 request exceeds the core's default 256-byte RX buffer.
  Serial.setRxBufferSize(1024);
  Serial.begin(115200);
  lasergame::initializeInstalledImage();
  define_pins();
  irsend.begin();
  init_lcd();
  if (!lasergame::recoverStorage()) {
    showError(F("Storage error"), F("USB repair needed"), true);
    return;
  }
  // Maintenance is requested through the console; normal boots start gameplay
  // networking directly. USB remains the recovery path if radio is unavailable.
  init_wifi();
  init_df_player();
  init_data();
  if (!radio.ready) {
    showError(F("Config/RF error"), F("USB repair needed"), true);
    return;
  }
  const bool extensionAbsent =
      lasergame::ArenaSettings::persistentAbsent(EEPROM.getConstDataPtr(), EEPROM.length());
  if (!loadExtension()) {
    radio.ready = false;
    showError(F("Profile error"), F("USB repair needed"), true);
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
    showError(F("Identity error"), F("USB repair needed"), true);
    return;
  }
  if ((extensionAbsent||profileMigration) && !lasergame::commitStorage()) {
    radio.ready = false;
    showError(F("Storage error"), F("Migration failed"), true);
    return;
  }
  if (!lasergame::decodeGunCommit(commitRecord, savedCommitToken)) {
    radio.ready = false;
    showError(F("Pair data error"), F("USB repair needed"), true);
    return;
  }
  connection.restoreCommitToken(savedCommitToken);
  lasergame::loadRole(fieldConsole.role);
  if (policyMigration) {
    if (player == fieldConsole.role.id && !fieldConsole.role.claim(player)) {
      showError(F("Main epoch full"), F("USB repair needed"), true);
      radio.ready = false;
      return;
    }
    uint8_t roleRecord[8];
    lasergame::encodeMain(fieldConsole.role, roleRecord);
    for (uint8_t i = 0; i < 8; ++i) EEPROM.write(232 + i, roleRecord[i]);
    setupJournal.phase = 0;
    setupJournal.encode(EEPROM.getDataPtr(), EEPROM.length());
    if (!lasergame::commitStorage()) {
      showError(F("Storage error"), F("Policy not saved"), true);
      radio.ready = false;
      return;
    }
    fieldConsole.role.dirty = false;
  }
  lasergame::saveRole(fieldConsole.role);
  if (lasergame::storageGuard().failed) {
    radio.ready = false;
    showError(F("Storage error"), F("USB repair needed"), true);
    return;
  }
  const bool importedOwner=player==fieldConsole.role.id;
  mainLease410.begin(fieldConsole.role,millis());
  fieldConsole.mainOwnershipReady=false;
  admin = false; // A saved Main is not proof another live Main is absent.
  if (extensionAbsent && importedOwner) {
    // Canonical Main revisions supersede independently imported legacy rules.
    auto next = fieldConsole.arena;
    uint8_t bytes[lasergame::kSettingsBufferBytes];
    for (uint8_t kind = 1; kind <= 3; ++kind) {
      const auto dataset = lasergame::SettingsDataset(kind);
      const size_t size=next.encodeDataset(dataset,bytes,sizeof(bytes));
      if(size!=lasergame::settingsSize(dataset)||!next.apply(dataset,bytes,size,2)){
        radio.ready=false;showError(F("Profile migration"),F("Dataset invalid"),true);return;
      }
    }
    if (!saveArena(next)) {
      radio.ready = false;
      return;
    }
  }
  init_player();
  fieldConsole.beginLocal(lasergame::Mac(addressSelf));
  fieldConsole.commandHandler = handleCommand;
  fieldConsole.mainChangeBlocked=[](){return mainFrozen(millis());};
  fieldConsole.commandError = commandError;
  fieldConsole.descriptorAction = descriptorAction;
  fieldConsole.reserveTicket = reserveTicket;
  fieldConsole.setupState = setupJob.state;
  fieldConsole.setupMain = fieldConsole.role.id;
  fieldConsole.setupGeneration = fieldConsole.role.generation;
  fieldConsole.commandRadio(radio);
  fieldConsole.testApply=applyGunTest;
  Serial.print(FPSTR(imageIdentity));
  Serial.printf_P(PSTR(" ID=%u main=%u\n"), player, fieldConsole.role.id);
  if (radio.ready) fieldConsole.begin(lasergame::Mac(addressSelf));
  networkRoutes.begin(player);
  initDisplay();
  reports.begin(player, millis());
  {uint8_t bytes[lasergame::kPowerRecordBytes];for(size_t i=0;i<sizeof(bytes);++i)bytes[i]=EEPROM.read(lasergame::kGunPowerOffset+i);
    fieldConsole.lowPowerState.decode(bytes);fieldConsole.powerExpected=fieldConsole.lowPowerState.value();gunPowerHardware();}
  {uint8_t bytes[lasergame::kTestRecordBytes];for(size_t i=0;i<sizeof(bytes);++i)bytes[i]=EEPROM.read(lasergame::kGunTestOffset+i);fieldConsole.testController.mode.load(bytes);}
}

void sendParametersCibles() {
  connection.match = started ? scores.match : 0;
  connection.state = lasergame::targetState(hue, equipeChosen, vivant, started, light_on, teamId, fieldConsole.arena.rules().irCorrection(), fieldConsole.arena.rules().unsafeIr(),fieldConsole.arena.rules().irDecoder());
  connection.lowPower=fieldConsole.lowPowerState.on;if(connection.lowPower)connection.state|=lasergame::kLowPowerStateBit;
  for (auto& peer : connection.peers) peer.lastPing = millis() - lasergame::kHeartbeatMs;
}

void chooseRules() {
  if (!admin) {
    showError(F("Main only"), F("Rules rejected"));
    return;
  }
  int32_t values[lasergame::DisplayState::ruleCount];
  getRules(values);
  if (!display.openRules(values, millis())) {
    showError(F("Rule error"), F("Invalid settings"));
    return;
  }
  menuMain = fieldConsole.role.id;
  menuTerm = fieldConsole.role.generation;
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
  if (munitions_illim || gameState.unlimited(fieldConsole.arena.rules())) return;
  if (isReloading || !started || !vivant || gameState.blocked() || !connection.ready() ||
      uiBlocksActions())
    return;

  isReloading = true;
  timeStartedReloading = millis();
  gameState.reload(fieldConsole.arena.rules(), millis());
  queueSound(lasergame::SoundEvent::Reload);
}

void finishReload() {
  if (not(isReloading)) return;

  isReloading = false;
  cancelSound(lasergame::SoundEvent::Reload);
  munitions = munitionsMax[weapon];
  gameState.ammo = munitions;
  gameState.timer.cancel();
  gameState.action = lasergame::ActionKind::None;
  needRefreshMunitions = true;
}

bool testModeEnabled(){const auto& mode=fieldConsole.testController.mode;
  return !started&&mode.enabled()&&mode.state.main==fieldConsole.role.id&&mode.state.generation==fieldConsole.role.generation;}
void testGunLinks(){
  for(auto& peer:connection.peers){peer.online=peer.validated=peer.prepared=peer.commitReady=peer.committed=false;
    peer.challenge=peer.challengeStarted=0;peer.lastRetry=millis()-lasergame::kRetryMs;}
  connectedCibleAvant=connectedCibleArriere=false;connection.out.count=0;
}
lasergame::AckCode applyGunTest(const Packet& packet){
  using namespace lasergame;
  if(packet.term!=fieldConsole.role.generation)return AckNotMain;
  uint8_t bytes[kTestRecordBytes];for(size_t i=0;i<sizeof(bytes);++i)bytes[i]=EEPROM.read(kGunTestOffset+i);
  TestModeState next;bool duplicate=false;auto code=next.decode20(bytes)?next.check(fieldConsole.role.id,packet,duplicate):AckStorage;
  if(code!=AckOk)return code;
  const bool on=packet.value&1;bool wake=on&&(!next.on()||(packet.value&kTestWake));
  if(on&&(started||(fieldConsole.gameDescriptor.valid()&&!fieldConsole.gameDescriptor.ended)||
     connection.pairing||connection.pairRequested||homeReceiver.active))return AckBusy;
  if(!duplicate){
    if(wake){uint8_t power[kPowerRecordBytes];for(size_t i=0;i<sizeof(power);++i)power[i]=EEPROM.read(kGunPowerOffset+i);
      code=stagePowerOff(power,fieldConsole.role.id,packet.term,packet.value>>8);
      if(code==AckConflict){LowPowerState newer;
        if(!newer.decode(power)||newer.main!=fieldConsole.role.id||newer.generation!=packet.term||newer.ticket<=uint32_t(packet.value>>8))return code;
        wake=false;
      }else if(code!=AckOk)return code;
      if(wake)for(size_t i=0;i<sizeof(power);++i)EEPROM.write(kGunPowerOffset+i,power[i]);}
    next.main=fieldConsole.role.id;next.generation=packet.term;next.ticket=packet.value>>8;next.flags=uint8_t(packet.value);next.encode20(bytes);
    for(size_t i=0;i<sizeof(bytes);++i)EEPROM.write(kGunTestOffset+i,bytes[i]);
    uint8_t role[8];encodeMain(fieldConsole.role,role);for(size_t i=0;i<sizeof(role);++i)EEPROM.write(232+i,role[i]);
    if(!commitStorage())return AckStorage;
    fieldConsole.role.dirty=false;
    if(wake){uint8_t power[kPowerRecordBytes];for(size_t i=0;i<sizeof(power);++i)power[i]=EEPROM.read(kGunPowerOffset+i);
      fieldConsole.lowPowerState.decode(power);fieldConsole.powerExpected=fieldConsole.lowPowerState.value();gunPowerHardware();}
  }
  const bool wasEnabled=testModeEnabled(),linksChange=wasEnabled!=next.on();
  const bool changed=fieldConsole.testController.mode.state.value()!=next.value()||fieldConsole.testController.mode.state.generation!=next.generation||(!wasEnabled&&next.on());
  fieldConsole.testController.mode.apply(next);
  if(changed){testConfirm.clear();testNoticeTarget=0;testNoticeAt=0;triggerGate.block();display.closeMenu();
    display.teamRequired=display.teamTimedOut=false;if(linksChange)testGunLinks();needRefreshAll=true;reports.mark(2,millis()-30000);}
  return AckOk;
}
void shoot() {
  if(testModeEnabled()){
    if(fieldConsole.lowPowerState.on||uiBlocksActions()||!lasergame::validPlayer(player))return;
    const uint32_t now=millis();if(!lasergame::elapsed(now,timeLastShot,max(uint32_t(lasergame::kFireFloorMs),uint32_t(fieldConsole.arena.rules().fireIntervalMs))))return;
    const uint16_t frame=lasergame::encodeIr14(false,player,teamId);if(!lasergame::validIr14(frame))return;
    queueSound(lasergame::SoundEvent::Shot);
    lasergame::sendIr14(irsend,frame);
    timeLastShot=now;testConfirm.shot(millis());return; // No ammo, shot ledger, score or clock mutation.
  }
  if (uiBlocksActions() || (started && (!connection.ready() || !vivant || gameState.blocked())))
    return;
  if(!started&&fieldConsole.testController.mode.state.on())return; // Dormant cached testing must not initiate ordinary pairing.
  if (!started) {
    const uint32_t pairShotAt = millis();
    if (!lasergame::elapsed(pairShotAt, timeLastShot, lasergame::kFireFloorMs)) return;
    connection.requestPairing(millis());
    queueSound(lasergame::SoundEvent::Shot);
    lasergame::sendIr14(irsend, lasergame::encodeIr14(true, player, radio.channel));
    timeLastShot = pairShotAt;
    return;  // Pairing sounds like a shot, but consumes no ammunition.
  }
  gameState.ammo = munitions;
  gameState.cheats = (invincible ? 1 : 0) | (munitions_illim ? 2 : 0) | (rapidFire ? 4 : 0);
  const uint32_t shotAt = millis();
  if (munitions > 0 || munitions_illim || fieldConsole.arena.rules().unlimitedAmmo()) {
    if (!gameState.canFire(fieldConsole.arena.rules(), shotAt)) return;
    queueSound(lasergame::SoundEvent::Shot);
    lasergame::sendIr14(irsend, lasergame::encodeIr14(false, player, teamId));
    gameState.shotCompleted(fieldConsole.arena.rules(), shotAt);
    munitions = gameState.ammo;
    timeLastShot = shotAt;
    isReloading = false;
    cancelSound(lasergame::SoundEvent::Reload);
    needRefreshMunitions = true;
  } else {
    queueSound(lasergame::SoundEvent::Empty);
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
  triggerGate.block();
  (void)roleShoot;
  scores.died(playerShoot, shooterAllie);
  needRefreshScore = needRefreshAll = true;

  // pour l'état du joueur
  isReloading = false;
  vie = 0;
  vivant = false;
  timeDeath = millis();
  gameState.kill(fieldConsole.arena.rules(), millis());
  respawnsRestants = gameState.budget;
  munitions = gameState.ammo;
  soundQueue.clear();
  persistScores();

  // La musique
  if (respawnsRestants > 0) {
    EEPROM.write(198, 0);
    if (!lasergame::commitStorage()) {
      showError(F("Storage error"), F("Death not saved"), true);
      return;
    }
    queueSound(lasergame::SoundEvent::Death);
  } else {
    EEPROM.write(199, 0);
    EEPROM.write(198, 0);
    if (!lasergame::commitStorage()) {
      showError(F("Storage error"), F("Death not saved"), true);
      return;
    }
    queueSound(lasergame::SoundEvent::Out);
  }

  sendParametersCibles();
  combatNotice(false, true, typeCibleShoot, playerShoot, shooterAllie);
}

void revivre() {
  if (started && !vivant && respawnsRestants > 0 && !gameState.blocked()) {
    queueSound(lasergame::SoundEvent::Respawn);

    vivant = true;
    isImmune = true;
    timeStartedBeingImmune = millis();
    if (!fieldConsole.arena.rules().livesMode()) respawnsRestants=255;
    else respawnsRestants -= 1;
    vie = kAliveValue;
    munitions = munitionsMax[weapon];
    gameState.alive = true;
    gameState.budget = respawnsRestants;
    gameState.ammo = munitions;
    gameState.action = lasergame::ActionKind::None;
    gameState.timer.cancel();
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
  lasergame::blueUpdate().idle(led,fieldConsole.lowPowerState.on);
}

void affichage() {
  const uint32_t now = millis();
  syncDisplay(now);
  lasergame::DisplayView view;
  view.gun = player;
  for(uint8_t id=1;id<=lasergame::kPlayers;++id)if(fieldConsole.readyToStart(id,now))++view.readyPlayers;
  view.main = fieldConsole.role.id==player&&!mainLease410.selfReady(player,fieldConsole.role)?
    mainLease410.incumbent(now):fieldConsole.role.id;
  view.team = teamId;
  view.name = playerName41(player);
  view.teamName = teamName41(display.teamRequired ? display.teamDraft : teamId);
  view.otherName = display.noticeOther ? playerName41(display.noticeOther) : "UNKNOWN";
  view.playing = started;
  view.gameActive = started || (fieldConsole.gameDescriptor.valid() && !fieldConsole.gameDescriptor.ended) || fieldConsole.fleet.runningMatch(now);
  view.canPauseGame = fieldConsole.gameDescriptor.valid() && !fieldConsole.gameDescriptor.ended;
  view.gamePaused = gameState.globalPaused;
  view.livesMode =
      fieldConsole.gameDescriptor.valid() && fieldConsole.gameDescriptor.match == scores.match
          ? fieldConsole.gameDescriptor.mode == 1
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
  view.score = scoreLedger.points();
  view.alive = vivant;
  view.reloading = isReloading;
  view.paused = gameState.adminPaused || gameState.globalPaused;
  view.disabled = gameState.disabled;
  const uint32_t duration = isReloading ? timeReload[weapon] : r_timeRespawn;
  view.actionMs = gameState.timer.left(now);
  view.actionTotalMs = duration;
  view.home = WiFi.status() == WL_CONNECTED;
  const WiFiMode_t mode = WiFi.getMode();
  view.ap = mode == WIFI_AP || mode == WIFI_AP_STA;
  view.mainLink = networkRoutes.mainFresh(fieldConsole.role, now);
  view.transfer=fieldConsole.homeJobs.busy();
  view.transferTitle="Home OTA";
  if(testModeEnabled()&&!display.blocksActions(now)&&!view.transfer){
    lasergame::LcdFrame frame;char title[17];snprintf(title,sizeof(title),"TEST MODE G%u",player);
    lasergame::lcdText(frame.rows[0],title);
    if(testNoticeTarget&&!lasergame::elapsed(now,testNoticeAt,2000)){snprintf(title,sizeof(title),"HIT TARGET %u",testNoticeTarget);lasergame::lcdText(frame.rows[1],title);}
    else lasergame::lcdLiteral(frame.rows[1],LASERGAME_DISPLAY_LITERAL("UNLIMITED AMMO"));
    drawFrame(frame);
  }else drawFrame(lasergame::formatLcdFrame(display, view, now));
  needRefreshAll = needRefreshScore = needRefreshWeapon = needRefreshMunitions = false;
}
void serviceDisplay() {
  if(fieldConsole.lowPowerState.on&&wakeHold.consumed())drawFrame(lasergame::formatWakeLcdFrame(wakeHold,millis()));
  else affichage();
}

bool mainFrozen(uint32_t now){
  return started||mainArenaFence.active()||(fieldConsole.gameDescriptor.valid()&&!fieldConsole.gameDescriptor.ended)||
    fieldConsole.fleet.anyPlaying(now)||connection.pairing||fieldConsole.startJob.active()||
    fieldConsole.setupBusy()||fieldConsole.homeJobs.busy()||homeReceiver.active;
}
void mainDescriptorSeen(uint64_t id,uint16_t match,bool ended){mainArenaFence.descriptor(id,match,ended);}
Packet mainAnnouncement(uint32_t now){
  Packet claim(lasergame::MainClaim,fieldConsole.role.id);claim.term=fieldConsole.role.generation;
  const auto session=mainLease410.session(player,fieldConsole.role,now,mainFrozen(now));
  if(session)claim.inSession(session);
  else if(mainLease410.held(now))claim.inSession(lasergame::kMainLeaseTag|lasergame::kMainFrozen);
  return claim;
}
void commitMainLease(lasergame::MainLease::Change change,uint32_t now){
  if(change==lasergame::MainLease::None)return;
  if(fieldConsole.role.dirty)lasergame::saveRole(fieldConsole.role);
  if(fieldConsole.role.dirty||lasergame::storageGuard().failed)return;
  if(change==lasergame::MainLease::Renew)mainLease410.committed(player,fieldConsole.role,now);
  metadataDelivery.invalidate(4);needRefreshAll=true;
  // Retain one paced plain discovery/OTA claim for assembled older boards.
  if(fieldConsole.role.id!=player||mainLease410.selfReady(player,fieldConsole.role))radio.broadcast(mainAnnouncement(now));
}

void verifierConnexion() {
  if (lasergame::storageGuard().failed) {
    radio.ready = false;
    digitalWrite(laser, LOW);
    return;
  }

  if (servicingNetwork) return;
  if (!radio.ready) return;
  servicingNetwork = true;
  fieldConsole.serviceHttpWrites();
  usbConsole.service(fieldConsole);
  // Preserve menu/broadcast payloads while handling incoming game events.
  const Packet previous = myData;
  uint32_t now = millis();
  Packet failureReport;
  if(gameState.normalizeScoreBudget(fieldConsole.arena.rules(),now))persistState();
  if (homeReceiver.nextFailureReport(now, failureReport))
    radio.send(lasergame::gunMac(fieldConsole.role.id), failureReport);
  const uint8_t previousChannel = radio.channel;
  if(!networkRoutes.scanning&&lasergame::elapsed(now,radio.tunedAt,1500))
    commitMainLease(mainLease410.tick(player,fieldConsole.role,now,lasergame::mainElectionBlocked(mainFrozen(now),fieldConsole.lowPowerState.on,player,fieldConsole.role)),now);
  if(fieldConsole.role.id!=player&&networkRoutes.homeConnected())networkRoutes.leaveHome(radio);
  networkRoutes.service(radio, fieldConsole.role,
                        fieldConsole.lowPowerState.on || started || mainArenaFence.active() || (fieldConsole.gameDescriptor.valid() && !fieldConsole.gameDescriptor.ended) ||
                            fieldConsole.fleet.runningMatch(now) || connection.pairing ||
                            fieldConsole.homeJobs.busy(),mainLease410.selfReady(player,fieldConsole.role));
  static bool homeCacheErrorShown=false;
  if(networkRoutes.homeCacheError&&!homeCacheErrorShown){homeCacheErrorShown=true;showError(F("Home cache error"),F("Not saved"),lasergame::storageGuard().failed);}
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
  fieldConsole.mainOwnershipReady=fieldConsole.role.id!=player||mainLease410.selfReady(player,fieldConsole.role);
  fieldConsole.serviceMaintenance(now);
  admin = mainLease410.selfReady(player,fieldConsole.role);
  if (fieldConsole.role.dirty) {
    lasergame::saveRole(fieldConsole.role);
    if(!fieldConsole.role.dirty){
      commitMainLease(mainLease410.tick(player,fieldConsole.role,millis(),lasergame::mainElectionBlocked(mainFrozen(millis()),fieldConsole.lowPowerState.on,player,fieldConsole.role)),millis());
      if(fieldConsole.role.id!=player||mainLease410.selfReady(player,fieldConsole.role))radio.broadcast(mainAnnouncement(millis()));
    }
  }
  serviceDescriptor(now);
  if (started && roundClock.expired(now) && admin) endMatch();
  if (!gameState.blocked() && gameState.timer.active && !gameState.timer.left(now)) {
    if (isReloading)
      finishReload();
    else if (!vivant)
      revivre();
  }
  if (lasergame::storageGuard().failed) {
    radio.ready = false;
    connection.out.count = 0;
    servicingNetwork = false;
    showError(F("Storage error"), F("Game state blocked"), true);
    return;
  }
  if (lastService) maxServiceGap = max(maxServiceGap, uint32_t(now - lastService));
  lastService = now;
  lasergame::Received event;
  serviceMetadata(now);
  uint8_t processed = 0;
  bool discoveryReplied=false;
  while (processed++ < 16 && radio.pop(event)) {
    // Local publishers/persistence can advance millis within this pass. Never
    // feed an older loop timestamp back into presence/diagnostic expiry.
    now = millis();
    if(event.packet.idMessage==lasergame::kTestState){
      if(fieldConsole.role.controls(event.from,event.packet)&&lasergame::testStateShape(event.packet)){
        const auto code=applyGunTest(event.packet);
        if(code!=lasergame::AckOk||fieldConsole.testController.mode.acknowledgeAllowed())radio.send(event.from,lasergame::testStateAck(event.packet,code));
      }
      continue;
    }
    if(event.packet.idMessage==lasergame::kTestHit){
      // Main also observes unattributed test captures for diagnostics; they
      // never produce an invented shooter confirmation or competitive event.
      fieldConsole.observe(event,now);
      if(testModeEnabled()&&!fieldConsole.lowPowerState.on){bool duplicate=false;
        if(testConfirm.accept(event.from,event.packet,player,fieldConsole.testController.mode.state,now,duplicate)){
          radio.send(event.from,lasergame::testHitAck(event.packet));
          if(!duplicate){testNoticeTarget=event.from.bytes[5];testNoticeAt=now;needRefreshAll=true;
            queueSound(lasergame::SoundEvent::HitConfirmed,event.packet.value^(uint32_t(event.from.bytes[5])<<24));}
        }
      }
      continue;
    }
    if(event.packet.idMessage==lasergame::kMainProbe){
      const auto changed=mainLease410.probe(event.from,event.packet,player,fieldConsole.role,now,mainFrozen(now));
      commitMainLease(changed,now);
      if(lasergame::validMainProbe(event.from,event.packet)&&mainLease410.selfReady(player,fieldConsole.role))radio.send(event.from,mainAnnouncement(now));
      continue;
    }
    if(event.packet.idMessage==lasergame::kMetadataRequest){
      // Discovery is read-only. Unknown boot is allowed; stale writes/ACKs are
      // still scoped. Do not invalidate every metadata report for one query.
      if(!discoveryReplied&&(lasergame::isTarget(event.from)||lasergame::isGun(event.from))&&
         !event.packet.session()&&!event.packet.value&&(!event.packet.term||event.packet.term==reportBoot)){
        discoveryReplied=true;
        // An explicit Main reconciliation uses unknown-boot read-only resync.
        // Re-arm only that observer; ordinary boot-bound discovery stays quiet.
        if(!event.packet.term&&event.packet.reserved[0]==lasergame::kProtocolVersion&&
           event.from==lasergame::gunMac(fieldConsole.role.id)){
          metadataDelivery.reconnect(fieldConsole.role.id,now);
          // A lost owner cache cannot replay metadata that its target already
          // considers ACKed. Ask only incomplete live finalized peers; these
          // two bounded read-only sends never fabricate observations.
          if(connection.cacheCommitted&&connection.commitToken&&!connection.pairing)
            for(uint8_t slot=0;slot<2;++slot){const auto& peer=connection.peers[slot];
              if(!lasergame::isTarget(peer.mac)||!peer.online||!peer.validated||!peer.committed||
                 lasergame::elapsed(now,peer.lastSeen,connection.lowPower?lasergame::kLowPowerTimeout:lasergame::kTimeoutMs))continue;
              const auto* target=fieldConsole.fleet.find(peer.mac);
              if(!target||!target->firmware||targetMetadataSource[slot]!=peer.mac.bytes[5]||
                 (targetMetadataKnown[slot]&3)!=3||!fieldConsole.fleet.capabilitiesFresh(fieldConsole.reporting,*target,now))
                radio.send(peer.mac,Packet(lasergame::kMetadataRequest,0));
            }
        }
        const auto& state=fieldConsole.reporting;const uint8_t self=player-1;
        if(state.kitSequence[self])radio.sendReport(event.from,lasergame::kitScope(connection.commitToken,reportBoot,
          state.kitSequence[self],state.kitTargets[self][0],state.kitTargets[self][1]));
        if(fieldConsole.role.id!=player||mainLease410.selfReady(player,fieldConsole.role))radio.send(event.from,mainAnnouncement(now));
      }
      continue;
    }
    if(event.packet.idMessage==lasergame::kMetadataAck){
      lasergame::RadioReport ack;ack.packet=event.packet;memcpy(ack.extra,event.extra,sizeof(ack.extra));
      metadataDelivery.acknowledge(event.from,ack,reportBoot);
      continue;
    }
    if(lasergame::ownMetadata(event.packet.idMessage)){
      const uint32_t boot=fieldConsole.fleet.reportBoot(fieldConsole.reporting,event.from);
      if(boot&&!lasergame::profileRead32(event.extra))continue; // Legacy reports remain discoverable only on legacy boots.
      if(lasergame::profileRead32(event.extra)){
      if(boot!=lasergame::profileRead32(event.extra)){
        if(lasergame::isGun(event.from))reportDiscovery.need(event.from.bytes[5],now);
        else if(lasergame::isTarget(event.from))radio.send(event.from,Packet(lasergame::kMetadataRequest,0));
        continue; // Learn a fresh scope/health report, never accept an old boot.
      }
      if(event.packet.idMessage==lasergame::RulesStatus){
        auto* device=fieldConsole.fleet.find(event.from);const uint32_t revision=lasergame::profileRead32(event.extra+4);
        if(!device||revision<device->gun().rulesRevision)continue;
        device->gun().rulesRevision=revision;
      }
      }
    }
    const uint32_t previousReportBoot=fieldConsole.fleet.reportBoot(fieldConsole.reporting,event.from);
    if(event.packet.idMessage==lasergame::kHealthReport&&lasergame::isTarget(event.from)){
      const int slot=connection.slot(event.from);
      if(slot>=0&&connection.peers[slot].online&&connection.peers[slot].committed&&
         !lasergame::elapsed(now,connection.peers[slot].lastSeen,lasergame::kTimeoutMs)){
        lasergame::RadioReport report;report.packet=event.packet;memcpy(report.extra,event.extra,sizeof(report.extra));
        if(lasergame::validReport(report)&&!report.packet.session()&&
           fieldConsole.fleet.receiveHealth(event.from,report,now,fieldConsole.reporting)){
          report.packet.inSession(event.from.bytes[5]);lasergame::profileWrite32(report.extra+8,reportBoot);
          radio.broadcastReport(report);
        }
      }
    }
    if (setupJob.state.busy && setupJob.acknowledge(event.from, event.packet, now))
      publishSetup();
    const auto* beforeReport=fieldConsole.fleet.find(event.from);
    if(event.packet.idMessage==lasergame::Uptime&&lasergame::isGun(event.from)&&beforeReport&&
       beforeReport->hasUptime&&event.packet.value<beforeReport->uptime)creditDelivery.disconnect(event.from.bytes[5]);
    fieldConsole.observe(event, now);
    if(lasergame::isTarget(event.from)&&metadataAccepted(event)){
      const int slot=connection.slot(event.from),index=lasergame::targetMetadataSlot(event.packet.idMessage);
      if(slot>=0&&index>=0&&connection.peers[slot].online&&connection.peers[slot].validated){
        if(targetMetadataSource[slot]!=event.from.bytes[5]){targetMetadataKnown[slot]=0;targetMetadataSource[slot]=event.from.bytes[5];}
        targetMetadataKnown[slot]|=1<<index;
        if(event.packet.idMessage==lasergame::FactoryEnd)targetMetadataKnown[slot]|=24;
      }
    }
    if(event.packet.idMessage==lasergame::kKitScope&&metadataAccepted(event)){
      reportDiscovery.received(event.from.bytes[5]);
      if(previousReportBoot!=event.packet.term){
        if(event.from==lasergame::gunMac(fieldConsole.role.id)){fieldConsole.testController.mode.ackCopies=0;reports.mark(2,now-30000);}
        metadataDelivery.reconnect(event.from.bytes[5],now,event.packet.term);creditDelivery.disconnect(event.from.bytes[5]);
      }
    }
    if(event.packet.idMessage==lasergame::kKitReport&&lasergame::isGun(event.from)&&event.from!=lasergame::Mac(addressSelf)){
      lasergame::RadioReport report;report.packet=event.packet;memcpy(report.extra,event.extra,sizeof(report.extra));
      if(lasergame::kitBoot(report)!=fieldConsole.fleet.reportBoot(fieldConsole.reporting,event.from)||
         lasergame::kitToken(report)!=fieldConsole.reporting.kitToken[event.from.bytes[5]-1])
        reportDiscovery.need(event.from.bytes[5],now);
    }
    if(event.packet.idMessage==lasergame::MainClaim)
      commitMainLease(mainLease410.claim(event.from,event.packet,player,fieldConsole.role,now,mainFrozen(now)),now);
    if(event.packet.idMessage==lasergame::kKitReport&&lasergame::isGun(event.from)){
      const auto* accepted=fieldConsole.fleet.find(event.from);
      if(accepted&&accepted->statusFresh(now)&&accepted->statusAt==now){
        mainLease410.kit(event.from.bytes[5],now);
        const auto& descriptor=fieldConsole.gameDescriptor;
        if((accepted->status&(1u<<10))&&event.packet.session()&&
           !(descriptor.valid()&&descriptor.ended&&descriptor.match==event.packet.session()))
          mainArenaFence.playing(event.packet.session(),descriptor.valid()&&!descriptor.ended&&descriptor.match==event.packet.session()?descriptor.id:0);
      }
    }
    networkRoutes.observeMain(event.from, event.packet, fieldConsole.role, now);
    admin = mainLease410.selfReady(player,fieldConsole.role);
    observeSettings(event, now);
    observeState(event, now);
    fieldConsole.observeCommand(event, millis());
    fieldConsole.forwarded(event, now);
    if(event.packet.idMessage==lasergame::kHealthReport&&lasergame::isTarget(event.from)&&
       previousReportBoot!=fieldConsole.fleet.reportBoot(fieldConsole.reporting,event.from)&&fieldConsole.fleet.reportBoot(fieldConsole.reporting,event.from)){
      const int slot=connection.slot(event.from);if(slot>=0){targetMetadataKnown[slot]=0;for(uint8_t index=0;index<5;++index)metadataDelivery.invalidate(13+slot*5+index);}
      Packet request(lasergame::kMetadataRequest,0);request.term=fieldConsole.fleet.reportBoot(fieldConsole.reporting,event.from);radio.send(event.from,request);
    }
    if(lasergame::metadataSlot(event.packet.idMessage)>=0||event.packet.idMessage==lasergame::kTargetMetadata){
      const uint32_t boot=fieldConsole.fleet.reportBoot(fieldConsole.reporting,event.from);
      if(boot&&metadataAccepted(event)){
        lasergame::RadioReport report;report.packet=event.packet;memcpy(report.extra,event.extra,sizeof(report.extra));
        radio.sendReport(event.from,lasergame::metadataAck(report,boot,reportBoot));
      }
    }
    const auto* clockPeer = fieldConsole.fleet.find(event.from);
    if (started && lasergame::isGun(event.from) && event.from != lasergame::Mac(addressSelf) &&
        clockPeer && clockPeer->statusFresh(now) && (clockPeer->status & (1 << 10)) &&
        clockPeer->match == scores.match && clockPeer->gun().hasRules &&
        clockPeer->firmware >= lasergame::kMinimumGunFirmware) {
      const uint8_t previousEpoch = roundClock.epoch;
      if (roundClock.resync(scores.match, event.packet, now, roundClock.timed,
                            gameState.globalRevision) &&
          previousEpoch != roundClock.epoch) {
        persistScores();
        lasergame::commitStorage();
      }
    }
    const uint32_t previousPair = connection.pairRevision;
    const bool previousOnline[2] = {connection.peers[0].online, connection.peers[1].online};
    if(started||!fieldConsole.testController.mode.state.on())connection.receive(event.from, event.packet, now);
    for(uint8_t slot=0;slot<2;++slot)if(previousOnline[slot]&&!connection.peers[slot].online){colorDelivery.disconnect(slot);targetMetadataKnown[slot]=0;}
    for (uint8_t slot = 0; slot < 2; ++slot)
      if (!previousOnline[slot] && connection.peers[slot].online) {
        // A revalidated target may have restarted its eight-bit delivery counter.
        hitReceiver.seen[slot] = false;
        hitReceiver.sequences[slot] = 0;
      }
    if (previousPair != connection.pairRevision) {
      hitReceiver = lasergame::HitReceiver();
      if (!started) {
        setLocalTeam(teamId, false);
        pairingChanged();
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
    if(homeReceiver.active){servicingNetwork=false;return;} // Do not process queued gameplay after leaving radio.
    if (lasergame::storageGuard().failed) {
      radio.ready = false;
      connection.out.count = 0;
      servicingNetwork = false;
      showError(F("Storage error"), F("Game state blocked"), true);
      return;
    }
  }
  {lasergame::Mac destination;Packet probe;
    if(mainLease410.nextProbe(millis(),reportBoot,lasergame::mainElectionBlocked(mainFrozen(millis()),fieldConsole.lowPowerState.on,player,fieldConsole.role),destination,probe))radio.send(destination,probe);}
  connection.match = started ? scores.match : 0;
  connection.state = lasergame::targetState(hue, equipeChosen, vivant, started, light_on, teamId, fieldConsole.arena.rules().irCorrection(), fieldConsole.arena.rules().unsafeIr(),fieldConsole.arena.rules().irDecoder());
  connection.lowPower=fieldConsole.lowPowerState.on;if(connection.lowPower)connection.state|=lasergame::kLowPowerStateBit;
  if(started||!fieldConsole.testController.mode.state.on())connection.tick(now);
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
  const bool creditWindow=creditDelivery.maySend(started,scores.match,now);
  const uint32_t liveStatus = lasergame::teamHue(teamId) | (uint32_t(connectedCibleAvant) << 8) |
                              (uint32_t(connectedCibleArriere) << 9) | (uint32_t(started) << 10) |
                              (uint32_t(vivant) << 11) | (uint32_t(light_on) << 12) |
                              (uint32_t(teamId) << 13) | (uint32_t(uint8_t(munitions)) << 17) |
                              (uint32_t(uint8_t(respawnsRestants)) << 24);
  static lasergame::ChangeReport statusChanges;
  static uint32_t reportedStatus=0;
  const bool urgentStatus=((liveStatus^reportedStatus)&~(0x7fu<<17))!=0;
  const bool changedStatus = statusChanges.due(liveStatus,now,urgentStatus?100:500);
  const uint32_t actionLeft = gameState.timer.left(now);
  const uint8_t actionFlags =
      (isReloading ? lasergame::ActionReloading : 0) |
      (equipeChosen ? lasergame::ActionTeamConfirmed : 0) |
      (lasergame::isTarget(savedTargets[0]) || lasergame::isTarget(savedTargets[1])
           ? lasergame::ActionHasSavedKit
           : 0) |
      lasergame::ActionKnown | (gameState.disabled ? 32 : 0) | (gameState.adminPaused ? 64 : 0) |
      (gameState.shotsKnown ? 128 : 0);
  const uint32_t detailValue =
      (uint32_t(munitionsMax[0]) << 8) | (uint32_t(actionFlags) << 16) |
      (uint32_t((invincible ? 1 : 0) | (munitions_illim ? 2 : 0) | (rapidFire ? 4 : 0)) << 24);
  static lasergame::ChangeReport detailChanges;
  const bool changedDetails=detailChanges.due(detailValue,now);
  if(changedStatus||changedDetails){
    publishKit(liveStatus,detailValue,actionLeft,now);reportedStatus=liveStatus;reports.mark(0,now);
  }
  if(!fieldConsole.lowPowerState.on)publishStats(now);
  publishPower(now);
  const uint16_t periods[3]={uint16_t(fieldConsole.lowPowerState.on?3000:750),uint16_t(fieldConsole.lowPowerState.on?30000:10000),uint16_t(started?1000:30000)};
  uint8_t report;
  if(reports.next(periods,now,report)){
    if(report==0&&!changedStatus&&!changedDetails){
      publishKit(liveStatus,detailValue,actionLeft,now);reportedStatus=liveStatus;statusChanges.mark(liveStatus,now);
    }else if(report==1)publishHealth(now);
    else if(report==2){
      if(started&&roundClock.known)publish(roundClock.report(scores.match,now,gameState.globalRevision));
      else if(fieldConsole.testController.mode.reportReady()&&(!fieldConsole.testController.mode.state.on()||testModeEnabled())){
        const auto state=lasergame::testStateReport(fieldConsole.testController.mode,fieldConsole.role);
        fieldConsole.observe({lasergame::Mac(addressSelf),state},now);radio.broadcast(state);
      }
    }
  }
  // Spread cumulative kill-credit reports across loops; a missed packet heals.
  if (creditWindow && lasergame::elapsed(now, lastCreditReport, 50)) {
    const auto* recipient=fieldConsole.fleet.find(lasergame::gunMac(creditPlayer));
    if(recipient&&recipient->firmware>=lasergame::kMinimumGunFirmware&&
       (fieldConsole.gameDescriptor.ended||fieldConsole.gameDescriptor.mode==fieldConsole.arena.rules().mode)&&
       lasergame::creditScope(fieldConsole.gameDescriptor,player,creditPlayer,scores.match,
                               recipient->match,recipient->statusFresh(now)&&recipient->online(now))){
      const auto given=scoreLedger.given(creditPlayer);lasergame::RadioReport report;
      if(creditDelivery.next(scores.match,creditPlayer,scores.credit(creditPlayer),given.points,given.revision,now,report))radio.sendReport(recipient->mac,report);
    }else creditDelivery.disconnect(creditPlayer);
    creditPlayer = creditPlayer % lasergame::kPlayers + 1;
    lastCreditReport = now;
  }
  if(creditDelivery.takeFailures()&&started)showError(F("Score reply pending"),F("Background retry"));
  serviceSetup(now);
  serviceSettings(now);
  serviceTeamPreview(millis());
  serviceTargetColor(now);
  fieldConsole.serviceCommand(millis());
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
  serviceStartOutcome(millis());
  if(display.result==lasergame::RoundResult::Pending&&!started&&
     !lasergame::storageGuard().failed&&lasergame::elapsed(millis(),display.resultAt,fieldConsole.gameDescriptor.mode?2000:14000)){
    const auto result=fieldConsole.roundOutcome(player,millis());
    if(display.resolveResult(result,millis())){
      if(result==lasergame::RoundResult::Win)queueSound(lasergame::SoundEvent::Win,uint32_t(fieldConsole.gameDescriptor.id));
      else if(result==lasergame::RoundResult::Lose)queueSound(lasergame::SoundEvent::Lose,uint32_t(fieldConsole.gameDescriptor.id));
      needRefreshAll=true;
    }
  }
}

void drawHold(const char* title, uint8_t units, bool first) {
  (void)first;
  lasergame::DisplayView view;
  view.transfer = true;
  if (display.mode(millis(), view) == lasergame::DisplayMode::Error)
    drawFrame(lasergame::formatLcdFrame(display, view, millis()));
  else {
    lasergame::LcdFrame frame;
    lasergame::lcdBar(frame, title, units);
    drawFrame(frame);
  }
}
void showUploadProgress(uint32_t done, uint32_t total) {
  lasergame::blueUpdate().start(led,100);
  const uint8_t percent = total ? uint8_t(min(uint64_t(100), uint64_t(done) * 100 / total)) : 0;
  char title[17];
  snprintf(title, sizeof(title), "Updating %3u%%", unsigned(percent));
  drawHold(title, lasergame::lcdProgress(done, total), false);
}
bool handleWakeHold(){
  const bool asleep=fieldConsole.lowPowerState.on,blue=blueButtonPressed(),black=!digitalRead(buttons[2]);
  if(wakeHold.poll(asleep,blue,black,millis())){
    const auto code=wakeGunFromButtons();
    if(code==lasergame::AckOk&&!fieldConsole.lowPowerState.on){display.closeMenu();needRefreshAll=true;}
    else showError(F("Wake failed"),F("Release/retry"),lasergame::storageGuard().failed);
  }
  const bool consumed=asleep||wakeHold.consumed();
  if(consumed){buttonStates[0]=blue;buttonStates[3]=black;serviceDisplay();}
  return consumed;
}
bool handleDisconnectHold() {
  const uint32_t now = millis();
  const bool blue = blueButtonPressed(), red = !digitalRead(buttons[1]),
             black = !digitalRead(buttons[2]);
  const bool wasActive = display.holdActive;
  const bool active = started || (fieldConsole.gameDescriptor.valid() && !fieldConsole.gameDescriptor.ended) ||
    fieldConsole.fleet.runningMatch(now);
  const bool teamAvailable = display.menu == lasergame::Menu41::Closed && connection.ready() &&
    !active && !testModeEnabled() && !fieldConsole.homeJobs.busy();
  const auto action = display.menuHold(blue,red,black,teamAvailable,now);
  if (!display.holdActive) {
    if (wasActive) needRefreshAll = true;
    return false;
  }
  digitalWrite(laser, LOW);
  if (blue) buttonStates[0] = true;
  if (red) buttonStates[2] = true;
  if (black) buttonStates[3] = true;
  if (action == lasergame::MenuHoldAction::Main) {
    display.openMenu(now);
    menuMain = fieldConsole.role.id;
    menuTerm = fieldConsole.role.generation;
  } else if (action == lasergame::MenuHoldAction::Team) openTeamSelection(now,true);
  syncDisplay(now);
  serviceDisplay();
  return true;
}
bool handleMainControls() {
  const uint32_t now = millis();
  syncDisplay(now);
  if (display.menu == lasergame::Menu41::Closed) {
    if (display.teamRequired && display.teamTimedOut && connection.ready() &&
        checkButtonPress(1)) {
      openTeamSelection(now,display.teamReopened);
      serviceDisplay();
      return true;
    }
    return false;
  }
  if(display.menu!=lasergame::Menu41::Passcode&&checkButtonPress(2)){
    display.closeMenu();display.teamRequired=display.teamReopened=display.teamPending=false;
    teamPreview.close(now);needRefreshAll=true;serviceDisplay();return true;
  }
  digitalWrite(laser, LOW);
  if (display.menu == lasergame::Menu41::Passcode) {
    menuCode();
    serviceDisplay();
    return true;
  }
  if (display.menu != lasergame::Menu41::Team &&
      (menuMain != fieldConsole.role.id || menuTerm != fieldConsole.role.generation)) {
    showError(F("Main changed"), F("Reopen the menu"));
    serviceDisplay();
    return true;
  }
  const bool blue = checkButtonPress(0), black = checkButtonPress(3), trigger = checkButtonPress(1),
             red = checkButtonPress(2);
  if (blue || black || trigger || red) display.touch(now);
  if (display.menu == lasergame::Menu41::Team) {
    if (!display.teamPending && blue)
      display.browse(1, lasergame::kTeams, now);
    else if (!display.teamPending && black)
      display.browse(-1, lasergame::kTeams, now);
    if ((blue || black) && !display.teamPending)
      teamPreview.set(fieldConsole.arena.team(display.teamDraft)->color(),now);
    if (trigger && !display.teamPending) {
      if (confirmTeam41(display.teamDraft)) {
        display.teamPending=true;
        if (equipeChosen && teamId==display.teamDraft) {
          display.confirmTeam();
          teamPreview.close(now);
          needTeamSelection = false;
        }
      } else
        showError(F("Team rejected"), F("Check connection"));
    }
  } else if (display.menu == lasergame::Menu41::Volume) {
    if (blue) display.editVolume(1, now);
    else if (black) display.editVolume(-1, now);
    if (trigger && setVolume(display.volumeDraft)) display.closeMenu();
    if (red) display.closeMenu();  // Cancel the draft; never persist every button press.
  } else if (display.menu == lasergame::Menu41::RuleValue) {
    const bool active=started||(fieldConsole.gameDescriptor.valid()&&!fieldConsole.gameDescriptor.ended)||fieldConsole.fleet.runningMatch(now);
    if(!display.ruleAvailable(display.selection,active)){display.finishRuleEdit(false,now);display.browseRules(1,active,now);serviceDisplay();return true;}
    if (blue)
      display.editRule(1, now);
    else if (black)
      display.editRule(-1, now);
    if (trigger || red) display.finishRuleEdit(trigger, now);
  } else if (display.menu == lasergame::Menu41::Rules) {
    const bool active = started || (fieldConsole.gameDescriptor.valid() && !fieldConsole.gameDescriptor.ended) || fieldConsole.fleet.runningMatch(now);
    if(!display.ruleAvailable(display.selection,active))display.browseRules(1,active,now);
    if (!admin) {
      showError(F("Main only"), F("Rules rejected"));
    } else {
      if (blue)
        display.browseRules(1, active, now);
      else if (black)
        display.browseRules(-1, active, now);
      if (trigger) {
        if (display.selection < lasergame::DisplayState::ruleCount)
          display.beginRuleEdit(now);
        else if (display.selection == lasergame::DisplayState::ruleCount) {
          if (applyRules(display.rules))
            display.closeMenu();
          else
            showError(F("Rules rejected"), F("Check Main/state"));
        } else {
          display.openMenu(now);
          display.selection = 2;
        }
      }
      if (red) {
        display.openMenu(now);
        display.selection = 2;
      }
    }
  } else if (display.menu == lasergame::Menu41::Cheats) {
    if (!admin) {
      showError(F("Main only"), F("Cheats rejected"));
    } else {
      if (blue)
        display.browse(1, 5, now);
      else if (black)
        display.browse(-1, 5, now);
      if (trigger) {
        if (display.selection < 3)
          display.cheats[display.selection] = !display.cheats[display.selection];
        else if (display.selection == 3) {
          if (applyCheats(display.cheats[0], display.cheats[1], display.cheats[2]))
            display.closeMenu();
          else
            showError(F("Cheats rejected"), F("Check Main/state"));
        } else {
          display.openMenu(now);
          display.selection = 3;
        }
      }
      if (red) {
        display.openMenu(now);
        display.selection = 3;
      }
    }
  } else {
    const bool active = started || (fieldConsole.gameDescriptor.valid() && !fieldConsole.gameDescriptor.ended) || fieldConsole.fleet.runningMatch(now);
    const bool canPause = fieldConsole.gameDescriptor.valid() && !fieldConsole.gameDescriptor.ended;
    if(!display.syncMainMenu(active,gameState.globalPaused,canPause)){triggerGate.block();serviceDisplay();return true;}
    const uint8_t count = lasergame::DisplayState::menuCount(admin,active,canPause);
    if(display.selection>=count)display.selection=count-1;
    if (blue)
      display.browse(1, count, now);
    else if (black)
      display.browse(-1, count, now);
    if (red)
      display.closeMenu();
    else if (trigger) {
      const lasergame::MenuAction action =
          lasergame::DisplayState::action(display.selection, admin, active, gameState.globalPaused, canPause);
      switch (action) {
        case lasergame::MenuAction::Disconnect:
          display.closeMenu();
          display.teamRequired = display.teamTimedOut = needTeamSelection = false;
          soundQueue.clear();
          deconnecter();
          break;
        case lasergame::MenuAction::BecomeMain:
          display.openPasscode(now);
          break;
        case lasergame::MenuAction::Volume:
          display.openVolume(volume, now);
          break;
        case lasergame::MenuAction::Start:
          if (fieldConsole.requestMatch("start").status == 202)
            display.closeMenu();
          else
            showError(F("Start blocked"), F("Check ready kits"));
          break;
        case lasergame::MenuAction::Stop:
          if (fieldConsole.requestMatch("stop").status == 202)
            display.closeMenu();
          else
            showError(F("Stop blocked"), F("Check Main/state"));
          break;
        case lasergame::MenuAction::Rules:
          chooseRules();
          break;
        case lasergame::MenuAction::Cheats:
          chooseCheats();
          break;
        case lasergame::MenuAction::Pause:
        case lasergame::MenuAction::Resume:
          if (setGlobalAdmin(action == lasergame::MenuAction::Pause, false))
            display.closeMenu();
          else
            showError(F("Pause blocked"), F("Check Main/state"));
          break;
        default:
          display.closeMenu();
          break;
      }
    }
  }
  syncDisplay(now);
  serviceDisplay();
  return true;
}

void serviceHomeSelfUpdate(){
  if(fieldConsole.homeSelfRequested&&!homeReceiver.active){
    auto* job=fieldConsole.homeSelfRequested;fieldConsole.homeSelfRequested=nullptr;
    if(fieldConsole.role.id!=player||job->image.packet.term!=fieldConsole.role.generation||started||connection.pairing||
       (fieldConsole.gameDescriptor.valid()&&!fieldConsole.gameDescriptor.ended)||fieldConsole.testController.mode.state.on()){
      fieldConsole.homeJobs.fail(*job);return;
    }
    const auto image=job->image;
    fieldConsole.end();esp_now_deinit();radio.ready=false;digitalWrite(laser,LOW);
    homeReceiver.begin(fieldConsole.role.id,image,"gun",player,led,showUploadProgress);
  }
}
bool serviceReceiverUpdate() {
  static bool shown = false;
  if (!homeReceiver.active) {
    shown = false;
    return false;
  }
  homeReceiver.service();
  if (homeReceiver.failed && homeReceiver.recoverable && !homeReceiver.committed &&
      !lasergame::storageGuard().failed) {
    homeReceiver.recoverable = false;  // One network recovery attempt, never another flash.
    const lasergame::Mac self(EEPROM.getConstDataPtr());
    for (auto& peer : connection.peers) {
      peer.online = peer.prepared = peer.commitReady = peer.committed = false;
      peer.challenge = peer.challengeStarted = 0;
    }
    connectedCibleAvant = connectedCibleArriere = false;
    if (radio.begin(self, OnDataRecv) && fieldConsole.resume(self)) {
      needRefreshAll = true;
      showError(F("Update failed"), F("Old code restored"));
      homeReceiver.active = false;
      shown = false;
      Serial.println(F("Update failed; previous firmware radio/API resumed without retry"));
    } else {
      radio.ready = false;
      fieldConsole.end();
    }
  }
  if (homeReceiver.failed && homeReceiver.active && !shown) {
    showError(F("Update failed"), F("USB repair needed"), true);
    shown = true;
  }
  if (homeReceiver.failed) serviceDisplay();
  delay(1);
  return true;
}

void loop() {
  serviceSetup(millis());
  serviceHomeSelfUpdate();
  if (serviceReceiverUpdate()) {
    triggerGate.block();
    return;
  }

  if (!radio.ready) {
    triggerGate.block();
    fieldConsole.serviceCommand(millis());
    usbConsole.service(fieldConsole);
    digitalWrite(laser, LOW);
    serviceDisplay();
    serviceSound();
    delay(4);
    return;
  }
  verifierConnexion();
  if (lasergame::storageGuard().failed) {
    triggerGate.block();
    radio.ready = false;
    digitalWrite(laser, LOW);
    showError(F("Storage error"), F("USB repair needed"), true);
    serviceDisplay();
    serviceSound();
    delay(4);
    return;
  }

  if (handleWakeHold() || handleDisconnectHold() || handleMainControls()) {
    triggerGate.block();
    digitalWrite(laser, LOW);
    serviceSound();
    delay(4);
    return;
  }
  const bool blocked = fieldConsole.lowPowerState.on || uiBlocksActions() || (started && gameState.blocked()) ||
                       fieldConsole.homeJobs.busy();
  digitalWrite(laser, !blocked && (!started || vivant) && (!started || connection.ready()) &&
                          checkButtonPressed(2));
  gererAttenteDeConnexion();
  const bool triggerDown = checkButtonPressed(1),
             reload = checkButtonPress(3) || checkButtonPress(0);
  const bool ammoAvailable = munitions > 0 || gameState.unlimited(fieldConsole.arena.rules());
  const bool repeat = fieldConsole.arena.rules().holdToFire()&&
      (testModeEnabled()||(started&&ammoAvailable&&!isReloading));
  const bool trigger = triggerGate.poll(
      triggerDown, !blocked && (!started || (vivant && connection.ready())), repeat);
  // Held firing uses the same physical interval and completed-transmission counter.
  if (!blocked && trigger &&
      lasergame::elapsed(
          millis(), timeLastShot,
          (!started&&!testModeEnabled()) || rapidFire ? uint32_t(lasergame::kFireFloorMs) : max(uint32_t(lasergame::kFireFloorMs), timeBetweenShots[0])))
    shoot();
  else if (!blocked && reload)
    startReload();
  serviceDisplay();
  serviceSound();
  delay(4);
}

void menuCode() {
  const uint32_t now = millis();
  display.tick(now);
  if (display.menu != lasergame::Menu41::Passcode) return;
  if (checkButtonPress(2)) display.appendCode(2, now);
  if (checkButtonPress(3)) display.appendCode(3, now);
  if (checkButtonPress(0)) display.appendCode(0, now);
  if (checkButtonPress(1)) {
    if (!display.matches(code, sizeof(code)))
      showError(F("Wrong code"), F("Try again"));
    else if(mainFrozen(now))
      showError(F("Main locked"),F("Stop game/update"));
    else if (!admin && !fieldConsole.role.claim(player))
      showError(F("Main rejected"), F("Check generation"));
    else {
      lasergame::saveRole(fieldConsole.role);
      if (fieldConsole.role.dirty)
        showError(F("Storage error"), F("Main not saved"), true);
      else {
        commitMainLease(mainLease410.tick(player,fieldConsole.role,millis(),false),millis());
        admin = mainLease410.selfReady(player,fieldConsole.role);
        display.openMenu(now);
        menuMain = fieldConsole.role.id;
        menuTerm = fieldConsole.role.generation;
      }
    }
    needRefreshAll = true;
  }
}

bool stopperPartie(uint32_t ticket,const lasergame::GameDescriptor* terminal) {
  const bool wasStarted=started;
  if(terminal&&(!terminal->valid()||!terminal->ended||terminal->match!=scores.match))return false;
  auto next=gameState;
  next.match=scores.match;next.started=started;next.alive=vivant;
  next.ammo=munitions;next.budget=respawnsRestants;next.cheats=0;next.stop();
  if(ticket>next.localRevision)next.localRevision=ticket;
  const bool nextAdmin=mainLease410.selfReady(player,fieldConsole.role);
  // Unknown clocks must still permit Stop; retain their prior CLK mirror
  // rather than inventing an epoch or a recovered duration.
  const bool clockCheckpoint=!scores.match||roundClock.epoch;
  const uint32_t now=millis();
  triggerGate.block();
  digitalWrite(laser, LOW);
  // Stage the same score/clock/legacy mirrors, stopped runtime and optional
  // terminal descriptor in one guarded checkpoint before publishing Stop.
  EEPROM.write(100,0);EEPROM.write(189,nextAdmin);
  EEPROM.write(190,0);EEPROM.write(191,0);EEPROM.write(192,0);
  EEPROM.write(230,lasergame::kScoreSchema);
  if(!scores.encodePersistent(EEPROM.getDataPtr(),EEPROM.length())||
     !scoreLedger.encodePersistent(EEPROM.getDataPtr(),EEPROM.length())||
     (clockCheckpoint&&!roundClock.encodePersistent(EEPROM.getDataPtr(),EEPROM.length(),scores.match))||
     !next.encode(EEPROM.getDataPtr(),EEPROM.length(),now)||
     (terminal&&!terminal->encode(EEPROM.getDataPtr(),EEPROM.length()))||!lasergame::commitStorage()){
    lasergame::storageGuard().failed=true;showError(F("Storage error"),F("Stop not saved"),true);return false;
  }
  const bool ending=terminal&&fieldConsole.gameDescriptor.valid()&&fieldConsole.gameDescriptor.same(*terminal)&&!fieldConsole.gameDescriptor.ended;
  gameState=next;started=false;isReloading=false;soundQueue.clear();
  admin=nextAdmin;invincible=munitions_illim=rapidFire=false;
  if(terminal){fieldConsole.gameDescriptor=*terminal;mainDescriptorSeen(terminal->id,terminal->match,true);
    if(ending&&terminal->allTeams)fieldConsole.captureResult(millis());}
  sendParametersCibles();
  if(wasStarted){display.beginResult(millis());queueSound(lasergame::SoundEvent::Stop);}
  needRefreshAll = true;
  return true;
}

void chooseCheats() {
  if (!admin) {
    showError(F("Main only"), F("Cheats rejected"));
    return;
  }
  display.openCheats(invincible, munitions_illim, rapidFire, millis());
  menuMain = fieldConsole.role.id;
  menuTerm = fieldConsole.role.generation;
  needRefreshAll = true;
}
