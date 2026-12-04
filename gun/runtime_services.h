#pragma once
#include "report_delivery.h"

lasergame::ColorDelivery colorDelivery;
lasergame::CreditDelivery creditDelivery;
uint32_t reportBoot=0;
bool profileMigration=false;
lasergame::MetadataDelivery<23> metadataDelivery;
lasergame::ReportDiscovery reportDiscovery;
uint8_t targetMetadataKnown[2]={};
uint8_t targetMetadataSource[2]={};
bool targetMetadataPacket(const lasergame::Device& device,uint8_t index,Packet& packet){
  switch(index){
    case 0:packet=Packet(lasergame::Capabilities,device.capabilities&31).inSession(device.mainPlayer);packet.term=device.mainGeneration;return true;
    case 1:packet=Packet(lasergame::Firmware,device.firmware);return true;
    case 2:packet=Packet(lasergame::FlashResult,device.lastFlashToken);return device.lastFlashToken!=0;
    case 3:case 4:return device.metadata.value.packet(index-3,packet);
    default:return false;
  }
}
bool metadataAccepted(const lasergame::Received& event){
  Packet packet=event.packet;lasergame::Mac source=event.from;
  if(packet.idMessage==lasergame::kKitScope){
    if(!lasergame::isGun(source))return false;
    lasergame::RadioReport scope;scope.packet=packet;memcpy(scope.extra,event.extra,sizeof(scope.extra));
    const uint8_t index=source.bytes[5]-1;const auto& state=fieldConsole.reporting;
    return lasergame::validReport(scope)&&packet.term==state.kitBoot[index]&&packet.value==state.kitToken[index]&&
      uint8_t(packet.session())==state.kitTargets[index][0]&&uint8_t(packet.session()>>8)==state.kitTargets[index][1];
  }
  if(packet.idMessage==lasergame::kTargetMetadata){
    lasergame::RadioReport report;report.packet=packet;memcpy(report.extra,event.extra,sizeof(report.extra));
    if(!fieldConsole.fleet.targetMetadataSource(event.from,report,millis(),fieldConsole.reporting,source,packet))return false;
  }
  if(packet.reserved[0]!=lasergame::kProtocolVersion)return false;
  if(!lasergame::isGun(source)&&lasergame::targetMetadataSlot(packet.idMessage)<0)return false;
  const auto* device=fieldConsole.fleet.find(source);if(!device||!device->statusFresh(millis()))return false;
  switch(packet.idMessage){
    case lasergame::Capabilities:return packet.value==(device->capabilities&31)&&packet.session()==device->mainPlayer&&packet.term==device->mainGeneration;
    case lasergame::Firmware:return packet.value==device->firmware;
    case lasergame::FlashResult:return packet.value&&packet.value==device->lastFlashToken;
    case lasergame::MainClaim:return packet.value==fieldConsole.role.id&&packet.term==fieldConsole.role.generation;
    case lasergame::RulesStatus:return device->gun().hasRules&&!(packet.term&~0xff07u)&&packet.value==device->gun().rules&&packet.session()==device->gun().rulesMatch&&
      bool(packet.term&1)==device->gun().friendlyFire&&bool(packet.term&4)==device->gun().hasRuleMode&&bool(packet.term&2)==device->gun().livesMode;
    case lasergame::NamesRevision:return packet.value&&packet.value==device->gun().namesRevision;
    case lasergame::TeamsRevision:return packet.value&&packet.value==device->gun().teamsRevision;
    case lasergame::RuleRevision:return packet.value&&packet.value==device->gun().rulesRevision;
    case lasergame::DefaultsRevision:return packet.value&&packet.value==device->gun().defaultsRevision;
    case lasergame::StateReport:return packet.session()==device->match&&(packet.value&128)&&(packet.term&128)&&
      !(packet.value&~0xffffff83u)&&!(packet.term&~0xffffff81u)&&
      (packet.value>>8)==device->gun().adminRevision&&(packet.term>>8)==device->gun().globalRevision&&
      bool(packet.value&1)==device->gun().disabled&&bool(packet.value&2)==device->gun().adminPaused&&bool(packet.term&1)==device->gun().globalPaused;
    case lasergame::FactoryBegin:
    case lasergame::FactoryEnd:{uint8_t bytes[8];device->metadata.value.bytes(bytes);return device->metadata.value.known&&
      packet.session()==1&&packet.term==lasergame::profileCrc(bytes,8)&&
      packet.value==lasergame::profileRead32(bytes+(packet.idMessage==lasergame::FactoryBegin?0:4));}
    default:return false;
  }
}
void publishMetadata(const Packet& packet,uint8_t slot,uint32_t now){
  fieldConsole.observe({lasergame::Mac(addressSelf),packet},now);
  lasergame::RadioReport report;report.packet=packet;
  lasergame::profileWrite32(report.extra,reportBoot);
  if(packet.idMessage==lasergame::RulesStatus)lasergame::profileWrite32(report.extra+4,fieldConsole.arena.rulesRevision());
  if(metadataDelivery.next(slot,report,now))radio.broadcastReport(report);
}
void serviceMetadata(uint32_t now){
  // Retry state owns metadata timestamps; one producer avoids a second timer
  // array and sends nothing after the exact scoped acknowledgement.
  static uint8_t own=0;const uint8_t ownSlot=own;own=(own+1)%12;
  switch(ownSlot){
    case 0:publish(Packet(lasergame::Capabilities,30|uint32_t(lasergame::passwordConfigured())));break;
    case 1:publish(Packet(lasergame::Firmware,lasergame::kFirmwareCode));break;
    case 2:{Packet rules(lasergame::RulesStatus,r_nbRespawns|(min(uint32_t(r_timeRespawn/1000),uint32_t(255))<<16)|
      (uint32_t(r_timeGameDuration/60000)<<24));rules.term=r_friendlyFire;publish(rules);break;}
    case 3:{const uint32_t token=lasergame::lastFlashResult();if(token)publish(Packet(lasergame::FlashResult,token));break;}
    case 4:{if(fieldConsole.role.id!=player||mainLease410.selfReady(player,fieldConsole.role))publishMetadata(mainAnnouncement(now),ownSlot,now);break;}
    case 5:publish(Packet(lasergame::NamesRevision,fieldConsole.arena.namesRevision()));break;
    case 6:publish(Packet(lasergame::TeamsRevision,fieldConsole.arena.teamsRevision()));break;
    case 7:publish(Packet(lasergame::RuleRevision,fieldConsole.arena.rulesRevision()));break;
    case 8:publishAdmin();break;
    case 9:case 10:{lasergame::HardwareMetadata data;data.factory=radio.factoryMac;data.known=radio.factoryKnown;
      Packet packet;if(data.packet(ownSlot-9,packet))publishMetadata(packet,ownSlot,now);break;}
    case 11:publish(Packet(lasergame::DefaultsRevision,fieldConsole.arena.defaultsRevision()));break;
  }
  uint8_t missing=0;if(reportDiscovery.next(now,missing))radio.send(lasergame::gunMac(missing),Packet(lasergame::kMetadataRequest,0));
  uint16_t mask=0;for(uint8_t id=1;id<=lasergame::kPlayers;++id){const auto* peer=fieldConsole.fleet.find(lasergame::gunMac(id));
    if(id!=player&&peer&&peer->statusFresh(now))mask|=uint16_t(1)<<(id-1);}
  metadataDelivery.scope(mask,now);
  static uint8_t cursor=0;const uint8_t slot=cursor/5,index=cursor%5;cursor=(cursor+1)%10;
  if(targetMetadataSource[slot]!=connection.peers[slot].mac.bytes[5]){targetMetadataKnown[slot]=0;targetMetadataSource[slot]=connection.peers[slot].mac.bytes[5];}
  const auto& peer=connection.peers[slot];
  if(!(targetMetadataKnown[slot]&(1<<index))||!peer.online||!peer.committed||
     lasergame::elapsed(now,peer.lastSeen,lasergame::kTimeoutMs)||!connection.commitToken)return;
  lasergame::RadioReport report;report.packet=Packet(lasergame::kTargetMetadata,connection.commitToken).inSession(peer.mac.bytes[5]);
  const auto* device=fieldConsole.fleet.find(peer.mac);Packet packet;
  if(!device||!targetMetadataPacket(*device,index,packet))return;
  report.packet.term=reportBoot;memcpy(report.extra,&packet,12);
  if(metadataDelivery.next(13+slot*5+index,report,now))radio.broadcastReport(report);
}
void publishKit(uint32_t status,uint32_t details,uint32_t action,uint32_t now){
  static uint32_t sequence=0,scopeSequence=0,token=0;static uint8_t scopeFront=0,scopeBack=0;
  const uint8_t front=lasergame::isTarget(connection.peers[0].mac)?connection.peers[0].mac.bytes[5]:0;
  const uint8_t back=lasergame::isTarget(connection.peers[1].mac)?connection.peers[1].mac.bytes[5]:0;
  if(!scopeSequence||token!=connection.commitToken||front!=scopeFront||back!=scopeBack){
    token=connection.commitToken;if(!++sequence)++sequence;scopeSequence=sequence;
    scopeFront=front;scopeBack=back;
  }
  const auto scope=lasergame::kitScope(token,reportBoot,scopeSequence,front,back);
  lasergame::Received scopeEvent(lasergame::Mac(addressSelf),scope.packet);memcpy(scopeEvent.extra,scope.extra,sizeof(scopeEvent.extra));
  fieldConsole.observe(scopeEvent,now);
  if(metadataDelivery.next(12,scope,now))radio.broadcastReport(scope);
  if(!++sequence)++sequence;
  const auto report=lasergame::kitReport(scores.match,status,details,action,
    front,back,connection.pairHue,token,reportBoot,
    connection.peers[0].online?min(uint32_t(12),(uint32_t(now-connection.peers[0].lastSeen)+249)/250):0,
    connection.peers[1].online?min(uint32_t(12),(uint32_t(now-connection.peers[1].lastSeen)+249)/250):0,sequence);
  lasergame::Received event(lasergame::Mac(addressSelf),report.packet);memcpy(event.extra,report.extra,sizeof(event.extra));
  fieldConsole.observe(event,now);radio.broadcastReport(report);
}
void publishHealth(uint32_t now){
  const auto report=lasergame::healthReport(
    min(uint32_t(radio.received),uint32_t(65535))|(min(uint32_t(radio.malformed+radio.overflow),uint32_t(65535))<<16),
    min(uint32_t(ESP.getFreeHeap()),uint32_t(65535))|(min(maxServiceGap,uint32_t(65535))<<16),now/1000,reportBoot);
  lasergame::Received event(lasergame::Mac(addressSelf),report.packet);memcpy(event.extra,report.extra,sizeof(event.extra));
  fieldConsole.observe(event,now);radio.broadcastReport(report);fieldConsole.metrics(radio,maxServiceGap);maxServiceGap=0;
}
void publishStats(uint32_t now){
  const uint16_t kills=scores.kills(),deaths=scores.deaths;
  uint8_t data[12];lasergame::profileWrite32(data,uint32_t(scoreLedger.points()));
  lasergame::profileWrite32(data+4,kills|(uint32_t(deaths)<<16));
  const bool creditPending=creditDelivery.pending(scoreLedger,player);
  lasergame::profileWrite32(data+8,(gameState.shotsKnown?1u:0u)|(creditPending?2u:0u));
  const uint32_t key=lasergame::profileCrc(data,sizeof(data));
  static uint32_t lastKey=0,lastShots=0,lastAt=0;static uint16_t match=0;static bool seen=false;
  const bool changed=!seen||key!=lastKey||match!=scores.match;
  if(seen&&match==scores.match&&changed&&!lasergame::elapsed(now,lastAt,100))return;
  if(!changed&&!lasergame::elapsed(now,lastAt,gameState.shots!=lastShots?1000:2000))return;
  const uint64_t total=uint64_t(gameState.shotRevision)+kills+deaths+scoreLedger.observationRevision();
  if(total>UINT32_MAX/2)return;
  const auto report=lasergame::statsReport(scores.match,scoreLedger.points(),kills,deaths,
    gameState.shots,gameState.shotRevision,gameState.shotsKnown,uint32_t(total*2)|(gameState.shotsKnown?0:1),creditPending);
  if(!lasergame::validReport(report))return;
  lasergame::Received event(lasergame::Mac(addressSelf),report.packet);memcpy(event.extra,report.extra,sizeof(event.extra));
  fieldConsole.observe(event,now);radio.broadcastReport(report);
  seen=true;lastKey=key;lastShots=gameState.shots;lastAt=now;match=scores.match;
}

// Main-loop adapters for the bounded, hardware-independent 4.1 contracts.
// Included after the gun's hardware objects/globals; never called from RX/TCP
// callbacks. Wire validation belongs to lib/LaserGame, while this file stages
// EEPROM candidates and applies them to the local gun only after a safe commit.
lasergame::SettingsReceiver settingsReceiver;
lasergame::SettingsSender settingsSender;
uint8_t settingsPeer = 0, settingsMain = 0;
uint32_t settingsTerm = 0, settingsBootAt = 0, settingsRequestAt = 0;
bool settingsSending = false, settingsReady = false;
bool teamConfirmationPending = false;
uint8_t teamConfirmationTeam = 0;
uint32_t teamConfirmationAt = 0;
uint32_t settingsPullAt = 0, settingsPullRetry = 0;
uint8_t settingsPullPeer = 0, settingsPullKind = 0;

const char* playerName41(uint8_t id) {
  const char* name = fieldConsole.arena.playerName(id);
  return name ? name : "UNKNOWN";
}
const char* teamName41(uint8_t id) {
  const auto* team = fieldConsole.arena.team(id);
  return team ? team->name : "UNKNOWN";
}

void applyArenaRuntime() {
  const auto& rules = fieldConsole.arena.rules();
  r_timeRespawn = rules.respawnMs;
  r_timeGameDuration = uint32_t(rules.minutes) * 60000;
  r_nbRespawns = rules.livesMode() ? rules.lives - 1 : 255;
  const uint8_t lightOverride = EEPROM.read(231);
  light_on = lightOverride <= 1 ? bool(lightOverride)
                                : rules.lights() && !fieldConsole.arena.team(teamId)->lightsOff();
  r_friendlyFire = rules.friendlyFire();
  timeReload[0] = rules.reloadMs;
  timeBetweenShots[0] = rules.fireIntervalMs;
  munitionsMax[0] = rules.ammoMax;
  // Capacity changes clamp ammunition; they never refill it.
  munitions = min(munitions, int(rules.ammoMax));
  hue = lasergame::teamHue(teamId);
  sendParametersCibles();
  needRefreshAll = true;
}
bool saveArena(const lasergame::ArenaSettings& next) {
  const bool firingChanged = next.rules().holdToFire() != fieldConsole.arena.rules().holdToFire();
  if (!next.encodePersistent(EEPROM.getDataPtr(), EEPROM.length()) || !lasergame::commitStorage()) {
    showError("Storage error", "Settings blocked", true);
    return false;
  }
  fieldConsole.arena = next;
  if (firingChanged) triggerGate.block();
  applyArenaRuntime();
  if (radio.ready && fieldConsole.selfId == player) {
    publish(Packet(lasergame::NamesRevision, next.namesRevision()));
    publish(Packet(lasergame::TeamsRevision, next.teamsRevision()));
    publish(Packet(lasergame::RuleRevision, next.rulesRevision()));
  }
  return true;
}
bool setLocalTeam(uint8_t team, bool confirmed, uint32_t revision = 0) {
  if (team >= lasergame::kTeams) return false;
  if (teamId == team && equipeChosen == confirmed && !revision) return true;
  if (revision && revision <= gameState.localRevision)
    return revision == gameState.localRevision && teamId == team && equipeChosen == confirmed;
  auto candidate = gameState;
  candidate.started = started;
  candidate.match = scores.match;
  candidate.alive = vivant;
  candidate.ammo = munitions;
  candidate.budget = respawnsRestants;
  if (revision) candidate.localRevision = revision;
  EEPROM.write(249, team | (uint8_t(r_friendlyFire) << 4));
  EEPROM.write(624, confirmed);
  EEPROM.write(99, lasergame::teamHue(team));
  if (!candidate.encode(EEPROM.getDataPtr(), EEPROM.length(), millis()) ||
      !lasergame::commitStorage()) {
    showError("Storage error", "Team not saved", true);
    return false;
  }
  gameState = candidate;
  teamId = team;
  hue = lasergame::teamHue(team);
  equipeChosen = confirmed;
  const uint8_t lightOverride = EEPROM.read(231);
  light_on = lightOverride <= 1 ? bool(lightOverride)
                                : fieldConsole.arena.rules().lights() &&
                                      !fieldConsole.arena.team(team)->lightsOff();
  sendParametersCibles();
  needRefreshAll = true;
  return true;
}
bool confirmTeam41(uint8_t team) {
  if (team >= lasergame::kTeams || started || !connection.ready()) return false;
  if (teamConfirmationPending) return true;
  uint8_t bytes[32];
  const uint32_t request = os_random() | 1;
  const size_t length =
      lasergame::encodeControl48(bytes, sizeof(bytes), request, lasergame::AssignTeam, player,
                                 fieldConsole.arena.teamsRevision(), &team, 1, fieldConsole.role.id,
                                 fieldConsole.role.generation);
  if (!length || !fieldConsole.beginLocalCommand(bytes, length, millis())) return false;
  // Keep the selection open until Main's authoritative echo is persisted.
  teamConfirmationPending = true;
  teamConfirmationTeam = team;
  teamConfirmationAt = millis();
  return true;
}
void getRules(int32_t* v) {
  const auto& r = fieldConsole.arena.rules();
  const int32_t values[] = {int32_t(r.respawnMs),
                            int32_t(r.reloadMs),
                            r.fireIntervalMs,
                            r.ammoMax,
                            r.mode,
                            r.lives,
                            r.unlimitedAmmo(),
                            r.minutes,
                            r.lights(),
                            r.friendlyFire(),
                            r.deathFront,
                            r.deathBack,
                            r.killFront,
                            r.killBack,
                            r.holdToFire(),
                            r.disableShootingSound(),
                            r.disableKillConfirmationSound(),r.unsafeIr(),r.irDecoder()};
  memcpy(v, values, sizeof(values));
}
bool applyRules(const int32_t* v) {
  if (!admin || !settingsReady || !v) return false;
  if (setupJob.state.busy) return false;
  for (uint8_t i = 0; i < lasergame::DisplayState::ruleCount; ++i)
    if (v[i] < lasergame::ruleField(i).minimum || v[i] > lasergame::ruleField(i).maximum)
      return false;
  lasergame::GameRules r;
  r.respawnMs = v[0];
  r.reloadMs = v[1];
  r.fireIntervalMs = v[2];
  r.ammoMax = v[3];
  r.mode = v[4];
  r.lives = v[5];
  r.minutes = v[7];
  r.flags = (v[8] ? 1 : 0) | (v[9] ? 2 : 0) | (v[6] ? 4 : 0) | (v[14] ? 8 : 0) | (v[15] ? 16 : 0) |
            (v[16] ? 32 : 0) | (fieldConsole.arena.rules().flags & 64) | (v[4]==1&&v[17] ? 128 : 0);
  r.deathFront = v[10];
  r.deathBack = v[11];
  r.killFront = v[12];
  r.killBack = v[13];
  r.reservedByte=v[18];
  auto next = fieldConsole.arena;
  return (!(started || (fieldConsole.gameDescriptor.valid() && !fieldConsole.gameDescriptor.ended)) ||
          r.mode == fieldConsole.arena.rules().mode) &&
         next.setRules(r) && saveArena(next);
}
bool applyCheats(bool immune, bool unlimited, bool rapid) {
  if (!admin) return false;
  if (setupJob.state.busy) return false;
  const uint8_t desired = (immune ? 1 : 0) | (unlimited ? 2 : 0) | (rapid ? 4 : 0);
  if (desired == gameState.cheats) return true;
  uint32_t ticket;
  if (!reserveTicket(gameState.localRevision, ticket)) return false;
  EEPROM.write(190, immune);
  EEPROM.write(191, unlimited);
  EEPROM.write(192, rapid);
  auto next = gameState;
  next.cheats = desired;
  next.localRevision = ticket;
  if (!next.encode(EEPROM.getDataPtr(), EEPROM.length(), millis()) || !lasergame::commitStorage()) {
    showError("Storage error", "Cheats blocked", true);
    return false;
  }
  gameState = next;
  lastIssuedTicket = ticket;
  invincible = immune;
  munitions_illim = unlimited;
  rapidFire = rapid;
  return true;
}
void commandError(lasergame::AckCode code) {
  const char* message = code == lasergame::AckStorage    ? "Storage error"
                        : code == lasergame::AckTimeout  ? "Reply timeout"
                        : code == lasergame::AckConflict ? "Settings changed"
                        : code == lasergame::AckUpgrade  ? "Upgrade required"
                                                           : "Command rejected";
  showError(message, "Check monitor",
          code == lasergame::AckStorage && lasergame::storageGuard().failed);
}

bool loadExtension() {
  profileMigration=!lasergame::ArenaSettings::migrationDone(EEPROM.getConstDataPtr(),EEPROM.length());
  const bool absent =
      lasergame::ArenaSettings::persistentAbsent(EEPROM.getConstDataPtr(), EEPROM.length());
  const bool legacyDefaults = !memcmp(EEPROM.getConstDataPtr() + 256, "AP42", 4);
  policyMigration = absent || legacyDefaults || !memcmp(EEPROM.getConstDataPtr() + 256, "AP41", 4);
  legacyActiveStopped = policyMigration && started;
  if (absent) {
    fieldConsole.arena.importLegacyRules(r_nbRespawns, 0, r_timeRespawn, r_timeGameDuration / 60000,
                                         light_on, r_friendlyFire);
    if (scores.match) {
      if (!scoreLedger.importLegacy(scores)) return false;
    } else
      scoreLedger.reset(0);
    roundClock = lasergame::EpochClock();
    roundClock.epoch = scores.match ? 1 : 0;
    roundClock.timed = started && r_timeGameDuration;
    equipeChosen = false;
    EEPROM.write(624, 0);
    EEPROM.write(231, 2);
    if(!fieldConsole.arena.encodePersistent(EEPROM.getDataPtr(), EEPROM.length()))return false;
    persistScores();
    // Stage the extension with kind/pairing migration; setup commits once.
  } else {
    const bool legacy = !memcmp(EEPROM.getConstDataPtr() + 256, "AP41", 4);
    if (!(legacy ? fieldConsole.arena.migrateInitialProfile(EEPROM.getConstDataPtr(), EEPROM.length())
          : legacyDefaults
              ? fieldConsole.arena.migrateDefaultsProfile(EEPROM.getConstDataPtr(), EEPROM.length())
              : fieldConsole.arena.decodePersistent(EEPROM.getConstDataPtr(), EEPROM.length())) ||
        !scoreLedger.decodePersistent(EEPROM.getConstDataPtr(), EEPROM.length()) ||
        scoreLedger.match() != scores.match ||
        !roundClock.decodePersistent(EEPROM.getConstDataPtr(), EEPROM.length(), scores.match) ||
        EEPROM.read(624) > 1)
      return false;
    equipeChosen = EEPROM.read(624) == 1;
    if (legacy || legacyDefaults) {
      started = false;
      EEPROM.write(100, 0);
      if (legacy) {
        for (size_t i = 640; i < 704; ++i) EEPROM.write(i, 0);
        for (size_t i = 740; i < 748; ++i) EEPROM.write(i, 0);
      }
      setupJournal = lasergame::SetupJournal();
      setupJournal.phase = 4;
      setupJournal.encode(EEPROM.getDataPtr(), EEPROM.length());
      if (!fieldConsole.arena.encodePersistent(EEPROM.getDataPtr(), EEPROM.length()) ||
          !lasergame::commitStorage())
        return false;
    }
  }
  if (absent) {
    setupJournal = lasergame::SetupJournal();
    setupJournal.phase = 4;
    setupJournal.encode(EEPROM.getDataPtr(), EEPROM.length());
  }
  if (!policyMigration && !setupJournal.decode(EEPROM.getConstDataPtr(), EEPROM.length()))
    return false;
  if (setupJournal.phase == 4) policyMigration = true;
  if (setupJournal.phase == 1) {
    setupJournal.phase = 3;
    setupJournal.errorCode = lasergame::SetupInterrupted;
    if (!setupJournal.encode(EEPROM.getDataPtr(), EEPROM.length()) || !lasergame::commitStorage())
      return false;
  }
  setupJob.state.known = true;
  setupJob.state.requestId = setupJournal.requestId;
  setupJob.state.mask = setupJournal.phase == 3 ? setupJournal.mask : 0;
  setupJob.state.failed = setupJournal.phase == 3;
  setupJob.state.errorCode = setupJournal.errorCode;
  if(profileMigration){
    if(!fieldConsole.arena.encodePersistent(EEPROM.getDataPtr(),EEPROM.length())||
       !scores.encodePersistent(EEPROM.getDataPtr(),EEPROM.length())||
       !scoreLedger.encodePersistent(EEPROM.getDataPtr(),EEPROM.length()))return false;
    // Setup journals this staged profile with identity/pairing, not a separate
    // early write. Legacy IDs, names, scores and their byte addresses stay put.
  }
  const uint8_t savedTeam=EEPROM.read(249);
  if(savedTeam!=255){teamId=savedTeam&15;r_friendlyFire=savedTeam&16;}
  for (uint8_t i = 0; i < lasergame::kPlayers; ++i) noticeRevision[i] = scoreLedger.receivedRevision(i + 1);
  applyArenaRuntime();
  return true;
}

void observeSettings(const lasergame::Received& event, uint32_t now) {
  settingsReceiver.authority(fieldConsole.role.id, fieldConsole.role.generation);
  if (settingsSending && event.from == lasergame::gunMac(settingsPeer) &&
      settingsSender.acknowledge(event.packet)) {
    settingsSender.cancel();
    settingsSending = false;
  }
  if (event.packet.idMessage == lasergame::DatasetRequest && !event.packet.session() &&
      fieldConsole.role.controls(event.from, event.packet) && event.packet.value >= 1 &&
      event.packet.value <= 4 && !settingsSending) {
    settingsPeer = fieldConsole.role.id;
    settingsSending =
        settingsSender.begin(lasergame::SettingsDataset(event.packet.value), fieldConsole.arena,
                               fieldConsole.role.generation, now);
    return;
  }
  // A new Main explicitly requests a higher peer snapshot rather than erasing it.
  const bool requested =
      admin && settingsPullPeer && event.from == lasergame::gunMac(settingsPullPeer) &&
      !lasergame::elapsed(now, settingsPullAt, 3000) &&
      ((event.packet.idMessage >= 90 && event.packet.idMessage <= 101 &&
        uint8_t(1 + (event.packet.idMessage - 90) / 4) == settingsPullKind) ||
       (event.packet.idMessage >= 129 && event.packet.idMessage <= 132 && settingsPullKind == 4));
  const uint8_t peer = requested ? settingsPullPeer : 0;
  const auto result =
      settingsReceiver.receive(event.from, event.packet, now, fieldConsole.arena, peer);
  if (result == lasergame::SettingsReady || result == lasergame::SettingsAlreadyApplied) {
    lasergame::ArenaSettings next;
    if (!settingsReceiver.candidate(fieldConsole.arena, next)) return;
    if (result == lasergame::SettingsReady && !saveArena(next)) return;
    radio.send(event.from, settingsReceiver.acknowledgement());
    settingsReceiver.cancel();
  }
}
bool reconcileRuleMode(uint32_t now){
  if(!admin||started||fieldConsole.fleet.anyPlaying(now)||fieldConsole.startJob.active()||
     (fieldConsole.gameDescriptor.valid()&&!fieldConsole.gameDescriptor.ended))return false;
  const uint32_t revision=fieldConsole.arena.rulesRevision();if(revision==UINT32_MAX)return false;
  for(const auto& d:fieldConsole.fleet.devices)
    if(lasergame::isGun(d.mac)&&d.mac.bytes[5]!=player&&d.statusFresh(now)&&d.firmware>=409&&
       d.gun().hasRules&&d.gun().hasRuleMode&&d.gun().rulesRevision==revision&&
       d.gun().livesMode!=fieldConsole.arena.rules().livesMode()){
      // Equal revisions from independently configured guns can hide a mode
      // conflict. Reissue Main's complete rules at a new durable revision once.
      uint8_t bytes[32];fieldConsole.arena.encodeDataset(lasergame::RulesDataset,bytes,sizeof(bytes));
      auto next=fieldConsole.arena;
      return next.apply(lasergame::RulesDataset,bytes,sizeof(bytes),revision+1)&&saveArena(next);
    }
  return false;
}
void serviceSettings(uint32_t now) {
  if (settingsMain != fieldConsole.role.id || settingsTerm != fieldConsole.role.generation) {
    settingsMain = fieldConsole.role.id;
    settingsTerm = fieldConsole.role.generation;
    settingsSender.cancel();
    settingsReceiver.authority(settingsMain, settingsTerm);
    settingsSending = false;
    settingsPeer = 0;
    settingsReady = fieldConsole.profileReady = false;
    settingsBootAt = now;
    settingsPullPeer = settingsPullKind = 0;
  }
  settingsReceiver.tick(now);
  if (teamConfirmationPending &&
      ((equipeChosen && teamId==teamConfirmationTeam) || lasergame::elapsed(now, teamConfirmationAt, 3000))) {
    teamConfirmationPending = false;
    if (!equipeChosen || teamId!=teamConfirmationTeam) {
      display.teamPending=false;
      showError("Team timeout", "Try selection");
    }
  }
  if (fieldConsole.updateBusy()) return;
  if (settingsSending) {
    Packet packet;
    if (settingsSender.next(now, packet)) radio.send(lasergame::gunMac(settingsPeer), packet);
    if (settingsSender.expired(now)) {
      settingsSender.cancel();
      settingsSending = false;
    }
    return;
  }
  settingsReady = lasergame::elapsed(now, settingsBootAt, 3000);
  fieldConsole.profileReady = settingsReady;
  if (!admin) return;
  // Recover higher peer revisions before Main pushes its own snapshots. A
  // failed three-second pull cools down for five seconds without dropping the
  // saved profile or stopping an existing game; starting/editing stays blocked.
  for (uint8_t dataset = 1; dataset <= 4; ++dataset) {
    const auto kind = lasergame::SettingsDataset(dataset);
    const lasergame::Device* highest = nullptr;
    uint32_t revision = fieldConsole.arena.revision(kind);
    for (const auto& d : fieldConsole.fleet.devices)
      if (lasergame::isGun(d.mac) && d.mac.bytes[5] != player && d.online(now) &&
          d.firmware >= 403) {
        const uint32_t r = dataset == 1   ? d.gun().namesRevision
                           : dataset == 2 ? d.gun().teamsRevision
                           : dataset == 3 ? d.gun().rulesRevision
                                          : d.gun().defaultsRevision;
        if (r > revision) {
          revision = r;
          highest = &d;
        }
      }
    if (highest) {
      settingsReady = fieldConsole.profileReady = false;
      settingsPeer = highest->mac.bytes[5];
      if (settingsPullPeer != settingsPeer || settingsPullKind != dataset) {
        settingsPullPeer = settingsPeer;
        settingsPullKind = dataset;
        settingsPullAt = now;
        settingsPullRetry = now;
      }
      if (lasergame::elapsed(now, settingsPullAt, 3000) &&
          !lasergame::elapsed(now, settingsPullRetry, 5000)) {
        if (settingsPullRetry == settingsPullAt) {
          showError("Settings timeout", "Waiting for Main");
          settingsPullRetry = now;
        }
        return;
      }
      if (lasergame::elapsed(now, settingsPullRetry, 5000)) {
        settingsPullAt = now;
        settingsPullRetry = now;
      }
      if (lasergame::elapsed(now, settingsRequestAt, 600)) {
        Packet request(lasergame::DatasetRequest, dataset);
        request.term = settingsTerm;
        radio.send(highest->mac, request);
        settingsRequestAt = now;
      }
      return;
    }
  }
  if (!settingsReady) return;
  settingsPullPeer = settingsPullKind = 0;
  if(reconcileRuleMode(now))return;
  for (const auto& d : fieldConsole.fleet.devices)
    if (lasergame::isGun(d.mac) && d.mac.bytes[5] != player && d.online(now) && d.firmware >= 403) {
      for (uint8_t dataset = 1; dataset <= 4; ++dataset) {
        const uint32_t r = dataset == 1   ? d.gun().namesRevision
                           : dataset == 2 ? d.gun().teamsRevision
                           : dataset == 3 ? d.gun().rulesRevision
                                          : d.gun().defaultsRevision;
        const auto kind = lasergame::SettingsDataset(dataset);
        if (r < fieldConsole.arena.revision(kind)) {
          settingsPeer = d.mac.bytes[5];
          settingsSending = settingsSender.begin(kind, fieldConsole.arena, settingsTerm, now);
          return;
        }
      }
    }
}

void serviceTargetColor(uint32_t now) {
  if(!equipeChosen||display.teamRequired)return;
  const auto* team = fieldConsole.arena.team(teamId);
  if (!team) return;
  for(uint8_t i=0;i<2;++i){const auto& peer=connection.peers[i];if(!peer.online||!peer.committed){colorDelivery.disconnect(i);continue;}if(!peer.stateEchoed)continue;
    {lasergame::RadioReport report;
      if(colorDelivery.next(i,peer.mac,team->color(),connection.commitToken,reportBoot,now,report))radio.sendReport(peer.mac,report);
    }
  }
  if(colorDelivery.takeFailures())showError(F("RGB ACK timeout"),F("Will retry"));
}

bool setVolume(uint8_t next) {
  using namespace lasergame;
  if (next > kMaxVolume) return false;
  if (volume == next && EEPROM.read(kVolumeOffset) == next &&
      EEPROM.read(kVolumeOffset + 1) == kVolumeMarker) return true;
  EEPROM.write(kVolumeOffset, next);
  EEPROM.write(kVolumeOffset + 1, kVolumeMarker);
  if (!commitStorage()) {
    showError(F("Volume error"), F("Save failed"), true);
    return false;
  }
  volume = next;
  myDFPlayer.volume(next);
  return true;
}
void gunPowerHardware(){
  connection.lowPower=fieldConsole.lowPowerState.on;
  lasergame::blueUpdate().idle(led,fieldConsole.lowPowerState.on);
  lasergame::blueUpdate().stop();
  if(fieldConsole.lowPowerState.on){soundQueue.clear();triggerGate.block();digitalWrite(laser,LOW);lcd.noBacklight();myDFPlayer.sleep();}
  else{myDFPlayer.wakeUp();myDFPlayer.volume(volume);lcd.backlight();needRefreshAll=true;}
}
lasergame::AckCode applyGunPower(const Packet& packet){
  using namespace lasergame;
  if(started||(fieldConsole.gameDescriptor.valid()&&!fieldConsole.gameDescriptor.ended)||connection.pairing||connection.pairRequested)return AckBusy;
  uint8_t bytes[kPowerRecordBytes];for(size_t i=0;i<sizeof(bytes);++i)bytes[i]=EEPROM.read(kGunPowerOffset+i);
  LowPowerState current;bool duplicate=false;auto status=current.decode(bytes)?current.check(fieldConsole.role.id,packet,duplicate):AckStorage;
  if(status!=AckOk||duplicate)return status;
  current.main=fieldConsole.role.id;current.generation=packet.term;current.ticket=packet.value>>8;current.on=packet.value&1;current.encode(bytes);
  for(size_t i=0;i<sizeof(bytes);++i)EEPROM.write(kGunPowerOffset+i,bytes[i]);
  uint8_t role[8];encodeMain(fieldConsole.role,role);for(size_t i=0;i<sizeof(role);++i)EEPROM.write(232+i,role[i]);
  gameState.localRevision=gameState.localRevision>current.ticket?gameState.localRevision:current.ticket;
  if(!gameState.encode(EEPROM.getDataPtr(),EEPROM.length(),millis())||!commitStorage())return AckStorage;
  fieldConsole.role.dirty=false;fieldConsole.lowPowerState=current;fieldConsole.powerExpected=current.value();gunPowerHardware();return AckOk;
}
void publishPower(uint32_t now){
  static uint32_t value=UINT32_MAX,term=0,changedAt=0,at=0;static uint8_t owner=0;
  if(!fieldConsole.lowPowerState.valid)return;
  const uint32_t next=fieldConsole.lowPowerState.value();
  const uint32_t generation=fieldConsole.lowPowerState.ticket?fieldConsole.lowPowerState.generation:fieldConsole.role.generation;
  const uint8_t main=fieldConsole.lowPowerState.ticket?fieldConsole.lowPowerState.main:fieldConsole.role.id;
  if(next!=value||term!=generation||owner!=main){value=next;term=generation;owner=main;changedAt=now;at=now-3000;}
  const uint32_t period=fieldConsole.lowPowerState.on||!lasergame::elapsed(now,changedAt,20000)?3000:30000;
  if(!lasergame::elapsed(now,at,period))return;at=now;
  Packet report(lasergame::kLowPowerReport,value);report.term=term;report.inSession(lasergame::kLowPowerScope|owner);
  fieldConsole.observe({lasergame::Mac(addressSelf),report},now);radio.broadcast(report);
}
lasergame::AckCode wakeGunFromButtons(){
  using namespace lasergame;
  if(!fieldConsole.lowPowerState.on)return AckOk;
  if(storageGuard().failed||!fieldConsole.lowPowerState.valid)return AckStorage;
  uint32_t minimum=fieldConsole.lowPowerState.ticket;
  if(gameState.localRevision>minimum)minimum=gameState.localRevision;
  if(gameState.globalRevision>minimum)minimum=gameState.globalRevision;
  if(minimum>=0xffffff)return AckStorage;
  Packet wake(kLowPowerCommand,(minimum+1)<<8);wake.term=fieldConsole.role.generation;wake.inSession(kLowPowerScope);
  return applyGunPower(wake); // One local guarded commit; no Main request or kit command.
}
bool resetGunState(uint8_t color,uint32_t ticket){
  if(started||!ticket||ticket>lasergame::kRevisionMax||ticket<=gameState.localRevision)return false;
  uint8_t receipt[lasergame::kTargetResetBytes];for(size_t i=0;i<sizeof(receipt);++i)receipt[i]=EEPROM.read(lasergame::kGunResetOffset+i);
  lasergame::TargetResetFence fence;if(!fence.decode(receipt))return false;
  lasergame::Packet request(lasergame::kKitReset,(ticket<<8)|color);request.term=fieldConsole.role.generation;request.inSession(lasergame::kKitResetScope);
  bool duplicate=false;if(fence.check(fieldConsole.role.id,request,duplicate)!=lasergame::AckOk||duplicate)return false;
  uint8_t power[lasergame::kPowerRecordBytes],test[lasergame::kTestRecordBytes];
  for(size_t i=0;i<sizeof(power);++i)power[i]=EEPROM.read(lasergame::kGunPowerOffset+i);
  for(size_t i=0;i<sizeof(test);++i)test[i]=EEPROM.read(lasergame::kGunTestOffset+i);
  if(lasergame::stagePowerOff(power,fieldConsole.role.id,fieldConsole.role.generation,ticket)!=lasergame::AckOk||
     lasergame::stageTestOff(test,fieldConsole.role.id,fieldConsole.role.generation,ticket)!=lasergame::AckOk)return false;
  fence.main=fieldConsole.role.id;fence.generation=fieldConsole.role.generation;fence.ticket=ticket;fence.hue=color;fence.encode(receipt);
  for(size_t i=0;i<sizeof(receipt);++i)EEPROM.write(lasergame::kGunResetOffset+i,receipt[i]);
  for(size_t i=0;i<sizeof(power);++i)EEPROM.write(lasergame::kGunPowerOffset+i,power[i]);
  for(size_t i=0;i<sizeof(test);++i)EEPROM.write(lasergame::kGunTestOffset+i,test[i]);
  uint8_t role[8];lasergame::encodeMain(fieldConsole.role,role);for(size_t i=0;i<sizeof(role);++i)EEPROM.write(232+i,role[i]);
  gameState.localRevision=ticket;gameState.stop();gameState.disabled=gameState.adminPaused=gameState.globalPaused=false;
  gameState.alive=vivant=true;vie=kAliveValue;gameState.ammo=munitions=munitionsMax[weapon];gameState.cheats=0;
  gameState.budget=respawnsRestants=fieldConsole.arena.rules().livesMode()?fieldConsole.arena.rules().lives-1:255;
  invincible=munitions_illim=rapidFire=isReloading=false;hue=color;
  EEPROM.write(99,color);EEPROM.write(190,0);EEPROM.write(191,0);EEPROM.write(192,0);
  EEPROM.write(198,kAliveValue);EEPROM.write(199,respawnsRestants);
  EEPROM.write(231,1);
  soundQueue.clear();triggerGate.block();display.closeMenu();digitalWrite(laser,LOW);
  deconnecter();if(lasergame::storageGuard().failed)return false;
  fieldConsole.role.dirty=false;fieldConsole.lowPowerState.decode(power);fieldConsole.powerExpected=fieldConsole.lowPowerState.value();
  fieldConsole.testController.mode.state.decode20(test);fieldConsole.testController.mode.stop();light_on=true;gunPowerHardware();return true;
}
// Keep the complete profile draft off Start/Stop and other command call stacks.
// These operations still journal the same validated candidate before publishing it.
__attribute__((noinline)) lasergame::CommandResult handleArenaCommand(
    const lasergame::ControlView& c, uint32_t now) {
  using namespace lasergame;
  ArenaSettings next = fieldConsole.arena;
  if (c.operation == ResetRules) {
    if (c.expectedRevision != next.rulesRevision())
      return {409, AckConflict, next.rulesRevision()};
    if ((fieldConsole.fleet.anyPlaying(now) ||
         (fieldConsole.gameDescriptor.valid() && !fieldConsole.gameDescriptor.ended)) &&
        next.defaults().mode != next.rules().mode)
      return {409, AckBusy, 0};
    if (!next.restoreDefaults() || !saveArena(next)) return {500, AckStorage, 0};
    return {200, AckOk, next.rulesRevision()};
  }
  const auto kind = c.operation == RenamePlayer   ? NamesDataset
                    : c.operation == EditTeam     ? TeamsDataset
                    : c.operation == SaveDefaults ? DefaultsDataset
                                                    : RulesDataset;
  if (c.expectedRevision != next.revision(kind)) return {409, AckConflict, next.revision(kind)};
  bool valid = false;
  if (c.operation == RenamePlayer)
    valid = validNameField(c.payload) &&
            next.setPlayerName(c.target, reinterpret_cast<const char*>(c.payload));
  else if (c.operation == EditTeam) {
    TeamRecord team;
    memcpy(&team, c.payload, 12);
    valid = next.setTeam(c.target, team);
  } else {
    GameRules rules;
    valid = decodeRules(c.payload, c.size, rules);
    if (valid && c.operation == EditRules &&
        (fieldConsole.fleet.anyPlaying(now) ||
         (fieldConsole.gameDescriptor.valid() && !fieldConsole.gameDescriptor.ended)) &&
        rules.mode != next.rules().mode)
      return {409, AckBusy, 0};
    valid = valid && (c.operation == SaveDefaults ? next.setDefaults(rules) : next.setRules(rules));
  }
  if (!valid) return {400, AckInvalid, 0};
  if (!saveArena(next)) return {500, AckStorage, 0};
  return {200, AckOk, next.revision(kind)};
}
lasergame::CommandResult handleCommand(const lasergame::ControlView& c) {
  using namespace lasergame;
  const uint32_t now = millis();
  if(c.operation==LowPower){
    if((c.size!=1&&c.size!=3)||c.payload[c.size-1]>1||!c.expectedRevision||c.expectedRevision>0xffffff)return {400,AckInvalid,0};
    Packet packet(kLowPowerCommand,(c.expectedRevision<<8)|c.payload[c.size-1]);packet.term=fieldConsole.role.generation;packet.inSession(kLowPowerScope);
    const auto code=applyGunPower(packet);return {uint16_t(code==AckOk?200:code==AckStorage?500:409),code,c.expectedRevision};
  }
  if(fieldConsole.lowPowerState.on&&c.operation==TestSound)return {409,AckBusy,0};
  if(c.operation==ResetDevice){
    if(c.size!=3||c.payload[0]!=1||c.payload[1]!=player||!c.expectedRevision)return {400,AckInvalid,0};
    if(started||(fieldConsole.gameDescriptor.valid()&&!fieldConsole.gameDescriptor.ended))return {409,AckBusy,0};
    if(c.expectedRevision<=gameState.localRevision)return {409,AckConflict,gameState.localRevision};
    return resetGunState(c.payload[2],c.expectedRevision)?CommandResult{200,AckOk,c.expectedRevision}:CommandResult{500,AckStorage,0};
  }
  if(c.operation==SelectMain&&c.target==player){
    if(c.size)return {400,AckInvalid,0};
    if(fieldConsole.mainChangeBlocked&&fieldConsole.mainChangeBlocked())return {409,AckBusy,0};
    if(started||fieldConsole.fleet.anyPlaying(now)||(fieldConsole.gameDescriptor.valid()&&!fieldConsole.gameDescriptor.ended)||setupJob.state.busy||fieldConsole.startJob.active())return {409,AckBusy,0};
    if(fieldConsole.role.id==player){
      if(!fieldConsole.mainOwnershipReady||fieldConsole.role.dirty)return {409,AckBusy,0};
      fieldConsole.role.explicitClaim=true;
      return {200,AckOk,fieldConsole.role.generation};
    }
    const auto& descriptor=fieldConsole.gameDescriptor;
    if(!mainHandoffProofMatches(c.expectedRevision,descriptor,fieldConsole.arena))return {409,AckConflict,0};
    const MainRole previous=fieldConsole.role;if(!fieldConsole.role.claim(player))return {409,AckConflict,0};
    saveRole(fieldConsole.role);if(fieldConsole.role.dirty){fieldConsole.role=previous;return {500,AckStorage,0};}
    admin=true;needRefreshAll=true;return {200,AckOk,fieldConsole.role.generation};
  }
  // Sound controls can be delegated by Main to the addressed gun only.
  if (c.operation == EditVolume && c.target == player) {
    if (c.size != 1 || c.payload[0] > kMaxVolume || c.expectedRevision)
      return {400, AckInvalid, 0};
    return setVolume(c.payload[0]) ? CommandResult{200, AckOk, volume}
                                   : CommandResult{500, AckStorage, 0};
  }
  if ((c.operation == TestSound || c.operation == EditSoundMap) && c.target == player) {
    if (c.operation == TestSound) {
      if (c.payload[0] < 1 || c.payload[0] > 28 || !soundTracks.ready())
        return {400, AckInvalid, 0};
      soundQueue.clear();
      if (soundTracks.filenames)
        myDFPlayer.playFromMP3Folder(c.payload[0]);
      else
        myDFPlayer.play(soundTracks.tracks[c.payload[0] - 1]);
      return {200, AckOk, 0};
    }
    if (c.payload[0] > 1 || !SoundTracks::permutation(c.payload + 1))
      return {400, AckInvalid, 0};
    for (uint8_t i = 0; i < 28; ++i) EEPROM.write(201 + i, c.payload[i + 1]);
    EEPROM.write(229, c.payload[0]);
    if (!commitStorage()) return {500, AckStorage, 0};
    applySoundMap(c.payload[0], c.payload + 1);
    return {200, AckOk, 0};
  }
  if (player != fieldConsole.role.id) return {409, AckNotMain, 0};
  if(fieldConsole.startJob.active()&&!(c.operation==MatchAction&&c.payload[0]==2))return {409,AckBusy,0};
  if (!settingsReady) return {409, AckBusy, 0};
  if (c.operation == FreeForAll) return beginFfa(c);
  if (setupJob.state.busy && (c.operation == AssignTeam || c.operation == EditTeam ||
                                c.operation == PlayerAction || c.operation == MatchAction))
    return {409, AckBusy, 0};
  if (c.operation == ResetRules || c.operation == RenamePlayer || c.operation == EditTeam ||
      c.operation == EditRules || c.operation == SaveDefaults)
    return handleArenaCommand(c, now);
  if (c.operation == AssignTeam) {
    return assignTeamCommand(c);
  }
  if (c.operation == AdjustClock) {
    const int16_t minutes = int16_t(controlRead16(c.payload));
    const uint16_t match = controlRead16(c.payload + 2);
    if (!match || match != fieldConsole.fleet.runningMatch(now)) return {409, AckConflict, 0};
    if (!minutes || minutes < -255 || minutes > 255) return {400, AckInvalid, 0};
    EpochClock clock;
    if (started && scores.match == match) clock = roundClock;
    uint8_t recipients = 0;
    for (uint8_t id = 1; id <= lasergame::kPlayers; ++id) {
      const auto* d = fieldConsole.fleet.find(gunMac(id));
      if (!d || !d->statusFresh(now) || d->match != match || !(d->status & (1 << 10))) continue;
      if (fieldConsole.commands.items[id - 1].remaining) return {409, AckBusy, 0};
      ++recipients;
      if (d->gun().hasClock && !elapsed(now, d->gun().clockAt, 4000) && d->gun().clockEpoch > clock.epoch) {
        clock.epoch = d->gun().clockEpoch;
        clock.remaining = d->gun().remaining;
        clock.at = d->gun().clockAt;
        clock.known = true;
        clock.timed = d->gun().remaining != 0;
      }
    }
    if (!recipients || !clock.known) return {409, AckUnavailable, 0};
    if (c.expectedRevision != clock.epoch) return {409, AckConflict, clock.epoch};
    if (!clock.adjust(int32_t(minutes) * 60000, now)) return {409, AckInvalid, 0};
    minimumClockEpoch = clock.epoch;
    if (started && scores.match == match) {
      if (!clock.encodePersistent(EEPROM.getDataPtr(), EEPROM.length(), match) || !commitStorage())
        return {500, AckStorage, 0};
      roundClock = clock;
    }
    // An unpaired Main may administer another player's game. Countdown changes
    // survive there through participant records/reports, not a fabricated match.
    for (uint8_t id = 1; id <= lasergame::kPlayers; ++id) {
      const auto* d = fieldConsole.fleet.find(gunMac(id));
      if (d && d->statusFresh(now) && d->match == match && (d->status & (1 << 10)))
        fieldConsole.queueCommand(
            id,
            Packet(ClockAdjustment, clock.left(now) | (uint32_t(clock.epoch) << 24))
                .inSession(match),
            now);
    }
    return {202, AckOk, clock.epoch};
  }
  if (c.operation == EditCheats) {
    if (c.payload[0] > 7) return {400, AckInvalid, 0};
    if (c.target == player)
      return applyCheats(c.payload[0] & 1, c.payload[0] & 2, c.payload[0] & 4)
                 ? CommandResult{200, AckOk, gameState.localRevision}
                 : CommandResult{500, AckStorage, 0};
    const auto* d = fieldConsole.fleet.find(gunMac(c.target));
    if (!d || !d->gun().hasAction || !d->statusFresh(now) || d->firmware < lasergame::kFirmwareCode)
      return {409, AckUnavailable, 0};
    if (d->gun().cheats == c.payload[0]) return {200, AckOk, d->gun().adminRevision};
    uint32_t ticket;
    if (!reserveTicket(d->gun().adminRevision, ticket)) return {500, AckStorage, 0};
    return fieldConsole.queueCommand(c.target,
                                     Packet(CheatsConfig, (ticket << 8) | 128 | c.payload[0])
                                         .inSession(d->status & (1u << 10) ? d->match : 0),
                                     now)
               ? CommandResult{202, AckOk, ticket}
               : CommandResult{409, AckBusy, 0};
  }
  if (c.operation == MatchAction || c.operation == PlayerAction) {
    const uint8_t action = c.payload[0];
    const uint16_t match = controlRead16(c.payload + 1);
    if (action < 1 || action > 11) return {400, AckInvalid, 0};
    if (c.operation == MatchAction) {
      uint16_t selected=0;
      if(c.size==5){selected=controlRead16(c.payload+3);if(action!=1||match||!selected||(selected&~uint16_t(32767)))return {400,AckInvalid,0};}
      else if(c.size!=3)return {400,AckInvalid,0};
      if (action >= 3 && action <= 5) {
        if(action<=4&&(!fieldConsole.gameDescriptor.valid()||fieldConsole.gameDescriptor.ended||match!=fieldConsole.gameDescriptor.match))return {409,AckUnavailable,0};
        if (action==5&&match != fieldConsole.fleet.runningMatch(now)) return {409, AckConflict, 0};
        if (c.expectedRevision && c.expectedRevision != gameState.globalRevision)
          return {409, AckConflict, gameState.globalRevision};
        return setGlobalAdmin(action == 3   ? true
                                : action == 4 ? false
                                              : gameState.globalPaused,
                                action == 5)
                   ? CommandResult{202, AckOk, gameState.globalRevision}
                   : CommandResult{409, AckUnavailable, 0};
      }
      if (action == 6) {
        settingsBootAt = now;
        settingsReady = fieldConsole.profileReady = false;
        descriptorRequestAt = now - 1500;
        publishAdmin();
        return {202, AckOk, gameState.globalRevision};
      }
      if (action > 2) return {400, AckInvalid, 0};
      if (action == 2 && match != (fieldConsole.gameDescriptor.valid()?fieldConsole.gameDescriptor.match:fieldConsole.fleet.runningMatch(now)))
        return {409, AckConflict, 0};
      if(action==1&&fieldConsole.resultsSettling())return {409,AckBusy,0};
      const auto result = fieldConsole.requestMatch(action == 1 ? "start" : "stop",selected);
      return {result.status, result.status < 400 ? AckOk : AckUnavailable,
              action == 1 ? (result.status<400?fieldConsole.lastMatch:fieldConsole.startRejected) : match};
    }
    const auto* d = fieldConsole.fleet.find(gunMac(c.target));
    if (!d || !d->statusFresh(now)) return {409, AckUnavailable, 0};
    if (action != 1 && action != 3 && match != d->match) return {409, AckConflict, 0};
    if (action == 3) {
      uint32_t ticket;
      if (!reserveTicket(d->gun().adminRevision, ticket)) return {500, AckStorage, 0};
      return fieldConsole.queueCommand(c.target,
                                       Packet(DisconnectKit, (ticket << 8) | 0x81)
                                           .inSession(d->status & (1u << 10) ? d->match : 0),
                                       now)
                 ? CommandResult{202, AckOk, ticket}
                 : CommandResult{409, AckBusy, 0};
    }
    if (action == 4 || action >= 7) {
      return setPlayerAdmin(c.target, action, c.expectedRevision)
                 ? CommandResult{202, AckOk, lastIssuedTicket}
                 : CommandResult{409, AckConflict, d->gun().adminRevision};
    }
    const char* name = action == 1   ? "start"
                       : action == 2 ? "stop"
                       : action == 5 ? "lights-on"
                                     : "lights-off";
    const auto result = fieldConsole.requestPlayer(c.target, name);
    return {result.status, result.status < 400 ? AckOk : AckUnavailable,
            action == 1 ? fieldConsole.lastMatch : d->match};
  }
  return {400, AckInvalid, 0};
}
