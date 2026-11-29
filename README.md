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
| Phone → home Wi-Fi | Join the same home network as Main; APK 1.3 discovers its API automatically |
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
- Hold **blue + black for two seconds** to disconnect and forget the kit.
  The LCD shows `Disconnect` and a progress bar. Releasing early cancels.
- Hold **red + blue for two seconds** for controls. The first item is
  `Start the game`. Blue/black browse; trigger confirms.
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
Team 0 is free-for-all. Team IDs are independent of color. Rules change in the
lobby. Start/stop controls are confirmed by device reports.

When out of respawns, use **Return to base** in the selected player's controls
or Main's menu. It consumes one permitted base return and restores health,
ammo and respawns without resetting the round or score. Power cycling is not
a substitute.

Running rounds do not depend on Main or a laptop. Scores remain local and
peer-to-peer. A restarted participant recovers its countdown from a live gun in
the same round, without resetting health or scores. If no live clock survives,
the countdown is unknown—not restarted from a full duration.

## Update equipment

First install firmware 4.0 on the gun and both targets by USB:

```sh
uv run pio device list
uv run pio run -e gun -t upload --upload-port YOUR_PORT
# For a target instead:
uv run pio run -e plastron -t upload --upload-port YOUR_PORT
```

Back up before uploading. [Recovery/upload instructions](docs/maintenance.md).

After that, use **Device debug → Wi-Fi updates** on the laptop. Connect to Main
by USB, its AP, or home LAN; stop games and select guns, targets or both.
The laptop caches role images on Main once. Receivers pull them sequentially
from Main's AP, then reboot; Main updates itself last. No per-device laptop
Wi-Fi switching. Failures stop the queue and have clickable error details.
The Android app controls games; firmware-file uploads run on the laptop.

## Verification and code map

`make test` covers validation, lost/reordered packets, pairing/reboots, role
conflicts, clock recovery, scoring, USB framing and dashboard/update failures.
Build all five firmware environments. Android:
`./android/gradlew -p android testDebugUnitTest lintDebug assembleDebug`
with JDK 17 and SDK 35.

Hardware acceptance is separate: [bench checklist](docs/bench-tests.md).
Builds cannot prove RF range, IR timing, DHCP, power stability or fleet OTA.
[Deployment record](docs/rollout.md) lists what was actually verified.

`gun/` and `plastron/` are hardware adapters. Shared logic is in
`lib/LaserGame/`; tests in `tests/`; website in `web/`; Android shell in
`android/`. Provisioning sketches, PCB, CAD and sound assets remain separate.

[Protocol](docs/protocol.md) · [API](docs/api.md) · [Hardware/EEPROM](docs/hardware.md)
