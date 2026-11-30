#pragma once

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
uint32_t lastTargetColor41 = 0;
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
  r_nbRespawns = rules.livesMode() ? rules.lives - 1 : rules.lives;
  const uint8_t lightOverride = EEPROM.read(231);
  light_on = lightOverride <= 1 ? bool(lightOverride)
                                : rules.lights() && !fieldConsole.arena.team(teamId)->lightsOff();
  r_friendlyFire = rules.friendlyFire();
  timeReload[0] = rules.reloadMs;
  timeBetweenShots[0] = rules.fireIntervalMs;
  munitionsMax[0] = rules.ammoMax;
  // Capacity changes clamp ammunition; they never refill it.
  munitions = min(munitions, int(rules.ammoMax));
  hue = teamId * 32;
  sendParametersCibles();
  needRefreshAll = true;
  lastTargetColor41 = millis() - 1000;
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
    reports41.mark(12, millis());
    publish(Packet(lasergame::TeamsRevision, next.teamsRevision()));
    reports41.mark(13, millis());
    publish(Packet(lasergame::RuleRevision, next.rulesRevision()));
    reports41.mark(14, millis());
  }
  return true;
}
bool setLocalTeam41(uint8_t team, bool confirmed, uint32_t revision = 0) {
  if (team > 7) return false;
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
  EEPROM.write(249, team | (uint8_t(r_friendlyFire) << 3));
  EEPROM.write(624, confirmed);
  EEPROM.write(99, team * 32);
  if (!candidate.encode(EEPROM.getDataPtr(), EEPROM.length(), millis()) ||
      !lasergame::commitStorage()) {
    error41("Storage error", "Team not saved", true);
    return false;
  }
  game42 = candidate;
  teamId = team;
  hue = team * 32;
  equipeChosen = confirmed;
  const uint8_t lightOverride = EEPROM.read(231);
  light_on = lightOverride <= 1 ? bool(lightOverride)
                                : fieldConsole.arena.rules().lights() &&
                                      !fieldConsole.arena.team(team)->lightsOff();
  sendParametersCibles();
  needRefreshAll = true;
  lastTargetColor41 = millis() - 1000;
  return true;
}
bool confirmTeam41(uint8_t team) {
  if (team > 7 || started || !connection.ready()) return false;
  if (teamConfirmationPending41) return true;
  uint8_t bytes[32];
  const uint32_t request = os_random() | 1;
  const size_t length =
      lasergame::encodeControl43(bytes, sizeof(bytes), request, lasergame::AssignTeam41, player,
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
                            r.disableKillConfirmationSound()};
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
            (v[16] ? 32 : 0);
  r.deathFront = v[10];
  r.deathBack = v[11];
  r.killFront = v[12];
  r.killBack = v[13];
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
    fieldConsole.arena.encodePersistent(EEPROM.getDataPtr(), EEPROM.length());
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
  for (uint8_t i = 0; i < 9; ++i) noticeRevision41[i] = scoreLedger41.receivedRevision(i + 1);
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
        const uint32_t r = dataset == 1   ? d.namesRevision
                           : dataset == 2 ? d.teamsRevision
                           : dataset == 3 ? d.rulesRevision
                                          : d.defaultsRevision;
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
  for (const auto& d : fieldConsole.fleet.devices)
    if (lasergame::isGun(d.mac) && d.mac.bytes[5] != player && d.online(now) && d.firmware >= 403) {
      for (uint8_t dataset = 1; dataset <= 4; ++dataset) {
        const uint32_t r = dataset == 1   ? d.namesRevision
                           : dataset == 2 ? d.teamsRevision
                           : dataset == 3 ? d.rulesRevision
                                          : d.defaultsRevision;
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
  if (!lasergame::elapsed(now, lastTargetColor41, 1000)) return;
  const auto* team =
      fieldConsole.arena.team(!started && display41.teamRequired ? display41.teamDraft : teamId);
  if (!team) return;
  for (const auto& peer : connection.peers)
    if (peer.online && peer.committed) {
      Packet color(lasergame::TargetColor, team->color());
      color.term = connection.commitToken;
      radio.send(peer.mac, color);
    }
  lastTargetColor41 = now;
}

lasergame::CommandResult41 handleCommand41(const lasergame::ControlView41& c) {
  using namespace lasergame;
  const uint32_t now = millis();
  // Sound controls can be delegated by Main to the addressed gun only.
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
    for (uint8_t id = 1; id <= 9; ++id) {
      const auto* d = fieldConsole.fleet.find(gunMac(id));
      if (!d || !d->statusFresh(now) || d->match != match || !(d->status & (1 << 10))) continue;
      if (fieldConsole.commands.items[id - 1].remaining) return {409, AckBusy41, 0};
      ++recipients;
      if (d->hasClock && !elapsed(now, d->clockAt, 4000) && d->clockEpoch > clock.epoch) {
        clock.epoch = d->clockEpoch;
        clock.remaining = d->remaining;
        clock.at = d->clockAt;
        clock.known = true;
        clock.timed = d->remaining != 0;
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
    for (uint8_t id = 1; id <= 9; ++id) {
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
    if (!d || !d->hasAction || !d->statusFresh(now) || d->firmware < 403)
      return {409, AckUnavailable41, 0};
    if (d->cheats == c.payload[0]) return {200, AckOk41, d->adminRevision};
    uint32_t ticket;
    if (!reserveTicket43(d->adminRevision, ticket)) return {500, AckStorage41, 0};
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
      if (action >= 3 && action <= 5) {
        if (match != fieldConsole.fleet.runningMatch(now)) return {409, AckConflict41, 0};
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
      if (action == 2 && match != fieldConsole.fleet.runningMatch(now))
        return {409, AckConflict41, 0};
      const auto result = fieldConsole.requestMatch(action == 1 ? "start" : "stop");
      return {result.status, result.status < 400 ? AckOk41 : AckUnavailable41,
              action == 1 ? fieldConsole.lastMatch : match};
    }
    const auto* d = fieldConsole.fleet.find(gunMac(c.target));
    if (!d || !d->statusFresh(now)) return {409, AckUnavailable41, 0};
    if (action != 1 && action != 3 && match != d->match) return {409, AckConflict41, 0};
    if (action == 3) {
      uint32_t ticket;
      if (!reserveTicket43(d->adminRevision, ticket)) return {500, AckStorage41, 0};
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
                 : CommandResult41{409, AckConflict41, d->adminRevision};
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
