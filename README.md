# LaserGame

ESP8266 laser tag: one gun and a front/back target kit per player.
IR carries shots. ESP-NOW carries links, hits, scores and controls.
The PCBs are NodeMCU V3 / ESP8266—not ESP32.

## Build

Install uv, Node.js 22+ and a C++ compiler:

```sh
uv sync --locked
make test
uv run pio run
node scripts/preview.mjs
```

Open http://127.0.0.1:8766. Demo never controls hardware. Select Real for equipment.
On this laptop, double-click **Desktop → LaserGame**. The shortcut starts the
local server if needed and opens Real mode; it does not store credentials.

PlatformIO builds Arduino C++, installs pinned libraries and uploads firmware.
Use normal `gun` or `plastron` firmware on assembled equipment.
**Never upload an initializer to an existing board:** it erases its configuration.

## Connect

| Connection | How |
| --- | --- |
| Phone → gun Wi-Fi | Join any `LaserGame-<ID>`; open the Android app. Mobile data can stay on |
| Phone → home Wi-Fi | Join the same home network as Main; the app discovers its API automatically |
| Laptop → gun Wi-Fi | Join any gun; connect Real to `http://192.168.4.1` |
| Laptop → home Wi-Fi | Main joins the configured 2.4 GHz network; use **Find on home Wi-Fi** |
| Laptop → USB | Select USB debug, choose the gun and confirm the possible reset. Monitoring selects it as Main |

Create the ignored `config/secrets.h` from the example. It contains the shared
Wi-Fi key, private USB/update password and optional home credentials.
The game API has no second password. Updates remain password-protected.
The website runs on the laptop; changing it does not require a gun upload.

Main and Admin are the same role. Any gun can become Main; the initial
`LASERGAME_HOST_PLAYER` setting is only a migration default.
Charging or flashing a gun does not promote it.

The ESP8266 has one radio. Idle equipment discovers the game channel;
an active game keeps its channel if home Wi-Fi becomes unavailable.
Internet on the laptop works through the home-network route, USB debug,
Ethernet or a second Wi-Fi adapter. Gun Wi-Fi itself has no internet.

## Pair and play

- Aim an idle gun at either ready target and pull the trigger. Both targets
  link directly to the gun; their sibling IDs remain fixed.
- The gun remembers the last complete kit. Reboots and ordinary radio loss do
  not erase it. After five seconds without its owner, an idle kit accepts a
  deliberate new pairing; otherwise the old owner reconnects automatically.
- Pairing completes only after both targets confirm the persisted transaction.
  A radio heartbeat alone is not a ready kit; interrupted finalization resumes
  using the saved token instead of creating a half-pair.
- A kit in an active round stays reserved. It is not silently stolen on a dropout.
- Hold **blue + black for three seconds** to open the menu, then select
  `Disconnect` to forget the kit. Releasing during the progress bar cancels.
- **Red + blue** opens the same menu after three seconds.
  Blue/black browse; trigger confirms. Main also has Start, Stop, Rules and Cheats.
  Non-main guns ask for the existing passcode before becoming Main:
  red/red/red/black/blue/black/red/blue/black/black/red, then trigger.

The compact [gun screen](docs/hardware.md#gun-screen) shows links and firmware
while idle; in-game it shows team, timer, ammo/reload/respawn, health and score.

The monitor shows all nine player slots, three independent gun/front/back
indicators, live scores and diagnostics. Indicators are off for offline devices,
yellow for online/unpaired, green for confirmed pairing. Unassigned targets stay
in a separate list; completed kits appear under their gun, not their target IDs.
Use the selected player's settings
icon for team/color/rules; **Game rules** applies rules to online guns.
Firmware 4.1 adds editable seven-character player/team names and an eight-team
RGB catalogue. Team 0 is free-for-all. Confirm a team before starting; team
assignment is lobby-only, while names, colours and rules can change during a round.
Defaults: 8 s respawn, 2 s reload, 100 ms shots, 40 rounds, 1 HP. Front/back hits
earn 0 and kills earn 100; a killing shot replaces hit points. Friendly kills
cost 50 and enemy deaths cost 50. Price changes never rewrite previous scores.
Start requires Main, the gun and both targets on 4.1 with confirmed settings.

When out of respawns, use **Return to base** in the selected player's controls
or Main's menu. It consumes one permitted base return and restores health,
ammo and respawns without resetting the round or score. Power cycling is not
a substitute.

Running rounds do not depend on Main or a laptop. Scores remain local and
peer-to-peer. A restarted participant recovers its countdown from a live gun in
the same round, without resetting health or scores. If no live clock survives,
the countdown is unknown—not restarted from a full duration.

## Update equipment

First install firmware 4.1 on the gun and both targets by data USB. Connect
one board at a time, close serial monitors and use stable power:

```sh
uv run pio device list
uv run python scripts/flash_checked.py --port YOUR_PORT --role gun
# For a target instead:
uv run python scripts/flash_checked.py --port YOUR_PORT --role target
```

Build once after code changes; reuse the image for each board. The uploader
saves a private configuration checkpoint and verifies it before normal boot.
Wait for `stage: complete` before swapping. Do not add another serial reset or
EEPROM read afterward. [Upload and recovery instructions](docs/maintenance.md).

After that, use **Device debug → Wi-Fi updates** on the laptop. Connect to Main
by USB, its AP, or home LAN; stop games and select guns, targets or both.
The laptop caches role images on Main once. Receivers pull them sequentially
from Main's AP, then reboot; Main updates itself last. For the initial upgrade
from a 4.0 Main, update Main alone first, reconnect, then update the receivers.
No per-device laptop
Wi-Fi switching. Failures stop the queue and have clickable error details.
The Android app controls games; firmware-file uploads run on the laptop.
Configuration is protected by board-bound A/B records; an EEPROM-only restore
is not authoritative. See the recovery instructions before changing flash sectors.

## Verification and code map

`make test` covers validation, lost/reordered packets, pairing/reboots, role
conflicts, clock recovery, scoring, USB framing and dashboard/update failures.
Build all five firmware environments. Android:
`./android/gradlew -p android testDebugUnitTest lintDebug assembleDebug`
with JDK 17 and SDK 35.

GitHub Actions runs the same host regressions, all five ESP8266 environments
without credentials and with public dummy configuration, and Android unit
tests/lint/build on each PR and on `main`. The debug APK and Android reports
are available as short-lived CI artifacts. Firmware binaries are not published;
CI never opens USB, flashes a board or starts a real game.
The CI APK uses a disposable debug signing key and is for clean-install testing,
not upgrades to an existing laptop-signed installation. Use the shared Slack APK
for those upgrades.

Hardware acceptance is separate: [bench checklist](docs/bench-tests.md).
Builds cannot prove RF range, IR timing, DHCP, power stability or fleet OTA.
[Deployment record](docs/rollout.md) lists what was actually verified.

`gun/` and `plastron/` are hardware adapters. Shared logic is in
`lib/LaserGame/`; tests in `tests/`; website in `web/`; Android shell in
`android/`. Provisioning sketches, PCB, CAD and sound assets remain separate.

[Protocol](docs/protocol.md) · [API](docs/api.md) · [Hardware/EEPROM](docs/hardware.md)
