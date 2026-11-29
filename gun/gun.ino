#include <Arduino.h>
#include <LiquidCrystal_I2C.h>
#include "SoftwareSerial.h"    // pour les communications series avec le DFplayer
#include <DFPlayerMini_Fast.h>  // bibliotheque pour le DFPlayer

#include <IRremoteESP8266.h>
#include <IRsend.h>
#include <EEPROM.h>
#include <ESP8266WiFi.h>
#define EEPROM_SIZE 256
#include <espnow.h>
#include <radio.h>
#include <connection.h>
#include <hits.h>
#include <game_validation.h>
#include <scoring.h>
#include <console.h>
#include <serial_console.h>
#include <hold_action.h>
#include <maintenance.h>
#include <device_config.h>
#include <network_routes.h>
#include <round_clock.h>
#include <relay_receiver.h>
#include <lcd_status.h>

#define ledBlinkWainting 150
#define ledBlinkOneConnected 500

#define TIME_IMMUNE 200

const String softwareVersion = "4.0";
const char imageIdentity[] = "LaserGame gun 4.0 protocol5";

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
uint32_t last_update = 0;
bool buttonStates[4] = {false, false, false, false};

uint8_t addressSelf[] = {0x00, 0x00, 0x00, 0x00, 0x00, 0x00};
uint8_t addressReceived[] = {0x84, 0xCC, 0xA8, 0x00, 0x00, 0x00};
uint8_t addressCibleAvant[] = {0x84, 0xCC, 0xA8, 0x00, 0x00, 0x00};
uint8_t addressCibleArriere[] = {0x84, 0xCC, 0xA8, 0x00, 0x00, 0x00};
bool connectedCibleAvant = false;
bool connectedCibleArriere = false;

bool hasBeenConnectedCible = false;

uint8_t redondanceEnvoi = 5;
uint8_t delaiEnvoi = 10;

// Pour le jeu
int munitions = 40;
bool isReloading = false;
uint32_t timeStartedReloading = 0;
uint32_t timeReload[] = {2000, 1000, 3000};
int munitionsMax[] = {40, 3, 50};
int soundShoot[] = {1,2,3};
int soundReload[] = {7,8,9};
int soundEmpty[] = {4,5,6};
uint8_t musique[28];
uint32_t timeBetweenShots[] = {100, 1000, 0};
uint32_t timeLastShot = 0;
uint32_t timeLastBeingSemiShot = 0;
int weapon = 0;
bool isShootingLoop = false;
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
int lastPourcent = 100;
char lcdNotice[17]={};
uint32_t lcdNoticeAt=0;

// Rules
bool r_friendlyFire = true;
uint32_t r_timeRespawn = 8000;
uint8_t r_nbMortsDefinitives = 255;
uint8_t r_viesMax = 1;
uint32_t r_timeGameDuration = 1200000;
uint8_t r_nbRespawns = 3;
bool light_on = true;

uint8_t tueur = 0;
uint8_t cibleTueur = 0;
bool tue = false;
uint32_t timeStartedAffichageTue = 0;
uint32_t dureeAffichageTue = 0;
bool afficherTue = false;
bool tueurAllie = false;

uint8_t nb_fois_pistolet_eteint = 0;

// ADMIN Mode
bool admin = false;
bool enteringCodeMenu = false;
bool inAdminMenu = false;
bool inCodeMenu = false;
uint32_t timeStartedEnteringCodeMenu = 0;
uint32_t timeToEnterCodeMenu = 1500;
uint8_t code[] = {2,2,2,3,0,3,2,0,3,3,2};
uint8_t codeTape[16] = {0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0};
uint8_t longueurCodeTape = 0;

bool invincible = false;
bool munitions_illim = false;
bool rapidFire = false;

using lasergame::Packet;
Packet myData;
lasergame::Radio radio;
lasergame::GunConnection connection;
lasergame::HitReceiver hitReceiver;
lasergame::Scores scores;
lasergame::Console fieldConsole;
lasergame::SerialConsole usbConsole;
lasergame::HoldAction disconnectHold;
lasergame::HoldAction mainHold;
lasergame::NetworkRoutes networkRoutes;
lasergame::RoundClockState roundClock;
lasergame::RelayReceiver relayReceiver;
lasergame::UpdateMode updateMode;
lasergame::Mac controller;
lasergame::Mac savedTargets[2];
uint32_t savedCommitToken=0;
uint32_t lastTelemetry = 0;
bool servicingNetwork = false;
uint32_t lastService = 0, maxServiceGap = 0, lastCreditReport = 0;
uint8_t creditPlayer = 1;
uint8_t ruleDispatch=255;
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
}

void publish(Packet packet) {
  packet.inSession(packet.idMessage==lasergame::Capabilities?fieldConsole.role.id:scores.match);
  const auto self = lasergame::Mac(addressSelf);
  if (packet.idMessage!=lasergame::RulesStatus) packet.term=fieldConsole.role.generation;
  fieldConsole.observe({self, packet}, millis());
  radio.broadcast(packet);
}


void OnDataRecv(uint8_t* mac, uint8_t* data, uint8_t len) {
  radio.receive(mac, data, len);
}

// Legacy game routines use this wrapper, never the callback's receive buffer.
void sendGamePacket(uint8_t* mac, const uint8_t* data, size_t len) {
  Packet packet;
  if (lasergame::decodePacket(data, len, packet)) {
    packet.term=fieldConsole.role.generation;
    radio.send(lasergame::Mac(mac), packet);
  }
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
  EEPROM.commit();
  savedCommitToken=0;
  radio.flush(connection.out);
  savedTargets[0] = savedTargets[1] = lasergame::Mac();
  connectedCibleAvant = connectedCibleArriere = hasBeenConnectedCible = false;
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
  if(!EEPROM.commit()) {radio.ready=false;connection.out.count=0;lcd.clear();lcd.print("Storage error");return false;}
  savedTargets[0]=connection.peers[0].mac;savedTargets[1]=connection.peers[1].mac;savedCommitToken=connection.commitToken;
  return true;
}

void handleGameMessage(const lasergame::Received& event) {
  const Packet previous = myData;
  myData = event.packet;
  memcpy(addressReceived, event.from.bytes, 6);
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
    relayReceiver.begin(fieldConsole.role.id,radio.channel,myData.value,"gun",player);
    lcd.clear(); lcd.print("Updating"); return;
  }
  if (myData.idMessage==lasergame::TeamConfig) {
    if (started) return;
    const uint8_t color=myData.value, team=(myData.value>>8)&7;
    const bool friendly=bool(myData.value&(1<<16));
    if (hue!=color || teamId!=team || r_friendlyFire!=friendly) {
      hue=color; teamId=team; r_friendlyFire=friendly; equipeChosen=true;
      EEPROM.write(99,hue); EEPROM.write(249,teamId|(uint8_t(friendly)<<3)); EEPROM.commit();
      sendParametersCibles(); needRefreshAll=true;
    }
    return;
  }
  if(myData.idMessage==lasergame::BaseReturn) {
    if(myData.session()!=scores.match || !lasergame::baseReturnIndex(myData.value,nb_fois_pistolet_eteint) || !lasergame::baseReturnAllowed(started,vivant,connection.ready(),roundClock.known,
        respawnsRestants,nb_fois_pistolet_eteint,r_nbMortsDefinitives)) return;
    ++nb_fois_pistolet_eteint;vivant=true;vie=r_viesMax;respawnsRestants=r_nbRespawns;
    munitions=munitionsMax[weapon];isReloading=isShootingLoop=false;
    isImmune=true;timeStartedBeingImmune=millis();
    EEPROM.write(198,vie);EEPROM.write(199,respawnsRestants);EEPROM.write(200,nb_fois_pistolet_eteint);EEPROM.commit();
    myDFPlayer.play(musique[14-1]);sendParametersCibles();needRefreshAll=true;return;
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
        !lasergame::decodeHit(myData.value, shot, target) || target != slot + 1) return;
    radio.send(event.from, Packet(lasergame::HitAck, myData.value));
    if (!hitReceiver.first(slot, myData.value, millis())) return;
    if (!invincible)
      estTouche(shot.player, shot.weapon, shot.role, target, shot.team);
  }

  else if (myData.idMessage == lasergame::Game) {
    if (updateMode.pending && myData.value == 1) return;
    if (!lasergame::validGamePacket(myData, scores.match)) return;
    if (!started && myData.value == 1 && connection.ready()) startGame(myData.session());
    else if (started && myData.value == 2 && myData.session() == scores.match) stopperPartie();
  }
  else if (myData.idMessage == lasergame::KillCredit) {
    if (!lasergame::isGun(event.from) || event.from == lasergame::Mac(addressSelf)) return;
    const uint8_t victim = event.from.bytes[5];
    const bool friendly = (myData.value >> 16) > scores.receivedFriendly[victim - 1];
    if (scores.receive(victim, myData)) {
      persistScores(); EEPROM.commit();
      myDFPlayer.play(musique[(friendly ? 11 : 10) - 1]);
      needRefreshScore = true;
    }
  }

  else if (myData.idMessage == 40) { // changement du nombre de vie max
    if (r_nbRespawns == myData.value) return;
    r_nbRespawns = myData.value;
    respawnsRestants = r_nbRespawns;
    EEPROM.write(193, r_nbRespawns);
    EEPROM.commit();
  }

  else if (myData.idMessage == 41) { // changement du nombre de morts
    if (r_nbMortsDefinitives == myData.value) return;
    r_nbMortsDefinitives = myData.value;
    EEPROM.write(194, r_nbMortsDefinitives);
    EEPROM.commit();
  }

  else if (myData.idMessage == 42) { // changement du temps de respawn
    if (r_timeRespawn == myData.value * 1000) return;
    r_timeRespawn = myData.value * 1000;
    EEPROM.write(195, uint8_t((float)(r_timeRespawn/1000.0)));
    EEPROM.commit();
  }

  else if (myData.idMessage == 43) { // changement du temps de jeu
    if (r_timeGameDuration == myData.value * 60000) return;
    r_timeGameDuration = 60000*myData.value;
    EEPROM.write(196, uint8_t((float)(r_timeGameDuration/60000.0)));
    EEPROM.commit();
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

    EEPROM.commit();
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
       EEPROM.commit();
       myDFPlayer.play(musique[17-1]);
       needRefreshAll = true;
    }
  }
}

void startGame(uint16_t match) {
  if (!match || maintenanceMode || updateMode.pending || ruleDispatch!=255 || fieldConsole.cache.busy() ||
      (fieldConsole.relayToken && fieldConsole.relayState<4)) return;
  const bool newRound=scores.match!=match;
  if (newRound) scores.reset(match);
  fieldConsole.lastMatch = match;
  if (!usbConsole.writing()) Serial.printf("Match %04x started\n", match);
  persistScores();
  inAdminMenu = false;
  inCodeMenu = false;
  enteringCodeMenu = false;

    if(newRound)nb_fois_pistolet_eteint = 0;
    EEPROM.write(200, nb_fois_pistolet_eteint);
    respawnsRestants = r_nbRespawns;
    EEPROM.write(199, respawnsRestants);
    vie = r_viesMax;
    EEPROM.write(198, vie);
    if(light_on)
      EEPROM.write(197, 1);
    else
      EEPROM.write(197, 0);
    EEPROM.write(196, uint8_t((float)(r_timeGameDuration/60000.0)));
    EEPROM.write(195, uint8_t((float)(r_timeRespawn/1000.0)));
    EEPROM.write(194, r_nbMortsDefinitives);
    EEPROM.write(193, r_nbRespawns);
    EEPROM.commit();

    started = true;
    vivant = true;
    timeGameStarted = millis();
    roundClock.start(r_timeGameDuration,millis());
    isReloading = isImmune = false;
    munitions = munitionsMax[weapon];
    EEPROM.write(100, 1);
    EEPROM.commit();
    myDFPlayer.play(musique[18-1]);
    needRefreshAll = true;

    sendParametersCibles();
}

void recupererParametres() {

  // ADMIN rights
   admin = player==fieldConsole.role.id;

   // Cheats
   invincible = ((EEPROM.read(190) == 1) and admin);
   munitions_illim = ((EEPROM.read(191) == 1) and admin);
   if(munitions_illim) munitions = munitionsMax[weapon];
   rapidFire = ((EEPROM.read(192) == 1) and admin);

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
  //myDFPlayer.setTimeout(500); // Définit un temps de time out sur la communication série à 500 ms
  myDFPlayer.volume(volume);  // ( valeur de 0 à 30 )
  //myDFPlayer.outputDevice(DFPLAYER_DEVICE_SD); // indique d'utiliser le player de carte SD interne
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
  uint8_t controlAddress[6];
  for (int i = 0; i < 6; ++i) controlAddress[i] = EEPROM.read(24 + i);
  controller = lasergame::Mac(controlAddress);
  if (!lasergame::isGun(controller)) controller = lasergame::gunMac(1);
  for (int i = 0; i < 28; ++i) {
    const uint8_t track = EEPROM.read(201 + i);
    musique[i] = track >= 1 && track <= 28 ? track : i + 1;
  }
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
  // Maintenance is requested through the console; normal boots start gameplay
  // networking directly. USB remains the recovery path if radio is unavailable.
  init_wifi();
  init_df_player();
  init_data();
  if(!radio.ready) {lcd.clear();lcd.print("Config/RF error");return;}
  uint8_t kindRecord[8];for(uint8_t i=0;i<8;++i)kindRecord[i]=EEPROM.read(240+i);
  const bool migrating=lasergame::identityAbsent(kindRecord);
  if (!lasergame::migrateIdentity(lasergame::Mac(addressSelf),lasergame::GunKind)) {
    radio.ready=false; lcd.clear(); lcd.print("Identity error"); return;
  }
  uint8_t commitRecord[6];for(uint8_t i=0;i<6;++i)commitRecord[i]=EEPROM.read(18+i);
  if(migrating) {
    lasergame::encodeGunCommit(0,commitRecord);
    for(uint8_t i=0;i<6;++i)EEPROM.write(18+i,commitRecord[i]);
    if(!EEPROM.commit()){radio.ready=false;lcd.clear();lcd.print("Storage error");return;}
  }
  if(!lasergame::decodeGunCommit(commitRecord,savedCommitToken)) {radio.ready=false;lcd.clear();lcd.print("Pair data error");return;}
  connection.restoreCommitToken(savedCommitToken);
  lasergame::loadRole(fieldConsole.role); lasergame::saveRole(fieldConsole.role);
  admin=player==fieldConsole.role.id;
  init_player();
  fieldConsole.beginLocal(lasergame::Mac(addressSelf));
  Serial.printf("%s ID=%u main=%u\n",imageIdentity,player,fieldConsole.role.id);
  if (radio.ready) fieldConsole.begin(lasergame::Mac(addressSelf));
  networkRoutes.begin(player);
}

void sendParametersCibles() {
  connection.state = lasergame::targetState(hue, equipeChosen, vivant, started, light_on, teamId);
  for (auto& peer : connection.peers) peer.lastPing = millis() - lasergame::kHeartbeatMs;
}

void sendParameters() {
  if (!admin || started) return;
  EEPROM.write(193,r_nbRespawns); EEPROM.write(194,r_nbMortsDefinitives);
  EEPROM.write(195,r_timeRespawn/1000); EEPROM.write(196,r_timeGameDuration/60000);
  EEPROM.write(197,light_on); EEPROM.commit();
  sendParametersCibles(); ruleDispatch=0;
}

void chooseRules() {
  //if(player != 1) return;

  r_timeRespawn      = 1000 *  chooseValue("Respawn delay", r_timeRespawn/1000, 1, "s");
  r_nbRespawns       = chooseValue("Respawns", r_nbRespawns, 1, "");
  r_nbMortsDefinitives = chooseValue("Base returns", r_nbMortsDefinitives, 1, "");
  r_timeGameDuration = 60000 * chooseValue("Round duration", r_timeGameDuration/60000, 1, "min");
  light_on           = chooseBinary("Target lights", light_on);

  sendParameters();
}

long chooseValue(String titre, int baseValue, long multiplier, String unite) {
  lcd.clear();
  lcd.setCursor(0,0);
  lcd.print(titre);

  int k = baseValue;
  int inc = 1;
  bool changed = true;
  lcd.setCursor(0,1);
  lcd.print("<              >");

  while(!maintenanceMode && not(checkButtonPress(1))) {
    if(checkButtonPress(0)) { // Bleu
      if(k < 10)
        inc = 1;
      else if (k < 25)
        inc = 5;
      else if (k < 55)
        inc = 10;
      else
        inc = 50;
      k += inc;
      if(k > 255) k=0;
      changed = true;
    }
    else if(checkButtonPress(3)) { // Noir
      if(k <= 10)
        inc = 1;
      else if (k <= 25)
        inc = 5;
      else if (k <= 55)
        inc = 10;
      else
        inc = 50;
      k -= inc;
      if(k < 0) k = 255;
      changed = true;
    }

    if(changed) {
      String s = String(multiplier*k);
      int espacesDebut = int((14-s.length()-1-unite.length())/2.0);
      String s2 = "";
      for(int i=0; i<espacesDebut; i++) s2 += " ";
      s2 += s + " " + unite;
      for(int i=0; i<espacesDebut; i++) s2 += " ";
      lcd.setCursor(1,1);
      lcd.print(s2);
    }
    changed = false;
    verifierConnexion();
    delay(20);
  }
  return k * multiplier;
}

bool chooseBinary(String titre, bool baseValue) {
  lcd.clear();
  lcd.setCursor(0,0);
  lcd.print(titre);

  int k = baseValue;
  bool changed = true;

  while(!maintenanceMode && not(checkButtonPress(1))) {
    if(checkButtonPress(0)) { // Bleu
      k = true;
      changed = true;
    }
    else if(checkButtonPress(3)) { // Noir
      k = false;
      changed = true;
    }

    if(changed) {
      lcd.setCursor(6,1);
      if(k)
        lcd.print("Oui");
      else
        lcd.print("Non");
    }
    changed = false;
    verifierConnexion();
    delay(20);
  }

  return k;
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
  if(isReloading)
    return;

  isReloading = true;
  timeStartedReloading = millis();
  myDFPlayer.play(musique[soundReload[weapon]-1]);
}

void finishReload() {
  if(not(isReloading))
    return;

  isReloading = false;
  munitions = munitionsMax[weapon];
  needRefreshMunitions = true;
}

void shoot() {
  if (!started) {
    connection.requestPairing(millis());
    myDFPlayer.play(musique[soundShoot[weapon]-1]);
    irsend.sendNEC(lasergame::encodeShot(player, 0, role, teamId) | (uint32_t(radio.channel)<<28));
    timeLastShot = millis();
    return; // Pairing sounds like a shot, but consumes no ammunition.
  }
  isReloading = false;
  timeLastShot = millis();

  if(munitions > 0) {
    if(weapon != 2) {
      if(!(munitions_illim)) munitions -= 1;
      myDFPlayer.play(musique[soundShoot[weapon]-1]);
      irsend.sendNEC(lasergame::encodeShot(player, started && connection.ready() ? 1 + weapon : 0, role, teamId));
      needRefreshMunitions = true;

    }
    else if(not(isShootingLoop)) {
      isShootingLoop = true;
      myDFPlayer.loop(musique[soundShoot[weapon]-1]);
    }
  }
  else {
    myDFPlayer.play(musique[soundEmpty[weapon]-1]);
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
      if(millis() - timeStartedBeingImmune > TIME_IMMUNE)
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
  // Pour l'affichage
  tue = false;
  tueur = playerShoot;
  cibleTueur = typeCibleShoot;
  tueurAllie = shooterAllie;
  timeStartedAffichageTue = millis();
  dureeAffichageTue = 2000;
  afficherTue = true;

  // On rend le joueur immunisé pour ne pas qu'il reperde une autre vie instantanément
  isImmune = true;
  timeStartedBeingImmune = millis();
  vie = ceil(vie);
  EEPROM.write(199,respawnsRestants);
  EEPROM.write(198,vie);
  EEPROM.commit();

  // Musique
  myDFPlayer.play(musique[12-1]);
}

void mourir(uint8_t playerShoot, uint8_t typeCibleShoot, bool shooterAllie, uint8_t roleShoot) {
  // Pour l'affichage
  tue = true;
  tueur = playerShoot;
  tueurAllie = shooterAllie;
  cibleTueur = typeCibleShoot;
  timeStartedAffichageTue = millis();
  dureeAffichageTue = r_timeRespawn -20;
  afficherTue = true;

  scores.died(playerShoot, shooterAllie);
  persistScores();
  needRefreshScore = needRefreshAll = true;

  // pour l'état du joueur
  isReloading = false;
  vie = 0;
  vivant = false;
  timeDeath = millis();

  // La musique
  if (respawnsRestants > 0) {
    myDFPlayer.play(musique[13-1]);
    EEPROM.write(198,0);
    EEPROM.commit();
  }
  else {
    myDFPlayer.play(musique[17-1]);
    EEPROM.write(199,0);
    EEPROM.write(198,0);
    EEPROM.commit();
  }

  sendParametersCibles();


}

void revivre() {
  if(respawnsRestants > 0) {
    myDFPlayer.play(musique[14-1]);


    vivant = true;
    isImmune = true;
    timeStartedBeingImmune = millis();
    sendParametersCibles();
    respawnsRestants -= 1;
    vie = r_viesMax;
    munitions = munitionsMax[weapon];
    needRefreshAll = true;
    tue = false;

    EEPROM.write(199,respawnsRestants);
    EEPROM.write(198,vie);
    EEPROM.commit();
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
  lasergame::LcdStatus state;
  state.gun=player;state.main=fieldConsole.role.id;state.team=teamId;state.channel=radio.channel;
  state.playing=started;state.front=connectedCibleAvant;state.back=connectedCibleArriere;
  state.pairing=connection.pairing;state.frontId=savedTargets[0].bytes[5];state.backId=savedTargets[1].bytes[5];
  state.clockKnown=roundClock.known;state.remainingMs=roundClock.left(now);state.untimed=!r_timeGameDuration;
  state.ammo=munitions;state.health=max(0,vie);state.respawns=max(0,respawnsRestants);state.score=scores.points();
  state.alive=vivant;state.reloading=isReloading;
  const uint32_t duration=isReloading?timeReload[weapon]:r_timeRespawn;
  const uint32_t age=now-(isReloading?timeStartedReloading:timeDeath);
  state.actionMs=age>=duration?0:duration-age;
  const String address=WiFi.localIP().toString();state.home=address.c_str();
  state.showHome=!started&&WiFi.status()==WL_CONNECTED&&(now/3000)%2;
  char lines[2][17];lasergame::formatLcd(state,lines);
  if(*lcdNotice&&!lasergame::elapsed(now,lcdNoticeAt,2000)) {
    snprintf(lines[1],17,"%s",lcdNotice);lasergame::padLcd(lines[1]);
  }
  static char drawn[2][17]={};
  for(uint8_t row=0;row<2;++row)if(needRefreshAll||memcmp(lines[row],drawn[row],17)) {
    lcd.setCursor(0,row);lcd.print(lines[row]);memcpy(drawn[row],lines[row],17);
  }
  needRefreshAll=needRefreshScore=needRefreshWeapon=needRefreshMunitions=false;
}

void verifierConnexion() {
  if (maintenanceMode) { maintenance.handle(); return; }
  if (servicingNetwork) return;
  servicingNetwork = true;
  fieldConsole.cache.service();
  fieldConsole.serviceHttpWrites();
  usbConsole.service(fieldConsole);
  // Preserve menu/broadcast payloads while handling incoming game events.
  const Packet previous = myData;
  const uint32_t now = millis();
  networkRoutes.service(radio,fieldConsole.role,started || connection.pairing || (fieldConsole.relayToken && fieldConsole.relayState<4) || fieldConsole.cache.busy());
  fieldConsole.networkBusy=networkRoutes.scanning;
  fieldConsole.mainReady=!networkRoutes.scanning && lasergame::elapsed(now,radio.tunedAt,1500);
  fieldConsole.serviceRelay(now);
  admin=player==fieldConsole.role.id;
  if (!admin) invincible=munitions_illim=rapidFire=false;
  if (fieldConsole.role.dirty) { lasergame::saveRole(fieldConsole.role); Packet claim(lasergame::MainClaim,fieldConsole.role.id); claim.term=fieldConsole.role.generation; radio.broadcast(claim); }
  if (started && roundClock.expired(now)) stopperPartie();
  if (started && !vivant && lasergame::elapsed(now,timeDeath,r_timeRespawn)) revivre();
  if (isReloading && lasergame::elapsed(now,timeStartedReloading,timeReload[weapon])) finishReload();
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
    fieldConsole.forwarded(event,now);
    const auto* clockPeer=fieldConsole.fleet.find(event.from);
    if (started && lasergame::isGun(event.from) && event.from!=lasergame::Mac(addressSelf) && clockPeer &&
        clockPeer->statusFresh(now) && (clockPeer->status&(1<<10)) && clockPeer->match==scores.match && clockPeer->hasRules &&
        (clockPeer->rules>>24)==r_timeGameDuration/60000) roundClock.resync(scores.match,event.packet,now,r_timeGameDuration!=0);
    const uint32_t previousPair = connection.pairRevision;
    connection.receive(event.from, event.packet, now);
    if (previousPair != connection.pairRevision) {
      hitReceiver = lasergame::HitReceiver();
      equipeChosen = true;
      if(!saveCommittedKit()) {servicingNetwork=false;return;}
    }
    if(connection.ready() && !saveCommittedKit()) {servicingNetwork=false;return;}
    radio.flush(connection.out);
    handleGameMessage(event);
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
  if (changed) EEPROM.commit();
  const bool frontReady=connection.peers[0].online&&connection.peers[0].committed;
  const bool backReady=connection.peers[1].online&&connection.peers[1].committed;
  if (connectedCibleAvant != frontReady || connectedCibleArriere != backReady) {
    needRefreshAll = true;
    if (!usbConsole.writing()) Serial.printf("Links: front=%u rear=%u\n", connection.peers[0].online, connection.peers[1].online);
  }
  connectedCibleAvant = frontReady;
  connectedCibleArriere = backReady;
  hasBeenConnectedCible = connection.peers[0].paired || connection.peers[1].paired;
  if (lasergame::elapsed(now,lastTelemetry,100)) {
    static uint8_t report=0;
    switch(report) {
      case 0: publish(Packet(lasergame::Telemetry,hue|(uint32_t(connectedCibleAvant)<<8)|
        (uint32_t(connectedCibleArriere)<<9)|(uint32_t(started)<<10)|(uint32_t(vivant)<<11)|
        (uint32_t(light_on)<<12)|(uint32_t(teamId)<<13)|(uint32_t(uint8_t(munitions))<<16)|
        (uint32_t(uint8_t(respawnsRestants))<<24))); break;
      case 1: if(scores.match)publish(Packet(lasergame::ScorePoints,uint32_t(scores.points())));break;
      case 2: if(scores.match)publish(Packet(lasergame::ScoreStats,scores.kills()|(uint32_t(scores.deaths)<<16)));break;
      case 3: publish(Packet(lasergame::Diagnostics,min(uint32_t(radio.received),uint32_t(65535))|
        (min(uint32_t(radio.malformed+radio.overflow),uint32_t(65535))<<16)));break;
      case 4: publish(Packet(lasergame::Resources,min(uint32_t(ESP.getFreeHeap()),uint32_t(65535))|
        (min(maxServiceGap,uint32_t(65535))<<16)));fieldConsole.metrics(radio,maxServiceGap);maxServiceGap=0;break;
      case 5: publish(Packet(lasergame::Uptime,now/1000));break;
      case 6: publish(Packet(lasergame::Capabilities,14|uint32_t(lasergame::passwordConfigured())));break;
      case 7: publish(Packet(lasergame::Firmware,400));break;
      case 8: {Packet rules(lasergame::RulesStatus,r_nbRespawns|(uint32_t(r_nbMortsDefinitives)<<8)|
        (uint32_t(r_timeRespawn/1000)<<16)|(uint32_t(r_timeGameDuration/60000)<<24));rules.term=uint32_t(r_friendlyFire)|(uint32_t(nb_fois_pistolet_eteint)<<8);publish(rules);break;}
      case 9: if(started&&roundClock.known)publish(Packet(lasergame::RoundClock,roundClock.left(now)));break;
      case 10: {const uint32_t token=lasergame::lastFlashResult();if(token)publish(Packet(lasergame::FlashResult,token));break;}
      case 11: {Packet claim(lasergame::MainClaim,fieldConsole.role.id);claim.term=fieldConsole.role.generation;radio.broadcast(claim);break;}
    }
    report=(report+1)%12;lastTelemetry=now;
  }
  // Spread cumulative kill-credit reports across loops; a missed packet heals.
  if (scores.match && lasergame::elapsed(now, lastCreditReport, 150)) {
    if (creditPlayer != player && scores.credit(creditPlayer))
      radio.send(lasergame::gunMac(creditPlayer), Packet(lasergame::KillCredit, scores.credit(creditPlayer)).inSession(scores.match));
    creditPlayer = creditPlayer % lasergame::kPlayers + 1;
    lastCreditReport = now;
  }
  lasergame::Outgoing command;
  if (!admin) ruleDispatch=255;
  if (ruleDispatch<45) {
    const uint8_t id=ruleDispatch%9+1,rule=ruleDispatch/9;
    const uint32_t values[5]={r_nbRespawns,r_nbMortsDefinitives,r_timeRespawn/1000,r_timeGameDuration/60000,uint32_t(light_on)};
    if (id==player || fieldConsole.queueCommand(id,Packet(lasergame::Respawns+rule,values[rule]),now)) {
      if (++ruleDispatch==45) ruleDispatch=255;
    }
  }
  if (fieldConsole.next(now, command)) {
    fieldConsole.observe({lasergame::Mac(addressSelf), command.packet}, now);
    if (command.to == lasergame::Mac(addressSelf)) handleGameMessage({lasergame::Mac(addressSelf), command.packet});
    else radio.send(command.to, command.packet);
  }
  myData = previous;
  servicingNetwork = false;
  enterRequestedMaintenance();
}

void choixEquipe() {
  digitalWrite(laser, LOW);
  lcd.clear();
  lcd.setCursor(0,0);
  lcd.print("  Choix equipe  ");
  bool confirme = false;
  bool newColor = true;
  lcd.setCursor(0,1);
  String couleur = "noir";
  hue = 32 * uint8_t(hue/32);

  while(not(confirme) and not(equipeChosen) and connectedCibleAvant and connectedCibleArriere) {
    verifierConnexion();
    if(newColor) {
    if (!usbConsole.writing()) Serial.println(hue);
        lcd.setCursor(0,1);
        if(hue == 0)
          couleur = "Rouge";
        else if(hue == 32)
          couleur = "Jaune";
        else if(hue == 64)
          couleur = "Vert clair";
        else if(hue == 96)
          couleur = "Vert";
        else if(hue == 128)
          couleur = "Bleu ciel";
        else if(hue == 160)
          couleur = "Bleu";
        else if(hue == 192)
          couleur = "Violet";
        else if(hue == 224)
          couleur = "Rose";

      String s = "";
      for(int i=0; i<int(float(16-couleur.length())/2.0); i++)
        s += " ";

      lcd.print(s+couleur+ "    ");
      newColor = false;

      sendParametersCibles();
    }

    if(checkButtonPress(0)) { // Bleu
      hue = (hue+32)%256;
      newColor = true;
    }
    else if(checkButtonPress(3)) { // Noir
      hue = (hue-32)%256;
      newColor = true;
    }
    else if(checkButtonPress(1)) { // Gachete
      lcd.clear();
      lcd.setCursor(0, 0);
      lcd.print("Confirmer " + couleur + " ?");
      lcd.setCursor(0, 1);
      lcd.print("Noir:No Bleu:Oui");

      uint32_t timeStart = millis();
      uint8_t choix = 0;

          choix = 1;

      while((choix == 0) and (millis() - timeStart <= 5000)) {
        verifierConnexion();
        if(checkButtonPress(0)) // Bleu
          choix = 1;
        else if(checkButtonPress(3)) // Noir
          choix = 2;
        delay(5);
      }

      if(choix == 1) {
        confirme = true;
        equipeChosen = true;

        sendParametersCibles();

        EEPROM.write(99, hue);
        EEPROM.commit();
      }
      else {
        lcd.clear();
        lcd.setCursor(0,0);
        lcd.print("  Choix equipe  ");
        lcd.setCursor(0,1);
        newColor = true;
      }
    }
    delay(5);
  }

  //chooseRules();
  //started = true;
  needRefreshAll = true;
}

void drawHold(const char* title,uint8_t units,bool first) {
  if (first) {
    for (uint8_t fill=1;fill<=5;++fill) {
      uint8_t glyph[8]={}; for (uint8_t row=2;row<=5;++row) glyph[row]=uint8_t(31<<(5-fill))&31;
      lcd.createChar(fill,glyph);
    }
    lcd.clear(); lcd.print(title);
  }
  lcd.setCursor(0,1);
  for (uint8_t cell=0;cell<16;++cell) {
    const uint8_t fill=units>cell*5?min(uint8_t(5),uint8_t(units-cell*5)):0;
    if (fill) lcd.write(fill); else lcd.print(' ');
  }
}
bool handleDisconnectHold() {
  const bool wasActive = disconnectHold.active;
  const bool pressed = blueButtonPressed() && !digitalRead(buttons[2]) && digitalRead(buttons[1]);
  const bool done = disconnectHold.update(pressed, millis());
  static uint8_t drawn = 255;
  if (!disconnectHold.active) {
    if (wasActive) { drawn = 255; needRefreshAll = true; }
    return false;
  }
  digitalWrite(laser, LOW);
  buttonStates[0] = buttonStates[3] = true;
  const uint8_t units = disconnectHold.progress(millis());
  if (units != drawn || !wasActive) { drawHold("Disconnect",units,!wasActive); drawn=units; }
  if (done) { deconnecter(); digitalWrite(led,LOW); inAdminMenu = inCodeMenu = enteringCodeMenu = false; }
  return true;
}
bool handleMainControls() {
  const bool wasActive=mainHold.active;
  const bool pressed=blueButtonPressed() && !digitalRead(buttons[1]) && digitalRead(buttons[2]);
  const bool done=mainHold.update(pressed,millis());
  static uint8_t page=0,drawn=255;
  if (mainHold.active) {
    digitalWrite(laser,LOW); buttonStates[0]=buttonStates[2]=true;
    const uint8_t units=mainHold.progress(millis());
    if (!wasActive || units!=drawn) { drawHold(admin?"Controls":"Become Main",units,!wasActive); drawn=units; }
    if (done) { page=0; longueurCodeTape=0; inAdminMenu=admin; inCodeMenu=!admin; needRefreshAll=true; }
    return true;
  }
  if (wasActive) { drawn=255; needRefreshAll=true; }
  if (inCodeMenu) {
    if (needRefreshAll || needRefreshScore) {
      lcd.clear(); lcd.print("Become Main"); lcd.setCursor(0,1);
      for (uint8_t i=0;i<longueurCodeTape;++i) lcd.print('*');
      needRefreshAll=needRefreshScore=false;
    }
    menuCode(); return true;
  }
  if (!inAdminMenu) return false;
  digitalWrite(laser,LOW);
  if (!admin) { inAdminMenu=false; needRefreshAll=true; return true; }
  if (checkButtonPress(0)) { page=(page+1)%5; needRefreshAll=true; }
  if (checkButtonPress(3)) { page=(page+4)%5; needRefreshAll=true; }
  if (needRefreshAll) {
    lcd.clear(); lcd.print(page==0?"Start the game":page==1?"Stop the game":page==2?"Game rules":page==3?"Return to base":"Exit");
    lcd.setCursor(0,1); lcd.print("<  Trigger: OK >"); needRefreshAll=false;
  }
  if (checkButtonPress(1)) {
    if (page==0) {
      if (!started && connection.ready()) {
        const auto result=fieldConsole.requestMatch("start");
        if(result.status!=202) {snprintf(lcdNotice,sizeof(lcdNotice),"Start blocked");lcdNoticeAt=millis();}
      } else { lcd.clear(); lcd.print(started?"Game is running":"Pair both targets"); }
    } else if (page==1) {
      fieldConsole.requestMatch("stop");
    } else if (page==2 && !started) chooseRules();
    else if(page==3) {
      if(fieldConsole.requestPlayer(player,"base-return").status!=202) {
        snprintf(lcdNotice,sizeof(lcdNotice),"Return blocked");lcdNoticeAt=millis();
      }
    }
    inAdminMenu=false; needRefreshAll=true;
  }
  return true;
}
bool serviceMainFlash() {
  if (!fieldConsole.relaySelf || !fieldConsole.relayToken || !lasergame::elapsed(millis(),fieldConsole.relayAt,3000)) return false;
  static File image; static bool began=false;
  if (!began) {
    lasergame::ImageMeta meta;
    if (!fieldConsole.cache.metadata("gun",meta) || meta.bytes>ESP.getFreeSketchSpace()) {
      fieldConsole.relayState=4; fieldConsole.relayError="No safe OTA staging space"; fieldConsole.relaySelf=false; return false;
    }
    fieldConsole.end(); esp_now_deinit(); radio.ready=false; digitalWrite(laser,LOW);
    if (!Update.begin(meta.bytes,U_FLASH) || !Update.setMD5(meta.md5)) {
      fieldConsole.relayState=4; fieldConsole.relaySelf=false; lcd.clear(); lcd.print("Update failed"); return false;
    }
    image=fieldConsole.cache.open("gun"); began=true; lcd.clear(); lcd.print("Updating main");
  }
  uint8_t chunk[1024]; const size_t count=image.read(chunk,sizeof(chunk));
  if (count && Update.write(chunk,count)!=count) { Update.end(false); image.close(); lcd.clear(); lcd.print("Update failed"); return true; }
  if (!count) {
    image.close();
    if (Update.end(true)) { lasergame::recordFlashResult(fieldConsole.relayToken); ESP.restart(); }
    lcd.clear(); lcd.print("Update failed");
  }
  return true;
}

void loop() {
  if (relayReceiver.active) { relayReceiver.service(); delay(1); return; }
  if (serviceMainFlash()) { delay(1); return; }
  enterRequestedMaintenance();
  if (maintenanceMode) { maintenance.handle(); delay(1); return; }
  if (!radio.ready) { usbConsole.service(fieldConsole); digitalWrite(laser, LOW); delay(10); return; }
  verifierConnexion();
  if (handleDisconnectHold()) { delay(4); return; }
  if (handleMainControls()) { delay(4); return; }
  //Serial.println("hue = " + String(hue));


  digitalWrite(laser, vivant && checkButtonPressed(2));

  // Si on est en attente de connexion affiche quiv eut se connecter et le choix d'accepter ou de refuser
  // Si on est pas en attente de connexion gère l'affichage de la LED
  verifierConnexion();
  gererAttenteDeConnexion();

  if(connectedCibleAvant and connectedCibleArriere and not(equipeChosen))
    choixEquipe();

  if (!started && !inAdminMenu && !inCodeMenu && !enteringCodeMenu && checkButtonPress(1)) {
    shoot(); // Explicit pairing works even when an older pair is remembered.
  }

  if(equipeChosen and not(started) && connection.ready()) {
    affichage();

    // Controls and rules are available through the hold menu or the API.

    delay(4);
    return;
  }

  // ============= GERE les actions des 4 boutons ================ //
  if((vivant) and not(enteringCodeMenu) && (connection.ready() && started)) {
    if((checkButtonPress(1)) and (millis() - timeLastShot >= (1.0 - 0.7*rapidFire)*timeBetweenShots[weapon]))
      shoot();
    else if(checkButtonPress(3))
      startReload();//changeWeapon();
    else if(checkButtonPress(0))
      startReload();

    // Gère la fin du chargement
    if (isReloading) {
      if(millis() - timeStartedReloading >= timeReload[weapon])
        finishReload();
    }

    // Pour le laser
    if((weapon==2) and isShootingLoop and not(buttonStates[1])) {
      isShootingLoop = false;
      myDFPlayer.pause();
    }
    if(isShootingLoop) {
      irsend.sendNEC(lasergame::encodeShot(player, started && connection.ready() ? 1 + weapon : 0, role, teamId));
      delay(15);
    }
  }
  // ============================================================ //

  // Rafraichit l'ecran LCD si besoin, sinon ne fait rien
  if(afficherTue) {
    if(millis() - timeStartedAffichageTue >= dureeAffichageTue) {
      afficherTue = false;
      needRefreshAll = true;
    }
  }
  affichage();

  if(true) {
    // Faire revivre si on est mort depuis suffisament logntemps
    // Pas besoin de check s'il nous reste des respawns, revivre le fait déja
    if(not(vivant) and (millis() - timeDeath >= r_timeRespawn))
      revivre();

    // Si cela fait plusieurs secondes que l'on a pas été touché, on reprend la vie EN COURS (par exemple si on a 2.4 / 5, on va regen jusqu'a 3/5)

  }

  delay(4);
}

void menuCode() {

  // Rouge
  if((longueurCodeTape < 16) and checkButtonPress(2)) {
    codeTape[longueurCodeTape] = 2;
    longueurCodeTape++;
    needRefreshScore = true;
  }

  // Noir
  if((longueurCodeTape < 16) and checkButtonPress(3)) {
    codeTape[longueurCodeTape] = 3;
    longueurCodeTape++;
    needRefreshScore = true;
  }

  // Bleu
  if((longueurCodeTape < 16) and checkButtonPress(0)) {
    codeTape[longueurCodeTape] = 0;
    longueurCodeTape++;
    needRefreshScore = true;
  }

  // Validation
  if(checkButtonPress(1)) {
    const bool same = lasergame::matchesCode(code, sizeof(code), codeTape, longueurCodeTape);

    if(same && fieldConsole.role.claim(player)) {
      lasergame::saveRole(fieldConsole.role); admin=true;
      inAdminMenu = true;
      inCodeMenu = false;
      longueurCodeTape = 0;
    }
    else {
      snprintf(lcdNotice,sizeof(lcdNotice),"Wrong code");lcdNoticeAt=millis();
      inAdminMenu = false;
      inCodeMenu = false;
      longueurCodeTape = 0;
    }

    needRefreshAll = true;
  }
}

void stopperPartie() {
  started = false;
  vivant = true;
  vie = r_viesMax;
  isReloading = isShootingLoop = false;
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

   EEPROM.commit();
  needRefreshAll = true;
}

void stopAll() {
  myData = Packet(lasergame::Game, 2).inSession(scores.match);
  uint8_t adressGuns[] = {0x32, 0x32, 0x32, 0x32, 0x32, 0x00};

  for(int j=0; j<redondanceEnvoi; j++) {
    for(int p=1; p<=9; p++) {
      if(p != player) {
        adressGuns[5] = p;
        sendGamePacket(adressGuns, (uint8_t *) &myData, sizeof(myData));
        delay(delaiEnvoi);
      }
      verifierConnexion();
    }
  }

  stopperPartie();
}

void menuAdmin() {
  do {
    if(connectedCibleAvant or connectedCibleArriere) { if(chooseBinary("Deconnecter ?", false)) deconnecter(); }
    if((started) and admin) { if(chooseBinary("Stop all ?", false)) stopAll();  }
    if(started) { if(chooseBinary("Stop individuel ?", false)) stopperPartie(); }
    if(chooseBinary("Devenir admin ?", admin)) {
        admin = true;
        EEPROM.write(189, 1);
        EEPROM.commit();
    }
    if (admin) { if(chooseBinary("Use cheats ?", false)) chooseCheats(); }
  } while (!(chooseBinary("Quitter menu ?", true)));

  needRefreshAll = true;
  inAdminMenu = false;
  inCodeMenu = false;
  enteringCodeMenu = false;
}

void chooseCheats() {
  r_timeRespawn      = 1000 *  chooseValue("Duree de la mort", r_timeRespawn/1000, 1, "s");
  r_nbRespawns       = 1    *  chooseValue("Nb. de respawns ", r_nbRespawns, 1, "");
  r_nbMortsDefinitives = 1   * chooseValue("Nb. morts defs  ", r_nbMortsDefinitives, 1, "");
  bool new_light_on           =        chooseBinary("Gilet allumé ?", light_on);
  if(new_light_on != light_on) { light_on = new_light_on; sendParametersCibles(); }
  invincible           =        chooseBinary("Invincible ?", invincible);
  munitions_illim           =        chooseBinary("Mun. illimités ?", munitions_illim);
  rapidFire           =        chooseBinary("Tir rapide ?", rapidFire);
  if(started) { if(chooseBinary("OS adversaires ?", false)) doom(); }

   vie = r_viesMax;
   respawnsRestants = min(r_nbRespawns, uint8_t(254)) + 1;
   if(munitions_illim) munitions = munitionsMax[weapon];

   // ADMIN rights
   EEPROM.write(189, 1); // true

   // Cheats
   EEPROM.write(190, invincible);
   EEPROM.write(191, munitions_illim);
   EEPROM.write(192, rapidFire);

   // Regles
   EEPROM.write(193, r_nbRespawns);
   EEPROM.write(194, r_nbMortsDefinitives);
   EEPROM.write(195, r_timeRespawn / 1000);
   EEPROM.write(197, light_on);

   // Etat partie
   EEPROM.write(198, vie);
   EEPROM.write(199, respawnsRestants);
   EEPROM.write(200, nb_fois_pistolet_eteint);

   EEPROM.commit();
   needRefreshAll = true;
}

void doom() {
  myData.idMessage = 60;
  myData.value = hue;
  uint8_t adressGuns[] = {0x32, 0x32, 0x32, 0x32, 0x32, 0x00};

  for(int j=0; j<redondanceEnvoi; j++) {
    for(int p=1; p<=9; p++) {
      if(p != player) {
        adressGuns[5] = p;
        sendGamePacket(adressGuns, (uint8_t *) &myData, sizeof(myData));
        delay(delaiEnvoi);
      }
      verifierConnexion();
    }
  }
}
