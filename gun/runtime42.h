#pragma once

// Main-loop glue. Persistent state changes commit before radio acknowledgement.
lasergame::DescriptorReceiver42 descriptorReceiver42;
uint32_t descriptorAt42 = 0, descriptorRequestAt42 = 0, descriptorPullAt42 = 0;
uint8_t descriptorPart42 = 0, descriptorPullPeer42 = 0;
uint32_t shotsRequestAt42 = 0;
uint8_t minimumClockEpoch42 = 0;
bool timedMatchKnown42 = false;

void copyLegacyToState42() {
  game42.match = scores.match;
  game42.started = started;
  game42.alive = vivant;
  game42.budget = respawnsRestants;
  game42.ammo = munitions;
  game42.cheats = (invincible ? 1 : 0) | (munitions_illim ? 2 : 0) | (rapidFire ? 4 : 0);
}
bool persistState42() {
  EEPROM.write(198, game42.alive ? 1 : 0);
  EEPROM.write(199, game42.budget);
  EEPROM.write(190, game42.cheats & 1 ? 1 : 0);
  EEPROM.write(191, game42.cheats & 2 ? 1 : 0);
  EEPROM.write(192, game42.cheats & 4 ? 1 : 0);
  if (!game42.encode(EEPROM.getDataPtr(), EEPROM.length(), millis()) ||
      !lasergame::commitStorage()) {
    error41("Storage error", "State blocked", true);
    return false;
  }
  if (game42.blocked() || game42.alive != vivant) triggerGate42.block();
  vivant = game42.alive;
  vie = vivant ? 1 : 0;
  munitions = game42.ammo;
  respawnsRestants = game42.budget;
  isReloading = game42.action == lasergame::ActionKind42::Reload;
  invincible = game42.cheats & 1;
  munitions_illim = game42.cheats & 2;
  rapidFire = game42.cheats & 4;
  fieldConsole.globalRevision42 = game42.globalRevision;
  fieldConsole.globalPaused42 = game42.globalPaused;
  fieldConsole.globalKnown42 = true;
  sendParametersCibles();
  needRefreshAll = true;
  return true;
}
void publishAdmin42() {
  Packet packet(lasergame::StateReport42, (game42.localRevision << 8) | (game42.disabled ? 1 : 0) |
                                              (game42.adminPaused ? 2 : 0) | 128);
  packet.inSession(scores.match);
  packet.term = (game42.globalRevision << 8) | (game42.globalPaused ? 1 : 0) | 128;
  publishMetadata47(packet,8,millis());
}
void applyAdminPacket42(const lasergame::Received& event) {
  if (event.packet.session() != scores.match ||
      !fieldConsole.role.controls(event.from, event.packet))
    return;
  copyLegacyToState42();
  const bool wasAlive = game42.alive;
  const bool changed =
      event.packet.idMessage == lasergame::PlayerState42
          ? game42.playerState(event.packet.value, fieldConsole.arena.rules(), millis())
          : game42.globalState(event.packet.value, millis());
  if (changed && persistState42()) {
    if (started && !wasAlive && vivant) {
      isImmune = true;
      timeStartedBeingImmune = millis();
    }
    publishAdmin42();
  }
}
bool setPlayerAdmin42(uint8_t id, uint8_t action, uint32_t expected) {
  if(fieldConsole.startJob44.active())return false;
  const auto* device = fieldConsole.fleet.find(lasergame::gunMac(id));
  if (!admin || !device || !device->statusFresh(millis()) || device->firmware < 403 || action < 4 ||
      action > 11)
    return false;
  uint32_t revision = id == player ? game42.localRevision : device->gun().adminRevision;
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
  if (!reserveTicket43(revision, ticket)) return false;
  lastIssuedTicket43 = ticket;
  return fieldConsole.queueCommand(
      id, Packet(lasergame::PlayerState42, (ticket << 8) | flags | 128).inSession(device->match),
      millis());
}
bool setGlobalAdmin42(bool paused, bool clearCheats) {
  if(fieldConsole.startJob44.active())return false;
  if (!admin || game42.globalRevision >= 0xffffff) return false;
  if(!clearCheats&&(!fieldConsole.descriptor42.valid()||fieldConsole.descriptor42.ended))return false;
  const uint16_t activeMatch =
      fieldConsole.descriptor42.valid() ? fieldConsole.descriptor42.match : scores.match;
  uint32_t revision = game42.globalRevision;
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
  if (paused == game42.globalPaused && !clearCheats) return true;
  uint32_t ticket;
  if (!reserveTicket43(revision, ticket)) return false;
  lastIssuedTicket43 = ticket;
  const uint32_t word = (ticket << 8) | (paused ? 1 : 0) | (clearCheats ? 2 : 0) | 128;
  copyLegacyToState42();
  if (!game42.globalState(word, millis()) || !persistState42()) return false;
  for (uint8_t id = 1; id <= lasergame::kPlayers; ++id) {
    const auto* d = fieldConsole.fleet.find(lasergame::gunMac(id));
    if (id != player && d && d->statusFresh(millis()) && d->match == activeMatch)
      fieldConsole.queueCommand(id, Packet(lasergame::GlobalState42, word).inSession(activeMatch),
                                millis());
  }
  publishAdmin42();
  return true;
}
bool descriptorAction42(bool start, uint16_t match, uint16_t participants) {
  if (!admin || !match) return false;
  auto next = fieldConsole.descriptor42;
  if (start) {
    if (next.valid() && !next.ended)
      return next.allTeams && next.match == match &&
             (next.participants & participants) == participants;
    if (!participants || !lasergame::nextGameId42(EEPROM.getDataPtr(), EEPROM.length(), player,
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
    error41("Storage error", "Match blocked", true);
    return false;
  }
  const bool ending = fieldConsole.descriptor42.valid() && fieldConsole.descriptor42.same(next) &&
                      !fieldConsole.descriptor42.ended && next.ended;
  if (!fieldConsole.descriptor42.same(next)) {
    minimumClockEpoch42 = 0;
    timedMatchKnown42 = fieldConsole.arena.rules().minutes != 0;
  }
  fieldConsole.descriptor42 = next;
  mainDescriptorSeen410(next.id,next.match,next.ended);
  const bool preparationOnly=fieldConsole.startJob44.freshRound&&!fieldConsole.startJob44.dispatched&&
                             fieldConsole.startJob44.gameId==next.id;
  if (ending && next.allTeams && !preparationOnly) fieldConsole.captureResult42(millis());
  descriptorPart42 = 0;
  descriptorAt42 = millis() - 30000;
  return true;
}
void serviceStartOutcome44(uint32_t now) {
  auto& job=fieldConsole.startJob44;
  if(!job.takeFailure())return;
  const uint16_t missing=job.missing();
  if(job.freshRound&&!job.dispatched&&job.main==fieldConsole.role.id&&
     job.generation==fieldConsole.role.generation&&job.gameId==fieldConsole.descriptor42.id)
    if(!descriptorAction42(false,job.match,fieldConsole.descriptor42.participants))return;
  char text[17]="GUNS ";uint8_t size=5;
  for(uint8_t id=1;id<=lasergame::kPlayers;++id)if(missing&(1u<<(id-1))){
    const int count=snprintf_P(text+size,sizeof(text)-size,PSTR("%s%u"),size==5?"":",",unsigned(id));
    if(count<0||size_t(count)>=sizeof(text)-size){size=16;break;}size+=count;
  }
  if(size==5){memcpy(text+5,"UNKNOWN",7);size=12;}text[size]=0;
  char title[17];strncpy_P(title,PSTR("Start failed"),sizeof(title));title[16]=0;
  error41(title,text);
  (void)now;
}
void endMatch42() {
  auto& descriptor = fieldConsole.descriptor42;
  if (!admin || !descriptor.valid() || descriptor.ended ||
      !descriptorAction42(false, descriptor.match, descriptor.participants))
    return;
  fieldConsole.requestMatch("stop");
}
void observeState42(const lasergame::Received& event, uint32_t now) {
  using namespace lasergame;
  const auto& packet = event.packet;
  if (!isGun(event.from) || packet.reserved[0] != kProtocolVersion) return;
  if (packet.idMessage == DescriptorRequest42 && fieldConsole.role.controls(event.from, packet) &&
      fieldConsole.descriptor42.valid()) {
    descriptorPart42 = 0;
    descriptorAt42 = now - 30000;
    descriptorPullPeer42 = event.from.bytes[5];
    descriptorPullAt42 = now;
    return;
  }
  const bool peerPull = admin && descriptorPullPeer42 == event.from.bytes[5] &&
                        !lasergame::elapsed(now, descriptorPullAt42, 3000);
  GameDescriptor42 candidate;
  if (descriptorReceiver42.receive(event.from, packet, fieldConsole.role.id,
                                   fieldConsole.role.generation, now, fieldConsole.descriptor42,
                                   candidate, peerPull ? descriptorPullPeer42 : 0, !started)) {
    // A durable descriptor ACK is also a mode-readiness proof. Stop must still
    // pass even when an old local profile is out of sync.
    if(!candidate.ended&&!candidate.preparedFor(fieldConsole.arena.rules()))return;
    const bool changed = !fieldConsole.descriptor42.same(candidate) ||
                         fieldConsole.descriptor42.ended != candidate.ended;
    if (changed && (!candidate.encode(EEPROM.getDataPtr(), EEPROM.length()) || !commitStorage())) {
      error41("Storage error", "Match blocked", true);
      return;
    }
    const bool ending = fieldConsole.descriptor42.valid() &&
                        fieldConsole.descriptor42.same(candidate) &&
                        !fieldConsole.descriptor42.ended && candidate.ended;
    if (!fieldConsole.descriptor42.same(candidate)) {
      minimumClockEpoch42 = 0;
      timedMatchKnown42 = candidate.mode == 0;
    }
    fieldConsole.descriptor42 = candidate;
    mainDescriptorSeen410(candidate.id,candidate.match,candidate.ended);
    if (ending && candidate.allTeams && (scores.match==candidate.match||fieldConsole.fleet.runningMatch(now)==candidate.match)) fieldConsole.captureResult42(now);
    Packet ack(DescriptorAck42, uint32_t(candidate.id));
    ack.term = fieldConsole.role.generation;
    ack.inSession(candidate.match);
    radio.send(event.from, ack);
    if (candidate.ended && started && scores.match == candidate.match) stopperPartie();
  }
  if (packet.idMessage == StateReport42 && packet.session() == fieldConsole.descriptor42.match &&
      event.from != Mac(addressSelf) && fieldConsole.descriptor42.valid() &&
      (fieldConsole.descriptor42.participants & (1u << (event.from.bytes[5] - 1)))) {
    if ((packet.term >> 8) > game42.globalRevision && (packet.term & 128) &&
        !(packet.term & 0x7e)) {
      copyLegacyToState42();
      if (game42.globalState(packet.term, now)) persistState42();
    }
  }
  if (packet.idMessage == ShotsRequest42 && packet.session() == scores.match && packet.value >= 1 &&
      packet.value <= lasergame::kPlayers) {
    const uint8_t subject = packet.value;
    const auto* d = fieldConsole.fleet.find(gunMac(subject));
    const bool self = subject == player;
    if (!self && (!d || d->match != scores.match || !d->gun().shotRevision)) return;
    Packet reply(ShotsReply42, self ? game42.shots : d->gun().shots);
    reply.inSession(scores.match);
    reply.term = (self ? game42.shotRevision : d->gun().shotRevision) | (uint32_t(subject) << 24) |
                 ((self ? game42.shotsKnown : d->gun().shotsKnown) ? 0x10000000 : 0);
    radio.send(event.from, reply);
  }
  if (packet.idMessage == ShotsReply42 && started && !game42.shotsKnown &&
      packet.session() == scores.match && uint8_t((packet.term >> 24) & 15) == player &&
      !(packet.term & 0xe0000000) && (packet.term & 0xffffff) &&
      !lasergame::elapsed(now, shotsRequestAt42, 3000) && packet.value > game42.shots) {
    game42.shots = packet.value;
    const uint32_t revision = packet.term & 0xffffff;
    if (revision >= game42.shotRevision && revision < 0xffffff) game42.shotRevision = revision + 1;
  }
}
void serviceDescriptor42(uint32_t now) {
  // During preparation use only the coordinator's direct, paced descriptor
  // frames. Once Start is sent, ordinary descriptor recovery remains available.
  if (fieldConsole.cache.busy() || (fieldConsole.relayToken && fieldConsole.relayState < 4)) return;
  const auto& descriptor = fieldConsole.descriptor42;
  static bool seeded=false;if(!seeded){seeded=true;descriptorAt42=now-30000;}
  const uint32_t interval=descriptorPart42?60:descriptorPullPeer42?0:descriptor.ended?30000:10000;
  if (fieldConsole.startJob44.phase!=lasergame::StartPhase44::Preparing && descriptor.valid() && lasergame::elapsed(now,descriptorAt42,interval)) {
    if (admin || descriptorPullPeer42) {
      Packet packet;
      if (lasergame::descriptorPacket42(descriptor, descriptorPart42, fieldConsole.role.generation,
                                        packet)) {
        if (!admin && descriptorPullPeer42) {
          radio.send(lasergame::gunMac(descriptorPullPeer42), packet);
        } else
          radio.broadcast(packet);
        descriptorPart42 = (descriptorPart42 + 1) % 4;
        descriptorAt42 = now;
        if (!descriptorPart42 && !admin) descriptorPullPeer42 = 0;
      }
    }
  }
  if (admin && lasergame::elapsed(now, descriptorRequestAt42, 1500)) {
    for (const auto& d : fieldConsole.fleet.devices)
      if (lasergame::isGun(d.mac) && d.mac.bytes[5] != player && d.statusFresh(now) && d.match &&
          (d.status & (1u << 10)) &&
          (!descriptor.valid() || descriptor.ended || d.match != descriptor.match)) {
        descriptorPullPeer42 = d.mac.bytes[5];
        descriptorPullAt42 = now;
        Packet request(lasergame::DescriptorRequest42, d.match);
        request.term = fieldConsole.role.generation;
        radio.send(d.mac, request);
        break;
      }
    descriptorRequestAt42 = now;
  }
  if (started && !game42.shotsKnown && lasergame::elapsed(now, shotsRequestAt42, 3000)) {
    Packet request(lasergame::ShotsRequest42, player);
    request.inSession(scores.match);
    request.term = fieldConsole.role.generation;
    radio.broadcast(request);
    shotsRequestAt42 = now;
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
        if (pending.packet.idMessage == lasergame::TeamAssign43 &&
            pending.packet.session() == descriptor.match &&
            (d->gun().adminRevision < (pending.packet.value >> 8) ||
             lasergame::gunStatusTeam48(d->status) != (pending.packet.value & 15))) {
          known = false;
          break;
        }
        if ((d->status & (1u << 11)) || (d->status >> 24)) {
          const uint8_t team = lasergame::gunStatusTeam48(d->status);
          surviving |= 1u << team;
        }
      }
    if (known && !(surviving & (surviving - 1))) endMatch42();
  }
  if (admin && descriptor.valid() && descriptor.allTeams && !descriptor.ended &&
      !game42.globalPaused) {
    if (scores.match == descriptor.match && roundClock.timed) timedMatchKnown42 = true;
    if (scores.match == descriptor.match && roundClock.epoch > minimumClockEpoch42)
      minimumClockEpoch42 = roundClock.epoch;
    for (const auto& d : fieldConsole.fleet.devices)
      if (lasergame::isGun(d.mac) && d.match == descriptor.match && d.gun().hasClock &&
          !lasergame::elapsed(now, d.gun().clockAt, 4000) &&
          d.gun().clockAdminRevision == game42.globalRevision) {
        if (d.gun().clockEpoch > minimumClockEpoch42) minimumClockEpoch42 = d.gun().clockEpoch;
        if (d.gun().remaining) timedMatchKnown42 = true;
      }
    for (const auto& d : fieldConsole.fleet.devices) {
      if (!lasergame::isGun(d.mac) || !(descriptor.participants & (1u << (d.mac.bytes[5] - 1))) ||
          d.match != descriptor.match || !d.statusFresh(now) || !d.gun().hasClock ||
          lasergame::elapsed(now, d.gun().clockAt, 4000) || d.gun().globalPaused ||
          d.gun().clockAdminRevision != game42.globalRevision || d.gun().clockEpoch < minimumClockEpoch42)
        continue;
      if (timedMatchKnown42 && uint32_t(now - d.gun().clockAt) >= d.gun().remaining) {
        endMatch42();
        break;
      }
    }
  }
}
