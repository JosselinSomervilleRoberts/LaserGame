# LaserGame

ESP8266 laser tag: one gun and a front/back target kit per player.
IR carries shots. ESP-NOW carries links, hits, scores and controls.
The PCBs are NodeMCU V3 / ESP8266—not ESP32.
Current code is firmware 4.3 and Android/macOS console 1.8. Deployment and
physical acceptance are recorded separately in [the rollout log](docs/rollout.md).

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

The monitor shows the configured gun slots, three independent gun/front/back
indicators, live scores and diagnostics. Indicators are off for offline devices,
yellow for online/unassigned, green for confirmed gun pairing. Physical target
siblings stay grouped even when offline or unassigned; a sibling association is
not mistaken for a live gun link. Completed gun/kit groups appear together.
Use the selected player's settings
icon for team/color/rules; **Game rules** applies rules to online guns.
Firmware 4.3 keeps editable seven-character player/team names and eight real
RGB teams, IDs 0–7. Team 0 is PINK, not a special SOLO side. Apply a team before
starting; team, name, colour and shared-rule edits can change during a round without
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
Start requires Main, participant guns and both targets on 4.3 with confirmed
settings.

**Teams → Free for all** assigns a different team to each configured gun in the
lobby. All selected guns must be online, current and synchronized; offline guns
are not silently skipped. Main applies one bounded, revision-fenced setup job.
Wait for confirmed teams before Start. A timeout or failure shows unresolved
guns and preserves teams already applied; retries are explicit.

Game has pause/resume, disable-all-cheats and synchronization controls. Individual
pause/disable stops actions/firing without extending the shared game timer;
global pause freezes it. Explicit admin kill/revive does not change competitive
K/D or points. Accuracy means confirmed kills per completed IR shots; unknown or
zero-shot values stay unknown. A reboot during a match loses exact shot knowledge,
not permission to invent a percentage. History stores confirmed results locally.
New records explicitly use the eight-real-team policy. Old saved games retain
their original SOLO meaning, colours, names and winners. Unknown policy or an
unverified legacy end profile never produces a fabricated result.

The Game header stays at the top on desktop. With an even number of participating
teams, the timer is a slim full-width strip above scores; with an odd number it
shares their row. Team cards show Score or Lives above the value, K/D and accuracy,
and fresh-player coverage at the bottom. The player editor keeps labels and values
inline on desktop and uses one diagnostic column on phone.

Running rounds do not depend on Main or a laptop. Scores remain local and
peer-to-peer. A restarted participant recovers its countdown from a live gun in
the same round, without resetting lives or scores. If no live clock survives,
the countdown is unknown—not restarted from a full duration.
Only participants included at Start can reconnect to that round. A new or
previously unselected gun cannot join an ongoing game yet.

## Update equipment

For initial installation or validated recovery, use data USB for the gun or
target. Connect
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
from Main's AP, then reboot; a compatible Main updates itself last. For an older
Main, include it in the selection: the batch upgrades Main first, verifies its
reboot and full monitoring feed, then continues the originally selected receivers.
Receiver-only selection cannot bootstrap an older Main; include Main explicitly.
The first policy migration advances Main's generation once. Success requires
the same host, matching flash/job token and expected firmware; an unrelated
Main change is not accepted. IR version 2 deliberately rejects older shots, so
complete the gun/front/back rollout before playing a 4.3 game.
No per-device laptop Wi-Fi switching. Failures stop the queue and have
clickable error details.
The Android app controls games; firmware-file uploads run on the laptop.
Guns skip only after a fresh, matching version/build fingerprint; the 4.3 label
alone cannot distinguish older hotfixes. Main relays its exact running gun image
directly when it matches, or reuses a verified role cache across batches.
The console separates cache copying from flashing and reports KB/s and remaining
time. Older Main builds need one selected Main upgrade to enable these checks.
Configuration is protected by board-bound A/B records; an EEPROM-only restore
is not authoritative. See the recovery instructions before changing flash sectors.

## Equipment roster

Edit [config/guns.json](config/guns.json) to change the known gun IDs and initial
player names. The current roster is **1, 2, 3, 4, 5, 7, 8, 9**: the saved USB
configuration records contain no Gun 6. Ryan, Kevin and Creed default to 7, 8
and 9; there is no Angela entry. Hardware IDs are not renumbered.

To add a real Gun 6, append `{"id":6,"name":"DARRYL"}` to the existing `guns`
list, then refresh the dashboard and rebuild the app/firmware when needed.
IDs must be unique and in **1–9**, the current protocol capacity. Names use
1–7 uppercase letters, digits, spaces, `_` or `-`. Use the documented initial
provisioning procedure to assign a unique ID to a genuinely new board.

The preview, host tests, PlatformIO and Android build regenerate the shared
defaults automatically. Do not hand-edit `web/equipment-config.mjs` or
`lib/LaserGame/equipment_defaults.h`. The packed profile still has nine slots;
unused slots are reserved, not removed from radio/EEPROM layouts. Existing
custom names remain authoritative and can be changed in the player editor.
An observed gun absent from the file is still shown as unregistered equipment;
the roster cannot silently hide a live player or change a game's participants.

## Install the apps

### Android

Download the latest LaserGame APK from the Slack self-DM and open it on your
phone. Shared releases are named `LaserGame-<app-version>.apk`, for example
`LaserGame-1.8.apk`; this is the Android app version, not firmware 4.3.
If Android asks, allow **Install unknown apps** for Slack or your file
manager, then install over the previous LaserGame app. Use the laptop-signed APK
for updates; CI APKs use disposable debug keys and are not upgrades to that app.
Join a gun Wi-Fi network or the same home Wi-Fi as Main. Auto selects the joined
game route; mobile data can remain enabled. Equipment firmware must match the
new control version before new game actions become available.
If installation fails, capture Android's exact error and version. Do not uninstall
or clear app data as a generic fix: local history and presets would be lost.
The checked Slack APKs 1.6 and 1.7 had matching certificates; this does not
establish the cause of a phone's installation rejection.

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

Every firmware build enforces [config/firmware-budgets.json](config/firmware-budgets.json):
56 KiB fixed DRAM for guns, 48 KiB for other environments, and 900,000-byte images.
DRAM includes data, read-only literals, BSS and no-init sections. The gun limit
leaves 24 KiB before SDK/runtime allocations; it is not proof of runtime heap health.
Reports bind measurements to the exact binary and ELF SHA256. Wi-Fi and checked
USB uploads refuse missing, stale or failed reports. Do not relax a limit to pass
a regression or lower the 6,000-byte network reserve. Main OTA success also
requires its fresh full feed, not just a small reboot/status reply.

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

[4.3 wire contract](docs/core-4.3-wire.md) · [Game API](docs/api.md) · [Console behaviour](docs/software-4.3.md) · [Hardware/EEPROM](docs/hardware.md)
