#pragma once

bool reserveTicket(uint32_t minimum, uint32_t& ticket) {
  if (!admin || setupJob.state.busy) return false;
  if (gameState.localRevision > minimum) minimum = gameState.localRevision;
  if (gameState.globalRevision > minimum) minimum = gameState.globalRevision;
  auto next = setupJournal;
  if (!next.reserve(minimum, ticket) || !next.encode(EEPROM.getDataPtr(), EEPROM.length()) ||
      !lasergame::commitStorage())
    return false;
  setupJournal = next;
  return true;
}
void publishSetup() {
  if (!admin) return;
  fieldConsole.setupState = setupJob.state;
  fieldConsole.setupState.known = true;
  fieldConsole.setupState.at = millis();
  fieldConsole.setupMain = fieldConsole.role.id;
  fieldConsole.setupGeneration = fieldConsole.role.generation;
  const auto report = fieldConsole.setupState.report48(fieldConsole.role.generation);
  if (report.packet.idMessage) radio.broadcastReport(report);
}
lasergame::CommandResult assignTeamCommand(const lasergame::ControlView& c) {
  using namespace lasergame;
  if (storageGuard().failed) return {500, AckStorage, 0};
  const uint32_t now = millis();
  if (!admin) return {409, AckNotMain, 0};
  if (setupJob.state.busy) return {409, AckBusy, 0};
  if (!validPlayer(c.target)||c.size!=1||!c.payload||c.payload[0]>=kTeams) return {400, AckInvalid, 0};
  if (c.expectedRevision != fieldConsole.arena.teamsRevision())
    return {409, AckConflict, fieldConsole.arena.teamsRevision()};
  const auto* d = fieldConsole.fleet.find(gunMac(c.target));
  if (!d || !d->statusFresh(now) || d->firmware < 408 || !d->gun().hasAction ||
      elapsed(now, d->gun().actionAt, 4000) || !d->gun().adminRevision ||
      d->mainPlayer != fieldConsole.role.id || d->mainGeneration != fieldConsole.role.generation ||
      !fieldConsole.fleet.capabilitiesFresh(fieldConsole.reporting,*d,now))
    return {409, AckUnavailable, 0};
  const bool playing = d->status & (1u << 10);
  if (playing && !d->match) return {409, AckConflict, 0};
  if (gunStatusTeam(d->status) == c.payload[0] && (d->gun().actionFlags & ActionTeamConfirmed))
    return {200, AckOk, d->gun().adminRevision};
  if (fieldConsole.commands.items[c.target - 1].remaining) return {409, AckBusy, 0};
  uint32_t ticket;
  if (!reserveTicket(d->gun().adminRevision, ticket)) return {500, AckStorage, 0};
  return fieldConsole.queueCommand(c.target,
                                   Packet(TeamAssign, (ticket << 8) | 128 | c.payload[0])
                                       .inSession(playing ? d->match : 0),
                                   now)
             ? CommandResult{202, AckOk, ticket}
             : CommandResult{409, AckBusy, 0};
}
lasergame::CommandResult beginFfa(const lasergame::ControlView& c) {
  using namespace lasergame;
  if (storageGuard().failed) return {500, AckStorage, 0};
  const uint32_t now = millis();
  uint16_t mask;
  if (!admin) return {409, AckNotMain, 0};
  if (setupJob.state.busy || fieldConsole.fleet.anyPlaying(now) ||
      (fieldConsole.gameDescriptor.valid() && !fieldConsole.gameDescriptor.ended))
    return {409, AckBusy, 0};
  if (!validFfa(c.payload, c.size, mask)) return {400, AckInvalid, 0};
  if (c.expectedRevision != fieldConsole.arena.teamsRevision())
    return {409, AckConflict, fieldConsole.arena.teamsRevision()};
  uint16_t changed = 0;
  uint32_t minimum = gameState.localRevision;
  for (uint8_t id = 1; id <= kPlayers; ++id)
    if (mask & (1u << (id - 1))) {
      const auto* d = fieldConsole.fleet.find(gunMac(id));
      if (!d || !d->statusFresh(now) || d->firmware < 408 || !d->gun().hasAction ||
          elapsed(now, d->gun().actionAt, 4000) || !d->gun().adminRevision || (d->status & (1u << 10)) ||
          d->mainPlayer != fieldConsole.role.id ||
          d->mainGeneration != fieldConsole.role.generation ||
          !fieldConsole.fleet.capabilitiesFresh(fieldConsole.reporting,*d,now) ||
          !d->readyForMain(fieldConsole.role.id, fieldConsole.role.generation, now))
        return {409, AckUnavailable, 0};
      if (d->gun().teamsRevision != c.expectedRevision) return {409, AckConflict, d->gun().teamsRevision};
      if (fieldConsole.commands.items[id - 1].remaining) return {409, AckBusy, 0};
      if (d->gun().adminRevision > minimum) minimum = d->gun().adminRevision;
      if (gunStatusTeam(d->status) != c.payload[1 + id] || !(d->gun().actionFlags & ActionTeamConfirmed))
        changed |= 1u << (id - 1);
    }
  if (!changed) {
    setupJob.state = SetupState();
    setupJob.state.known = true;
    setupJob.state.requestId = c.request;
    publishSetup();
    return {200, AckOk, minimum};
  }
  auto journal = setupJournal;
  uint32_t ticket;
  if (!journal.reserve(minimum, ticket)) return {409, AckConflict, minimum};
  journal.requestId = c.request;
  journal.mask = changed;
  journal.phase = 1;
  journal.errorCode = 0;
  if (!journal.encode(EEPROM.getDataPtr(), EEPROM.length()) || !commitStorage())
    return {500, AckStorage, 0};
  setupJournal = journal;
  if (!setupJob.begin(player, fieldConsole.role.generation, c.expectedRevision, c.request,
                        changed, c.payload + 2, ticket, now))
    return {500, AckStorage, 0};
  setupFinishedPersist = false;
  publishSetup();
  return {202, AckOk, ticket};
}
void serviceSetup(uint32_t now) {
  using namespace lasergame;
  if (storageGuard().failed && setupJob.state.busy) setupJob.fail(SetupStorage);
  if (setupJob.state.busy) {
    Mac peer;
    Packet packet;
    if (!radio.ready)
      setupJob.fail(SetupUnavailable);
    else if (setupJob.next(now, fieldConsole.role.id, fieldConsole.role.generation,
                             fieldConsole.arena.teamsRevision(), peer, packet) &&
             !radio.send(peer, packet))
      setupJob.fail(SetupUnavailable);
  }
  if (!setupFinishedPersist && !setupJob.state.busy && setupJournal.phase == 1) {
    auto next = setupJournal;
    next.phase = setupJob.state.failed ? 3 : 2;
    next.mask = setupJob.state.mask;
    next.errorCode = setupJob.state.errorCode;
    if (!next.encode(EEPROM.getDataPtr(), EEPROM.length()) || !commitStorage()) {
      setupJob.state.busy = false;
      setupJob.state.failed = true;
      setupJob.state.errorCode = SetupStorage;
      setupJob.state.mask = setupJournal.mask;
    } else
      setupJournal = next;
    setupFinishedPersist = true;
    publishSetup();
  }
  if (admin && elapsed(now, lastSetupReport, 1500)) {
    publishSetup();
    lastSetupReport = now;
  }
}
void applyTeamAssignment(const lasergame::Received& event) {
  using namespace lasergame;
  const Packet& packet = event.packet;
  const uint32_t revision = packet.value >> 8;
  const uint8_t team = packet.value & 15;
  uint8_t status = 0;
  if (!fieldConsole.role.controls(event.from, packet)) return;
  if (!teamAssignmentScope(started, scores.match, packet.session()))
    status = 1;
  else if (revision < gameState.localRevision ||
           (revision == gameState.localRevision && (teamId != team || !equipeChosen)))
    status = 2;
  else if (revision > gameState.localRevision && !setLocalTeam(team, true, revision))
    status = 3;
  Packet ack(TeamAck, (revision << 8) | 128 | team | (uint32_t(status) << 4));
  ack.term = fieldConsole.role.generation;
  ack.inSession(packet.session());
  radio.send(event.from, ack);
  if (!status) publishAdmin();
}
