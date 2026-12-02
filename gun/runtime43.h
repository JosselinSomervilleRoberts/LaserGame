#pragma once

bool reserveTicket43(uint32_t minimum, uint32_t& ticket) {
  if (!admin || setupJob43.state.busy) return false;
  if (game42.localRevision > minimum) minimum = game42.localRevision;
  if (game42.globalRevision > minimum) minimum = game42.globalRevision;
  auto next = setupJournal43;
  if (!next.reserve(minimum, ticket) || !next.encode(EEPROM.getDataPtr(), EEPROM.length()) ||
      !lasergame::commitStorage())
    return false;
  setupJournal43 = next;
  return true;
}
void publishSetup43() {
  if (!admin) return;
  fieldConsole.setup43 = setupJob43.state;
  fieldConsole.setup43.known = true;
  fieldConsole.setup43.at = millis();
  fieldConsole.setupMain43 = fieldConsole.role.id;
  fieldConsole.setupGeneration43 = fieldConsole.role.generation;
  const auto report = fieldConsole.setup43.report48(fieldConsole.role.generation);
  if (report.packet.idMessage) radio.broadcastReport(report);
}
lasergame::CommandResult41 assignTeamCommand43(const lasergame::ControlView41& c) {
  using namespace lasergame;
  if (storageGuard().failed) return {500, AckStorage41, 0};
  const uint32_t now = millis();
  if (!admin) return {409, AckNotMain41, 0};
  if (setupJob43.state.busy) return {409, AckBusy41, 0};
  if (!validPlayer48(c.target)||c.size!=1||!c.payload||c.payload[0]>=kTeams) return {400, AckInvalid41, 0};
  if (c.expectedRevision != fieldConsole.arena.teamsRevision())
    return {409, AckConflict41, fieldConsole.arena.teamsRevision()};
  const auto* d = fieldConsole.fleet.find(gunMac(c.target));
  if (!d || !d->statusFresh(now) || d->firmware < 408 || !d->gun().hasAction ||
      elapsed(now, d->gun().actionAt, 4000) || !d->gun().adminRevision ||
      d->mainPlayer != fieldConsole.role.id || d->mainGeneration != fieldConsole.role.generation ||
      !fieldConsole.fleet.capabilitiesFresh47(fieldConsole.reporting47,*d,now))
    return {409, AckUnavailable41, 0};
  const bool playing = d->status & (1u << 10);
  if (playing && !d->match) return {409, AckConflict41, 0};
  if (gunStatusTeam48(d->status) == c.payload[0] && (d->gun().actionFlags & ActionTeamConfirmed41))
    return {200, AckOk41, d->gun().adminRevision};
  if (fieldConsole.commands.items[c.target - 1].remaining) return {409, AckBusy41, 0};
  uint32_t ticket;
  if (!reserveTicket43(d->gun().adminRevision, ticket)) return {500, AckStorage41, 0};
  return fieldConsole.queueCommand(c.target,
                                   Packet(TeamAssign43, (ticket << 8) | 128 | c.payload[0])
                                       .inSession(playing ? d->match : 0),
                                   now)
             ? CommandResult41{202, AckOk41, ticket}
             : CommandResult41{409, AckBusy41, 0};
}
lasergame::CommandResult41 beginFfa43(const lasergame::ControlView41& c) {
  using namespace lasergame;
  if (storageGuard().failed) return {500, AckStorage41, 0};
  const uint32_t now = millis();
  uint16_t mask;
  if (!admin) return {409, AckNotMain41, 0};
  if (setupJob43.state.busy || fieldConsole.fleet.anyPlaying(now) ||
      (fieldConsole.descriptor42.valid() && !fieldConsole.descriptor42.ended))
    return {409, AckBusy41, 0};
  if (!validFfa43(c.payload, c.size, mask)) return {400, AckInvalid41, 0};
  if (c.expectedRevision != fieldConsole.arena.teamsRevision())
    return {409, AckConflict41, fieldConsole.arena.teamsRevision()};
  uint16_t changed = 0;
  uint32_t minimum = game42.localRevision;
  for (uint8_t id = 1; id <= kPlayers; ++id)
    if (mask & (1u << (id - 1))) {
      const auto* d = fieldConsole.fleet.find(gunMac(id));
      if (!d || !d->statusFresh(now) || d->firmware < 408 || !d->gun().hasAction ||
          elapsed(now, d->gun().actionAt, 4000) || !d->gun().adminRevision || (d->status & (1u << 10)) ||
          d->mainPlayer != fieldConsole.role.id ||
          d->mainGeneration != fieldConsole.role.generation ||
          !fieldConsole.fleet.capabilitiesFresh47(fieldConsole.reporting47,*d,now) ||
          !d->readyForMain(fieldConsole.role.id, fieldConsole.role.generation, now))
        return {409, AckUnavailable41, 0};
      if (d->gun().teamsRevision != c.expectedRevision) return {409, AckConflict41, d->gun().teamsRevision};
      if (fieldConsole.commands.items[id - 1].remaining) return {409, AckBusy41, 0};
      if (d->gun().adminRevision > minimum) minimum = d->gun().adminRevision;
      if (gunStatusTeam48(d->status) != c.payload[1 + id] || !(d->gun().actionFlags & ActionTeamConfirmed41))
        changed |= 1u << (id - 1);
    }
  if (!changed) {
    setupJob43.state = SetupState43();
    setupJob43.state.known = true;
    setupJob43.state.requestId = c.request;
    publishSetup43();
    return {200, AckOk41, minimum};
  }
  auto journal = setupJournal43;
  uint32_t ticket;
  if (!journal.reserve(minimum, ticket)) return {409, AckConflict41, minimum};
  journal.requestId = c.request;
  journal.mask = changed;
  journal.phase = 1;
  journal.errorCode = 0;
  if (!journal.encode(EEPROM.getDataPtr(), EEPROM.length()) || !commitStorage())
    return {500, AckStorage41, 0};
  setupJournal43 = journal;
  if (!setupJob43.begin(player, fieldConsole.role.generation, c.expectedRevision, c.request,
                        changed, c.payload + 2, ticket, now))
    return {500, AckStorage41, 0};
  setupFinishedPersist43 = false;
  publishSetup43();
  return {202, AckOk41, ticket};
}
void serviceSetup43(uint32_t now) {
  using namespace lasergame;
  if (storageGuard().failed && setupJob43.state.busy) setupJob43.fail(SetupStorage43);
  if (setupJob43.state.busy) {
    Mac peer;
    Packet packet;
    if (!radio.ready)
      setupJob43.fail(SetupUnavailable43);
    else if (setupJob43.next(now, fieldConsole.role.id, fieldConsole.role.generation,
                             fieldConsole.arena.teamsRevision(), peer, packet) &&
             !radio.send(peer, packet))
      setupJob43.fail(SetupUnavailable43);
  }
  if (!setupFinishedPersist43 && !setupJob43.state.busy && setupJournal43.phase == 1) {
    auto next = setupJournal43;
    next.phase = setupJob43.state.failed ? 3 : 2;
    next.mask = setupJob43.state.mask;
    next.errorCode = setupJob43.state.errorCode;
    if (!next.encode(EEPROM.getDataPtr(), EEPROM.length()) || !commitStorage()) {
      setupJob43.state.busy = false;
      setupJob43.state.failed = true;
      setupJob43.state.errorCode = SetupStorage43;
      setupJob43.state.mask = setupJournal43.mask;
    } else
      setupJournal43 = next;
    setupFinishedPersist43 = true;
    publishSetup43();
  }
  if (admin && elapsed(now, lastSetupReport43, 1500)) {
    publishSetup43();
    lastSetupReport43 = now;
  }
}
void applyTeamAssignment43(const lasergame::Received& event) {
  using namespace lasergame;
  const Packet& packet = event.packet;
  const uint32_t revision = packet.value >> 8;
  const uint8_t team = packet.value & 15;
  uint8_t status = 0;
  if (!fieldConsole.role.controls(event.from, packet)) return;
  if (!teamAssignmentScope42(started, scores.match, packet.session()))
    status = 1;
  else if (revision < game42.localRevision ||
           (revision == game42.localRevision && (teamId != team || !equipeChosen)))
    status = 2;
  else if (revision > game42.localRevision && !setLocalTeam41(team, true, revision))
    status = 3;
  Packet ack(TeamAck43, (revision << 8) | 128 | team | (uint32_t(status) << 4));
  ack.term = fieldConsole.role.generation;
  ack.inSession(packet.session());
  radio.send(event.from, ack);
  if (!status) publishAdmin42();
}
