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
11. Scores are match-scoped cumulative counters. Duplicate/reordered reports
    must not add kills; missing score/diagnostic reports are unknown, not zero.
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
    journal interruption, and update Main last. Never format unknown storage.
15. Score schema 4 is independent of radio v5. EEPROM kind/Main/team/channel
    metadata must not overlap legacy identity, tracks or scores. No battery
    feature: stock boards do not have a wired sensor.
16. Gun A0 is the blue button. Sample it only through `blueButtonPressed()` at
    20 ms intervals. The ESP8266 core does not cache ADC reads; rapid reads can
    starve Wi-Fi even when association, ping and TCP connection appear healthy.
17. Persist pairing phase changes before their application echoes leave.
    The gun saves kit/token after both commit-ready echoes; gameplay requires
    both finalized echoes. Heartbeats never substitute for this transaction.
18. Base returns are explicit Main-authorized actions, never reboot side effects.
    Consume one permitted return only for a fully linked, out participant with
    a known current-round clock; preserve its match, clock and cumulative scores.
19. AP+STA guns must use ESP-NOW CONTROLLER self-role so frames originate from
    their configured station MAC. COMBO uses the AP MAC on the pinned ESP8266 SDK;
    radio delivery can succeed while the target rejects the application sender.
20. HTTP cache/journal writes run in the serviced loop. Attach a request-owned
    deferred response before leaving the TCP handler; send status only after
    commit. Never retry an ambiguous chunk or dispatch automatically.

## Verification

Run `make test` and `pio run` for all firmware environments. Add regression
tests for fixes, especially lost/reordered packets, either device restarting,
both targets dropping, stale heartbeats and malformed IR. Tests without
hardware cannot prove range, wiring or timing: record those limitations and
follow `docs/bench-tests.md` before calling firmware field-tested.
For Android changes, also run `./android/gradlew -p android testDebugUnitTest
lintDebug assembleDebug` with JDK 17 and Android SDK 35.
