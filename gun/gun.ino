#include <Arduino.h>
#include <LiquidCrystal_I2C.h>
#include "SoftwareSerial.h"    // pour les communications series avec le DFplayer
#include <DFPlayerMini_Fast.h>  // bibliotheque pour le DFPlayer

#include <IRremoteESP8266.h>
#include <IRsend.h>
#include <EEPROM.h>
#include <ESP8266WiFi.h>
#define EEPROM_SIZE 768
#include <espnow.h>
#include <radio.h>
#include <connection.h>
#include <hits.h>
#include <game_validation.h>
#include <scoring.h>
#include <console.h>
#include <serial_console.h>
#include <maintenance.h>
#include <device_config.h>
#include <network_routes.h>
#include <relay_receiver.h>
#include <lcd41.h>
#include <sound_events.h>
#include <change_report.h>
#include <game_profile.h>
#include <settings_wire.h>
#include <score_ledger.h>
#include <report_schedule.h>

#define ledBlinkWainting 150
#define ledBlinkOneConnected 500

#define TIME_IMMUNE 200

const String softwareVersion = LASERGAME_FIRMWARE_VERSION;
const char imageIdentity[] = "LaserGame gun " LASERGAME_FIRMWARE_VERSION " protocol5";

// PINS DEFINITION
const uint8_t kIrLed = 12;    // D6
const uint8_t laser = 14;     // D5
const uint8_t led = 15;       // D8
const uint8_t buttons[] = {16, 2, 0}; // D0, D4, D3
const uint8_t df_player = 13; // D7
// D1 et D2 utilisés pour la liaison I2C avec l'écran
// Le dernier bouton est sur l'entrée analogique A0

// Parametres pour l'affichage et le son
const int lcdColumns = 16;
const int lcdRows = 2;
int volume = 22;
uint32_t timeLedLastUpdate = 0;
bool ledState = false;

// Définition des objets
IRsend irsend(kIrLed);  // Set the GPIO to be used to sending the message.
SoftwareSerial mySoftwareSerial(17,df_player); // RX, TX ( wemos D2,D8 ou 4,15 GPIO )  ou Tx,RX ( Dfplayer )
DFPlayerMini_Fast  myDFPlayer;  // init player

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
uint8_t role = 1; // 1 GUN Principal, 2 Secondaire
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
uint8_t r_nbMortsDefinitives = 255;
uint8_t r_viesMax = 1;
uint32_t r_timeGameDuration = 1200000;
uint8_t r_nbRespawns = 3;
bool light_on = true;


uint8_t nb_fois_pistolet_eteint = 0;

// ADMIN Mode
bool admin = false;
bool enteringCodeMenu = false;
bool inAdminMenu = false;
bool inCodeMenu = false;
uint8_t code[] = {2,2,2,3,0,3,2,0,3,3,2};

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
uint16_t noticeRevision41[9]={};
uint8_t irSequence41=0;
lasergame::Console fieldConsole;
lasergame::SerialConsole usbConsole;
lasergame::NetworkRoutes networkRoutes;
lasergame::EpochClock roundClock;
lasergame::RelayReceiver relayReceiver;
lasergame::UpdateMode updateMode;
lasergame::Mac savedTargets[2];
uint32_t savedCommitToken=0;
uint32_t lastTelemetry = 0;
bool servicingNetwork = false;
uint32_t lastService = 0, maxServiceGap = 0, lastCreditReport = 0;
uint8_t creditPlayer = 1;
lasergame::ReportSchedule<16> reports41;
lasergame::DisplayState41 display41;
lasergame::LcdDiff41 lcdDiff41;
lasergame::SoundTracks41 soundTracks41;
lasergame::SoundEvents41 soundQueue41;
bool needTeamSelection41=false;
uint8_t menuMain41=0;
uint32_t menuTerm41=0;
const char* playerName41(uint8_t id);
const char* teamName41(uint8_t id);
bool confirmTeam41(uint8_t team);
void getRules41(int32_t* values);
bool applyRules41(const int32_t* values);
bool applyCheats41(bool invincibleValue,bool unlimitedValue,bool rapidValue);
void queueSound41(lasergame::SoundEvent41 event,uint32_t key=0);
void combatNotice41(bool outgoing,bool killed,uint8_t side,uint8_t other,bool friendly=false);
void error41(const char* code,const char* text,bool unsafe=false);
void serviceDisplay41();
void serviceSound41();
void showUploadProgress(uint32_t done,uint32_t total);
void queueSound41(lasergame::SoundEvent41 event,uint32_t key) {soundQueue41.enqueue(event,millis(),key);}
void cancelSound41(lasergame::SoundEvent41 event) {soundQueue41.cancel(event);}
void error41(const char* code,const char* text,bool unsafe) {
  if(display41.error(code,text,millis(),unsafe)){if(unsafe)soundQueue41.clear();queueSound41(lasergame::SoundEvent41::Error);}
  needRefreshAll=true;
}
void combatNotice41(bool outgoing,bool killed,uint8_t side,uint8_t other,bool friendly) {
  display41.notice(outgoing,killed,side,other,friendly,millis());needRefreshAll=true;
}
void serviceSound41() {
  lasergame::SoundCommand41 command;
  if(soundQueue41.next(millis(),soundTracks41,command)) {
    if(command.filename)myDFPlayer.playFromMP3Folder(command.index);
    else myDFPlayer.play(command.index);
  }
}
bool applySoundMap41(uint8_t mode,const uint8_t* tracks) {
  if(mode>1 || !lasergame::SoundTracks41::permutation(tracks))return false;
  soundQueue41.clear();soundTracks41.replace(tracks);
  if(mode==1)soundTracks41.filenameMode(true);
  return true;
}
void drawFrame41(const lasergame::LcdFrame41& frame) {
  if(lcdDiff41.bankChanged(frame))for(uint8_t index=0;index<8;++index) {
    uint8_t glyph[8];lasergame::lcdGlyph41(frame.bank,index,glyph);lcd.createChar(index,glyph);
  }
  for(uint8_t row=0;row<2;++row) {
    uint8_t column=0;
    while(column<16) {
      if(!lcdDiff41.changed(frame,row,column)){++column;continue;}
      lcd.setCursor(column,row);
      do {lcd.write(uint8_t(frame.rows[row][column++]));}while(column<16 && lcdDiff41.changed(frame,row,column));
    }
  }
  lcdDiff41.remember(frame);
}
void initDisplay41() {display41.boot(millis());needTeamSelection41=!equipeChosen;lcdDiff41.invalidate();}
void pairingChanged41() {
  needTeamSelection41=true;
  if(display41.menu==lasergame::Menu41::Team)display41.closeMenu();
  display41.teamRequired=display41.teamTimedOut=false;
}
void syncDisplay41(uint32_t now) {
  display41.tick(now);
  if(equipeChosen && display41.teamRequired){display41.confirmTeam();needTeamSelection41=false;}
  if(display41.teamRequired && !connection.ready()) {
    if(display41.menu==lasergame::Menu41::Team)display41.closeMenu();
    display41.teamRequired=display41.teamTimedOut=false;needTeamSelection41=true;
  }
  if(needTeamSelection41 && connection.ready() && !started && display41.menu==lasergame::Menu41::Closed && !display41.holdActive) {
    display41.requestTeam(teamId,now);needTeamSelection41=false;
  }
  inCodeMenu=display41.menu==lasergame::Menu41::Passcode;
  inAdminMenu=display41.menu!=lasergame::Menu41::Closed && display41.menu!=lasergame::Menu41::Team && !inCodeMenu;
  enteringCodeMenu=display41.holdActive;
}
bool uiBlocksActions41() {syncDisplay41(millis());return display41.blocksActions(millis());}
bool blueButtonPressed() {
  static bool pressed=false;static uint32_t sampledAt=0;
  const uint32_t now=millis();
  if(lasergame::elapsed(now,sampledAt,20)) {pressed=analogRead(A0)>=100;sampledAt=now;}
  return pressed;
}
void enterRequestedMaintenance() {
  if (!updateMode.ready(millis())) return;
  updateMode.pending = false;
  fieldConsole.end();
  esp_now_deinit(); radio.ready = false;
  digitalWrite(laser, LOW);
  maintenanceMode = true;
  maintenance.begin("gun",player,uint8_t(updateMode.token),fieldConsole.role.id,radio.channel);
  lcd.clear(); lcd.print("WiFi maintenance");
}

void persistScores() {
  EEPROM.put(101, scores);
  EEPROM.write(230, lasergame::kScoreSchema);
  scoreLedger41.encodePersistent(EEPROM.getDataPtr(),EEPROM.length());
  roundClock.encodePersistent(EEPROM.getDataPtr(),EEPROM.length(),scores.match);
}

void deconnecter();
void publish(Packet packet);
#include "runtime41.h"

void publish(Packet packet) {
  packet.inSession(packet.idMessage==lasergame::Capabilities?fieldConsole.role.id:scores.match);
  const auto self = lasergame::Mac(addressSelf);
  if (packet.idMessage!=lasergame::RulesStatus && packet.idMessage!=lasergame::RoundClock &&
      packet.idMessage!=lasergame::GunDetails) packet.term=fieldConsole.role.generation;
  fieldConsole.observe({self, packet}, millis());
  radio.broadcast(packet);
}


void OnDataRecv(uint8_t* mac, uint8_t* data, uint8_t len) {
  radio.receive(mac, data, len);
}

void deconnecter() {
  if (started) stopperPartie();
  hitReceiver = lasergame::HitReceiver();
  connection.unpair();
  for (int i = 0; i < 6; ++i) {
    EEPROM.write(6 + i, 0);
    EEPROM.write(12 + i, 0);
    addressCibleAvant[i] = addressCibleArriere[i] = 0;
  }
  uint8_t record[6];lasergame::encodeGunCommit(0,record);
  for(uint8_t i=0;i<6;++i)EEPROM.write(18+i,record[i]);
  EEPROM.write(624,0);
  if(!lasergame::commitStorage()){error41("Storage error","Disconnect failed",true);return;}
  savedCommitToken=0;
  radio.flush(connection.out);
  savedTargets[0] = savedTargets[1] = lasergame::Mac();
  connectedCibleAvant = connectedCibleArriere = false;
  equipeChosen = false;
  needRefreshAll = true;
}

bool saveCommittedKit() {
  if(!connection.cacheCommitted) return true;
  const bool changed=savedTargets[0]!=connection.peers[0].mac || savedTargets[1]!=connection.peers[1].mac || savedCommitToken!=connection.commitToken;
  if(!changed) return true;
  for(uint8_t slot=0;slot<2;++slot)
    for(uint8_t i=0;i<6;++i)EEPROM.write(6+slot*6+i,connection.peers[slot].mac.bytes[i]);
  uint8_t record[6];lasergame::encodeGunCommit(connection.commitToken,record);
  for(uint8_t i=0;i<6;++i)EEPROM.write(18+i,record[i]);
  if(!lasergame::commitStorage()) {radio.ready=false;connection.out.count=0;error41("Storage error","Kit not saved",true);return false;}
  savedTargets[0]=connection.peers[0].mac;savedTargets[1]=connection.peers[1].mac;savedCommitToken=connection.commitToken;
  return true;
}

void handleGameMessage(const lasergame::Received& event) {
  const Packet previous = myData;
  myData = event.packet;
  const uint8_t id = myData.idMessage;
  if (myData.reserved[0]!=lasergame::kProtocolVersion ||
      (lasergame::isControl(id) && (!fieldConsole.role.controls(event.from,myData) ||
       !lasergame::validControl(event.from,lasergame::gunMac(fieldConsole.role.id),myData)))) { myData = previous; return; }
  if (started && id>=lasergame::Respawns && id<=lasergame::LightsRule) { myData=previous; return; }

  // A separate local packet prevents nested game sends from corrupting radio state.
  handleValidatedGameMessage(event);
  myData = previous;
}

void handleValidatedGameMessage(const lasergame::Received& event) {
  if (myData.idMessage==lasergame::RelayUpdate) {
    if (!fieldConsole.role.controls(event.from,myData) || started || !lasergame::passwordConfigured() ||
        !myData.value || myData.value>0xffffff) return;
    if (player==fieldConsole.role.id) { fieldConsole.relaySelf=true; return; }
    if(uint8_t(myData.value)<20 || uint8_t(myData.value)>51)return;
    lasergame::saveRole(fieldConsole.role);if(fieldConsole.role.dirty)return;
    fieldConsole.end(); esp_now_deinit(); radio.ready=false; digitalWrite(laser,LOW);
    relayReceiver.begin(fieldConsole.role.id,radio.channel,myData.value,"gun",player,led,showUploadProgress);
    lcd.clear(); lcd.print("Updating"); return;
  }
  if (myData.idMessage==lasergame::TeamConfig) {
    if (started) return;
    uint8_t color,team;bool friendly,confirmed;
    if(lasergame::decodeTeamConfig41(myData.value,team,color,friendly,confirmed))setLocalTeam41(team,confirmed);
    return;
  }
  if(myData.idMessage==lasergame::DisconnectKit){deconnecter();return;}
  if(myData.idMessage==lasergame::CheatsConfig) {
    EEPROM.write(190,myData.value&1?1:0);EEPROM.write(191,myData.value&2?1:0);EEPROM.write(192,myData.value&4?1:0);
    if(!lasergame::commitStorage()){error41("Storage error","Cheats blocked",true);return;}
    invincible=myData.value&1;munitions_illim=myData.value&2;rapidFire=myData.value&4;return;
  }
  if(myData.idMessage==lasergame::ClockAdjustment) {
    if(started&&roundClock.adjustment(event.from,myData,fieldConsole.role.id,fieldConsole.role.generation,scores.match,millis())) {
      persistScores();if(!lasergame::commitStorage())error41("Storage error","Clock blocked",true);
    }
    return;
  }
  if(myData.idMessage==lasergame::BaseReturn) {
    if(myData.session()!=scores.match || !lasergame::baseReturnIndex(myData.value,nb_fois_pistolet_eteint) || !lasergame::baseReturnAllowed(started,vivant,connection.ready(),roundClock.known,
        respawnsRestants,nb_fois_pistolet_eteint,r_nbMortsDefinitives)) return;
    ++nb_fois_pistolet_eteint;vivant=true;vie=r_viesMax;respawnsRestants=r_nbRespawns;
    munitions=munitionsMax[weapon];isReloading=false;
    isImmune=true;timeStartedBeingImmune=millis();
    EEPROM.write(198,vie);EEPROM.write(199,respawnsRestants);EEPROM.write(200,nb_fois_pistolet_eteint);
    if(!lasergame::commitStorage()){error41("Storage error","Return blocked",true);return;}
    queueSound41(lasergame::SoundEvent41::Respawn);sendParametersCibles();needRefreshAll=true;return;
  }
  if (myData.idMessage == lasergame::EnterMaintenance) {
    if (!fieldConsole.role.controls(event.from,myData)) return;
    updateMode.owner=lasergame::gunMac(fieldConsole.role.id);
    const uint8_t reply = updateMode.receive(event.from, myData, started, lasergame::passwordConfigured(), millis());
    if (reply) {
      const Packet ack(lasergame::MaintenanceReply, lasergame::updateReply(myData.value, reply));
      publish(ack);
    }
  }
  else if(myData.idMessage == 10) { // On est touché
    lasergame::Shot shot;
    uint8_t target;
    const int slot = connection.slot(event.from);
    if (slot < 0 || !connection.peers[slot].online ||
        !connection.ready() || !lasergame::decodeHit(myData.value, shot, target) || target != slot + 1 || myData.term>255) return;
    Packet ack(lasergame::HitAck,myData.value);ack.term=myData.term;radio.send(event.from,ack);
    if(!started||!vivant||invincible||shot.player==player||(!r_friendlyFire&&teamId&&shot.team==teamId)||
       !hitReceiver.first(slot,myData.value,myData.term,millis())||!shotDedup41.first(shot.player,shot.sequence,millis())||
       (isImmune&&!lasergame::elapsed(millis(),timeStartedBeingImmune,TIME_IMMUNE)))return;
    const bool killing=vie<=1,friendly=teamId&&shot.team==teamId;
    if(!scoreLedger41.award(shot.player,target,killing,friendly,fieldConsole.arena.rules())) {
      error41("Score limit","Event rejected");return;
    }
    estTouche(shot.player,shot.weapon,shot.role,target,shot.team);
    if(lasergame::storageGuard().failed)return;
    Packet credit;if(scoreLedger41.credit(shot.player,credit))radio.send(lasergame::gunMac(shot.player),credit);
    lasergame::AcceptedNoticeValue notice;
    notice.shooter=shot.player;notice.victim=player;notice.position=target;notice.sequence=shot.sequence;
    notice.killing=killing;notice.friendly=friendly;notice.revision=scoreLedger41.given(shot.player).revision;
    Packet report;if(lasergame::encodeAcceptedNotice(notice,scores.match,report))radio.send(lasergame::gunMac(shot.player),report);
  }

  else if(myData.idMessage==lasergame::EarnedCredit) {
    if(lasergame::isGun(event.from)&&event.from!=lasergame::Mac(addressSelf)&&scoreLedger41.receive(event.from.bytes[5],player,myData)) {
      persistScores();if(!lasergame::commitStorage())error41("Storage error","Score blocked",true);
    }
  }
  else if(myData.idMessage==lasergame::AcceptedNotice) {
    lasergame::AcceptedNoticeValue notice;
    if(!started||!lasergame::decodeAcceptedNotice(event.from,myData,scores.match,notice)||notice.shooter!=player||
       notice.revision<=noticeRevision41[notice.victim-1]||notice.revision<scoreLedger41.receivedRevision(notice.victim))return;
    noticeRevision41[notice.victim-1]=notice.revision;
    queueSound41(notice.friendly?lasergame::SoundEvent41::FriendlyConfirmed:lasergame::SoundEvent41::HitConfirmed,
      uint32_t(notice.victim)<<16|notice.revision);
    combatNotice41(true,notice.killing,notice.position,notice.victim,notice.friendly);
  }

  else if (myData.idMessage == lasergame::Game) {
    if (updateMode.pending && myData.value == 1) return;
    if (!lasergame::validGamePacket(myData, scores.match)) return;
    if (!started && myData.value == 1 && connection.ready() && equipeChosen && fieldConsole.readyToStart41(player,millis())) startGame(myData.session());
    else if (started && myData.value == 2 && myData.session() == scores.match) stopperPartie();
  }
  else if (myData.idMessage == lasergame::KillCredit) {
    if (!lasergame::isGun(event.from) || event.from == lasergame::Mac(addressSelf)) return;
    const uint8_t victim = event.from.bytes[5];
    if (scores.receive(victim, myData)) {
      persistScores(); lasergame::commitStorage();
      needRefreshScore = true;
    }
  }

  else if (myData.idMessage == 40) { // changement du nombre de vie max
    if (r_nbRespawns == myData.value) return;
    r_nbRespawns = myData.value;
    respawnsRestants = r_nbRespawns;
    EEPROM.write(193, r_nbRespawns);
    lasergame::commitStorage();
  }

  else if (myData.idMessage == 41) { // changement du nombre de morts
    if (r_nbMortsDefinitives == myData.value) return;
    r_nbMortsDefinitives = myData.value;
    EEPROM.write(194, r_nbMortsDefinitives);
    lasergame::commitStorage();
  }

  else if (myData.idMessage == 42) { // changement du temps de respawn
    if (r_timeRespawn == myData.value * 1000) return;
    r_timeRespawn = myData.value * 1000;
    EEPROM.write(195, uint8_t((float)(r_timeRespawn/1000.0)));
    lasergame::commitStorage();
  }

  else if (myData.idMessage == 43) { // changement du temps de jeu
    if (r_timeGameDuration == myData.value * 60000) return;
    r_timeGameDuration = 60000*myData.value;
    EEPROM.write(196, uint8_t((float)(r_timeGameDuration/60000.0)));
    lasergame::commitStorage();
  }

  else if (myData.idMessage == 44) { // changement de si le gilet s'allume ou non
    if (light_on == bool(myData.value)) return;
    if(myData.value == 1) {
      light_on = true;
      EEPROM.write(197, 1);
    }
    else {
      light_on = false;
      EEPROM.write(197, 0);
  }
    sendParametersCibles();
    EEPROM.write(231,light_on?1:0);
    lasergame::commitStorage();
  }

  else if (myData.idMessage == 60) { // DOOM : tous les adversaires meurent
    if(myData.value != hue) { // Si on ets pas dans la bonne équipe on meurt
      vivant = false;
      vie = 0;
      respawnsRestants = 0;
      nb_fois_pistolet_eteint = r_nbMortsDefinitives;

      sendParametersCibles();

      scores.died(0, false);
      persistScores();

       EEPROM.write(198,vie);
       EEPROM.write(199,respawnsRestants);
       EEPROM.write(200,nb_fois_pistolet_eteint);
       lasergame::commitStorage();
       queueSound41(lasergame::SoundEvent41::Out);
       needRefreshAll = true;
    }
  }
}

void startGame(uint16_t match) {
  if (!match || maintenanceMode || updateMode.pending || fieldConsole.cache.busy() ||
      (fieldConsole.relayToken && fieldConsole.relayState<4) || started || !equipeChosen || !connection.ready()) return;
  if(scores.match==match)return; // A duplicate/old start cannot resurrect a stopped round.
  scores.reset(match);scoreLedger41.reset(match);shotDedup41.reset();memset(noticeRevision41,0,sizeof(noticeRevision41));
  fieldConsole.lastMatch = match;
  if (!usbConsole.writing()) Serial.printf("Match %04x started\n", match);
  display41.closeMenu();display41.teamRequired=false;
  inAdminMenu=inCodeMenu=enteringCodeMenu=false;
  nb_fois_pistolet_eteint=0;respawnsRestants=r_nbRespawns;vie=r_viesMax;
  started=vivant=true;timeGameStarted=millis();roundClock.start(r_timeGameDuration,millis());
  isReloading=isImmune=false;munitions=munitionsMax[0];weapon=0;
  EEPROM.write(100,1);EEPROM.write(198,vie);EEPROM.write(199,respawnsRestants);EEPROM.write(200,0);
  persistScores();
  if(!lasergame::commitStorage()){error41("Storage error","Start blocked",true);return;}
  soundQueue41=lasergame::SoundEvents41();queueSound41(lasergame::SoundEvent41::Start);
  needRefreshAll=true;sendParametersCibles();
}

void recupererParametres() {

  // ADMIN rights
   admin = player==fieldConsole.role.id;

   // Cheats
   invincible = EEPROM.read(190) == 1;
   munitions_illim = EEPROM.read(191) == 1;
   if(munitions_illim) munitions = munitionsMax[weapon];
   rapidFire = EEPROM.read(192) == 1;

  // Regles
  light_on = (EEPROM.read(197) != 0);
  bool erased = true;
  for (int i = 193; i <= 197; ++i) erased = erased && EEPROM.read(i) == 255;
  r_timeGameDuration = erased ? 1200000 : 60000UL * EEPROM.read(196);
  r_timeRespawn = erased ? 8000 : 1000UL * EEPROM.read(195);
  r_nbMortsDefinitives = erased ? 255 : EEPROM.read(194);
  r_nbRespawns = erased ? 3 : EEPROM.read(193);

  if(connectedCibleAvant or connectedCibleArriere)
    sendParametersCibles();
}

void init_lcd() {
  lcd.init();
  lcd.backlight();
  lcd.setCursor(0, 0);
  lcd.print("Laser Game");
}

void init_df_player() {
  mySoftwareSerial.begin(9600);
  myDFPlayer.begin(mySoftwareSerial);
  myDFPlayer.volume(volume);
  uint8_t tracks[28];for(uint8_t i=0;i<28;++i)tracks[i]=EEPROM.read(201+i);
  const uint8_t savedMode=EEPROM.read(229),mode=savedMode==255?0:savedMode;
  if(!soundTracks41.load(tracks) || mode>1){soundTracks41.valid=false;error41("AudioError","Check SD mapping");}
  else if(mode==1)soundTracks41.filenameMode(true);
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
    player = 1; // Safe indexing; provisioning is required before radio use.
    lcd.clear();
    lcd.print("Provision gun");
  }
  hue = EEPROM.read(99);
  const uint8_t savedTeam=EEPROM.read(249);
  teamId=savedTeam==255 ? hue/32 : savedTeam&7;
  r_friendlyFire=savedTeam==255 ? true : bool(savedTeam&8);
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
    EEPROM.get(101, saved);
    if (saved.valid()) { scores = saved; fieldConsole.lastMatch = saved.match; }
  }
  recupererParametres();
}

void define_pins() {
  pinMode(laser, OUTPUT);
  pinMode(buttons[0], INPUT);
  pinMode(buttons[1], INPUT_PULLUP);
  pinMode(buttons[2], INPUT_PULLUP);
  pinMode(led, OUTPUT);
}

void init_player() {
  respawnsRestants = started ? EEPROM.read(199) : r_nbRespawns;
  vie = started ? min(int(EEPROM.read(198)), int(r_viesMax)) : r_viesMax;
  nb_fois_pistolet_eteint = started ? EEPROM.read(200) : 0;
  // A reboot preserves health/returns. Countdown stays unknown until a live
  // participant in this match supplies it; do not start a fresh full-duration game.
  munitions = started && !munitions_illim ? 0 : munitionsMax[weapon];
  vivant = vie > 0;
  timeDeath = timeGameStarted = millis();
}

void setup() {
  EEPROM.begin(EEPROM_SIZE);
  // A maximum LG1 request exceeds the core's default 256-byte RX buffer.
  Serial.setRxBufferSize(1024);
  Serial.begin(115200);
  define_pins();
  irsend.begin();
  init_lcd();
  if(!lasergame::recoverStorage()){error41("Storage error","USB repair needed",true);return;}
  // Maintenance is requested through the console; normal boots start gameplay
  // networking directly. USB remains the recovery path if radio is unavailable.
  init_wifi();
  init_df_player();
  init_data();
  if(!radio.ready) {error41("Config/RF error","USB repair needed",true);return;}
  const bool extensionAbsent=lasergame::ArenaSettings::persistentAbsent(EEPROM.getConstDataPtr(),EEPROM.length());
  if(!loadExtension41()){radio.ready=false;error41("Profile error","USB repair needed",true);return;}
  if(extensionAbsent&&started){started=false;EEPROM.write(100,0);}
  uint8_t kindRecord[8];for(uint8_t i=0;i<8;++i)kindRecord[i]=EEPROM.read(240+i);
  const bool migrating=lasergame::identityAbsent(kindRecord);
  if(migrating && started) {
    // An old-protocol round cannot resume on v5. Keep identity, kit, rules,
    // health and score storage; only release its incompatible running flag.
    started=false;EEPROM.write(100,0);
    Serial.println("Legacy round stopped for protocol migration");
  }
  uint8_t commitRecord[6];for(uint8_t i=0;i<6;++i)commitRecord[i]=EEPROM.read(18+i);
  if(migrating) {
    lasergame::encodeGunCommit(0,commitRecord);
    for(uint8_t i=0;i<6;++i)EEPROM.write(18+i,commitRecord[i]);
  }
  // Kind and pairing metadata must become durable in the same checkpoint.
  if (!lasergame::migrateIdentity(lasergame::Mac(addressSelf),lasergame::GunKind)) {
    radio.ready=false;error41("Identity error","USB repair needed",true);return;
  }
  if(extensionAbsent&&!lasergame::commitStorage()){radio.ready=false;error41("Storage error","Migration failed",true);return;}
  if(!lasergame::decodeGunCommit(commitRecord,savedCommitToken)) {radio.ready=false;error41("Pair data error","USB repair needed",true);return;}
  connection.restoreCommitToken(savedCommitToken);
  lasergame::loadRole(fieldConsole.role); lasergame::saveRole(fieldConsole.role);
  if(lasergame::storageGuard().failed){radio.ready=false;error41("Storage error","USB repair needed",true);return;}
  admin=player==fieldConsole.role.id;
  if(extensionAbsent&&admin) {
    // Canonical Main revisions supersede independently imported legacy rules.
    auto next=fieldConsole.arena;uint8_t bytes[96];
    for(uint8_t kind=1;kind<=3;++kind){const auto dataset=lasergame::SettingsDataset(kind);
      next.encodeDataset(dataset,bytes,sizeof(bytes));next.apply(dataset,bytes,lasergame::settingsSize41(dataset),2);}
    if(!saveArena41(next)){radio.ready=false;return;}
  }
  init_player();
  fieldConsole.beginLocal(lasergame::Mac(addressSelf));
  fieldConsole.commandHandler41=handleCommand41;fieldConsole.commandError41=commandError41;
  fieldConsole.commandRadio41(radio);
  Serial.printf("%s ID=%u main=%u\n",imageIdentity,player,fieldConsole.role.id);
  if (radio.ready) fieldConsole.begin(lasergame::Mac(addressSelf));
  networkRoutes.begin(player);
  initDisplay41();
  reports41.begin(player,millis());
}

void sendParametersCibles() {
  connection.state = lasergame::targetState(hue, equipeChosen, vivant, started, light_on, teamId);
  for (auto& peer : connection.peers) peer.lastPing = millis() - lasergame::kHeartbeatMs;
}

void chooseRules() {
  if(!admin){error41("Main only","Rules rejected");return;}
  int32_t values[lasergame::DisplayState41::ruleCount];getRules41(values);
  if(!display41.openRules(values,millis())){error41("Rule error","Invalid settings");return;}
  menuMain41=fieldConsole.role.id;menuTerm41=fieldConsole.role.generation;needRefreshAll=true;
}

bool checkButtonPressed(int i) {
  if (i < 0 || i >= 4) return false;

  bool state = false;

  if(i == 0)
    state = blueButtonPressed();
  else if (i == 1)
    state = digitalRead(buttons[i-1]);
  else if (i < 4)
    state = not(digitalRead(buttons[i-1]));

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
  if(isReloading || !started || !vivant || !connection.ready() || uiBlocksActions41())
    return;

  isReloading = true;
  timeStartedReloading = millis();
  queueSound41(lasergame::SoundEvent41::Reload);
}

void finishReload() {
  if(not(isReloading))
    return;

  isReloading = false;
  cancelSound41(lasergame::SoundEvent41::Reload);
  munitions = munitionsMax[weapon];
  needRefreshMunitions = true;
}

void shoot() {
  if(uiBlocksActions41() || (started && (!connection.ready() || !vivant)))return;
  if (!started) {
    connection.requestPairing(millis());
    queueSound41(lasergame::SoundEvent41::Shot);
    irsend.sendNEC(lasergame::encodeShot(player,0,role,teamId,radio.channel,irSequence41++&15));
    timeLastShot = millis();
    return; // Pairing sounds like a shot, but consumes no ammunition.
  }
  isReloading = false;
  cancelSound41(lasergame::SoundEvent41::Reload);
  timeLastShot = millis();

  if(munitions > 0 || munitions_illim) {
      if(!(munitions_illim)) munitions -= 1;
      queueSound41(lasergame::SoundEvent41::Shot);
      irsend.sendNEC(lasergame::encodeShot(player,1,role,teamId,0,irSequence41++&15));
      needRefreshMunitions = true;
  }
  else {
    queueSound41(lasergame::SoundEvent41::Empty);
  }
}

void estTouche(uint8_t playerShoot, uint8_t weaponShoot, uint8_t roleShoot, uint8_t typeCibleShoot, uint8_t equipeShoot) {
  if(playerShoot < 1 || playerShoot > lasergame::kPlayers || weaponShoot < 1 || weaponShoot > 3 || roleShoot < 1 || roleShoot > 2 || typeCibleShoot < 1 || typeCibleShoot > 2 || equipeShoot > 7) return;
  if(not(vivant))
    return;

  if(not(started))
    return;

  if(player != playerShoot) { // Si on ne s'est pas tiré dessus
    // On enregistre l'equipe du joueur

    // Si on a été touché par un allié mais que on a pas friendlyFire d'activé, le tir n'est pas comptabilisé

    if (!r_friendlyFire && teamId && equipeShoot == teamId) return;

    // On gere l'immunité (pour ne pas perdre toutes ses vies d un coup)
    if(isImmune) {
      if(lasergame::elapsed(millis(),timeStartedBeingImmune,TIME_IMMUNE))
        isImmune = false;
    }
    if(isImmune)
      return;

    // pour regen plus tard
    timeLastBeingSemiShot = millis();

    int viePrevInt = int(vie);

      vie -= 1;

    if((vie > 0) and (vie < viePrevInt)) // On perd au moins une vie mais on est pas mort
      perdreUneVie(playerShoot, typeCibleShoot, (teamId && equipeShoot == teamId));
    else if(vie <= 0) // On est mort
      mourir(playerShoot, typeCibleShoot, (teamId && equipeShoot == teamId), roleShoot);
  }
  else if (!usbConsole.writing())
    Serial.println("Tir sur soi meme");
}

void perdreUneVie(uint8_t playerShoot, uint8_t typeCibleShoot, bool shooterAllie) {
  // Front/back duplicate shots are handled by sequence deduplication, not a
  // damage cooldown that would silently discard legitimate fast shots.
  EEPROM.write(199,respawnsRestants);
  EEPROM.write(198,vie);
  persistScores();if(!lasergame::commitStorage()){error41("Storage error","Hit not saved",true);return;}

  // Musique
  queueSound41(lasergame::SoundEvent41::Damage);
  combatNotice41(false,false,typeCibleShoot,playerShoot,shooterAllie);
}

void mourir(uint8_t playerShoot, uint8_t typeCibleShoot, bool shooterAllie, uint8_t roleShoot) {
  scores.died(playerShoot, shooterAllie);
  if(!scoreLedger41.death(shooterAllie))error41("Score limit","Total unchanged");
  needRefreshScore = needRefreshAll = true;

  // pour l'état du joueur
  isReloading = false;
  vie = 0;
  vivant = false;
  timeDeath = millis();
  soundQueue41.clear();persistScores();

  // La musique
  if (respawnsRestants > 0) {
    queueSound41(lasergame::SoundEvent41::Death);
    EEPROM.write(198,0);
    if(!lasergame::commitStorage()){error41("Storage error","Death not saved",true);return;}
  }
  else {
    queueSound41(lasergame::SoundEvent41::Out);
    EEPROM.write(199,0);
    EEPROM.write(198,0);
    if(!lasergame::commitStorage()){error41("Storage error","Death not saved",true);return;}
  }

  sendParametersCibles();
  combatNotice41(false,true,typeCibleShoot,playerShoot,shooterAllie);
}

void revivre() {
  if(started&&!vivant&&respawnsRestants > 0) {
    queueSound41(lasergame::SoundEvent41::Respawn);


    vivant = true;
    isImmune = true;
    timeStartedBeingImmune = millis();
    respawnsRestants -= 1;
    vie = r_viesMax;
    munitions = munitionsMax[weapon];
    sendParametersCibles();
    needRefreshAll = true;

    EEPROM.write(199,respawnsRestants);
    EEPROM.write(198,vie);
    lasergame::commitStorage();
  }
}

void gererAttenteDeConnexion() {
  if (connection.ready()) ledState = true;
  else if (connectedCibleAvant || connectedCibleArriere) {
    if (lasergame::elapsed(millis(), timeLedLastUpdate, ledBlinkOneConnected)) {
      ledState = !ledState;
      timeLedLastUpdate = millis();
    }
  } else ledState = false;
  digitalWrite(led, ledState);
}

void affichage() {
  const uint32_t now=millis();
  syncDisplay41(now);
  lasergame::DisplayView41 view;
  view.gun=player;view.main=fieldConsole.role.id;view.team=teamId;
  view.name=playerName41(player);view.teamName=teamName41(display41.teamRequired?display41.teamDraft:teamId);
  view.otherName=playerName41(display41.noticeOther);
  view.playing=started;view.front=connectedCibleAvant;view.back=connectedCibleArriere;
  view.frontId=savedTargets[0].bytes[5];view.backId=savedTargets[1].bytes[5];
  view.clockKnown=roundClock.known;view.remainingMs=roundClock.left(now);view.untimed=!roundClock.timed;
  view.ammo=uint8_t(max(0,min(99,munitions)));view.capacity=uint8_t(max(1,min(99,munitionsMax[weapon])));
  view.health=uint8_t(max(0,min(9,vie)));view.respawns=max(0,respawnsRestants);view.score=scoreLedger41.points();
  view.alive=vivant;view.reloading=isReloading;
  const uint32_t duration=isReloading?timeReload[weapon]:r_timeRespawn;
  const uint32_t age=now-(isReloading?timeStartedReloading:timeDeath);
  view.actionMs=age>=duration?0:duration-age;view.actionTotalMs=duration;
  view.home=WiFi.status()==WL_CONNECTED;
  const WiFiMode_t mode=WiFi.getMode();view.ap=mode==WIFI_AP || mode==WIFI_AP_STA;
  view.mainLink=networkRoutes.mainFresh(fieldConsole.role,now);
  const bool cache=fieldConsole.cache.busy();
  view.transfer=cache || (fieldConsole.relayToken && fieldConsole.relayState>=1 && fieldConsole.relayState<=3 && !fieldConsole.relaySelf);
  char transferTitle[17]={};
  if(view.transfer) {
    view.transferTotal=cache?fieldConsole.cache.expected:fieldConsole.relayBytes;
    view.transferDone=cache?fieldConsole.cache.received:fieldConsole.relayTransferred;
    if(cache)snprintf(transferTitle,sizeof(transferTitle),"Receive");
    else snprintf(transferTitle,sizeof(transferTitle),"%s %c%u",fieldConsole.relayState==3?"Reboot":fieldConsole.relayState==1?"Wait":"Send",lasergame::isGun(fieldConsole.relayDevice)?'G':'T',fieldConsole.relayDevice.bytes[5]);
    view.transferTitle=transferTitle;
  }
  drawFrame41(lasergame::formatLcd41(display41,view,now));
  needRefreshAll=needRefreshScore=needRefreshWeapon=needRefreshMunitions=false;
}
void serviceDisplay41() {affichage();}

void verifierConnexion() {
  if(lasergame::storageGuard().failed){radio.ready=false;digitalWrite(laser,LOW);return;}
  if (maintenanceMode) { maintenance.handle(); return; }
  if (servicingNetwork) return;
  if (!radio.ready) return;
  servicingNetwork = true;
  fieldConsole.cache.service();
  fieldConsole.serviceHttpWrites();
  usbConsole.service(fieldConsole);
  // Preserve menu/broadcast payloads while handling incoming game events.
  const Packet previous = myData;
  const uint32_t now = millis();
  Packet failureReport;
  if(relayReceiver.nextFailureReport(now,failureReport))radio.send(lasergame::gunMac(fieldConsole.role.id),failureReport);
  const uint8_t previousChannel=radio.channel;
  networkRoutes.service(radio,fieldConsole.role,started || connection.pairing || (fieldConsole.relayToken && fieldConsole.relayState<4) || fieldConsole.cache.busy());
  if(previousChannel!=radio.channel) {
    for(auto& peer:connection.peers){peer.online=peer.prepared=peer.commitReady=peer.committed=false;peer.challenge=peer.challengeStarted=0;}
    connectedCibleAvant=connectedCibleArriere=false;
    for(auto& device:fieldConsole.fleet.devices)if(device.seen&&device.mac!=lasergame::Mac(addressSelf)) {
      device.lastSeen=now-4000;device.hasStatus=device.hasClock=device.hasAction=false;
    }
  }
  fieldConsole.networkBusy=networkRoutes.scanning;
  fieldConsole.mainReady=!networkRoutes.scanning && lasergame::elapsed(now,radio.tunedAt,1500);
  fieldConsole.serviceRelay(now);
  admin=player==fieldConsole.role.id;
  if (fieldConsole.role.dirty) { lasergame::saveRole(fieldConsole.role); Packet claim(lasergame::MainClaim,fieldConsole.role.id); claim.term=fieldConsole.role.generation; radio.broadcast(claim); }
  if (started && roundClock.expired(now)) stopperPartie();
  if (started && !vivant && lasergame::elapsed(now,timeDeath,r_timeRespawn)) revivre();
  if (isReloading && lasergame::elapsed(now,timeStartedReloading,timeReload[weapon])) finishReload();
  if(lasergame::storageGuard().failed){radio.ready=false;connection.out.count=0;servicingNetwork=false;error41("Storage error","Game state blocked",true);return;}
  if (lastService) maxServiceGap = max(maxServiceGap, uint32_t(now - lastService));
  lastService = now;
  lasergame::Received event;
  uint8_t processed = 0;
  while (processed++ < 16 && radio.pop(event)) {
    fieldConsole.observe(event, now);
    if (!fieldConsole.cache.busy() && !(fieldConsole.relayToken && fieldConsole.relayState<4) &&
        event.packet.idMessage==lasergame::MainClaim && lasergame::isGun(event.from) &&
        event.packet.reserved[0]==lasergame::kProtocolVersion && event.packet.value>=1 && event.packet.value<=9) {
      fieldConsole.role.accept(uint8_t(event.packet.value),event.packet.term);
    }
    networkRoutes.observeMain(event.from,event.packet,fieldConsole.role,now);
    admin=player==fieldConsole.role.id;
    observeSettings41(event,now);
    fieldConsole.observeCommand41(event,now);
    fieldConsole.forwarded(event,now);
    const auto* clockPeer=fieldConsole.fleet.find(event.from);
    if (started && lasergame::isGun(event.from) && event.from!=lasergame::Mac(addressSelf) && clockPeer &&
        clockPeer->statusFresh(now) && (clockPeer->status&(1<<10)) && clockPeer->match==scores.match && clockPeer->hasRules &&
        clockPeer->firmware>=lasergame::kFirmwareCode) {
      const uint8_t previousEpoch=roundClock.epoch;
      if(roundClock.resync(scores.match,event.packet,now,roundClock.timed)&&previousEpoch!=roundClock.epoch) {
        persistScores();lasergame::commitStorage();
      }
    }
    const uint32_t previousPair = connection.pairRevision;
    const bool previousOnline[2]={connection.peers[0].online,connection.peers[1].online};
    connection.receive(event.from, event.packet, now);
    for(uint8_t slot=0;slot<2;++slot)if(!previousOnline[slot]&&connection.peers[slot].online) {
      // A revalidated target may have restarted its eight-bit delivery counter.
      hitReceiver.seen[slot]=false;hitReceiver.sequences[slot]=0;
    }
    if (previousPair != connection.pairRevision) {
      hitReceiver = lasergame::HitReceiver();
      if(!started) {setLocalTeam41(teamId,false);pairingChanged41();}
      if(!saveCommittedKit()) {servicingNetwork=false;return;}
    }
    if(connection.ready() && !saveCommittedKit()) {servicingNetwork=false;return;}
    radio.flush(connection.out);
    handleGameMessage(event);
    if(lasergame::storageGuard().failed){radio.ready=false;connection.out.count=0;servicingNetwork=false;error41("Storage error","Game state blocked",true);return;}
  }
  connection.state = lasergame::targetState(hue, equipeChosen, vivant, started, light_on, teamId);
  connection.tick(now);
  radio.flush(connection.out);
  bool changed = false;
  for (int slot = 0; slot < 2; ++slot) {
    auto& peer = connection.peers[slot];
    const bool identityKnown = peer.paired || (slot == 1 && connection.peers[0].paired && peer.mac.valid() && peer.mac == connection.expectedBack);
    if (!connection.pairing && identityKnown && peer.mac != savedTargets[slot]) {
      savedTargets[slot] = peer.mac;
      for (int i = 0; i < 6; ++i) EEPROM.write(6 + slot * 6 + i, peer.mac.bytes[i]);
      changed = true;
    }
    memcpy(slot == 0 ? addressCibleAvant : addressCibleArriere, peer.mac.bytes, 6);
  }
  if (changed) lasergame::commitStorage();
  const bool frontReady=connection.peers[0].online&&connection.peers[0].committed;
  const bool backReady=connection.peers[1].online&&connection.peers[1].committed;
  if (connectedCibleAvant != frontReady || connectedCibleArriere != backReady) {
    needRefreshAll = true;
    if (!usbConsole.writing()) Serial.printf("Links: front=%u rear=%u\n", connection.peers[0].online, connection.peers[1].online);
  }
  connectedCibleAvant = frontReady;
  connectedCibleArriere = backReady;
  const uint32_t liveStatus=hue|(uint32_t(connectedCibleAvant)<<8)|(uint32_t(connectedCibleArriere)<<9)|
    (uint32_t(started)<<10)|(uint32_t(vivant)<<11)|(uint32_t(light_on)<<12)|(uint32_t(teamId)<<13)|
    (uint32_t(uint8_t(munitions))<<16)|(uint32_t(uint8_t(respawnsRestants))<<24);
  static lasergame::ChangeReport statusChanges;
  const bool changedStatus=statusChanges.due(liveStatus,now);
  if(changedStatus){publish(Packet(lasergame::Telemetry,liveStatus));reports41.mark(0,now);}
  const uint32_t actionAge=now-(isReloading?timeStartedReloading:timeDeath);
  const uint32_t actionDuration=isReloading?timeReload[0]:!vivant?r_timeRespawn:0;
  const uint32_t actionLeft=actionAge>=actionDuration?0:actionDuration-actionAge;
  const uint8_t actionFlags=(isReloading?lasergame::ActionReloading41:0)|(equipeChosen?lasergame::ActionTeamConfirmed41:0)|
    (lasergame::isTarget(savedTargets[0])||lasergame::isTarget(savedTargets[1])?lasergame::ActionHasSavedKit41:0)|lasergame::ActionKnown41;
  const uint32_t detailValue=uint8_t(vie)|(uint32_t(munitionsMax[0])<<8)|(uint32_t(actionFlags)<<16);
  static lasergame::ChangeReport detailChanges;
  if(detailChanges.due(detailValue,now)) {Packet details(lasergame::GunDetails,detailValue);details.term=actionLeft;publish(details);reports41.mark(15,now);}
  static lasergame::ChangeReport scoreChanges,statsChanges;
  if(scores.match&&scoreChanges.due(uint32_t(scoreLedger41.points()),now)){publish(Packet(lasergame::ScorePoints,uint32_t(scoreLedger41.points())));reports41.mark(1,now);}
  const uint32_t stats=scores.kills()|(uint32_t(scores.deaths)<<16);
  if(scores.match&&statsChanges.due(stats,now)){publish(Packet(lasergame::ScoreStats,stats));reports41.mark(2,now);}
  static const uint16_t periods[16]={750,2000,2000,3000,3000,3000,2000,5000,2000,1000,5000,3000,5000,5000,5000,750};
  uint8_t report;
  if(reports41.next(periods,now,report)) {
    switch(report) {
      case 0: if(!changedStatus)publish(Packet(lasergame::Telemetry,liveStatus)); break;
      case 1: if(scores.match)publish(Packet(lasergame::ScorePoints,uint32_t(scoreLedger41.points())));break;
      case 2: if(scores.match)publish(Packet(lasergame::ScoreStats,scores.kills()|(uint32_t(scores.deaths)<<16)));break;
      case 3: publish(Packet(lasergame::Diagnostics,min(uint32_t(radio.received),uint32_t(65535))|
        (min(uint32_t(radio.malformed+radio.overflow),uint32_t(65535))<<16)));break;
      case 4: publish(Packet(lasergame::Resources,min(uint32_t(ESP.getFreeHeap()),uint32_t(65535))|
        (min(maxServiceGap,uint32_t(65535))<<16)));fieldConsole.metrics(radio,maxServiceGap);maxServiceGap=0;break;
      case 5: publish(Packet(lasergame::Uptime,now/1000));break;
      case 6: publish(Packet(lasergame::Capabilities,14|uint32_t(lasergame::passwordConfigured())));break;
      case 7: publish(Packet(lasergame::Firmware,lasergame::kFirmwareCode));break;
      case 8: {Packet rules(lasergame::RulesStatus,r_nbRespawns|(uint32_t(r_nbMortsDefinitives)<<8)|
        (min(uint32_t(r_timeRespawn/1000),uint32_t(255))<<16)|(uint32_t(r_timeGameDuration/60000)<<24));rules.term=uint32_t(r_friendlyFire)|(uint32_t(nb_fois_pistolet_eteint)<<8);publish(rules);break;}
      case 9: if(started&&roundClock.known)publish(roundClock.report(scores.match,now));break;
      case 10: {const uint32_t token=lasergame::lastFlashResult();if(token)publish(Packet(lasergame::FlashResult,token));break;}
      case 11: {Packet claim(lasergame::MainClaim,fieldConsole.role.id);claim.term=fieldConsole.role.generation;radio.broadcast(claim);break;}
      case 12: publish(Packet(lasergame::NamesRevision,fieldConsole.arena.namesRevision()));break;
      case 13: publish(Packet(lasergame::TeamsRevision,fieldConsole.arena.teamsRevision()));break;
      case 14: publish(Packet(lasergame::RuleRevision,fieldConsole.arena.rulesRevision()));break;
      case 15: {Packet details(lasergame::GunDetails,detailValue);details.term=actionLeft;publish(details);break;}
    }
  }
  // Spread cumulative kill-credit reports across loops; a missed packet heals.
  if (scores.match && lasergame::elapsed(now, lastCreditReport, 150)) {
    if (creditPlayer != player && scores.credit(creditPlayer))
      radio.send(lasergame::gunMac(creditPlayer), Packet(lasergame::KillCredit, scores.credit(creditPlayer)).inSession(scores.match));
    Packet credit;if(creditPlayer!=player&&scoreLedger41.credit(creditPlayer,credit))radio.send(lasergame::gunMac(creditPlayer),credit);
    creditPlayer = creditPlayer % lasergame::kPlayers + 1;
    lastCreditReport = now;
  }
  serviceSettings41(now);serviceTargetColor41(now);fieldConsole.serviceCommand41(now);
  lasergame::Outgoing command;
  if (fieldConsole.next(now, command)) {
    fieldConsole.observe({lasergame::Mac(addressSelf), command.packet}, now);
    if (command.to == lasergame::Mac(addressSelf)) handleGameMessage({lasergame::Mac(addressSelf), command.packet});
    else radio.send(command.to, command.packet);
  }
  myData = previous;
  servicingNetwork = false;
  enterRequestedMaintenance();
}

void drawHold(const char* title,uint8_t units,bool first) {
  (void)first;
  lasergame::DisplayView41 view;view.transfer=true;
  if(display41.mode(millis(),view)==lasergame::DisplayMode41::Error)drawFrame41(lasergame::formatLcd41(display41,view,millis()));
  else {lasergame::LcdFrame41 frame;lasergame::lcdBar41(frame,title,units);drawFrame41(frame);}
}
void showUploadProgress(uint32_t done,uint32_t total) {
  digitalWrite(led,lasergame::uploadBlink(millis()));
  const uint8_t percent=total?uint8_t(min(uint64_t(100),uint64_t(done)*100/total)):0;
  char title[17];snprintf(title,sizeof(title),"Updating %3u%%",unsigned(percent));
  drawHold(title,lasergame::lcdProgress41(done,total),false);
}
bool handleDisconnectHold() {
  const uint32_t now=millis();
  const bool blue=blueButtonPressed(),red=!digitalRead(buttons[1]),black=!digitalRead(buttons[2]);
  const bool pressed=blue && (red!=black),wasActive=display41.holdActive;
  const bool done=display41.hold(pressed,now);
  if(!display41.holdActive){if(wasActive)needRefreshAll=true;return false;}
  digitalWrite(laser,LOW);buttonStates[0]=true;
  if(red)buttonStates[2]=true;if(black)buttonStates[3]=true;
  if(done){display41.openMenu(now);menuMain41=fieldConsole.role.id;menuTerm41=fieldConsole.role.generation;}
  syncDisplay41(now);serviceDisplay41();return true;
}
bool handleMainControls() {
  const uint32_t now=millis();syncDisplay41(now);
  if(display41.menu==lasergame::Menu41::Closed) {
    if(display41.teamRequired && display41.teamTimedOut && connection.ready() && checkButtonPress(1)) {
      display41.requestTeam(teamId,now);serviceDisplay41();return true;
    }
    return false;
  }
  digitalWrite(laser,LOW);
  if(display41.menu==lasergame::Menu41::Passcode){menuCode();serviceDisplay41();return true;}
  if(display41.menu!=lasergame::Menu41::Team &&
     (menuMain41!=fieldConsole.role.id || menuTerm41!=fieldConsole.role.generation)) {
    error41("Main changed","Reopen the menu");serviceDisplay41();return true;
  }
  const bool blue=checkButtonPress(0),black=checkButtonPress(3),trigger=checkButtonPress(1),red=checkButtonPress(2);
  if(blue || black || trigger || red)display41.touch(now);
  if(display41.menu==lasergame::Menu41::Team) {
    if(blue)display41.browse(1,8,now);else if(black)display41.browse(-1,8,now);
    if(blue||black)lastTargetColor41=now-1000;
    if(trigger) {
      if(confirmTeam41(display41.teamDraft)){if(equipeChosen){display41.confirmTeam();needTeamSelection41=false;}}
      else error41("Team rejected","Check connection");
    }
  } else if(display41.menu==lasergame::Menu41::RuleValue) {
    if(blue)display41.editRule(1,now);else if(black)display41.editRule(-1,now);
    if(trigger || red)display41.finishRuleEdit(trigger,now);
  } else if(display41.menu==lasergame::Menu41::Rules) {
    if(!admin){error41("Main only","Rules rejected");}
    else {
      if(blue)display41.browse(1,lasergame::DisplayState41::ruleCount+2,now);
      else if(black)display41.browse(-1,lasergame::DisplayState41::ruleCount+2,now);
      if(trigger) {
        if(display41.selection<lasergame::DisplayState41::ruleCount)display41.beginRuleEdit(now);
        else if(display41.selection==lasergame::DisplayState41::ruleCount) {
          if(applyRules41(display41.rules))display41.closeMenu();else error41("Rules rejected","Check Main/state");
        } else {display41.openMenu(now);display41.selection=3;}
      }
      if(red){display41.openMenu(now);display41.selection=3;}
    }
  } else if(display41.menu==lasergame::Menu41::Cheats) {
    if(!admin){error41("Main only","Cheats rejected");}
    else {
      if(blue)display41.browse(1,5,now);else if(black)display41.browse(-1,5,now);
      if(trigger) {
        if(display41.selection<3)display41.cheats[display41.selection]=!display41.cheats[display41.selection];
        else if(display41.selection==3) {
          if(applyCheats41(display41.cheats[0],display41.cheats[1],display41.cheats[2]))display41.closeMenu();
          else error41("Cheats rejected","Check Main/state");
        } else {display41.openMenu(now);display41.selection=4;}
      }
      if(red){display41.openMenu(now);display41.selection=4;}
    }
  } else {
    if(blue)display41.browse(1,lasergame::DisplayState41::menuCount(admin),now);
    else if(black)display41.browse(-1,lasergame::DisplayState41::menuCount(admin),now);
    if(red)display41.closeMenu();
    else if(trigger) {
      const lasergame::MenuAction41 action=lasergame::DisplayState41::action(display41.selection,admin);
      switch(action) {
        case lasergame::MenuAction41::Disconnect:
          display41.closeMenu();display41.teamRequired=display41.teamTimedOut=needTeamSelection41=false;
          soundQueue41.clear();deconnecter();break;
        case lasergame::MenuAction41::BecomeMain:display41.openPasscode(now);break;
        case lasergame::MenuAction41::Start:
          if(fieldConsole.requestMatch("start").status==202)display41.closeMenu();
          else error41("Start blocked","Check ready kits");break;
        case lasergame::MenuAction41::Stop:
          if(fieldConsole.requestMatch("stop").status==202)display41.closeMenu();else error41("Stop blocked","Check Main/state");break;
        case lasergame::MenuAction41::Rules:chooseRules();break;
        case lasergame::MenuAction41::Cheats:chooseCheats();break;
        case lasergame::MenuAction41::ReturnToBase:
          if(fieldConsole.requestPlayer(player,"base-return").status==202)display41.closeMenu();
          else error41("Return blocked","Check respawns");break;
        default:display41.closeMenu();break;
      }
    }
  }
  syncDisplay41(now);serviceDisplay41();return true;
}
bool showTransferStatus() {
  const bool active=fieldConsole.cache.busy() ||
    (fieldConsole.relayToken && fieldConsole.relayState>=1 && fieldConsole.relayState<=3 && !fieldConsole.relaySelf);
  if(!active)return false;
  digitalWrite(laser,LOW);digitalWrite(led,lasergame::uploadBlink(millis()));serviceDisplay41();return true;
}
bool serviceMainFlash() {
  static bool failed=false;
  if(failed){digitalWrite(led,lasergame::uploadBlink(millis(),true));serviceDisplay41();return true;}
  if (!fieldConsole.relaySelf || !fieldConsole.relayToken || !lasergame::elapsed(millis(),fieldConsole.relayAt,3000)) return false;
  static File image; static bool began=false;
  if (!began) {
    lasergame::ImageMeta meta;
    if (!fieldConsole.cache.metadata("gun",meta) || meta.bytes>ESP.getFreeSketchSpace()) {
      fieldConsole.relayState=4; fieldConsole.relayError="No safe OTA staging space"; fieldConsole.relaySelf=false; return false;
    }
    fieldConsole.end(); esp_now_deinit(); radio.ready=false; digitalWrite(laser,LOW);
    Update.onProgress(showUploadProgress);
    if (!Update.begin(meta.bytes,U_FLASH) || !Update.setMD5(meta.md5)) {
      fieldConsole.relayState=4;fieldConsole.relayError="Flash initialization failed";failed=true;error41("Update failed","USB repair needed",true);serviceDisplay41();return true;
    }
    image=fieldConsole.cache.open("gun"); began=true; lcd.clear(); lcd.print("Updating main");
  }
  uint8_t chunk[1024]; const size_t count=image.read(chunk,sizeof(chunk));
  if (count && Update.write(chunk,count)!=count) { Update.end(false); image.close();failed=true;fieldConsole.relayState=4;fieldConsole.relayError="Flash write failed";error41("Update failed","USB repair needed",true);serviceDisplay41();return true; }
  if (!count) {
    image.close();
    if (Update.end(true)) {
      digitalWrite(led,LOW);
      if(lasergame::recordFlashResult(fieldConsole.relayToken))ESP.restart();
      fieldConsole.relayError="Verified image, but job record failed";
    } else fieldConsole.relayError="Flash verification failed";
    failed=true;fieldConsole.relayState=4;
    error41("Update failed","USB repair needed",true);serviceDisplay41();
  }
  return true;
}

bool serviceReceiverUpdate() {
  static bool shown=false;
  if(!relayReceiver.active){shown=false;return false;}
  relayReceiver.service();
  if(relayReceiver.failed&&relayReceiver.recoverable&&!relayReceiver.committed&&!lasergame::storageGuard().failed) {
    relayReceiver.recoverable=false; // One network recovery attempt, never another flash.
    const lasergame::Mac self(EEPROM.getConstDataPtr());
    for(auto& peer:connection.peers) {
      peer.online=peer.prepared=peer.commitReady=peer.committed=false;
      peer.challenge=peer.challengeStarted=0;
    }
    connectedCibleAvant=connectedCibleArriere=false;
    if(radio.begin(self,OnDataRecv)&&fieldConsole.resume(self)) {
      needRefreshAll=true;
      error41("Update failed","Old code restored");
      relayReceiver.active=false;shown=false;
      Serial.println("Update failed; previous firmware radio/API resumed without retry");
    } else {radio.ready=false;fieldConsole.end();}
  }
  if(relayReceiver.failed&&relayReceiver.active&&!shown){error41("Update failed","USB repair needed",true);shown=true;}
  if(relayReceiver.failed)serviceDisplay41();
  delay(1);return true;
}

void loop() {
  if(serviceReceiverUpdate())return;
  if (serviceMainFlash()) {serviceSound41();delay(1); return; }
  enterRequestedMaintenance();
  if (maintenanceMode) { maintenance.handle(); delay(1); return; }
  if (!radio.ready) { fieldConsole.serviceCommand41(millis());usbConsole.service(fieldConsole); digitalWrite(laser, LOW);serviceDisplay41();serviceSound41();delay(4);return; }
  verifierConnexion();
  if(lasergame::storageGuard().failed){radio.ready=false;digitalWrite(laser,LOW);error41("Storage error","USB repair needed",true);serviceDisplay41();serviceSound41();delay(4);return;}
  if(showTransferStatus()){serviceSound41();delay(1);return;}
  if(handleDisconnectHold()||handleMainControls()){digitalWrite(laser,LOW);serviceSound41();delay(4);return;}
  const bool blocked=uiBlocksActions41();
  digitalWrite(laser,!blocked&&vivant&&(!started||connection.ready())&&checkButtonPressed(2));
  gererAttenteDeConnexion();
  const bool trigger=checkButtonPress(1),reload=checkButtonPress(3)||checkButtonPress(0);
  // A new IR frame is sent only on a deliberate edge. No continuous laser/IR
  // loop can starve the receiver or reorder audio commands.
  if(!blocked&&trigger&&lasergame::elapsed(millis(),timeLastShot,rapidFire?uint32_t(80):max(uint32_t(80),timeBetweenShots[0])))shoot();
  else if(!blocked&&reload)startReload();
  serviceDisplay41();serviceSound41();delay(4);
}

void menuCode() {
  const uint32_t now=millis();display41.tick(now);
  if(display41.menu!=lasergame::Menu41::Passcode)return;
  if(checkButtonPress(2))display41.appendCode(2,now);
  if(checkButtonPress(3))display41.appendCode(3,now);
  if(checkButtonPress(0))display41.appendCode(0,now);
  if(checkButtonPress(1)) {
    if(!display41.matches(code,sizeof(code)))error41("Wrong code","Try again");
    else if(!admin && !fieldConsole.role.claim(player))error41("Main rejected","Check generation");
    else {
      lasergame::saveRole(fieldConsole.role);
      if(fieldConsole.role.dirty)error41("Storage error","Main not saved",true);
      else {
        admin=player==fieldConsole.role.id;display41.openMenu(now);
        menuMain41=fieldConsole.role.id;menuTerm41=fieldConsole.role.generation;
      }
    }
    needRefreshAll=true;
  }
}

void stopperPartie() {
  started = false;
  vivant = true;
  vie = r_viesMax;
  isReloading = false;
  soundQueue41.clear();queueSound41(lasergame::SoundEvent41::Stop);
  digitalWrite(laser, LOW);
  sendParametersCibles();

  // Reset cheats and rights
  admin = player==fieldConsole.role.id;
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

   lasergame::commitStorage();
  needRefreshAll = true;
}

void chooseCheats() {
  if(!admin){error41("Main only","Cheats rejected");return;}
  display41.openCheats(invincible,munitions_illim,rapidFire,millis());
  menuMain41=fieldConsole.role.id;menuTerm41=fieldConsole.role.generation;needRefreshAll=true;
}
