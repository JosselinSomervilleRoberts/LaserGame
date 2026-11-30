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
| Laptop → gun Wi-Fi | Join any gun; Auto finds the joined gun, or select Gun Wi-Fi |
| Laptop → home Wi-Fi | Main joins the configured 2.4 GHz network; Auto or Home Wi-Fi discovers it |
| Laptop → USB | Auto offers the connected gun, or select USB; confirm the possible reset. Monitoring selects it as Main |

The compact connection bar shows the actual route. The gear contains advanced
address/port settings; Refresh retries immediately. Auto prefers USB, joined gun
Wi-Fi, then home discovery without changing the laptop's Wi-Fi association.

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
while idle; in-game it shows time/name, ammo and points or remaining lives.
Admin pause/disable is explicit, while networking and transfer indications remain serviced.

The monitor shows all nine player slots, three independent gun/front/back
indicators, live scores and diagnostics. Indicators are off for offline devices,
yellow for online/unassigned, green for confirmed gun pairing. Physical target
siblings stay grouped even when offline or unassigned; a sibling association is
not mistaken for a live gun link. Completed gun/kit groups appear together.
Use the selected player's settings
icon for team/color/rules; **Game rules** applies rules to online guns.
Firmware 4.2 keeps editable seven-character player/team names and an eight-team
RGB catalogue. Team 0 is free-for-all. Apply a team before starting; team,
name, colour and shared-rule edits can also change during a round without
resetting scores, lives, ammo or timers. Mode changes are lobby-only.
Score/Lives switches select a draft without a confirmation prompt; Apply sends
it. Duration or number of lives appears above a divider, shared rules below.
Score mode is timed with unlimited respawns by default;
Lives mode starts with five total lives and no timer. Each accepted hit is lethal:
there is no HP or base-return game mechanic. Defaults: 8 s respawn, 2 s reload,
120 ms shots, capacity 40, attacker kill points +100 and victim death points −50
on either side. Friendly kills cost 50. Price edits never rewrite earlier scores.
Hold to fire repeats at the selected interval; it sits beside Fire interval.
Unlimited sits beside Ammo capacity and disables that input without losing its
value. The fire floor follows the pinned NEC command period plus servicing margin.
Start requires Main, participant guns and both targets on 4.2 with confirmed settings.

Game has pause/resume, disable-all-cheats and synchronization controls. Individual
pause/disable stops actions/firing without extending the shared game timer;
global pause freezes it. Explicit admin kill/revive does not change competitive
K/D or points. Accuracy means confirmed kills per completed IR shots; unknown or
zero-shot values stay unknown. A reboot during a match loses exact shot knowledge,
not permission to invent a percentage. History stores confirmed results locally.

Running rounds do not depend on Main or a laptop. Scores remain local and
peer-to-peer. A restarted participant recovers its countdown from a live gun in
the same round, without resetting lives or scores. If no live clock survives,
the countdown is unknown—not restarted from a full duration.

## Update equipment

First install firmware 4.2 on the gun and both targets by data USB. Connect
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

## Install the apps

### Android

Download the latest LaserGame APK from the Slack self-DM and open it on your
phone. If Android asks, allow **Install unknown apps** for Slack or your file
manager, then install over the previous LaserGame app. Use the laptop-signed APK
for updates; CI APKs use disposable debug keys and may require a clean install.
Join a gun Wi-Fi network or the same home Wi-Fi as Main. Auto selects the joined
game route; mobile data can remain enabled. Equipment firmware must match the
new control version before new game actions become available.

### macOS

Install Node.js 22+, uv and Xcode Command Line Tools (`xcode-select --install`),
then from this checkout run:

```sh
uv sync --locked
./scripts/install-macos.sh
```

The local build installs **Applications → LaserGame** in your user Applications
folder and adds a Desktop app shortcut. This development installation links the
signed app build to this checkout. Open it like any other app. It presents
the same local dashboard and backend, not a cloud service or another game engine.
Keep this repository at its installed path; re-run the installer after moving
it. Reinstalling the same linked checkout updates its build in place; a separate
matching installation is preserved as a dated backup, not silently erased.
Updates are local builds; no signing key or private Wi-Fi credentials enter Git.

### CLI and debugging

The compact Debug dialog fronts the same local API used by these commands:

```sh
node scripts/lasergame-cli.mjs status
node scripts/lasergame-cli.mjs inventory
node scripts/lasergame-cli.mjs logs
node scripts/lasergame-cli.mjs debug
node scripts/lasergame-cli.mjs history
node scripts/lasergame-cli.mjs presets
node scripts/lasergame-cli.mjs rules
node scripts/lasergame-cli.mjs connect auto --confirm
# Deliberate administration only:
node scripts/lasergame-cli.mjs pause --confirm
node scripts/lasergame-cli.mjs kill 5 --confirm
node scripts/lasergame-cli.mjs cheats-reset --confirm
```

Auto prefers USB, then joined gun Wi-Fi, then home discovery. The first USB open
needs reset consent; it may restart a CH340 board. Auto never changes OS Wi-Fi
association or endlessly reopens a failing serial plug. Advanced origins and
ports live behind the gear; Refresh retries explicitly. Debug exports contain
observed IDs/diagnostics/logs, never passwords. Local results are bounded JSON
under `.local/` (or private Android storage), not EEPROM or committed data.

Game rules has editable local presets, with Classic score, Last team standing,
Quiet score and Unlimited ammo as starting points. Choose or edit a draft, Save
it locally, then Apply explicitly to equipment. Presets on the laptop/Mac and
phone are separate, and can be edited with equipment offline. Unlimited ammo
grays reload and capacity and makes the gun's
Reload button a no-op. Shooting and kill-confirmation sounds can be muted
independently without disabling IR or game scoring.

## Verification and code map

`make test` covers validation, lost/reordered packets, pairing/reboots, role
conflicts, clock recovery, scoring, USB framing and dashboard/update failures.
Build all five firmware environments. Android:
`./android/gradlew -p android testDebugUnitTest lintDebug assembleDebug`
with JDK 17 and SDK 35.

GitHub Actions runs the same host regressions, all five ESP8266 environments
without credentials and with public dummy configuration, and Android unit
tests/lint/build and a macOS app build-only job on each PR and on `main`.
The debug APK and Android reports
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

[4.2 wire contract](docs/core-4.2-wire.md) · [Local console API](docs/console-4.2-api.md) · [Hardware/EEPROM](docs/hardware.md)
