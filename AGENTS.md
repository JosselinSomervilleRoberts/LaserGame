# Working on LaserGame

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
14. Main owns the firmware cache/relay. Receivers pull one at a time from its
    AP and stop their gameplay/ESP-NOW during update. Authenticate images/jobs,
    require verified reboot/job reports before advancing, preserve pairings,
    journal interruption, and update Main last after its initial 4.3 bootstrap.
    If an older Main is selected, bootstrap it first within the same batch;
    exact host/token/firmware and fresh full-feed recovery must precede the
    originally selected receivers. Never add unselected Main or format storage.
15. Score schema 4 is independent of radio v5. Gun EEPROM is 768 bytes; targets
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
22. IR uses CRC-8 and four-bit shot sequences, with 600-ms cross-target dedup.
    Hit delivery has its separate eight-bit sequence in `term`; ACK both value
    and sequence. 4.3 IR uses payload version 2; version-1 and `...866` shots are
    rejected. New games require Main, participating guns and both targets on 4.3.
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
    JS/C++ defaults with `node scripts/sync-equipment.mjs`; never shrink the
    nine-slot wire/profile layout or renumber physical identities from this list.
    Preserve custom persisted names. Observed unregistered guns remain visible.
27. All eight teams 0–7 are real in 4.3; unknown/null affiliation is not team 0.
    LGC3 carries the caller's expected Main ID/generation. Preserve that scope
    through queues/forwarding; never upgrade stale intent to a new Main.
    Free-for-all setup is one Main-owned lobby transaction, at most eight fresh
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

## Initial USB flash on assembled equipment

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
