#pragma once
#include "report_delivery.h"

lasergame::ColorDelivery47 colorDelivery47;
lasergame::CreditDelivery47 creditDelivery47;
uint32_t reportBoot47=0;
bool profileMigration48=false;
lasergame::MetadataDelivery47<23> metadataDelivery47;
lasergame::ReportDiscovery47 reportDiscovery47;
uint8_t targetMetadataKnown47[2]={};
uint8_t targetMetadataSource47[2]={};
bool targetMetadataPacket47(const lasergame::Device& device,uint8_t index,Packet& packet){
  switch(index){
    case 0:packet=Packet(lasergame::Capabilities,device.capabilities&31).inSession(device.mainPlayer);packet.term=device.mainGeneration;return true;
    case 1:packet=Packet(lasergame::Firmware,device.firmware);return true;
    case 2:packet=Packet(lasergame::FlashResult,device.lastFlashToken);return device.lastFlashToken!=0;
    case 3:case 4:return device.metadata.value.packet(index-3,packet);
    default:return false;
  }
}
bool metadataAccepted47(const lasergame::Received& event){
  Packet packet=event.packet;lasergame::Mac source=event.from;
  if(packet.idMessage==lasergame::kKitScope47){
    if(!lasergame::isGun(source))return false;
    lasergame::RadioReport47 scope;scope.packet=packet;memcpy(scope.extra,event.extra,sizeof(scope.extra));
    const uint8_t index=source.bytes[5]-1;const auto& state=fieldConsole.reporting47;
    return lasergame::validReport47(scope)&&packet.term==state.kitBoot47[index]&&packet.value==state.kitToken47[index]&&
      uint8_t(packet.session())==state.kitTargets47[index][0]&&uint8_t(packet.session()>>8)==state.kitTargets47[index][1];
  }
  if(packet.idMessage==lasergame::kTargetMetadata47){
    lasergame::RadioReport47 report;report.packet=packet;memcpy(report.extra,event.extra,sizeof(report.extra));
    if(!fieldConsole.fleet.targetMetadataSource47(event.from,report,millis(),fieldConsole.reporting47,source,packet))return false;
  }
  if(packet.reserved[0]!=lasergame::kProtocolVersion)return false;
  if(!lasergame::isGun(source)&&lasergame::targetMetadataSlot47(packet.idMessage)<0)return false;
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
    case lasergame::DefaultsRevision42:return packet.value&&packet.value==device->gun().defaultsRevision;
    case lasergame::StateReport42:return packet.session()==device->match&&(packet.value&128)&&(packet.term&128)&&
      !(packet.value&~0xffffff83u)&&!(packet.term&~0xffffff81u)&&
      (packet.value>>8)==device->gun().adminRevision&&(packet.term>>8)==device->gun().globalRevision&&
      bool(packet.value&1)==device->gun().disabled&&bool(packet.value&2)==device->gun().adminPaused&&bool(packet.term&1)==device->gun().globalPaused;
    case lasergame::FactoryBegin42:
    case lasergame::FactoryEnd42:{uint8_t bytes[8];device->metadata.value.bytes(bytes);return device->metadata.value.known&&
      packet.session()==1&&packet.term==lasergame::profileCrc41(bytes,8)&&
      packet.value==lasergame::profileRead32(bytes+(packet.idMessage==lasergame::FactoryBegin42?0:4));}
    default:return false;
  }
}
void publishMetadata47(const Packet& packet,uint8_t slot,uint32_t now){
  fieldConsole.observe({lasergame::Mac(addressSelf),packet},now);
  lasergame::RadioReport47 report;report.packet=packet;
  lasergame::profileWrite32(report.extra,reportBoot47);
  if(packet.idMessage==lasergame::RulesStatus)lasergame::profileWrite32(report.extra+4,fieldConsole.arena.rulesRevision());
  if(metadataDelivery47.next(slot,report,now))radio.broadcastReport(report);
}
void serviceMetadata47(uint32_t now){
  // Retry state owns metadata timestamps; one producer avoids a second timer
  // array and sends nothing after the exact scoped acknowledgement.
  static uint8_t own=0;const uint8_t ownSlot=own;own=(own+1)%12;
  switch(ownSlot){
    case 0:publish(Packet(lasergame::Capabilities,30|uint32_t(lasergame::passwordConfigured())));break;
    case 1:publish(Packet(lasergame::Firmware,lasergame::kFirmwareCode));break;
    case 2:{Packet rules(lasergame::RulesStatus,r_nbRespawns|(min(uint32_t(r_timeRespawn/1000),uint32_t(255))<<16)|
      (uint32_t(r_timeGameDuration/60000)<<24));rules.term=r_friendlyFire;publish(rules);break;}
    case 3:{const uint32_t token=lasergame::lastFlashResult();if(token)publish(Packet(lasergame::FlashResult,token));break;}
    case 4:{if(fieldConsole.role.id!=player||mainLease410.selfReady(player,fieldConsole.role))publishMetadata47(mainAnnouncement410(now),ownSlot,now);break;}
    case 5:publish(Packet(lasergame::NamesRevision,fieldConsole.arena.namesRevision()));break;
    case 6:publish(Packet(lasergame::TeamsRevision,fieldConsole.arena.teamsRevision()));break;
    case 7:publish(Packet(lasergame::RuleRevision,fieldConsole.arena.rulesRevision()));break;
    case 8:publishAdmin42();break;
    case 9:case 10:{lasergame::HardwareMetadata42 data;data.factory=radio.factoryMac;data.known=radio.factoryKnown;
      Packet packet;if(data.packet(ownSlot-9,packet))publishMetadata47(packet,ownSlot,now);break;}
    case 11:publish(Packet(lasergame::DefaultsRevision42,fieldConsole.arena.defaultsRevision()));break;
  }
  uint8_t missing=0;if(reportDiscovery47.next(now,missing))radio.send(lasergame::gunMac(missing),Packet(lasergame::kMetadataRequest47,0));
  uint16_t mask=0;for(uint8_t id=1;id<=lasergame::kPlayers;++id){const auto* peer=fieldConsole.fleet.find(lasergame::gunMac(id));
    if(id!=player&&peer&&peer->statusFresh(now))mask|=uint16_t(1)<<(id-1);}
  metadataDelivery47.scope(mask,now);
  static uint8_t cursor=0;const uint8_t slot=cursor/5,index=cursor%5;cursor=(cursor+1)%10;
  if(targetMetadataSource47[slot]!=connection.peers[slot].mac.bytes[5]){targetMetadataKnown47[slot]=0;targetMetadataSource47[slot]=connection.peers[slot].mac.bytes[5];}
  const auto& peer=connection.peers[slot];
  if(!(targetMetadataKnown47[slot]&(1<<index))||!peer.online||!peer.committed||
     lasergame::elapsed(now,peer.lastSeen,lasergame::kTimeoutMs)||!connection.commitToken)return;
  lasergame::RadioReport47 report;report.packet=Packet(lasergame::kTargetMetadata47,connection.commitToken).inSession(peer.mac.bytes[5]);
  const auto* device=fieldConsole.fleet.find(peer.mac);Packet packet;
  if(!device||!targetMetadataPacket47(*device,index,packet))return;
  report.packet.term=reportBoot47;memcpy(report.extra,&packet,12);
  if(metadataDelivery47.next(13+slot*5+index,report,now))radio.broadcastReport(report);
}
void publishKit47(uint32_t status,uint32_t details,uint32_t action,uint32_t now){
  static uint32_t sequence=0,scopeSequence=0,token=0;static uint8_t scopeFront=0,scopeBack=0;
  const uint8_t front=lasergame::isTarget(connection.peers[0].mac)?connection.peers[0].mac.bytes[5]:0;
  const uint8_t back=lasergame::isTarget(connection.peers[1].mac)?connection.peers[1].mac.bytes[5]:0;
  if(!scopeSequence||token!=connection.commitToken||front!=scopeFront||back!=scopeBack){
    token=connection.commitToken;if(!++sequence)++sequence;scopeSequence=sequence;
    scopeFront=front;scopeBack=back;
  }
  const auto scope=lasergame::kitScope47(token,reportBoot47,scopeSequence,front,back);
  lasergame::Received scopeEvent(lasergame::Mac(addressSelf),scope.packet);memcpy(scopeEvent.extra,scope.extra,sizeof(scopeEvent.extra));
  fieldConsole.observe(scopeEvent,now);
  if(metadataDelivery47.next(12,scope,now))radio.broadcastReport(scope);
  if(!++sequence)++sequence;
  const auto report=lasergame::kitReport47(scores.match,status,details,action,
    front,back,connection.pairHue,token,reportBoot47,
    connection.peers[0].online?min(uint32_t(12),(uint32_t(now-connection.peers[0].lastSeen)+249)/250):0,
    connection.peers[1].online?min(uint32_t(12),(uint32_t(now-connection.peers[1].lastSeen)+249)/250):0,sequence);
  lasergame::Received event(lasergame::Mac(addressSelf),report.packet);memcpy(event.extra,report.extra,sizeof(event.extra));
  fieldConsole.observe(event,now);radio.broadcastReport(report);
}
void publishHealth47(uint32_t now){
  const auto report=lasergame::healthReport47(
    min(uint32_t(radio.received),uint32_t(65535))|(min(uint32_t(radio.malformed+radio.overflow),uint32_t(65535))<<16),
    min(uint32_t(ESP.getFreeHeap()),uint32_t(65535))|(min(maxServiceGap,uint32_t(65535))<<16),now/1000,reportBoot47);
  lasergame::Received event(lasergame::Mac(addressSelf),report.packet);memcpy(event.extra,report.extra,sizeof(event.extra));
  fieldConsole.observe(event,now);radio.broadcastReport(report);fieldConsole.metrics(radio,maxServiceGap);maxServiceGap=0;
}
void publishStats47(uint32_t now){
  const uint16_t kills=scores.kills(),deaths=scores.deaths;
  uint8_t data[12];lasergame::profileWrite32(data,uint32_t(scoreLedger41.points()));
  lasergame::profileWrite32(data+4,kills|(uint32_t(deaths)<<16));
  const bool creditPending=creditDelivery47.pending(scoreLedger41,player);
  lasergame::profileWrite32(data+8,(game42.shotsKnown?1u:0u)|(creditPending?2u:0u));
  const uint32_t key=lasergame::profileCrc41(data,sizeof(data));
  static uint32_t lastKey=0,lastShots=0,lastAt=0;static uint16_t match=0;static bool seen=false;
  const bool changed=!seen||key!=lastKey||match!=scores.match;
  if(seen&&match==scores.match&&changed&&!lasergame::elapsed(now,lastAt,100))return;
  if(!changed&&!lasergame::elapsed(now,lastAt,game42.shots!=lastShots?1000:2000))return;
  const uint64_t total=uint64_t(game42.shotRevision)+kills+deaths+scoreLedger41.observationRevision();
  if(total>UINT32_MAX/2)return;
  const auto report=lasergame::statsReport47(scores.match,scoreLedger41.points(),kills,deaths,
    game42.shots,game42.shotRevision,game42.shotsKnown,uint32_t(total*2)|(game42.shotsKnown?0:1),creditPending);
  if(!lasergame::validReport47(report))return;
  lasergame::Received event(lasergame::Mac(addressSelf),report.packet);memcpy(event.extra,report.extra,sizeof(event.extra));
  fieldConsole.observe(event,now);radio.broadcastReport(report);
  seen=true;lastKey=key;lastShots=game42.shots;lastAt=now;match=scores.match;
}

// Main-loop adapters for the bounded, hardware-independent 4.1 contracts.
// Included after the gun's hardware objects/globals; never called from RX/TCP
// callbacks. Wire validation belongs to lib/LaserGame, while this file stages
// EEPROM candidates and applies them to the local gun only after a safe commit.
lasergame::SettingsReceiver settingsReceiver41;
lasergame::SettingsSender settingsSender41;
uint8_t settingsPeer41 = 0, settingsMain41 = 0;
uint32_t settingsTerm41 = 0, settingsBootAt41 = 0, settingsRequestAt41 = 0;
bool settingsSending41 = false, settingsReady41 = false;
bool teamConfirmationPending41 = false;
uint32_t teamConfirmationAt41 = 0;
uint32_t settingsPullAt41 = 0, settingsPullRetry41 = 0;
uint8_t settingsPullPeer41 = 0, settingsPullKind41 = 0;

const char* playerName41(uint8_t id) {
  const char* name = fieldConsole.arena.playerName(id);
  return name ? name : "UNKNOWN";
}
const char* teamName41(uint8_t id) {
  const auto* team = fieldConsole.arena.team(id);
  return team ? team->name : "UNKNOWN";
}

void applyArenaRuntime41() {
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
  hue = lasergame::teamHue48(teamId);
  sendParametersCibles();
  needRefreshAll = true;
}
bool saveArena41(const lasergame::ArenaSettings& next) {
  const bool firingChanged = next.rules().holdToFire() != fieldConsole.arena.rules().holdToFire();
  if (!next.encodePersistent(EEPROM.getDataPtr(), EEPROM.length()) || !lasergame::commitStorage()) {
    error41("Storage error", "Settings blocked", true);
    return false;
  }
  fieldConsole.arena = next;
  if (firingChanged) triggerGate42.block();
  applyArenaRuntime41();
  if (radio.ready && fieldConsole.selfId == player) {
    publish(Packet(lasergame::NamesRevision, next.namesRevision()));
    publish(Packet(lasergame::TeamsRevision, next.teamsRevision()));
    publish(Packet(lasergame::RuleRevision, next.rulesRevision()));
  }
  return true;
}
bool setLocalTeam41(uint8_t team, bool confirmed, uint32_t revision = 0) {
  if (team >= lasergame::kTeams) return false;
  if (teamId == team && equipeChosen == confirmed && !revision) return true;
  if (revision && revision <= game42.localRevision)
    return revision == game42.localRevision && teamId == team && equipeChosen == confirmed;
  auto candidate = game42;
  candidate.started = started;
  candidate.match = scores.match;
  candidate.alive = vivant;
  candidate.ammo = munitions;
  candidate.budget = respawnsRestants;
  if (revision) candidate.localRevision = revision;
  EEPROM.write(249, team | (uint8_t(r_friendlyFire) << 4));
  EEPROM.write(624, confirmed);
  EEPROM.write(99, lasergame::teamHue48(team));
  if (!candidate.encode(EEPROM.getDataPtr(), EEPROM.length(), millis()) ||
      !lasergame::commitStorage()) {
    error41("Storage error", "Team not saved", true);
    return false;
  }
  game42 = candidate;
  teamId = team;
  hue = lasergame::teamHue48(team);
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
  if (teamConfirmationPending41) return true;
  uint8_t bytes[32];
  const uint32_t request = os_random() | 1;
  const size_t length =
      lasergame::encodeControl48(bytes, sizeof(bytes), request, lasergame::AssignTeam41, player,
                                 fieldConsole.arena.teamsRevision(), &team, 1, fieldConsole.role.id,
                                 fieldConsole.role.generation);
  if (!length || !fieldConsole.beginLocalCommand41(bytes, length, millis())) return false;
  // Keep the selection open until Main's authoritative echo is persisted.
  teamConfirmationPending41 = true;
  teamConfirmationAt41 = millis();
  return true;
}
void getRules41(int32_t* v) {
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
bool applyRules41(const int32_t* v) {
  if (!admin || !settingsReady41 || !v) return false;
  if (setupJob43.state.busy) return false;
  for (uint8_t i = 0; i < lasergame::DisplayState41::ruleCount; ++i)
    if (v[i] < lasergame::ruleField41(i).minimum || v[i] > lasergame::ruleField41(i).maximum)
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
  return (!(started || (fieldConsole.descriptor42.valid() && !fieldConsole.descriptor42.ended)) ||
          r.mode == fieldConsole.arena.rules().mode) &&
         next.setRules(r) && saveArena41(next);
}
bool applyCheats41(bool immune, bool unlimited, bool rapid) {
  if (!admin) return false;
  if (setupJob43.state.busy) return false;
  const uint8_t desired = (immune ? 1 : 0) | (unlimited ? 2 : 0) | (rapid ? 4 : 0);
  if (desired == game42.cheats) return true;
  uint32_t ticket;
  if (!reserveTicket43(game42.localRevision, ticket)) return false;
  EEPROM.write(190, immune);
  EEPROM.write(191, unlimited);
  EEPROM.write(192, rapid);
  auto next = game42;
  next.cheats = desired;
  next.localRevision = ticket;
  if (!next.encode(EEPROM.getDataPtr(), EEPROM.length(), millis()) || !lasergame::commitStorage()) {
    error41("Storage error", "Cheats blocked", true);
    return false;
  }
  game42 = next;
  lastIssuedTicket43 = ticket;
  invincible = immune;
  munitions_illim = unlimited;
  rapidFire = rapid;
  return true;
}
void commandError41(lasergame::AckCode41 code) {
  const char* message = code == lasergame::AckStorage41    ? "Storage error"
                        : code == lasergame::AckTimeout41  ? "Reply timeout"
                        : code == lasergame::AckConflict41 ? "Settings changed"
                        : code == lasergame::AckUpgrade41  ? "Upgrade required"
                                                           : "Command rejected";
  error41(message, "Check monitor",
          code == lasergame::AckStorage41 && lasergame::storageGuard().failed);
}

bool loadExtension41() {
  profileMigration48=!lasergame::ArenaSettings::migrationDone48(EEPROM.getConstDataPtr(),EEPROM.length());
  const bool absent =
      lasergame::ArenaSettings::persistentAbsent(EEPROM.getConstDataPtr(), EEPROM.length());
  const bool legacy42 = !memcmp(EEPROM.getConstDataPtr() + 256, "AP42", 4);
  policyMigration43 = absent || legacy42 || !memcmp(EEPROM.getConstDataPtr() + 256, "AP41", 4);
  legacyActiveStopped43 = policyMigration43 && started;
  if (absent) {
    fieldConsole.arena.importLegacyRules(r_nbRespawns, 0, r_timeRespawn, r_timeGameDuration / 60000,
                                         light_on, r_friendlyFire);
    if (scores.match) {
      if (!scoreLedger41.importLegacy(scores)) return false;
    } else
      scoreLedger41.reset(0);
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
    if (!(legacy ? fieldConsole.arena.migrateLegacy41(EEPROM.getConstDataPtr(), EEPROM.length())
          : legacy42
              ? fieldConsole.arena.migrateLegacy42(EEPROM.getConstDataPtr(), EEPROM.length())
              : fieldConsole.arena.decodePersistent(EEPROM.getConstDataPtr(), EEPROM.length())) ||
        !scoreLedger41.decodePersistent(EEPROM.getConstDataPtr(), EEPROM.length()) ||
        scoreLedger41.match() != scores.match ||
        !roundClock.decodePersistent(EEPROM.getConstDataPtr(), EEPROM.length(), scores.match) ||
        EEPROM.read(624) > 1)
      return false;
    equipeChosen = EEPROM.read(624) == 1;
    if (legacy || legacy42) {
      started = false;
      EEPROM.write(100, 0);
      if (legacy) {
        for (size_t i = 640; i < 704; ++i) EEPROM.write(i, 0);
        for (size_t i = 740; i < 748; ++i) EEPROM.write(i, 0);
      }
      setupJournal43 = lasergame::SetupJournal43();
      setupJournal43.phase = 4;
      setupJournal43.encode(EEPROM.getDataPtr(), EEPROM.length());
      if (!fieldConsole.arena.encodePersistent(EEPROM.getDataPtr(), EEPROM.length()) ||
          !lasergame::commitStorage())
        return false;
    }
  }
  if (absent) {
    setupJournal43 = lasergame::SetupJournal43();
    setupJournal43.phase = 4;
    setupJournal43.encode(EEPROM.getDataPtr(), EEPROM.length());
  }
  if (!policyMigration43 && !setupJournal43.decode(EEPROM.getConstDataPtr(), EEPROM.length()))
    return false;
  if (setupJournal43.phase == 4) policyMigration43 = true;
  if (setupJournal43.phase == 1) {
    setupJournal43.phase = 3;
    setupJournal43.errorCode = lasergame::SetupInterrupted43;
    if (!setupJournal43.encode(EEPROM.getDataPtr(), EEPROM.length()) || !lasergame::commitStorage())
      return false;
  }
  setupJob43.state.known = true;
  setupJob43.state.requestId = setupJournal43.requestId;
  setupJob43.state.mask = setupJournal43.phase == 3 ? setupJournal43.mask : 0;
  setupJob43.state.failed = setupJournal43.phase == 3;
  setupJob43.state.errorCode = setupJournal43.errorCode;
  if(profileMigration48){
    if(!fieldConsole.arena.encodePersistent(EEPROM.getDataPtr(),EEPROM.length())||
       !scores.encodePersistent(EEPROM.getDataPtr(),EEPROM.length())||
       !scoreLedger41.encodePersistent(EEPROM.getDataPtr(),EEPROM.length()))return false;
    // Setup journals this staged profile with identity/pairing, not a separate
    // early write. Legacy IDs, names, scores and their byte addresses stay put.
  }
  const uint8_t savedTeam=EEPROM.read(249);
  if(savedTeam!=255){teamId=savedTeam&15;r_friendlyFire=savedTeam&16;}
  for (uint8_t i = 0; i < lasergame::kPlayers; ++i) noticeRevision41[i] = scoreLedger41.receivedRevision(i + 1);
  applyArenaRuntime41();
  return true;
}

void observeSettings41(const lasergame::Received& event, uint32_t now) {
  settingsReceiver41.authority(fieldConsole.role.id, fieldConsole.role.generation);
  if (settingsSending41 && event.from == lasergame::gunMac(settingsPeer41) &&
      settingsSender41.acknowledge(event.packet)) {
    settingsSender41.cancel();
    settingsSending41 = false;
  }
  if (event.packet.idMessage == lasergame::DatasetRequest && !event.packet.session() &&
      fieldConsole.role.controls(event.from, event.packet) && event.packet.value >= 1 &&
      event.packet.value <= 4 && !settingsSending41) {
    settingsPeer41 = fieldConsole.role.id;
    settingsSending41 =
        settingsSender41.begin(lasergame::SettingsDataset(event.packet.value), fieldConsole.arena,
                               fieldConsole.role.generation, now);
    return;
  }
  // A new Main explicitly requests a higher peer snapshot rather than erasing it.
  const bool requested =
      admin && settingsPullPeer41 && event.from == lasergame::gunMac(settingsPullPeer41) &&
      !lasergame::elapsed(now, settingsPullAt41, 3000) &&
      ((event.packet.idMessage >= 90 && event.packet.idMessage <= 101 &&
        uint8_t(1 + (event.packet.idMessage - 90) / 4) == settingsPullKind41) ||
       (event.packet.idMessage >= 129 && event.packet.idMessage <= 132 && settingsPullKind41 == 4));
  const uint8_t peer = requested ? settingsPullPeer41 : 0;
  const auto result =
      settingsReceiver41.receive(event.from, event.packet, now, fieldConsole.arena, peer);
  if (result == lasergame::SettingsReady41 || result == lasergame::SettingsAlreadyApplied41) {
    lasergame::ArenaSettings next;
    if (!settingsReceiver41.candidate(fieldConsole.arena, next)) return;
    if (result == lasergame::SettingsReady41 && !saveArena41(next)) return;
    radio.send(event.from, settingsReceiver41.acknowledgement());
    settingsReceiver41.cancel();
  }
}
bool reconcileRuleMode49(uint32_t now){
  if(!admin||started||fieldConsole.fleet.anyPlaying(now)||fieldConsole.startJob44.active()||
     (fieldConsole.descriptor42.valid()&&!fieldConsole.descriptor42.ended))return false;
  const uint32_t revision=fieldConsole.arena.rulesRevision();if(revision==UINT32_MAX)return false;
  for(const auto& d:fieldConsole.fleet.devices)
    if(lasergame::isGun(d.mac)&&d.mac.bytes[5]!=player&&d.statusFresh(now)&&d.firmware>=409&&
       d.gun().hasRules&&d.gun().hasRuleMode&&d.gun().rulesRevision==revision&&
       d.gun().livesMode!=fieldConsole.arena.rules().livesMode()){
      // Equal revisions from independently configured guns can hide a mode
      // conflict. Reissue Main's complete rules at a new durable revision once.
      uint8_t bytes[32];fieldConsole.arena.encodeDataset(lasergame::RulesDataset,bytes,sizeof(bytes));
      auto next=fieldConsole.arena;
      return next.apply(lasergame::RulesDataset,bytes,sizeof(bytes),revision+1)&&saveArena41(next);
    }
  return false;
}
void serviceSettings41(uint32_t now) {
  if (settingsMain41 != fieldConsole.role.id || settingsTerm41 != fieldConsole.role.generation) {
    settingsMain41 = fieldConsole.role.id;
    settingsTerm41 = fieldConsole.role.generation;
    settingsSender41.cancel();
    settingsReceiver41.authority(settingsMain41, settingsTerm41);
    settingsSending41 = false;
    settingsPeer41 = 0;
    settingsReady41 = fieldConsole.profileReady41 = false;
    settingsBootAt41 = now;
    settingsPullPeer41 = settingsPullKind41 = 0;
  }
  settingsReceiver41.tick(now);
  if (teamConfirmationPending41 &&
      (equipeChosen || lasergame::elapsed(now, teamConfirmationAt41, 3000))) {
    teamConfirmationPending41 = false;
    if (!equipeChosen) error41("Team timeout", "Try selection");
  }
  if (fieldConsole.cache.busy() || (fieldConsole.relayToken && fieldConsole.relayState < 4)) return;
  if (settingsSending41) {
    Packet packet;
    if (settingsSender41.next(now, packet)) radio.send(lasergame::gunMac(settingsPeer41), packet);
    if (settingsSender41.expired(now)) {
      settingsSender41.cancel();
      settingsSending41 = false;
    }
    return;
  }
  settingsReady41 = lasergame::elapsed(now, settingsBootAt41, 3000);
  fieldConsole.profileReady41 = settingsReady41;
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
      settingsReady41 = fieldConsole.profileReady41 = false;
      settingsPeer41 = highest->mac.bytes[5];
      if (settingsPullPeer41 != settingsPeer41 || settingsPullKind41 != dataset) {
        settingsPullPeer41 = settingsPeer41;
        settingsPullKind41 = dataset;
        settingsPullAt41 = now;
        settingsPullRetry41 = now;
      }
      if (lasergame::elapsed(now, settingsPullAt41, 3000) &&
          !lasergame::elapsed(now, settingsPullRetry41, 5000)) {
        if (settingsPullRetry41 == settingsPullAt41) {
          error41("Settings timeout", "Waiting for Main");
          settingsPullRetry41 = now;
        }
        return;
      }
      if (lasergame::elapsed(now, settingsPullRetry41, 5000)) {
        settingsPullAt41 = now;
        settingsPullRetry41 = now;
      }
      if (lasergame::elapsed(now, settingsRequestAt41, 600)) {
        Packet request(lasergame::DatasetRequest, dataset);
        request.term = settingsTerm41;
        radio.send(highest->mac, request);
        settingsRequestAt41 = now;
      }
      return;
    }
  }
  if (!settingsReady41) return;
  settingsPullPeer41 = settingsPullKind41 = 0;
  if(reconcileRuleMode49(now))return;
  for (const auto& d : fieldConsole.fleet.devices)
    if (lasergame::isGun(d.mac) && d.mac.bytes[5] != player && d.online(now) && d.firmware >= 403) {
      for (uint8_t dataset = 1; dataset <= 4; ++dataset) {
        const uint32_t r = dataset == 1   ? d.gun().namesRevision
                           : dataset == 2 ? d.gun().teamsRevision
                           : dataset == 3 ? d.gun().rulesRevision
                                          : d.gun().defaultsRevision;
        const auto kind = lasergame::SettingsDataset(dataset);
        if (r < fieldConsole.arena.revision(kind)) {
          settingsPeer41 = d.mac.bytes[5];
          settingsSending41 = settingsSender41.begin(kind, fieldConsole.arena, settingsTerm41, now);
          return;
        }
      }
    }
}

void serviceTargetColor41(uint32_t now) {
  if(!equipeChosen||display41.teamRequired)return;
  const auto* team = fieldConsole.arena.team(teamId);
  if (!team) return;
  for(uint8_t i=0;i<2;++i){const auto& peer=connection.peers[i];if(!peer.online||!peer.committed){colorDelivery47.disconnect(i);continue;}if(!peer.stateEchoed)continue;
    {lasergame::RadioReport47 report;
      if(colorDelivery47.next(i,peer.mac,team->color(),connection.commitToken,reportBoot47,now,report))radio.sendReport(peer.mac,report);
    }
  }
  if(colorDelivery47.takeFailures())error41(F("RGB ACK timeout"),F("Will retry"));
}

bool setVolume44(uint8_t next) {
  using namespace lasergame;
  if (next > kMaxVolume44) return false;
  if (volume == next && EEPROM.read(kVolumeOffset44) == next &&
      EEPROM.read(kVolumeOffset44 + 1) == kVolumeMarker44) return true;
  EEPROM.write(kVolumeOffset44, next);
  EEPROM.write(kVolumeOffset44 + 1, kVolumeMarker44);
  if (!commitStorage()) {
    error41(F("Volume error"), F("Save failed"), true);
    return false;
  }
  volume = next;
  myDFPlayer.volume(next);
  return true;
}
void gunPowerHardware410(){
  connection.lowPower=fieldConsole.power410.on;
  lasergame::blueUpdate49().idle(led,fieldConsole.power410.on);
  lasergame::blueUpdate49().stop();
  if(fieldConsole.power410.on){soundQueue41.clear();triggerGate42.block();digitalWrite(laser,LOW);lcd.noBacklight();myDFPlayer.sleep();}
  else{myDFPlayer.wakeUp();myDFPlayer.volume(volume);lcd.backlight();needRefreshAll=true;}
}
lasergame::AckCode41 applyGunPower410(const Packet& packet){
  using namespace lasergame;
  if(started||(fieldConsole.descriptor42.valid()&&!fieldConsole.descriptor42.ended)||connection.pairing||connection.pairRequested)return AckBusy41;
  uint8_t bytes[kPowerRecordBytes410];for(size_t i=0;i<sizeof(bytes);++i)bytes[i]=EEPROM.read(kGunPowerOffset410+i);
  LowPowerState410 current;bool duplicate=false;auto status=current.decode(bytes)?current.check(fieldConsole.role.id,packet,duplicate):AckStorage41;
  if(status!=AckOk41||duplicate)return status;
  current.main=fieldConsole.role.id;current.generation=packet.term;current.ticket=packet.value>>8;current.on=packet.value&1;current.encode(bytes);
  for(size_t i=0;i<sizeof(bytes);++i)EEPROM.write(kGunPowerOffset410+i,bytes[i]);
  uint8_t role[8];encodeMain(fieldConsole.role,role);for(size_t i=0;i<sizeof(role);++i)EEPROM.write(232+i,role[i]);
  game42.localRevision=game42.localRevision>current.ticket?game42.localRevision:current.ticket;
  if(!game42.encode(EEPROM.getDataPtr(),EEPROM.length(),millis())||!commitStorage())return AckStorage41;
  fieldConsole.role.dirty=false;fieldConsole.power410=current;fieldConsole.powerExpected410=current.value();gunPowerHardware410();return AckOk41;
}
void publishPower410(uint32_t now){
  static uint32_t value=UINT32_MAX,term=0,changedAt=0,at=0;static uint8_t owner=0;
  if(!fieldConsole.power410.valid)return;
  const uint32_t next=fieldConsole.power410.value();
  const uint32_t generation=fieldConsole.power410.ticket?fieldConsole.power410.generation:fieldConsole.role.generation;
  const uint8_t main=fieldConsole.power410.ticket?fieldConsole.power410.main:fieldConsole.role.id;
  if(next!=value||term!=generation||owner!=main){value=next;term=generation;owner=main;changedAt=now;at=now-3000;}
  const uint32_t period=fieldConsole.power410.on||!lasergame::elapsed(now,changedAt,20000)?3000:30000;
  if(!lasergame::elapsed(now,at,period))return;at=now;
  Packet report(lasergame::kLowPowerReport410,value);report.term=term;report.inSession(lasergame::kLowPowerScope410|owner);
  fieldConsole.observe({lasergame::Mac(addressSelf),report},now);radio.broadcast(report);
}
lasergame::AckCode41 wakeGunFromButtons(){
  using namespace lasergame;
  if(!fieldConsole.power410.on)return AckOk41;
  if(storageGuard().failed||!fieldConsole.power410.valid)return AckStorage41;
  uint32_t minimum=fieldConsole.power410.ticket;
  if(game42.localRevision>minimum)minimum=game42.localRevision;
  if(game42.globalRevision>minimum)minimum=game42.globalRevision;
  if(minimum>=0xffffff)return AckStorage41;
  Packet wake(kLowPowerCommand410,(minimum+1)<<8);wake.term=fieldConsole.role.generation;wake.inSession(kLowPowerScope410);
  return applyGunPower410(wake); // One local guarded commit; no Main request or kit command.
}
bool resetGunState49(uint8_t color,uint32_t ticket){
  if(started||!ticket||ticket>lasergame::kRevisionMax42||ticket<=game42.localRevision)return false;
  uint8_t receipt[lasergame::kTargetResetBytes49];for(size_t i=0;i<sizeof(receipt);++i)receipt[i]=EEPROM.read(lasergame::kGunResetOffset49+i);
  lasergame::TargetResetFence49 fence;if(!fence.decode(receipt))return false;
  lasergame::Packet request(lasergame::kKitReset49,(ticket<<8)|color);request.term=fieldConsole.role.generation;request.inSession(lasergame::kKitResetScope49);
  bool duplicate=false;if(fence.check(fieldConsole.role.id,request,duplicate)!=lasergame::AckOk41||duplicate)return false;
  uint8_t power[lasergame::kPowerRecordBytes410],test[lasergame::kTestRecordBytes411];
  for(size_t i=0;i<sizeof(power);++i)power[i]=EEPROM.read(lasergame::kGunPowerOffset410+i);
  for(size_t i=0;i<sizeof(test);++i)test[i]=EEPROM.read(lasergame::kGunTestOffset411+i);
  if(lasergame::stagePowerOff411(power,fieldConsole.role.id,fieldConsole.role.generation,ticket)!=lasergame::AckOk41||
     lasergame::stageTestOff411(test,fieldConsole.role.id,fieldConsole.role.generation,ticket)!=lasergame::AckOk41)return false;
  fence.main=fieldConsole.role.id;fence.generation=fieldConsole.role.generation;fence.ticket=ticket;fence.hue=color;fence.encode(receipt);
  for(size_t i=0;i<sizeof(receipt);++i)EEPROM.write(lasergame::kGunResetOffset49+i,receipt[i]);
  for(size_t i=0;i<sizeof(power);++i)EEPROM.write(lasergame::kGunPowerOffset410+i,power[i]);
  for(size_t i=0;i<sizeof(test);++i)EEPROM.write(lasergame::kGunTestOffset411+i,test[i]);
  uint8_t role[8];lasergame::encodeMain(fieldConsole.role,role);for(size_t i=0;i<sizeof(role);++i)EEPROM.write(232+i,role[i]);
  game42.localRevision=ticket;game42.stop();game42.disabled=game42.adminPaused=game42.globalPaused=false;
  game42.alive=vivant=true;vie=kAliveValue42;game42.ammo=munitions=munitionsMax[weapon];game42.cheats=0;
  game42.budget=respawnsRestants=fieldConsole.arena.rules().livesMode()?fieldConsole.arena.rules().lives-1:255;
  invincible=munitions_illim=rapidFire=isReloading=false;hue=color;
  EEPROM.write(99,color);EEPROM.write(190,0);EEPROM.write(191,0);EEPROM.write(192,0);
  EEPROM.write(198,kAliveValue42);EEPROM.write(199,respawnsRestants);
  EEPROM.write(231,1);
  soundQueue41.clear();triggerGate42.block();display41.closeMenu();digitalWrite(laser,LOW);
  deconnecter();if(lasergame::storageGuard().failed)return false;
  fieldConsole.role.dirty=false;fieldConsole.power410.decode(power);fieldConsole.powerExpected410=fieldConsole.power410.value();
  fieldConsole.test411.mode.state.decode20(test);fieldConsole.test411.mode.stop();light_on=true;gunPowerHardware410();return true;
}
lasergame::CommandResult41 handleCommand41(const lasergame::ControlView41& c) {
  using namespace lasergame;
  const uint32_t now = millis();
  if(c.operation==LowPower410){
    if((c.size!=1&&c.size!=3)||c.payload[c.size-1]>1||!c.expectedRevision||c.expectedRevision>0xffffff)return {400,AckInvalid41,0};
    Packet packet(kLowPowerCommand410,(c.expectedRevision<<8)|c.payload[c.size-1]);packet.term=fieldConsole.role.generation;packet.inSession(kLowPowerScope410);
    const auto code=applyGunPower410(packet);return {uint16_t(code==AckOk41?200:code==AckStorage41?500:409),code,c.expectedRevision};
  }
  if(fieldConsole.power410.on&&c.operation==TestSound41)return {409,AckBusy41,0};
  if(c.operation==ResetDevice49){
    if(c.size!=3||c.payload[0]!=1||c.payload[1]!=player||!c.expectedRevision)return {400,AckInvalid41,0};
    if(started||(fieldConsole.descriptor42.valid()&&!fieldConsole.descriptor42.ended))return {409,AckBusy41,0};
    if(c.expectedRevision<=game42.localRevision)return {409,AckConflict41,game42.localRevision};
    return resetGunState49(c.payload[2],c.expectedRevision)?CommandResult41{200,AckOk41,c.expectedRevision}:CommandResult41{500,AckStorage41,0};
  }
  if(c.operation==SelectMain49&&c.target==player){
    if(c.size)return {400,AckInvalid41,0};
    if(fieldConsole.mainChangeBlocked410&&fieldConsole.mainChangeBlocked410())return {409,AckBusy41,0};
    if(started||fieldConsole.fleet.anyPlaying(now)||(fieldConsole.descriptor42.valid()&&!fieldConsole.descriptor42.ended)||setupJob43.state.busy||fieldConsole.startJob44.active())return {409,AckBusy41,0};
    if(fieldConsole.role.id==player)return {200,AckOk41,fieldConsole.role.generation};
    const auto& descriptor=fieldConsole.descriptor42;
    if(!mainHandoffProofMatches49(c.expectedRevision,descriptor,fieldConsole.arena))return {409,AckConflict41,0};
    const MainRole previous=fieldConsole.role;if(!fieldConsole.role.claim(player))return {409,AckConflict41,0};
    saveRole(fieldConsole.role);if(fieldConsole.role.dirty){fieldConsole.role=previous;return {500,AckStorage41,0};}
    admin=true;needRefreshAll=true;return {200,AckOk41,fieldConsole.role.generation};
  }
  // Sound controls can be delegated by Main to the addressed gun only.
  if (c.operation == EditVolume44 && c.target == player) {
    if (c.size != 1 || c.payload[0] > kMaxVolume44 || c.expectedRevision)
      return {400, AckInvalid41, 0};
    return setVolume44(c.payload[0]) ? CommandResult41{200, AckOk41, volume}
                                   : CommandResult41{500, AckStorage41, 0};
  }
  if ((c.operation == TestSound41 || c.operation == EditSoundMap41) && c.target == player) {
    if (c.operation == TestSound41) {
      if (c.payload[0] < 1 || c.payload[0] > 28 || !soundTracks41.ready())
        return {400, AckInvalid41, 0};
      soundQueue41.clear();
      if (soundTracks41.filenames)
        myDFPlayer.playFromMP3Folder(c.payload[0]);
      else
        myDFPlayer.play(soundTracks41.tracks[c.payload[0] - 1]);
      return {200, AckOk41, 0};
    }
    if (c.payload[0] > 1 || !SoundTracks41::permutation(c.payload + 1))
      return {400, AckInvalid41, 0};
    for (uint8_t i = 0; i < 28; ++i) EEPROM.write(201 + i, c.payload[i + 1]);
    EEPROM.write(229, c.payload[0]);
    if (!commitStorage()) return {500, AckStorage41, 0};
    applySoundMap41(c.payload[0], c.payload + 1);
    return {200, AckOk41, 0};
  }
  if (player != fieldConsole.role.id) return {409, AckNotMain41, 0};
  if(fieldConsole.startJob44.active()&&!(c.operation==MatchAction41&&c.payload[0]==2))return {409,AckBusy41,0};
  if (!settingsReady41) return {409, AckBusy41, 0};
  if (c.operation == FreeForAll43) return beginFfa43(c);
  if (setupJob43.state.busy && (c.operation == AssignTeam41 || c.operation == EditTeam41 ||
                                c.operation == PlayerAction41 || c.operation == MatchAction41))
    return {409, AckBusy41, 0};
  ArenaSettings next = fieldConsole.arena;
  if (c.operation == ResetRules42) {
    if (c.expectedRevision != next.rulesRevision())
      return {409, AckConflict41, next.rulesRevision()};
    if ((fieldConsole.fleet.anyPlaying(now) ||
         (fieldConsole.descriptor42.valid() && !fieldConsole.descriptor42.ended)) &&
        next.defaults().mode != next.rules().mode)
      return {409, AckBusy41, 0};
    if (!next.restoreDefaults() || !saveArena41(next)) return {500, AckStorage41, 0};
    return {200, AckOk41, next.rulesRevision()};
  }
  if (c.operation == RenamePlayer41 || c.operation == EditTeam41 || c.operation == EditRules41 ||
      c.operation == SaveDefaults42) {
    const auto kind = c.operation == RenamePlayer41   ? NamesDataset
                      : c.operation == EditTeam41     ? TeamsDataset
                      : c.operation == SaveDefaults42 ? DefaultsDataset
                                                      : RulesDataset;
    if (c.expectedRevision != next.revision(kind)) return {409, AckConflict41, next.revision(kind)};
    bool valid = false;
    if (c.operation == RenamePlayer41)
      valid = validNameField41(c.payload) &&
              next.setPlayerName(c.target, reinterpret_cast<const char*>(c.payload));
    else if (c.operation == EditTeam41) {
      TeamRecord team;
      memcpy(&team, c.payload, 12);
      valid = next.setTeam(c.target, team);
    } else {
      GameRules rules;
      valid = decodeRules41(c.payload, c.size, rules);
      if (valid && c.operation == EditRules41 &&
          (fieldConsole.fleet.anyPlaying(now) ||
           (fieldConsole.descriptor42.valid() && !fieldConsole.descriptor42.ended)) &&
          rules.mode != next.rules().mode)
        return {409, AckBusy41, 0};
      valid =
          valid && (c.operation == SaveDefaults42 ? next.setDefaults(rules) : next.setRules(rules));
    }
    if (!valid) return {400, AckInvalid41, 0};
    if (!saveArena41(next)) return {500, AckStorage41, 0};
    return {200, AckOk41, next.revision(kind)};
  }
  if (c.operation == AssignTeam41) {
    return assignTeamCommand43(c);
  }
  if (c.operation == AdjustClock41) {
    const int16_t minutes = int16_t(controlRead16(c.payload));
    const uint16_t match = controlRead16(c.payload + 2);
    if (!match || match != fieldConsole.fleet.runningMatch(now)) return {409, AckConflict41, 0};
    if (!minutes || minutes < -255 || minutes > 255) return {400, AckInvalid41, 0};
    EpochClock clock;
    if (started && scores.match == match) clock = roundClock;
    uint8_t recipients = 0;
    for (uint8_t id = 1; id <= lasergame::kPlayers; ++id) {
      const auto* d = fieldConsole.fleet.find(gunMac(id));
      if (!d || !d->statusFresh(now) || d->match != match || !(d->status & (1 << 10))) continue;
      if (fieldConsole.commands.items[id - 1].remaining) return {409, AckBusy41, 0};
      ++recipients;
      if (d->gun().hasClock && !elapsed(now, d->gun().clockAt, 4000) && d->gun().clockEpoch > clock.epoch) {
        clock.epoch = d->gun().clockEpoch;
        clock.remaining = d->gun().remaining;
        clock.at = d->gun().clockAt;
        clock.known = true;
        clock.timed = d->gun().remaining != 0;
      }
    }
    if (!recipients || !clock.known) return {409, AckUnavailable41, 0};
    if (c.expectedRevision != clock.epoch) return {409, AckConflict41, clock.epoch};
    if (!clock.adjust(int32_t(minutes) * 60000, now)) return {409, AckInvalid41, 0};
    minimumClockEpoch42 = clock.epoch;
    if (started && scores.match == match) {
      if (!clock.encodePersistent(EEPROM.getDataPtr(), EEPROM.length(), match) || !commitStorage())
        return {500, AckStorage41, 0};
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
    return {202, AckOk41, clock.epoch};
  }
  if (c.operation == EditCheats41) {
    if (c.payload[0] > 7) return {400, AckInvalid41, 0};
    if (c.target == player)
      return applyCheats41(c.payload[0] & 1, c.payload[0] & 2, c.payload[0] & 4)
                 ? CommandResult41{200, AckOk41, game42.localRevision}
                 : CommandResult41{500, AckStorage41, 0};
    const auto* d = fieldConsole.fleet.find(gunMac(c.target));
    if (!d || !d->gun().hasAction || !d->statusFresh(now) || d->firmware < lasergame::kFirmwareCode)
      return {409, AckUnavailable41, 0};
    if (d->gun().cheats == c.payload[0]) return {200, AckOk41, d->gun().adminRevision};
    uint32_t ticket;
    if (!reserveTicket43(d->gun().adminRevision, ticket)) return {500, AckStorage41, 0};
    return fieldConsole.queueCommand(c.target,
                                     Packet(CheatsConfig, (ticket << 8) | 128 | c.payload[0])
                                         .inSession(d->status & (1u << 10) ? d->match : 0),
                                     now)
               ? CommandResult41{202, AckOk41, ticket}
               : CommandResult41{409, AckBusy41, 0};
  }
  if (c.operation == MatchAction41 || c.operation == PlayerAction41) {
    const uint8_t action = c.payload[0];
    const uint16_t match = controlRead16(c.payload + 1);
    if (action < 1 || action > 11) return {400, AckInvalid41, 0};
    if (c.operation == MatchAction41) {
      uint16_t selected=0;
      if(c.size==5){selected=controlRead16(c.payload+3);if(action!=1||match||!selected||(selected&~uint16_t(32767)))return {400,AckInvalid41,0};}
      else if(c.size!=3)return {400,AckInvalid41,0};
      if (action >= 3 && action <= 5) {
        if(action<=4&&(!fieldConsole.descriptor42.valid()||fieldConsole.descriptor42.ended||match!=fieldConsole.descriptor42.match))return {409,AckUnavailable41,0};
        if (action==5&&match != fieldConsole.fleet.runningMatch(now)) return {409, AckConflict41, 0};
        if (c.expectedRevision && c.expectedRevision != game42.globalRevision)
          return {409, AckConflict41, game42.globalRevision};
        return setGlobalAdmin42(action == 3   ? true
                                : action == 4 ? false
                                              : game42.globalPaused,
                                action == 5)
                   ? CommandResult41{202, AckOk41, game42.globalRevision}
                   : CommandResult41{409, AckUnavailable41, 0};
      }
      if (action == 6) {
        settingsBootAt41 = now;
        settingsReady41 = fieldConsole.profileReady41 = false;
        descriptorRequestAt42 = now - 1500;
        publishAdmin42();
        return {202, AckOk41, game42.globalRevision};
      }
      if (action > 2) return {400, AckInvalid41, 0};
      if (action == 2 && match != (fieldConsole.descriptor42.valid()?fieldConsole.descriptor42.match:fieldConsole.fleet.runningMatch(now)))
        return {409, AckConflict41, 0};
      const auto result = fieldConsole.requestMatch(action == 1 ? "start" : "stop",selected);
      return {result.status, result.status < 400 ? AckOk41 : AckUnavailable41,
              action == 1 ? (result.status<400?fieldConsole.lastMatch:fieldConsole.startRejected44) : match};
    }
    const auto* d = fieldConsole.fleet.find(gunMac(c.target));
    if (!d || !d->statusFresh(now)) return {409, AckUnavailable41, 0};
    if (action != 1 && action != 3 && match != d->match) return {409, AckConflict41, 0};
    if (action == 3) {
      uint32_t ticket;
      if (!reserveTicket43(d->gun().adminRevision, ticket)) return {500, AckStorage41, 0};
      return fieldConsole.queueCommand(c.target,
                                       Packet(DisconnectKit, (ticket << 8) | 0x81)
                                           .inSession(d->status & (1u << 10) ? d->match : 0),
                                       now)
                 ? CommandResult41{202, AckOk41, ticket}
                 : CommandResult41{409, AckBusy41, 0};
    }
    if (action == 4 || action >= 7) {
      return setPlayerAdmin42(c.target, action, c.expectedRevision)
                 ? CommandResult41{202, AckOk41, lastIssuedTicket43}
                 : CommandResult41{409, AckConflict41, d->gun().adminRevision};
    }
    const char* name = action == 1   ? "start"
                       : action == 2 ? "stop"
                       : action == 5 ? "lights-on"
                                     : "lights-off";
    const auto result = fieldConsole.requestPlayer(c.target, name);
    return {result.status, result.status < 400 ? AckOk41 : AckUnavailable41,
            action == 1 ? fieldConsole.lastMatch : d->match};
  }
  return {400, AckInvalid41, 0};
}
