#pragma once

// Main-loop glue. Persistent state changes commit before radio acknowledgement.
lasergame::DescriptorReceiver descriptorReceiver;
uint32_t descriptorAt = 0, descriptorRequestAt = 0, descriptorPullAt = 0;
uint8_t descriptorPart = 0, descriptorPullPeer = 0;
uint32_t shotsRequestAt = 0;
uint8_t minimumClockEpoch = 0;
bool timedMatchKnown = false;

void copyLegacyToState() {
  gameState.match = scores.match;
  gameState.started = started;
  gameState.alive = vivant;
  gameState.budget = respawnsRestants;
  gameState.ammo = munitions;
  gameState.cheats = (invincible ? 1 : 0) | (munitions_illim ? 2 : 0) | (rapidFire ? 4 : 0);
}
bool persistState() {
  EEPROM.write(198, gameState.alive ? 1 : 0);
  EEPROM.write(199, gameState.budget);
  EEPROM.write(190, gameState.cheats & 1 ? 1 : 0);
  EEPROM.write(191, gameState.cheats & 2 ? 1 : 0);
  EEPROM.write(192, gameState.cheats & 4 ? 1 : 0);
  if (!gameState.encode(EEPROM.getDataPtr(), EEPROM.length(), millis()) ||
      !lasergame::commitStorage()) {
    showError("Storage error", "State blocked", true);
    return false;
  }
  if (gameState.blocked() || gameState.alive != vivant) triggerGate.block();
  vivant = gameState.alive;
  vie = vivant ? 1 : 0;
  munitions = gameState.ammo;
  respawnsRestants = gameState.budget;
  isReloading = gameState.action == lasergame::ActionKind::Reload;
  invincible = gameState.cheats & 1;
  munitions_illim = gameState.cheats & 2;
  rapidFire = gameState.cheats & 4;
  fieldConsole.globalRevision42 = gameState.globalRevision;
  fieldConsole.globalPaused42 = gameState.globalPaused;
  fieldConsole.globalKnown = true;
  sendParametersCibles();
  needRefreshAll = true;
  return true;
}
void publishAdmin() {
  Packet packet(lasergame::StateReport, (gameState.localRevision << 8) | (gameState.disabled ? 1 : 0) |
                                              (gameState.adminPaused ? 2 : 0) | 128);
  packet.inSession(scores.match);
  packet.term = (gameState.globalRevision << 8) | (gameState.globalPaused ? 1 : 0) | 128;
  publishMetadata(packet,8,millis());
}
void applyAdminPacket(const lasergame::Received& event) {
  if (event.packet.session() != scores.match ||
      !fieldConsole.role.controls(event.from, event.packet))
    return;
  copyLegacyToState();
  const bool wasAlive = gameState.alive;
  const bool changed =
      event.packet.idMessage == lasergame::PlayerState
          ? gameState.playerState(event.packet.value, fieldConsole.arena.rules(), millis())
          : gameState.globalState(event.packet.value, millis());
  if (changed && persistState()) {
    if (started && !wasAlive && vivant) {
      isImmune = true;
      timeStartedBeingImmune = millis();
    }
    publishAdmin();
  }
}
bool setPlayerAdmin(uint8_t id, uint8_t action, uint32_t expected) {
  if(fieldConsole.startJob.active())return false;
  const auto* device = fieldConsole.fleet.find(lasergame::gunMac(id));
  if (!admin || !device || !device->statusFresh(millis()) || device->firmware < 403 || action < 4 ||
      action > 11)
    return false;
  uint32_t revision = id == player ? gameState.localRevision : device->gun().adminRevision;
  if (!revision) revision = 1;
  if ((expected && expected != revision) || revision >= 0xffffff) return false;
  uint8_t flags = (device->gun().disabled ? 1 : 0) | (device->gun().adminPaused ? 2 : 0);
  if (action == 4)
    flags |= 4;
  else if (action == 7)
    flags |= 8;
  else if (action == 8)
    flags |= 2;
  else if (action == 9)
    flags &= ~2;
  else if (action == 10)
    flags |= 1;
  else if (action == 11)
    flags &= ~1;
  else
    return false;
  if (fieldConsole.commands.items[id - 1].remaining) return false;
  uint32_t ticket;
  if (!reserveTicket(revision, ticket)) return false;
  lastIssuedTicket = ticket;
  return fieldConsole.queueCommand(
      id, Packet(lasergame::PlayerState, (ticket << 8) | flags | 128).inSession(device->match),
      millis());
}
bool setGlobalAdmin(bool paused, bool clearCheats) {
  if(fieldConsole.startJob.active())return false;
  if (!admin || gameState.globalRevision >= 0xffffff) return false;
  if(!clearCheats&&(!fieldConsole.gameDescriptor.valid()||fieldConsole.gameDescriptor.ended))return false;
  const uint16_t activeMatch =
      fieldConsole.gameDescriptor.valid() ? fieldConsole.gameDescriptor.match : scores.match;
  uint32_t revision = gameState.globalRevision;
  for (const auto& d : fieldConsole.fleet.devices)
    if (lasergame::isGun(d.mac) && d.match == activeMatch && d.gun().globalRevision > revision)
      revision = d.gun().globalRevision;
  if (revision >= 0xffffff) return false;
  for (uint8_t id = 1; id <= lasergame::kPlayers; ++id) {
    const auto* d = fieldConsole.fleet.find(lasergame::gunMac(id));
    if (d && d->statusFresh(millis()) && d->match == activeMatch &&
        fieldConsole.commands.items[id - 1].remaining)
      return false;
  }
  if (paused == gameState.globalPaused && !clearCheats) return true;
  uint32_t ticket;
  if (!reserveTicket(revision, ticket)) return false;
  lastIssuedTicket = ticket;
  const uint32_t word = (ticket << 8) | (paused ? 1 : 0) | (clearCheats ? 2 : 0) | 128;
  copyLegacyToState();
  if (!gameState.globalState(word, millis()) || !persistState()) return false;
  for (uint8_t id = 1; id <= lasergame::kPlayers; ++id) {
    const auto* d = fieldConsole.fleet.find(lasergame::gunMac(id));
    if (id != player && d && d->statusFresh(millis()) && d->match == activeMatch)
      fieldConsole.queueCommand(id, Packet(lasergame::GlobalState, word).inSession(activeMatch),
                                millis());
  }
  publishAdmin();
  return true;
}
bool descriptorAction(bool start, uint16_t match, uint16_t participants) {
  if (!admin || !match) return false;
  auto next = fieldConsole.gameDescriptor;
  if (start) {
    if (next.valid() && !next.ended)
      return next.allTeams && next.match == match &&
             (next.participants & participants) == participants;
    if (!participants || !lasergame::nextGameId(EEPROM.getDataPtr(), EEPROM.length(), player,
                                                  fieldConsole.role.generation, next.id))
      return false;
    next.match = match;
    next.participants = participants;
    next.mode = fieldConsole.arena.rules().mode;
    next.ended = false;
    next.allTeams = true;
  } else {
    if (!next.valid() || next.match != match) return false;
    next.ended = true;
  }
  if (!next.encode(EEPROM.getDataPtr(), EEPROM.length()) || !lasergame::commitStorage()) {
    showError("Storage error", "Match blocked", true);
    return false;
  }
  const bool ending = fieldConsole.gameDescriptor.valid() && fieldConsole.gameDescriptor.same(next) &&
                      !fieldConsole.gameDescriptor.ended && next.ended;
  if (!fieldConsole.gameDescriptor.same(next)) {
    minimumClockEpoch = 0;
    timedMatchKnown = fieldConsole.arena.rules().minutes != 0;
  }
  fieldConsole.gameDescriptor = next;
  mainDescriptorSeen(next.id,next.match,next.ended);
  const bool preparationOnly=fieldConsole.startJob.freshRound&&!fieldConsole.startJob.dispatched&&
                             fieldConsole.startJob.gameId==next.id;
  if (ending && next.allTeams && !preparationOnly) fieldConsole.captureResult(millis());
  descriptorPart = 0;
  descriptorAt = millis() - 30000;
  return true;
}
void serviceStartOutcome(uint32_t now) {
  auto& job=fieldConsole.startJob;
  if(!job.takeFailure())return;
  const uint16_t missing=job.missing();
  if(job.freshRound&&!job.dispatched&&job.main==fieldConsole.role.id&&
     job.generation==fieldConsole.role.generation&&job.gameId==fieldConsole.gameDescriptor.id)
    if(!descriptorAction(false,job.match,fieldConsole.gameDescriptor.participants))return;
  char text[17]="GUNS ";uint8_t size=5;
  for(uint8_t id=1;id<=lasergame::kPlayers;++id)if(missing&(1u<<(id-1))){
    const int count=snprintf_P(text+size,sizeof(text)-size,PSTR("%s%u"),size==5?"":",",unsigned(id));
    if(count<0||size_t(count)>=sizeof(text)-size){size=16;break;}size+=count;
  }
  if(size==5){memcpy(text+5,"UNKNOWN",7);size=12;}text[size]=0;
  char title[17];strncpy_P(title,PSTR("Start failed"),sizeof(title));title[16]=0;
  showError(title,text);
  (void)now;
}
void endMatch() {
  auto& descriptor = fieldConsole.gameDescriptor;
  if (!admin || !descriptor.valid() || descriptor.ended ||
      !descriptorAction(false, descriptor.match, descriptor.participants))
    return;
  fieldConsole.requestMatch("stop");
}
void observeState(const lasergame::Received& event, uint32_t now) {
  using namespace lasergame;
  const auto& packet = event.packet;
  if (!isGun(event.from) || packet.reserved[0] != kProtocolVersion) return;
  if (packet.idMessage == DescriptorRequest && fieldConsole.role.controls(event.from, packet) &&
      fieldConsole.gameDescriptor.valid()) {
    descriptorPart = 0;
    descriptorAt = now - 30000;
    descriptorPullPeer = event.from.bytes[5];
    descriptorPullAt = now;
    return;
  }
  const bool peerPull = admin && descriptorPullPeer == event.from.bytes[5] &&
                        !lasergame::elapsed(now, descriptorPullAt, 3000);
  GameDescriptor candidate;
  if (descriptorReceiver.receive(event.from, packet, fieldConsole.role.id,
                                   fieldConsole.role.generation, now, fieldConsole.gameDescriptor,
                                   candidate, peerPull ? descriptorPullPeer : 0, !started)) {
    // A durable descriptor ACK is also a mode-readiness proof. Stop must still
    // pass even when an old local profile is out of sync.
    if(!candidate.ended&&!candidate.preparedFor(fieldConsole.arena.rules()))return;
    const bool same=fieldConsole.gameDescriptor.same(candidate);
    const bool changed = !same ||
                         fieldConsole.gameDescriptor.ended != candidate.ended;
    const bool ending = fieldConsole.gameDescriptor.valid() &&
                        fieldConsole.gameDescriptor.same(candidate) &&
                        !fieldConsole.gameDescriptor.ended && candidate.ended;
    const bool activeStop=candidate.ended&&started&&scores.match==candidate.match;
    if(activeStop){if(!stopperPartie(0,&candidate))return;}
    else if (changed && (!candidate.encode(EEPROM.getDataPtr(), EEPROM.length()) || !commitStorage())) {
      showError("Storage error", "Match blocked", true);
      return;
    }
    if (!same) {
      minimumClockEpoch = 0;
      timedMatchKnown = candidate.mode == 0;
    }
    fieldConsole.gameDescriptor = candidate;
    mainDescriptorSeen(candidate.id,candidate.match,candidate.ended);
    if (ending && !activeStop && candidate.allTeams && (scores.match==candidate.match||fieldConsole.fleet.runningMatch(now)==candidate.match)) fieldConsole.captureResult(now);
    Packet ack(DescriptorAck, uint32_t(candidate.id));
    ack.term = fieldConsole.role.generation;
    ack.inSession(candidate.match);
    radio.send(event.from, ack);
  }
  if (packet.idMessage == StateReport && packet.session() == fieldConsole.gameDescriptor.match &&
      event.from != Mac(addressSelf) && fieldConsole.gameDescriptor.valid() &&
      (fieldConsole.gameDescriptor.participants & (1u << (event.from.bytes[5] - 1)))) {
    if ((packet.term >> 8) > gameState.globalRevision && (packet.term & 128) &&
        !(packet.term & 0x7e)) {
      copyLegacyToState();
      if (gameState.globalState(packet.term, now)) persistState();
    }
  }
  if (packet.idMessage == ShotsRequest && packet.session() == scores.match && packet.value >= 1 &&
      packet.value <= lasergame::kPlayers) {
    const uint8_t subject = packet.value;
    const auto* d = fieldConsole.fleet.find(gunMac(subject));
    const bool self = subject == player;
    if (!self && (!d || d->match != scores.match || !d->gun().shotRevision)) return;
    Packet reply(ShotsReply, self ? gameState.shots : d->gun().shots);
    reply.inSession(scores.match);
    reply.term = (self ? gameState.shotRevision : d->gun().shotRevision) | (uint32_t(subject) << 24) |
                 ((self ? gameState.shotsKnown : d->gun().shotsKnown) ? 0x10000000 : 0);
    radio.send(event.from, reply);
  }
  if (packet.idMessage == ShotsReply && started && !gameState.shotsKnown &&
      packet.session() == scores.match && uint8_t((packet.term >> 24) & 15) == player &&
      !(packet.term & 0xe0000000) && (packet.term & 0xffffff) &&
      !lasergame::elapsed(now, shotsRequestAt, 3000) && packet.value > gameState.shots) {
    gameState.shots = packet.value;
    const uint32_t revision = packet.term & 0xffffff;
    if (revision >= gameState.shotRevision && revision < 0xffffff) gameState.shotRevision = revision + 1;
  }
}
void serviceDescriptor(uint32_t now) {
  // During preparation use only the coordinator's direct, paced descriptor
  // frames. Once Start is sent, ordinary descriptor recovery remains available.
  if (fieldConsole.updateBusy()) return;
  const auto& descriptor = fieldConsole.gameDescriptor;
  static bool seeded=false;if(!seeded){seeded=true;descriptorAt=now-30000;}
  const uint32_t interval=descriptorPart?60:descriptorPullPeer?0:descriptor.ended?30000:10000;
  if (fieldConsole.startJob.phase!=lasergame::StartPhase::Preparing && descriptor.valid() && lasergame::elapsed(now,descriptorAt,interval)) {
    if (admin || descriptorPullPeer) {
      Packet packet;
      if (lasergame::descriptorPacket(descriptor, descriptorPart, fieldConsole.role.generation,
                                        packet)) {
        if (!admin && descriptorPullPeer) {
          radio.send(lasergame::gunMac(descriptorPullPeer), packet);
        } else
          radio.broadcast(packet);
        descriptorPart = (descriptorPart + 1) % 4;
        descriptorAt = now;
        if (!descriptorPart && !admin) descriptorPullPeer = 0;
      }
    }
  }
  if (admin && lasergame::elapsed(now, descriptorRequestAt, 1500)) {
    for (const auto& d : fieldConsole.fleet.devices)
      if (lasergame::isGun(d.mac) && d.mac.bytes[5] != player && d.statusFresh(now) && d.match &&
          (d.status & (1u << 10)) &&
          (!descriptor.valid() || descriptor.ended || d.match != descriptor.match)) {
        descriptorPullPeer = d.mac.bytes[5];
        descriptorPullAt = now;
        Packet request(lasergame::DescriptorRequest, d.match);
        request.term = fieldConsole.role.generation;
        radio.send(d.mac, request);
        break;
      }
    descriptorRequestAt = now;
  }
  if (started && !gameState.shotsKnown && lasergame::elapsed(now, shotsRequestAt, 3000)) {
    Packet request(lasergame::ShotsRequest, player);
    request.inSession(scores.match);
    request.term = fieldConsole.role.generation;
    radio.broadcast(request);
    shotsRequestAt = now;
  }
  if (admin && descriptor.valid() && descriptor.allTeams && !descriptor.ended &&
      descriptor.mode == 1) {
    uint16_t surviving = 0;
    bool known = true;
    for (uint8_t id = 1; id <= lasergame::kPlayers; ++id)
      if (descriptor.participants & (1u << (id - 1))) {
        const auto* d = fieldConsole.fleet.find(lasergame::gunMac(id));
        if (!d || !d->statusFresh(now) || d->match != descriptor.match) {
          known = false;
          break;
        }
        const auto& pending = fieldConsole.commands.items[id - 1];
        if (pending.packet.idMessage == lasergame::TeamAssign &&
            pending.packet.session() == descriptor.match &&
            (d->gun().adminRevision < (pending.packet.value >> 8) ||
             lasergame::gunStatusTeam(d->status) != (pending.packet.value & 15))) {
          known = false;
          break;
        }
        if ((d->status & (1u << 11)) || (d->status >> 24)) {
          const uint8_t team = lasergame::gunStatusTeam(d->status);
          surviving |= 1u << team;
        }
      }
    if (known && !(surviving & (surviving - 1))) endMatch();
  }
  if (admin && descriptor.valid() && descriptor.allTeams && !descriptor.ended &&
      !gameState.globalPaused) {
    if (scores.match == descriptor.match && roundClock.timed) timedMatchKnown = true;
    if (scores.match == descriptor.match && roundClock.epoch > minimumClockEpoch)
      minimumClockEpoch = roundClock.epoch;
    for (const auto& d : fieldConsole.fleet.devices)
      if (lasergame::isGun(d.mac) && d.match == descriptor.match && d.gun().hasClock &&
          !lasergame::elapsed(now, d.gun().clockAt, 4000) &&
          d.gun().clockAdminRevision == gameState.globalRevision) {
        if (d.gun().clockEpoch > minimumClockEpoch) minimumClockEpoch = d.gun().clockEpoch;
        if (d.gun().remaining) timedMatchKnown = true;
      }
    for (const auto& d : fieldConsole.fleet.devices) {
      if (!lasergame::isGun(d.mac) || !(descriptor.participants & (1u << (d.mac.bytes[5] - 1))) ||
          d.match != descriptor.match || !d.statusFresh(now) || !d.gun().hasClock ||
          lasergame::elapsed(now, d.gun().clockAt, 4000) || d.gun().globalPaused ||
          d.gun().clockAdminRevision != gameState.globalRevision || d.gun().clockEpoch < minimumClockEpoch)
        continue;
      if (timedMatchKnown && uint32_t(now - d.gun().clockAt) >= d.gun().remaining) {
        endMatch();
        break;
      }
    }
  }
}
