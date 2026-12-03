# Hardware acceptance checklist

Host tests and builds do not prove RF range, IR/WS2812 timing, power stability,
DHCP leases or real fleet OTA. See [deployment record](rollout.md) for checks
actually completed. Do not mark a box merely because its host test passed.

## 4.11 device tools

With explicit operator approval, install Main and all tested boards at411.

- [ ] Reset from low power: every reachable device wakes, unpairs and shows its
      distinct idle color; identities/siblings/names/history remain unchanged.
- [ ] Set one gun's power: only that gun and its fresh finalized targets change.
      An orphan target can change power/color without needing a sibling.
- [ ] Test Standard/Adaptive/Soft/Confirmed unsafe with independent guns/targets.
      Valid hits darken for2s and confirm once; anonymous hits invent no shooter.
      Scores/K/D/lives/ammo stay unchanged. Power a new board on during testing.
- [ ] Reboot during testing: cached On cannot fire/pair or accept ordinary IR
      until fresh Main state. Stop testing, then reconnect the original kits.
- [ ] Start/reset/Make Main stop testing first. Missing exit receipts block the
      next action; source changes and lost replies never replay it.
- [ ] During a batch, verify standby, fast blue OTA blink, verified reboot/build
      and normal-power restoration. Stop uploads must not interrupt active flash.
- [ ] Automatic standby changes targets only, never gun/Main power. A paired
      sleeping target stays independently visible with its owner in normal power.
      Its strip is black, red/green hold their levels, blue stays on; wake resumes
      normal rendering without changing pairing or factory identity.
- [ ] Close a status badge and let another expire after15s. The recorded failure
      and active update remain inspectable; no status overlap on phone/desktop.

## IR49 comparison

Requires explicit operator authorization, complete409 kits, charged batteries,
same alignment/target/lighting, and the exact checked image hashes. Software
tests cover synthetic timing/errors, not measured optical range or ghost rate.

- [ ] Include Main for `irTiming49` bootstrap; confirm its full feed before the
      selected receivers. Verify existing identities, pairings, names and volume.
- [ ] In normal mode, compare Standard, Adaptive and Soft with identical repair
      setting. At5/10/15/20 m, take20 deliberate shots per gun/front/back/profile;
      revive between shots with the immunity/dedup window respected. Record
      registered hits, wrong attribution, LED lag, RX drops and loop gap.
- [ ] Repeat indoors and under the intended ambient light, LEDs on/off. Swap
      only the gun first: poor performance following one gun suggests its optics
      or driver; following one target suggests receiver/supply/environment.
- [ ] Compare existing120/160/200-ms firing intervals without changing pulses,
      carrier or adding repeats. Confirmed unsafe needs two identical captures
      40–200 ms apart: isolated/slow shots are deliberately not registered.
- [ ] In Lives + Unsafe, compare Standard-shaped unsafe and Confirmed unsafe.
      Leave triggers untouched for10 minutes in each lighting condition; record
      every unsolicited death. Then try remotes, isolated pulses, truncated
      captures and continuous corrupt IR. No phantom shooter/kill award may appear.
      A correctly shot-shaped interferer or reflected own shot can still hit;
      a passing short test is not proof of zero future false positives.
- [ ] Under continuous corruption, LEDs must keep advancing by wall time and
      network servicing recover without resets. The100-ms starvation cap may
      sacrifice a frame during the270-µs LED write; do not infer perfect reception.
- [ ] Lose one descriptor ACK/Start report, then a target before release. All
      online guns stay selected; no mask shrink or success with missing starts.
      Partial dispatch failure requires explicit Stop, including prepared guns.
- [ ] Reproduce the old Score/Lives mismatch, stop, and change lobby mode. No
      repeated Score-ACK overlay. Final credits settle only for original match
      participants; reboot/lost ACKs produce unknown results, not invented totals.
- [ ] Check GAME OVER, then win/lose/draw/unknown retained10 seconds after the
     14-second Score /2-second Lives settlement. Test both SD cues, muted volume,
      ties, manual Lives stop with multiple surviving sides and missing reports.
- [ ] Stop immediately after a hot-team edit while its applied report is missing.
      An unresolved affiliation must remain unknown in the frozen result, never
      use the older team to award a win. Applied and other-match edits stay scoped.
- [ ] Lose Stop delivery while one gun remains online/playing. Terminal intent
      alone must not award a winner on LCD or in newly captured history; its
      result remains unknown until there is an actual stopped report.

Receiver evidence: [Vishay TSOP382/384 datasheet](https://www.vishay.com/docs/82491/tsop382.pdf)
documents demodulated output, roughly±5 carrier-cycle pulse-width variation,
AGC noise/sensitivity tradeoffs and supply-ripple filtering. At38 kHz five
cycles are about132 µs; the bounded±160-µs estimator is a testable software
choice, not a guarantee for the unknown stock module. The
[pinned library troubleshooting guide](https://github.com/crankyoldgit/IRremoteESP8266/wiki/Troubleshooting-Guide)
also covers alignment, overpowering, ambient light, module-frequency mismatch
and receiver quality. Identify the actual module and verify its own datasheet
before hardware changes. Check optical axis/focus and driver current with
suitable equipment; do not blindly increase current/duty or change pins/supply.
Receiver filtering is a hardware option, not a claim that this firmware installed
components. GPIO exposes the envelope, not carrier frequency or optical strength.

## Scoped telemetry (4.7)

These checks require explicit operator authorization for updates/restarts/games.

4.8 acceptance additionally uses15 complete kits (45 boards) plus3 diagnostic
spares, IDs1–15/teams0–15. First upgrade Main1–9 to arena15V1/scopedTelemetryV2.
Check held firing while hot team/name/rule transfers run: IR14 must retain68 ms
and22.4-ms gap, RFconfiguration complete inside3 seconds, RX/heap remain bounded.
Repeat owner/Main loss, lostscope/claim/ACK, firmware restart, factory-End loss
and re-pairing without manual resets. Verify no stale boot/token/sequence restores
old state. Observe all45 devices and overlapping48-device reads; staticfit alone
does not establish RF/IR range, interference handling or runtimeheap acceptance.

- [ ] Select Main to install `scopedTelemetryV1`; verify its full feed before
      receiver updates. An unselected old 407 Main must block that batch.
- [ ] Measure a quiet synchronized kit: about 680 ESP-NOW packets/minute in
      a match, excluding shared Main reports/events/MAC retries/AP/HTTP. Verify
      unchanged metadata stops after ACKs; heartbeat stays 500 ms / lobby 1 s.
- [ ] Drop a front target, then rear, then both. Their timestamps must follow
      real reply ages, never the gun's forwarding time. Health cannot retain
      green connection lamps. Lost owner makes targets report independently.
- [ ] Reboot gun and targets separately; return the same kit and deliberately
      replace it. Revisions/capabilities/factory reports repair, old boot ACKs
      fail, and metadata never bypasses persisted pairing finalization.
- [ ] Lose/reorder metadata and ACKs, including factory End before Begin.
      Repairs stop after eight copies; incomplete data remains unknown. No
      control, game or flash operation is replayed by report synchronization.
- [ ] Observe health through a busy 36/40-device full feed. Samples stay valid
      for twelve seconds only with fresh status; expired/missing data is null.
      Check live heap/service gaps and IR reception, not just static DRAM fit.

## One kit

Use one updated gun and its updated, reciprocal front/back kit. Keep games stopped.

- [ ] Verify physical labels, firmware 4.4, unique IDs, sibling IDs and position.
      Complete the gun/front/back update before testing IR14; mixed
      legacy equipment must not start a current game.
- [ ] Shoot the front, then repeat a fresh pairing through the rear. Both direct
      gun links become online; an unrelated target cannot occupy the rear slot.
- [ ] Pairing shots make the normal shot sound without consuming ammo. Only the
      front blinks before pairing; the rear strip stays steadily lit. After finalization,
      both blue connection LEDs are on and both strips rotate while idle/alive.
- [ ] On a first/replacement pairing, leave the rear off for more than ten seconds.
      The attempt must fail without replacing the gun's previous complete cache.
      Turn the rear on and shoot again; the complete kit must pair.
- [ ] Interrupt prepare, commit-ready and finalization separately. Reboot the
      gun, each target, then both targets. The saved token resumes; the gun must
      never enable play after only one finalized echo. Before commit its old
      complete kit remains saved; after commit it recovers the same new kit.
- [ ] After an interrupted handoff, deliberately pair the idle kit to another
      gun. Both siblings must converge on the same owner and rollback association,
      including when only one target finalized the preceding transaction.
- [ ] With a confirmed saved kit, switch off the front, rear, then both. Restore
      power in either order. Links recover without shooting or erasing the cache.
- [ ] Restart the gun with the kit on, then each target with the gun on.
- [ ] Keep the owner off for five seconds while idle. The kit keeps its owner
      but accepts deliberate pairing. Without a new claim, the old owner returns
      automatically. During a round, the same dropout must not make it stealable.
- [ ] Hold blue+black for less than three seconds, then release: cancel without
      forgetting. Hold fully: clean progress bar and menu. Select Disconnect:
      one action, local game stopped, saved kit cleared. New pairing needs a shot.
- [ ] Hold red+blue fully for the same menu. Main has Start/Stop/Rules/Cheats.
      Select Become Main on a follower; wrong code does not promote it.
- [ ] Check the [LCD legend](hardware.md#gun-screen). Menus and holds restore
      the status display afterward; reload/respawn and round timers keep working.

## IR44 range comparison

### 4.6 reconnect, icons and unsafe-mode acceptance

- [ ] Confirm code 406 on Main, guns and both targets. First connect Main to
      home Wi-Fi in the lobby; verify the 32..47 journalled cache and no writes
      on unchanged connections. Never inspect EEPROM by a second reset/read
      after flashing; use the normal diagnostic/log procedure.
- [ ] Start a game, reboot Main deliberately on the same router channel, and
      verify home reconnect while the arena/game state is retained. Disconnect
      home temporarily: attempts expire in 15 seconds and retry every 20.
      A moved router channel must not drag an active arena off its channel.
- [ ] Check the LCD 2×2: role/link/cross upper-left, home Wi-Fi upper-right,
      wheel/dot lower-left, hosting lower-right. Pause freezes the wheel;
      idle cannot show Pause/Resume or a misleading Stop/Start selection.
- [ ] In Lives only, enable Unsafe IR and test a malformed/truncated burst and
      an ordinary remote. Each can remove one life without attacker credit.
      Verify current-owner/match bounds, duplicate/reboot protection, paused/
      invincible behavior and the 600-ms cap. Normal mode and pairing remain strict.
- [ ] Install APK 1.15 over the same signer; check home Wi-Fi with mobile data
      on, Gun Wi-Fi, IP changes, app background/return, NSD callback loss and
      late callbacks. No default-network binding or command replay is permitted.

### 4.5 correction/timing acceptance

- [ ] Confirm Main, each gun and both targets are 405; stop games before updates.
- [ ] With IR repair off, compare identical guns/power/aim/ambient light at 5,
      10, 15 and 20 m. Record attempts versus accepted hits, build hashes and
      raw pulse widths if instrumented. Software tests do not prove range.
- [ ] Repeat with Repair one IR bit on. Confirm player/team attribution and no
      false hits without firing. Three-or-more bit faults can miscorrect; disable
      repair if attribution/false hits regress. Pairing must stay strict.
- [ ] Kill a score player more than 20 times: each death must use the configured
      respawn delay, never OUT. Test finite Lives separately through elimination.
- [ ] Apply All volume at 0, 10 and 30. Confirm each online gun, reboot persistence,
      and explicit unavailable/failure reporting; no silent repeat on disconnect.
- [ ] Start through home Wi-Fi after settings commits. Confirm all selected guns;
      lose a descriptor ACK, cancel, and retry only after a confirmed Stop.
- [ ] Retry a safely failed receiver OTA with stable power and a free AP address;
      verify reboot token, full monitoring recovery and the exact build. No
      active game or transfer may be interrupted to perform this test.

- [ ] Stop games and update targets first, then guns/Main. Confirm code 404 on
      the shooter and the victim gun/front/back before starting a test round.
- [ ] With the same gun, target, alignment, battery charge and ambient light,
      compare 20 deliberately spaced shots at 5, 10 and 15 metres. Count actual
      registered hits, not ESP-NOW send acknowledgements. Repeat front and rear,
      LEDs active and lights off, indoors and outdoors if practical.
- [ ] Compare against a preserved 4.3 build only by an explicitly authorized,
      checked flash. Record build hashes; never mix 4.4 guns with 4.3 targets.
- [ ] Keep a trigger held: no repeats, phantom kills or networking starvation.
      Try TV remotes, truncated shots and pairing shots during play: no damage.
- [ ] Revive in under 600 ms and send delayed front/back reports from the same
      shooter: no duplicate death. After 600 ms a fresh shot must work. A different
      shooter is not suppressed by the first shooter's duplicate window.

These are required physical checks, not results of synthetic pulse tests.

## Two kits, then the fleet

Damage tests require two complete kits: self-hits are ignored.

- [ ] Start/stop using Main's buttons, then the monitor. Both targets must be
      linked before a gun starts; a partial link must not allow game shots.
- [ ] Hit front/rear together: one death, not two. Check dead-player immunity,
      reload, respawn delay, player 9 and repeated reports.
- [ ] At the 120-ms physical fire floor, each accepted hit is lethal; duplicate
      front/back copies do not count twice. Check the exact 200-ms respawn
      protection boundary and four-bit sequence wrap. Hold to fire repeats only
      when enabled; menu/pause/death/link loss/update requires trigger release.
- [ ] Admin kill/revive changes alive/lives state without competitive K/D or
      points. Repeated/stale/wrong-match commands and reboot do not duplicate
      revival. Check explicit revival of an exhausted Lives player.
- [ ] Test enemy/friendly kills and +100/−50 attacker, default −50 victim points. Use the
      same team with different colors, and different teams with the same color.
      Team 0/PINK is a real shared side. Test friendly fire on/off for team 0 too.
- [ ] New round resets scores; reconnecting an original participant preserves them.
      Reboot a participant: alive/respawns remain saved, countdown recovers
      from a live same-match participant and never restarts at full duration.
- [ ] Keep a gun off/unselected at Start, then power it on. It must not join the
      active participant mask or damage that match by sending a shot. Original
      missing participants remain Awaiting report, not newly invented rows or lives.
- [ ] Edit front/back kill awards and death points during a round: previous
      points stay fixed and new accepted events use new prices. Delayed cumulative
      credit must not repeat confirmation audio.
- [ ] Rename players/teams with seven characters, edit RGB and choose a team.
      Reject eight-character/lowercase/control input without truncation. All
      peers confirm complete revisions; partial/CRC-failed updates never apply.
- [ ] Change a player's team during a round: applied affiliation/colour updates,
      but scores, lives, ammo and timers do not reset. Stale lobby/other-match
      assignments are rejected. Team confirmation follows applied telemetry.
- [ ] In the lobby, run Free for all with eight fresh selected guns. Each gets a
      distinct real team 0–7, including PINK; confirm Main's exact setup request ID,
      idle/nonfailed/zero-mask status and actual applied teams before Start.
- [ ] Repeat an unchanged setup: no new configuration flash writes. Try an offline
      selected gun, duplicate team, ninth gun and stale Main/catalogue: refuse before
      dispatch. Interrupt a valid setup: show unresolved guns and retain applied teams,
      release busy within 20 seconds, and never rollback or retry a new ticket silently.
- [ ] Run Score and Lives rounds. Score uses a timer; Lives shows remaining lives,
      not HP. Manual Lives stop with several surviving sides is a draw. Offline
      or disabled players are not treated as eliminated. Confirmed stop/end opens
      results/history; unknown reports stay incomplete without a fabricated winner.
- [ ] Global pause freezes the clock; individual pause/disable freezes actions
      without extending it. Resume cannot replay stale pause/kill/revive packets.
- [ ] Check actual shot counts and Accuracy; empty/lobby shots do not count and
      active-match reboot makes exact Accuracy unknown. Stop preserves final stats.
- [ ] Adjust a timed round up/down. A newer epoch wins over stale clock reports,
      including after reboot. Untimed/unknown rounds expose no +/- controls.
- [ ] Turn Main off mid-round: other guns finish using local rules/clocks and
      exchange cumulative score credit. Returning Main resynchronizes.
      Explicitly select another Main; the old one steps down when it returns.
- [ ] Restart all participants: no surviving clock must display Sync?/unknown,
      not an invented full-duration countdown. Check the explicit stop/recovery path.
- [ ] Leave button menus open for 30 seconds while receiving hits and radio traffic.
      Verify link health, timers, bounded loop gap and no stale online indication.
- [ ] Try TV remotes, NEC repeats and pairing shots: no damage. Repeat real shots
      with LEDs on/off, bright light and intended distance/angle.
- [ ] Re-pair repeatedly, then test all players and two monitor clients. Export
      RX/drops, heap and loop-gap diagnostics; check queue/peer limits under load.

## Monitor and networking

- [ ] Real/Demo are explicit. Demo actions never reach equipment; Real never
      replaces missing data with fixtures. Offline, no-link and not-seen differ.
- [ ] Join any gun AP and view the fleet. Forwarded controls use current Main.
      Missing Main disables confirmation without stopping existing rounds.
- [ ] Verify an actual DHCP lease on phone/laptop, not only the server-running
      flag. Repeat the documented static-IP workaround if DHCP still fails.
- [ ] USB monitoring selects that gun as Main; charging/flashing alone does not.
      Replug, wrong password, outdated firmware and serial contention give errors.
      A timed-out control is never repeated automatically.
- [ ] Home LAN: Main joins configured 2.4 GHz Wi-Fi, discovery finds its private
      API address, dashboard and internet work together. Home loss preserves play.
      Router channel changes must not pull an active arena onto another channel.
- [ ] Current Android app: leave mobile data on; view reports, open an internet page in
      another app, return and verify fresh data. Power gun off/on, rejoin Wi-Fi:
      reconnect without killing the app; late replies cannot revive stale state.
- [ ] Android on home Wi-Fi: discovery finds Main without a fixed IP or gun ID.
      Restart Main/change its DHCP address; reconnect without closing the app.
      Disconnect while discovery/HTTP is pending: neither can restart old access.
- [ ] Offline lamps are off, online/unpaired yellow, finalized green. Unassigned
      sibling targets remain one kit; Gun 5 paired to kit 17/18 groups both under 5.
      Brief busy replies do not flicker the whole roster; sustained loss expires.
- [ ] HTTP game controls need no second password but reject missing control
      header, malformed players/actions, stale devices and conflicting revisions.
      Queued LGC3 frames preserve expected Main ID/generation; change Main while
      collecting/queuing a request and verify no rewritten dispatch or false success.
      Shared rules/catalogue/name/team edits are hot; changing mode is lobby-only.
      USB/image operations reject incorrect private credentials.
- [ ] Use enough equipment to require multiple snapshot pages. All players remain
      visible; source/Main changes during collection cannot mix incompatible reports.
- [ ] Monitor 40 devices through LGM4; stale measurements are null, not zero.
      Verify LGM1/LGM2/LGM3 diagnostics and stored LGM3 results remain readable,
      but older equipment/control frames cannot start a 4.3 round.
      Factory MAC/sibling reports match physical labels, never logical-MAC guesses.
- [ ] Verify explicit arena/descriptor policy and full setup request IDs. Unknown
      policy must not become SOLO or a winner. Old version-1 history keeps its
      original winners/colours; new version-2 results aggregate real team 0 correctly.
      Stopping an old descriptor without a verified end profile reports unavailable
      once, without fabricated results or repeated polling.
- [ ] Auto prefers USB, joined gun Wi-Fi, then home discovery. First serial open
      requires reset consent; a failing plug is not reopened every retry. Check
      gear/Refresh, phone info taps and desktop/tablet/phone rule/result layouts.
      Switching Score/Lives opens no extra prompt; mode-specific fields precede
      the shared fields. Unlimited disables capacity and reload without losing
      either value; pressing Reload on the gun produces no state/audio change.
- [ ] Mute shooting and kill confirmation independently. Pairing/game IR and
      scoring still work; victim, reload and error audio remain unaffected.
      Test pending audio during a mute change and the explicit sound-test tool.
- [ ] Create, edit, select and delete a preset on laptop and Android. Reopen the
      app and confirm persistence. Selection/Save must not change live rules;
      only Apply sends a packed command. Demo never changes real presets.
- [ ] Edit `config/guns.json`, refresh/rebuild, and verify eight configured IDs
      1–5/7–9 without renumbering or erasing custom names. An observed unregistered
      gun remains visible. Check inline player fields, four-card desktop roster,
      even-team slim clock strip, odd-team tiles and the larger update selection.

## Firmware relay

Perform only with explicit update authorization, stopped games and stable power.

- [ ] Connect laptop to Main over USB, its AP, then home LAN. Select one target,
      two kits, then all equipment. Laptop never switches to each receiver's AP.
- [ ] Cache the normal gun/target images once on Main. Check required/available
      flash space, digest verification and refusal to format unknown storage.
- [ ] One receiver transfers/flashes/reboots at a time, Main last. Progress
      indicates its actual phase; only a fresh verified job/build report earns success.
- [ ] Select a pre-4.3 Main and receivers in one batch: Main upgrades first;
      its fresh full feed must recover before the original receivers continue.
      A missing full feed must fail the batch, even if the reboot token matches.
      Verify the original receiver selection is unchanged. Verify Main's
      one-time generation advance using the same host,
      matching job/flash token and expected recovered firmware. Other Main changes
      or a second advance must fail closed. Later batches keep Main last.
- [ ] Confirm an oversized DRAM build, missing report or changed image/ELF hash
      is refused before upload. Keep the 6,000-byte runtime network reserve.
- [ ] Wrong role/password, failed chunks, missing receiver and interrupted transfer
      stop remaining jobs. Click the failed row for phase/error details.
- [ ] Restart laptop/Main between phases: the interrupted job is not silently
      resumed or blindly repeated. Verify operator-directed USB recovery.
- [ ] Confirm identities, sibling links, cached owner, tracks, rules and scores
      survive the update. Blue+black opens the menu, not an OTA boot shortcut.
- [ ] On an explicitly backed-up bench board, interrupt an inactive configuration
      bank write and mirror recovery. A/B selects valid old/new data; active copy
      and legacy 0x3f9000 remain untouched. Unknown banks refuse automatic format.
- [ ] Interrupt SF43 ticket reservation, setup intent and phase-4 policy migration.
      Reboot preserves the high-water/unresolved selection, marks interrupted setup,
      and neither skips nor repeats Main's generation advance. Old administration
      packets/ACKs cannot undo a later committed ticket or restart a new match.
- [ ] Force a recoverable receiver network failure: old radio/API resumes once,
      Main receives the exact failed token promptly. Unsafe faults remain blocked
      after the five-second error and are not hidden by a transfer screen.

Record board labels, firmware/build, range, LED state, route and failures.
Only physical checks completed here justify calling a build field-tested.

### Fleet RAM acceptance

- [ ] After an explicitly authorized Main upgrade, confirm `fleetMemoryV2:true`
      and `txPeerCount <= 6`. Record exact role-image hashes, not just version 406.
- [ ] Test 20, then 36 total devices. These counts are registry/RF load, not a
      claim of 12-player support; the current game still has nine gun slots.
- [ ] Poll packed monitor from laptop and phone concurrently for ten minutes on
      home Wi-Fi, then gun Wi-Fi. Busy reads may return 503, but must recover when
      the previous response closes. Keep all IDs, fresh reports and diagnostics.
- [ ] Observe free heap/max block via tiny relay before/during/after sequential
      receiver updates. Minimum accepted reserve stays 6,000 bytes; post-Main
      verification requires heap >=11,510 and max block >=5,254. Record minima
      and request errors, not only the final idle heap.
- [ ] Start a dispatch while another client holds a large response. It must
      reject before journalling/sending, show the bounded RAM wait, then proceed
      after the read closes. Lost dispatch replies must never repeat the write.
- [ ] Interrupt an idle client and lose receiver/network acknowledgements.
      Busy reads/sends must expire, failed jobs remain retryable, and the next
      fresh full feed must return without erasing pairing or game configuration.
- [ ] With relayFailureReport, force image-open/preload failure and an incomplete
      TCP disconnect. Only the exact job fails (-201), without a three-minute
      false Uploading 0% state. An unanswered first body expires after 15 seconds.
      Full-body enqueue must still await the real reboot/build receipt; a stale
      response must not fail a replacement job or increment its byte count.

### Runtime V3 and power comparison

- [ ] Explicitly select Main first and verify runtimeMemoryV3, exact image,
      fresh full feed and the unchanged heap/max-block acceptance limits.
- [ ] With 20 then 36 total devices, run laptop/phone monitoring concurrently.
      Induce a blocked send window/TCP-output failure. Inactive API requests
      must close within the native 15-second bound and memory/leases recover,
      without needing another board reboot. No active flash is power-cycled.
- [ ] Verify cache workspace is acquired only while copying and released after
      finish, abort and failure. Memory-short dispatch must refuse before the
      receiver enters update mode; explicit memory waits expire within 30 s.
      On a `dispatchMemory49` Main, overlap monitor readers with a selected
      dispatch: busy admission must fence new large reads before allocation,
      drain the existing socket, then dispatch exactly once. Compact
      `/api/relay?scope=1` must preserve Main/generation/token/receiver evidence
      and stay below512 bytes. Stop polling: the fence must expire in one second.
      Delayed ACKs retain the large lease but not a fully TCP-copied body;
      zero/short writes still retain every unaccepted byte. Scope changes after
      a busy rejection must halt without a second dispatch.
- [ ] Verify team/state changes remain immediate, both targets re-confirm after
      reboot and the complete pairing token participates in colour freshness.
      Check lobby handoff, lost prepare/finalization echoes and live-round links.
- [ ] Compare charged equipment with identical teams, sounds, ambient light and
      traffic. Measure gun/target current with a suitable meter at strip drive
      255 versus 180 and record router latency/jitter before/after the firmware.
      Do not infer battery percentages from the unwired gun A0 input.
- [ ] Join/discover every gun AP and home route on phone/laptop; verify 250-ms
      beacons retain reliable association, controls and sequential updates.
      Keep the 300-ms heartbeat and IR capture/timing checks unchanged.

### Breaking 4.7 rollout

- [ ] Select Main explicitly for efficientReportsV1 bootstrap; confirm exact
      build, token and fresh monitoring before continuing the original receivers.
      Verify old boards are discoverable/updateable, but mixed kits cannot Start.
- [ ] Upgrade every played gun/front/back kit to 407. Confirm only IR14 is
      accepted and there is no legacy gameplay fallback or dualcast traffic.
- [ ] After RGB ACK, verify no steady RGB resend. Reboot either device and
      confirm exact token/boot/sequence re-proof even with a fast reconnect.
- [ ] Verify credit ACK follows persistent K/D/points, lost ACK retries once
      idempotently, duplicates never add points/write again, and old ACKs reject.
- [ ] Lose packets during 500-ms playing / 1,000-ms lobby heartbeat. Fast repair
      must retain the three-second disconnect bound; state changes are immediate.
- [ ] Compare grouped stats with local ledgers and after reboot. Delayed bundles
      cannot undo K/D/points or make unknown accuracy known. Measure fleet airtime
      and battery draw before claiming physical improvements.
