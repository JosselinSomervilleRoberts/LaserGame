# Working on LaserGame

Never merge a PR until all required CI checks pass on its exact current head.
An infrastructure failure is still not a passing check. Preserve existing
behavior and stored-data acceptance during cleanup; test-only use is not proof
that a helper is dead.

OTA `otaLifecycleV1` preserves the native15-second socket timeout even when the
pinned server resets it to zero. Status/deferred replies retain short writes and
the network reserve; image files release after their last read. Bootstrap only
selected Main with exact build/marker/reboot/full-feed proof. Keep per-job RAM
observations, unknown-capability labels and the12422-byte dispatch guard.

This is a personal ESP8266 laser-tag project, not a Mistral project. Local
firmware builds and host tests are appropriate. Do not use a GPU cluster.

## Map

- `gun/`: gun firmware, LCD, buttons, DFPlayer, game rules.
- `plastron/`: front/back target firmware, IR receiver and LEDs.
- `gun_init/`, `plastron_init/`: destructive, one-time EEPROM provisioning.
- `check_new_mac/`: diagnostic sketch.
- `lib/`: shared protocol and connection logic; keep hardware-independent
  logic separate from Arduino adapters.
- `tests/`: host-side regression tests.
- `web/`: laptop-hosted dark scoreboard, diagnostics and setup UI.
  Firmware exposes an API only. No CDN or browser framework.
- `android/`: native Android shell; packages `web/`, binds game HTTP per Wi-Fi
  socket and leaves the process/default internet network unchanged.
- `scripts/usb_bridge.py`, `scripts/usb-source.mjs`: bounded USB debug transport.
- `docs/`: hardware, protocol, maintenance and bench-test instructions.
- `PCB/`, `SolidWorks/`, `Photos/`, `Sounds/`: hardware and source assets.

## Rules

1. Read the README and `docs/protocol.md` before changing communication;
   read `docs/api.md` before changing HTTP/USB access or request validation.
2. These boards are ESP8266, with ESP8266 ESP-NOW callbacks. Do not silently
   change the platform or pinout to ESP32.
3. Keep changes small and functional. No frameworks, invented features, or
   documentation filler. Explain intentional protocol incompatibilities.
4. Receive callbacks only validate/copy into a bounded queue. Process packets
   in the main loop, never perform LCD, EEPROM, LED animation or sends there.
5. A send succeeding is not proof the other application is connected. Use
   application replies, bounded retries and wrap-safe unsigned timers.
6. Check packet size, sender, message values, IR protocol and field ranges
   before using input. Never index player arrays with unchecked radio input.
7. Persist configuration only when it changes. Do not write heartbeats to flash.
   Do not erase identity or game state on an ordinary radio timeout.
8. Service networking inside legacy button menus. Do not introduce long waits
   or repeated IR transmissions that starve IR reception / ESP-NOW.
9. Keep OTA password-protected and separate from gameplay. Never commit Wi-Fi
   credentials. Never flash hardware, provision EEPROM, start real games or
   restart real devices without the user's explicit request.
10. Every gun runs the API and still plays; Main/Admin is one explicit runtime
    role. Do not require a spare gateway. Wi-Fi/ESP-NOW share a cached channel;
    never scan/retune an active round for home networking. Keep handlers bounded.
    Keep gameplay/scoring independent of the laptop. Use `uv sync --locked`
    and `uv run pio ...` for Python/firmware tooling.
11. Scores are match-scoped signed earned-credit ledgers with independent
    revisions. Hot rules never reprice old events; every accepted IR hit is lethal.
    Old counters remain K/D statistics, never audio triggers or earned points.
    Missing score/diagnostic reports are unknown, not zero.
12. USB must reuse the same API validation/control queues, require the private
    API password, and never auto-repeat an ambiguous command. Serial open can
    reset a CH340 board; require explicit UI acknowledgement first.
13. Android must use per-network sockets, not process-wide network binding.
    Re-discover the joined arena network after loss; reject stale handles.
    Game access trusts the protected arena Wi-Fi, not a second API password.
    Never expose the native bridge to remote pages or persist passwords.
14. Home OTA downloads directly from the laptop, at most three receivers at
    once; Main journals/co-ordinates entry and updates last. Keep exact scoped
    job/build/reboot/full-feed proofs, unchanged memory reserves and stopped
    gameplay/ESP-NOW before joining home Wi-Fi. Never replay uncertain dispatches.
    Gun/target release numbers are independent; only incompatible changes raise
    their separate gameplay floors. Keep the old relay only for migration until
    the complete physical inventory is verified home-OTA capable, then remove
    its transport/UI/checks in a separate cleanup while preserving USB recovery.
    The temporary migration Main owns the firmware cache/relay. Receivers pull one at a time from its
    AP and stop their gameplay/ESP-NOW during update. Authenticate images/jobs,
    require verified reboot/job reports before advancing, preserve pairings,
    journal interruption, and update Main last after its initial 4.3 bootstrap.
    If an older Main is selected, bootstrap it first within the same batch;
    exact host/token/firmware and fresh full-feed recovery must precede the
    originally selected receivers. Never add unselected Main or format storage.
15. Score schema 4 is independent of radio v5. Gun EEPROM is 1152 bytes; targets
    remain 256. Legacy 0..255 and tracks 201..228 do not move. Configuration uses
    factory-bound A/B banks at 0x3f8000/0x3fa000; preserve legacy 0x3f9000.
    No battery feature: stock boards do not have a wired sensor.
16. Gun A0 is the blue button. Sample it only through `blueButtonPressed()` at
    20 ms intervals. The ESP8266 core does not cache ADC reads; rapid reads can
    starve Wi-Fi even when association, ping and TCP connection appear healthy.
17. Persist pairing phase changes before their application echoes leave.
    The gun saves kit/token after both commit-ready echoes; gameplay requires
    both finalized echoes. Heartbeats never substitute for this transaction.
18. No HP or base-return gameplay exists in 4.3. Admin kill/revive must not award
    competitive K/D or points. Individual pause/disable freezes actions, not the
    arena clock; global pause freezes the clock. Never revive on ordinary reboot.
19. AP+STA guns must use ESP-NOW CONTROLLER self-role so frames originate from
    their configured station MAC. COMBO uses the AP MAC on the pinned ESP8266 SDK;
    radio delivery can succeed while the target rejects the application sender.
20. HTTP cache/journal writes run in the serviced loop. Attach a request-owned
    deferred response before leaving the TCP handler; send status only after
    commit. Never retry an ambiguous chunk or dispatch automatically.
21. Read `docs/software-4.3.md` and `docs/core-4.3-wire.md` before changing shared
    names, teams, rules, clocks or points. Dataset transactions are bounded to
    three seconds and apply only complete validated revisions after persistence.
22. 4.4 transmits 14-bit NEC: mode 1, player 4, team/channel 4, CRC-5 5
    (MSB-first polynomial 0x15, init zero, no final XOR). No IR shot sequence.
    Normalize to the unchanged 32-bit radio hit representation; zero sequence
    uses a 600-ms same-shooter guard. Hit delivery still has its separate eight-bit
    sequence in `term`; ACK both value and sequence. Targets accept 4.3 CRC-8 /
    payload-version-2 IR during targets-first rollout, never version 1 or `...866`.
    New games on 4.4 require Main, participating guns and both targets on 4.4.
    Run `make test-ir-library` after PIO installs the pinned receiver library.
23. Never use direct `EEPROM.commit()` in production configuration paths.
    Preserve a verified inactive journal before replacing the EEPROM mirror;
    unknown non-empty banks require inspection, not formatting. First typed
    identity, pairing metadata and profile extension must commit together.
24. Preserve the stable game ID, descriptor policy and explicit terminal flag
    across Main/source changes. Offline/disabled players do not imply game end. Shots count completed
    IR transmissions; a match reboot makes exact accuracy unknown, not zero.
25. Hot team assignments are current-match scoped and never reset scores, lives,
    ammo or timers. Mode switches are lobby-only; UI drafts do not send controls
    until Apply. Auto must not reopen a failing USB plug on every retry.
26. `config/guns.json` owns configured gun IDs and initial names. Regenerate its
    JS/C++ defaults with `node scripts/sync-equipment.mjs`; preserve legacy
    nine-slot bytes/identities and the six appended 4.8 player slots. Never renumber physical identities from this list.
    Preserve custom persisted names. Observed unregistered guns remain visible.
27. All eight teams 0–7 are real in 4.3; unknown/null affiliation is not team 0.
    LGC3 carries the caller's expected Main ID/generation. Preserve that scope
    through queues/forwarding; never upgrade stale intent to a new Main.
    Free-for-all setup is one Main-owned lobby transaction, at most fifteen fresh
    selected guns and 20 seconds. Confirm its exact request ID and applied teams;
    partial failure retains completed assignments, never rolls back or retries silently.
28. New history records use version 2 and `teamPolicy: all-teams`; old version 1
    remains zero-is-solo inside the same bounded history file. Never regroup old
    winners or capture AP43 settings as an old round's end profile. New late joins
    are unsupported; reconnecting original participants must preserve game state.
29. Update skips require fresh nonce-bound build identity, not the version label
    alone. Never use the compact fingerprint as authentication. Full image MD5
    and exact size guard cache/running-image dispatch. Cache-only diagnostic
    completion is not a flashed device. Preserve verified cache during copying.

30. 4.4 IR14 commands last 68 ms with 560-µs pulses and a full 22.4-ms gap;
    fire floor is 80 ms, while default/saved intervals remain 120 ms. Keep the
    sender constants checked against the pinned library and service margin.
    Volume uses gun bytes 254..255 (0–30, marker 0x56); Apply journals before
    DFPlayer changes, never writes per button press. Do not touch token 250..253.
    `config/lcd-icons.json` generates exact firmware/Guide pixels; run its sync
    script after edits. Target build probes use one selected-target slot, expire
    in three seconds and cannot refresh presence. Old Main needs an explicitly
    selected upgrade before target build skips; never add unselected Main.

31. Start is one ten-second Main-owned transaction. Persist the descriptor before
    any sends; wait for every selected gun's persisted message-137 ACK before
    releasing Start. Recheck all kits, reserve two seconds for Start/reports,
    pace initial sends at 25 ms and per-gun retries at least 250 ms. Confirm fresh
    playing/revision reports, never link delivery. Explicit LGC3 Start masks must
    not shrink silently. Stop fences idle preparations as well as playing guns;
    terminalize a never-dispatched failed preparation without inventing results.
    Preserve partial/unknown starts and never replay on reboot. Idle descriptor
    replacement is current-Main-only; active and terminal same-ID guards remain.

32. 4.5 keeps the same IR14 frame. Optional rule bit 6 / target-state bit 15
    repairs one shot bit only; new factory rules default it on, pairing never repairs, two-bit
    errors reject and three-or-more may miscorrect. Only the explicitly requested
    4.6 Lives unsafe option bypasses IR capture validation; normal/pairing do not.
    New games require Main/guns/both targets 405. Score mode always has budget
    255, including old finite/dead checkpoints; only Lives decrements/displays OUT.
    Refresh millis after persisted start work before checking its deadline.
    Image responses retain chunks across partial TCP writes, use copy semantics,
    and count enqueue rather than tcp_output success. Never remove stream guards.
    A selected older Main bootstraps first for this streamer, without generation
    migration. All-volume reuses scoped per-gun ACKs and a 30-second bound.

33. Graph timelines are console-local observations, not firmware events. Reuse
    existing reports; never add polling/radio traffic or heartbeat flash writes.
    Keep the optional history schema bounded to 120 samples / nine IDs inside
    the existing 64-KiB result limit (4.8 permits fifteen IDs). Unknowns create gaps; team totals use
    sample-time membership and weighted kills/shots. Preserve terminal timelines
    and old records without samples. Add each new module to both explicit asset
    allowlists and run the Android import-closure check before APK delivery.

34. 4.6 unsafe capture reports are unattributed, owner/match-bound message 144;
    never manufacture a shooter or index unchecked IR fields. Keep retry/dedup,
    pause/immunity and rate bounds. Rule bit 7 is Lives-only; target state bit 16
    and its session require 406 kits. Home metadata uses gun-only bytes 32..47,
    journalled only on change; preserve legacy 24..31 and target pairing 32..55.
    Reconnect only a known AP on the arena channel while playing. Do not retune
    to repair home access. LCD CGRAM holds seven icons; animation updates only
    wheel slot 5. Gate menus by game context and close stale selections.

35. Update Stop pins the job and never cuts an active flash. Only waiting pulls
    may be cancelled; preserve their journal/outcome. Retry verifies a fresh build
    before sending again. Only explicit command-busy rejections may repeat a
    dispatch after scope checks, never a lost reply. Cancel accepted build probes.
    Stopped-game update assertions can release target reservations but never
    owner/sibling/token. Retain short TCP writes, preload first image bytes and
    budget every queued copy; keep monitor bodies immutable and avoid duplicate
    buffers. Run owner-offline, cancellation, partial-write and low-heap tests.

36. Keep the 40-device registry separate from the six-peer SDK TX cache. Do not
    evict busy peers or queue more than four sends per peer; lost callbacks expire
    after 1,500 ms. Only one large snapshot body may be held; block large reads
    during pending/serviced HTTP writes, even when flash yields. Dispatch checks
    memory before touching a receiver. The fleetMemoryV2 bootstrap requires an
    explicitly selected Main; never infer it from version 406 alone. Keep the
    Device/metadata RAM regression checks and 36/40-device overlapping-read tests.
    4.8 has fifteen gun slots and a 48-device registry; never confuse it with
    the six-peer TX cache or silently expand playable IDs beyond 1–15.

37. Image-response failures and premature disconnects must fail only the captured
    relay token and cancel its remaining dispatch copies. An empty receiver pull
    expires after 15 seconds, not the three-minute reboot-verification bound.
    Exclude local Main flash; preserve full-body receipt verification and terminal
    jobs. Advertise/check relayFailureReport before receiver batches. Never claim
    old firmware recovery from a host-side stream error without a fresh report.

38. Runtime memory V3 uses native 15-second TCP inactivity limits (ACKs renew
    activity), including image responses and partial packed bodies. Failed
    responses release RAM/leases immediately; TCP must own copies. Cache-copy
    workspace allocates only in the loop and releases on every terminal path.
    Keep the 512-byte response allowance and 6,000-byte reserve; dispatch requires
    11,510 free bytes before touching a receiver. Memory-only retry is bounded
    to 30 seconds; Auto uses a 20-second cooldown, not duplicate-origin storms.
    Bootstrap only an explicitly selected Main via runtimeMemoryV3.
39. 4.7 uses 500-ms playing / 1,000-ms lobby Ping/Pong, three-second link expiry, one-second reconnect
    and application finalization proofs. Do not repeatedly finalize ready kits.
    State is echoed on heartbeat; RGB/credit use scoped ACKs and stop after
    acknowledgement. Keep exact sequence, full pairing token and boot nonce.
    Scoped telemetry replaces periodic metadata with byte/both-boot-bound ACKs and
    eight 250-ms repairs plus five-second retry cooldowns. Paired targets report through their gun once its decoder is known; reply ages
    must not be refreshed by forwarding. Health is 10-second sampled/12-second
    bounded data, never presence. Bootstrap selected Main via scopedTelemetryV1.
    Target drive 180/255 and AP beacons 250 ms are in power_policy.h; radio sleep
    and TX power are unchanged. Run efficient_policy and cache_workspace tests.
40. 4.7 is a breaking gameplay boundary: no fallback score/KD/shots/RGB transmit
    paths or 32-bit IR decoder. Keep v5 discovery/OTA and persisted-data migration
    so old assembled boards remain updateable without losing configuration.
    Stats24 is atomic and revision-ordered; Credit16 ACK follows persistence;
    duplicates never replay writes. RX records stay <=32 bytes, 31 usable slots.
    Bootstrap selected Main via efficientReportsV1; all played kits need 407.
41. 4.8 is the fifteen-player boundary: IDs 1–15, zero reserved; sixteen real
    teams 0–15. Keep IR14/CRC5/68-ms commands and all existing pins/heartbeat rates.
    Canonical radio hits use marker3; target team4bits/repair16/unsafe17 and gun
    team13..16/ammo17..23. LGC4/LGA4 remain148/20 bytes; LGM5 is5910 bytes max,
    profile392/registry48; LGB2 is260. Legacy readers keep their original limits.
    AP48/KD48/SL48 append after768; preserve legacy mirrors and custom values,
    migrate249 once. Bootstrap selected Main via arena15V1/scopedTelemetryV2,
    initially using Main1–9 for old assembled boards. Keep12422 free/6166 maxblock
    full-feed acceptance and the6000-byte reserve. Lost ACKs never lock gameplay;
    discovery is read-only, paced, and may start with unknown boot. Frozen result
    profiles/body share one tagged allocation and release on every terminal path.

## Initial USB flash on assembled equipment

4.12: played kits require412. Control17 kind3 changes only the gun; kind1 remains
kit and kind2 target. Bootstrap selected Main via gunOnlyPower412. Preserve radio/
IR lengths, pins, EEPROM and reserves. Validate owner power from Ping and retain
8-second target liveness for a sleeping owner. Never publish menu-draft RGB;
targets keep last applied RGB in RAM across ordinary disconnect/re-pairing,
clearing only for explicit reset/idle-color Apply. No heartbeat color writes.
Ready LCD counts existing fresh reports; red exits menus without applying drafts,
except passcode red input. Notifications overlay bottom-right without layout shifts.

4.11: played kits require411. Independent testing preserves pairings and never
changes competitive ledgers; cached On is dormant until fresh current-Main state.
Start/reset/Main handoff/global power stop testing first; direct callers must
retry explicitly after that exit, never replay their old mutation. Reset journals
unpair/wake/test Off/idle color together. TM11 uses gun1116..1135/target96..115;
CL11 target116..135. Preserve identity/sibling/factory hue; blank provisioning
treats0..135 as meaningful. New mode/power proofs do not refresh presence.
OTA fast blue overrides low-power steady blue; restore it after transfer.
Multi-device updates restore normal power only after the relay settles, with
exact scope/ACKs and no ambiguous command replay. Bootstrap selected Main via
deviceTools411; never add Main or weaken memory reserves.
Automatic update standby is targets-only; never change gun/Main power. Target
standby blanks/refreshes the RGB strip, holds red/green and shows steady blue
except during OTA blink. Sleeping targets report directly, not through a
normal-power gun. Guns separate peer standby from liveness: validate nonce/match,
retain connection/finalization, display STBY and block play for sleeping targets.
Do not re-finalize a ready transaction on every standby heartbeat. Keep normal rates.

4.9: all played Main/gun/front/back need409. Rules byte15 selects Standard0,
Adaptive1, Soft erasures2, or Confirmed unsafe3 (Lives + unsafe only); target
state bits18–19 carry it. KeepIR14/38kHz/33%/68ms/22.4ms gap/80ms floor unchanged.
Pairing is strict Standard. At most two erasures/four CRC candidates, never
stack hard repair; lost pulses/carrier cannot be reconstructed. Unsafe requires
a complete fresh shot envelope; mode3 needs two identical40–200ms captures scoped
to owner/full token/match. Saved capture40, hash-only decoders, bounded LED
deferral100ms. Bootstrap only selected Main via irTiming49; before4.8 rollback,
Apply decoder0 to current/default rules and finish pairing, preserve journals.
Stats24 bit25 proves pending credits; reboot loses RAM ACK knowledge, not ledger
contents. Default Start includes all online guns, checks mode/applied revisions,
and preserves partial/unknown failure. Terminal results freeze team membership,
wait14s Score/2s Lives, hold10s; missing/unsettled data is unknown, manual Lives
stop with multiple surviving sides is a draw. No result/sound replay on reboot.

- Read `docs/maintenance.md` first. Stop games, use stable power, and connect
  exactly one board's data USB. Close USB debug/serial monitors.
- Build and test once after source changes: `make test`, then `uv run pio run`.
  Reuse the checked role image for a batch; do not rebuild for every board.
- Discover the current port. Upload with
  `uv run python scripts/flash_checked.py --port PORT --role gun` or
  `--role target`. Both target positions use the same normal target image.
- The uploader identifies the board and verifies real 4-MB flash, saves the
  full EEPROM sector privately, checks the image hash and unchanged sector
  while still in the bootloader, then resets once and monitors startup on the
  same serial handle. Exit 0 and `stage: complete` are required before swapping.
- Never append a separate `esptool read_flash`, serial reopen, or reset after
  flashing to verify configuration: startup/pairing writes can be interrupted
  between sector erase and rewrite. `--before no_reset` alone is insufficient.
- Invalid identity, role, record, hash or boot checks stop the batch. Do not
  guess IDs, erase flash, upload an initializer or repeat an uncertain write.
  Repair only from a validated checkpoint matching the physical factory MAC.
- For recovery of a known board, pass `--expected-id ID`; a different stored
  identity must stop before programming, not be renamed or reprovisioned.
- On journal-enabled firmware, an EEPROM-only restore is not sufficient: a
  newer valid journal can replace it on boot. Inspect the board-bound A/B
  records before recovery; never blindly erase their sectors or legacy data.
- Report kind, ID and sibling explicitly; Gun 2 and Target 2 are different
  devices. An upload/boot check is not proof of live pairing or RF/IR range.

## Verification

Run `make test` and `pio run` for all firmware environments. Add regression
tests for fixes, especially lost/reordered packets, either device restarting,
both targets dropping, stale heartbeats and malformed IR. Tests without
hardware cannot prove range, wiring or timing: record those limitations and
follow `docs/bench-tests.md` before calling firmware field-tested.
All builds enforce `config/firmware-budgets.json` and create SHA-bound memory
reports; checked USB and Wi-Fi uploads require a passing report. Preserve the
56-KiB gun / 48-KiB other fixed-DRAM limits and the 6,000-byte networking reserve.
Static fit is not runtime acceptance: verify fresh full monitoring after Main OTA.
For Android changes, also run `./android/gradlew -p android testDebugUnitTest
lintDebug assembleDebug` with JDK 17 and Android SDK 35.
Deliver APKs as `LaserGame-<versionName>.apk` using the app's Gradle version,
not the firmware version or `app-debug.apk`. Preserve the signing key and
verify the shared file's name and hash.
