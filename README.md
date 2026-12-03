# LaserGame

ESP8266 laser tag: one gun and a front/back target kit per player.
IR carries shots. ESP-NOW carries links, hits, scores and controls.
The PCBs are NodeMCU V3 / ESP8266—not ESP32.
Current releases are gun 4.15 and target 4.13; gameplay compatibility remains 4.12.
Their release numbers are independent in `lib/LaserGame/version.h`.
Android console is 1.26 and macOS shell 1.13. Deployment and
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

4.10 returning guns listen for Main before claiming their cached role. Fresh
application reports renew a ten-second lease; idle guns attempt a paced election
after ten seconds without Main. Claims tell other guns to follow. Active-game
ownership is frozen, including after reports expire; only a validated terminal
descriptor clears that fence. OTA also freezes election. Radio partitions can
still isolate two established Mains; this is not global consensus across an
unreachable network.

The ESP8266 has one radio. Idle equipment discovers the game channel;
an active game keeps its channel if home Wi-Fi becomes unavailable.
Internet on the laptop works through the home-network route, USB debug,
Ethernet or a second Wi-Fi adapter. Gun Wi-Fi itself has no internet.

## Pair and play

4.12 supports **15 players, IDs 1–15**, with zero still reserved, and 16 real
teams, IDs 0–15. Existing physical IDs/names are not renumbered. IR remains
14 bits with the same 68-ms command and 80-ms minimum firing interval.
Main and guns need the gun compatibility floor; targets need their separate
target floor (both currently412), not a matching release label. Use an explicitly
selected Main in IDs 1–9 for the first upgrade of old assembled equipment;
old boards cannot accept Main IDs 10–15. Afterwards any of the 15 guns can
be Main and still play. The registry holds 48 boards (45 kit devices + 3 spares).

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
Equipment's **Reset all kits** is an explicit confirmed lobby operation: it
forgets gun–target ownership, restores distinct idle ring colors and returns
online devices to pairing-ready state without erasing identity/siblings/names
or history. Unknown/conflicting sibling groups block before any reset; known
offline siblings are explicitly listed as unchanged, never silently reset later.
Progress is confirmed per board, bounded to30 seconds, with no automatic repeat
after an ambiguous reply. **Make Main** in a gun's settings journals that gun's
new role, then follows its exact new generation. Home Wi-Fi rediscovers it;
on arena Wi-Fi, join the selected gun's AP if prompted. No game starts or
silent network switch is part of either action. Both require `kitControls49`.

Power icons toggle directly, without a popup. Gun/front/back columns have the
same layout and their own icons; each changes only that device. The top-right
card icon changes the gun and its fresh finalized kit.
The header icon toggles all equipment. Mixed/unknown state explicitly sets normal
power rather than guessing. Changes still require a persisted ACK and fresh reports.
An unpaired target can be opened to set its idle color without inventing a sibling.
Reset all kits atomically exits testing, wakes devices and restores distinct idle
colors; it does not reboot boards or erase identity, siblings or history.
Communication notices stack over the UI at bottom right and expire after15 seconds
without clearing recorded outcomes or moving the layout. Team swatches use2x8.
Target colors change only after confirmed team/color choices; menu drafts and
ordinary disconnect/re-pairing keep the last applied RGB in RAM. Explicit reset
or idle-color Apply restores the selected idle color; factory pairing hue stays
unchanged. After a power loss, saved idle color precedes fresh owner RGB.
The gun's ready screen counts fresh ready players. Red exits ordinary menus and
discards drafts; it remains an input in the existing Main passcode.

Low power is a confirmed lobby operation. It turns off
target RGB strips and IR reception, and quiets gun lighting, display
backlight and audio; the gun's blue LED stays on as its power indicator.
Targets hold red/green at their previous levels and show steady blue. Red/green
are not fresh link proof during standby. Heartbeats slow to 2.5 seconds, presence to 3 seconds and
health samples to 30 seconds. Wi-Fi stays awake so OTA remains available; this
is not deep sleep or a measured battery-life guarantee. Start requires Main and
every selected gun/front/back to report 4.12 and known low-power Off. If an Off
operation is partial, explicitly use Off again to repair unavailable reports;
unknown state never counts as Off. During OTA, fast blue blinking takes priority
over the steady low-power indicator. Sleeping targets remain connected, but the
kit is not play-ready. The gun shows STBY rather than DECO for a sleeping peer.
Hold blue+black for two seconds while a gun sleeps to wake only that gun.
The wake is journalled locally, works without Main and consumes the buttons until
release; it does not open a menu or wake targets. Gun standby keeps the arena
channel and services Wi-Fi/API, with no idle scan/retune while asleep.
Sleeping targets report directly to Main,
so a normal-power owner gun cannot hide them from monitoring.

**Test mode** in the header makes guns and targets independent, preserving saved
pairings. Guns fire with unlimited ammo and no competitive counters. Targets use
the applied IR decoder/repair settings, go dark for two seconds on a test hit and
send a separate confirmation. Unsafe hits with invalid attribution have no shooter
or confirmation sound. Newly powered 4.11 boards learn testing from Main; cached
On remains dormant after reboot until fresh Main state arrives. Start, Reset,
Make Main and global power changes stop testing first. Pair the kits before play.
Firmware 4.3 keeps editable seven-character player/team names and eight real
RGB teams, IDs 0–7. Team 0 is PINK, not a special SOLO side. Apply a team before
starting; team, name, colour and shared-rule edits can change during a round without
resetting scores, lives, ammo or timers. Mode changes are lobby-only.
Score/Lives switches select a draft without a confirmation prompt; Apply sends
it. Duration or number of lives appears above a divider, shared rules below.
Score mode is timed with unlimited respawns, regardless of any older saved lives count;
Lives mode starts with five total lives and no timer. Each accepted hit is lethal:
there is no HP or base-return game mechanic. Defaults: 8 s respawn, 2 s reload,
120 ms default shots (80 ms minimum in 4.4), capacity 40, attacker kill points +100 and victim death points −50
on either side. Friendly kills cost 50. Price edits never rewrite earlier scores.
Hold to fire repeats at the selected interval; it sits beside Fire interval.
Unlimited sits beside Ammo capacity and disables that input without losing its
value. IR14 retains NEC's 560-µs pulses and 22.4-ms minimum gap; a 68-ms command
plus 12 ms of servicing margin sets the 80-ms fire floor. Saved rules are not sped up.
Volume is per gun: choose Volume in its button menu, or use Set volume in its
equipment card. Blue/black adjust, trigger saves, red cancels; 0 mutes all sounds
and 30 is maximum. The saved level survives reboot. UI volume is an explicit
draft/Apply operation, not a fabricated live report.
The All volume control in Equipment/Game applies a saved level to every fresh
online compatible gun, sequentially, and lists unavailable guns. It never
silently retries a failed command. Each gun's menu/card still has its own control.
Rules also offers **Repair one IR bit** (on in new factory rules/presets). It can recover a single
flipped bit, rejects two-bit errors, but can miscorrect three or more; do a
controlled range test before using it in competitive games. Existing saved choices
and historical records are preserved, including Off. Pairing remains
strict. In 4.9, **Unsafe IR mode** remains Lives-only but requires a complete,
shot-shaped IR14 envelope. Lone pulses, truncated frames, repeats, overflow and
long household-remote frames no longer remove lives. CRC/attribution are still
bypassed: interference with a matching envelope and reflected own shots can
still remove lives. Victim deaths count, but no attacker, kill credit or
confirmation sound is fabricated. Owner/match checks and the 600-ms cap remain.

**IR decoder** is a separate draft rule: Standard (0), Adaptive timing (1),
Soft CRC erasures (2), or Confirmed unsafe (3). Adaptive estimates bounded
sensor timing bias; Soft recovers up to two ambiguous spaces only with a unique
valid shot CRC, without stacking hard-bit repair. Neither guesses missing pulses.
Confirmed unsafe needs Lives + Unsafe and two identical shot-shaped captures
40–200 ms apart; isolated or slower shots may miss. No option repeats shots or
changes carrier, frame length, fire floor or Wi-Fi traffic. Start with Adaptive,
then compare Soft; use Confirmed unsafe to test the sensitivity/ghost-hit tradeoff.
The demodulated receiver cannot measure carrier frequency. See the
[controlled comparison and hardware checks](docs/bench-tests.md#ir49-comparison).

Start requires Main, participant guns and both targets to meet their compatibility floors with confirmed
settings.
The laptop/app selects all online guns, including unready ones, and sends that
exact mask. Main rejects the whole start
if any selected kit is no longer ready; it never silently substitutes a smaller
group. Each selected gun must acknowledge its persisted game descriptor before
any Start is sent. Start then retries idempotently, with a ten-second total
deadline and fresh playing/revision reports required for success. Cancel start
closes that same game, including idle prepared guns. Missing IDs are shown on
timeout; a partial/uncertain start is never automatically rolled back or replayed.
Radio loss after dispatch can still cause a partial start; it is a failed/unknown
transaction, never reported as everyone started. Stop it explicitly before retrying.

Credit delivery is scoped to the original participants and match, not current
lobby mode. Missing ACKs use bounded background bursts with at most one warning
per revision while playing; lobby retry overlays are gone. After persisted Stop,
the gun shows GAME OVER, waits for final reports (14 s Score / 2 s Lives), then
holds YOU WIN, YOU LOSE, DRAW or unknown results for 10 s. Existing PowerUp1 /
PowerDown1 SD cues identify win/lose; missing or unsettled scores cannot invent
a winner. Networking stays serviced throughout. Reboot does not replay the cue.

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

**Game → Stats over time** compares all teams, one team, all players or one player.
It shows Score (Lives remaining in Lives mode), kills, deaths and accuracy with
a shared time cursor. Hover/tap a graph or use Inspect time; expand the value
table for exact measurements. Player lines use team colour and distinct dashes.
Team accuracy is total kills divided by total known shots, not averaged percentages.
Offline/unknown reports leave gaps rather than zero scores or fabricated accuracy.

Recording reuses the console's existing reports: no extra gun polling or radio
traffic. Keep the dashboard open. Time begins at its first report, not an invented
match start, and includes pauses. Samples start every two seconds; long games
are downsampled to 120 points while preserving the beginning and latest point.
Completed recordings are saved with local History on laptop/Mac or Android.
Reloading during a game starts a new observation window; older results without
samples show No timeline recorded. Demo graphs are explicitly simulated.

Running rounds do not depend on Main or a laptop. Scores remain local and
peer-to-peer. A restarted participant recovers its countdown from a live gun in
the same round, without resetting lives or scores. If no live clock survives,
the countdown is unknown—not restarted from a full duration.
Only participants included at Start can reconnect to that round. A new or
previously unselected gun cannot join an ongoing game yet.

The LCD's right-hand 2×2 area shows Main star / follower link or cross at top
left, home Wi-Fi at top right, hosting gun Wi-Fi at bottom right, and an ongoing
game wheel or idle dot at bottom left. The wheel freezes during global pause.
Menus show Start or Stop, never both, and only a valid Pause or Resume. Game-state
changes close a pending menu to avoid turning an old selection into another action.
Only Main joins home Wi-Fi. 4.6 remembers its verified access-point BSSID/channel
in the configuration journal and reconnects after reboot without scanning or
retuning an active arena. First connect in the lobby once to populate the cache.
Scans expire in 8 seconds, association attempts in 15, with 20-second retries.
A changed router channel still requires stopping the game before retuning.

## Update equipment

Gun4.15 keeps sleeping followers out of automatic Main election until wake,
without blocking incoming Main/control updates. A former Main releases home LAN
even in standby; idle home reconnection is allowed, while active-round/update
channel fences remain. The target4.13 binary is unchanged by this gun-only fix.
Dispatch fields release their heap copy before RAM admission while retaining an
immutable stack copy through flash yields; all memory reserves stay unchanged.

Home Wi-Fi updates download directly from the laptop, up to three receivers at
once. Stop games/testing, keep power stable, and use Device debug → Wi-Fi updates
→ Home Wi-Fi. Main coordinates entry but does not cache or stream these images;
it updates last. All selected boards need one 4.13 migration through Main relay
or checked USB first. Direct mode fails explicitly rather than falling back.
The laptop and boards must reach each other on the configured 2.4-GHz home LAN.
No internet, pairing reset or gameplay network change is required.
Gun-only releases do not require unchanged targets to share their version:
Start checks the separate gun/target compatibility floors, not the release label.
Keep the temporary relay until the complete physical inventory is migrated;
see [the removal gate](docs/maintenance.md#direct-home-wi-fi-ota).

For4.12, select Main to bootstrap `gunOnlyPower412` before receivers, then verify
its exact image/reboot/full feed. Control17 kind3 changes only a gun; kind1 retains
kit behavior and kind2 targets. IR14/radio-v5 lengths, pins and configuration
sizes are unchanged. Played kits require412 for consistent standby/color behavior.

For 4.11, explicitly include an older Main to bootstrap `deviceTools411`, verify
its exact build/reboot/full feed, then continue the original selection. Multi-device
updates stop testing, put supported online targets into low power, update, and
restore targets to normal power after the flash settles. Guns, including Main,
keep their explicit power setting. Older receivers can enter standby
only after their upgrade. Unavailable boards are listed, not claimed changed.
An ambiguous power reply stops the batch without repeating that command.

For 4.10, include Main explicitly to bootstrap `mainLease410` and
`lowPowerControl410`, then require its exact reboot/build and fresh full feed
before receivers. All played kits need 410; IR14, decoder modes and persistent
identity/profile sizes are unchanged. Old discovery/OTA remains available.

For 4.9, explicitly include Main once to bootstrap `irTiming49`, verify its
exact image/reboot and fresh full feed, then update the selected receivers.
Saved rules default to Standard; decoder options require complete 409 kits.
Before reverting to 4.8, Apply Standard to both current/default rules and finish
any pairing transaction. 4.8 cannot read a nonzero decoder byte. Never erase
identity/pairing/configuration to downgrade. Builds are prepared, not field-tested.

4.8 expands gameplay compatibility: every played gun/front/back kit
must be on 408. Select Main in the batch so its `arena15V1` decoder
upgrades first; old boards still use the preserved discovery/OTA envelope for
updating. No old-game transmit fallbacks or 32-bit IR decoder remain. Saved
identities, profiles, pairings and history are preserved. Stats are bundled;
RGB/credit stop after scoped ACKs; state rides the slower heartbeat. See the
[current packet layouts](docs/protocol.md#current-48-contract).
The scoped-telemetry hotfix reports paired targets through their gun, ACKs
unchanged metadata instead of refreshing it, and groups slower health samples.
Heartbeat remains 500 ms in-game / one second in the lobby. Its quiet match
budget is 680 ESP-NOW packets/minute per kit, excluding events and network
overhead—not a hardware measurement. Include Main to bootstrap its
`scopedTelemetryV1` decoder before receivers, including older 407 builds.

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
Main change is not accepted. For the 4.4 IR change, update targets first, then
guns (Main last). Updated targets still receive 4.3 IR during this transition;
4.3 targets cannot receive 4.4's shorter frames. Complete every gun/front/back
kit before starting a 4.4 game. No identity, radio format or settings migration
is needed. See [the exact IR format](docs/protocol.md#ir-hits-and-scores).
No per-device laptop Wi-Fi switching. Failures stop the queue and have
clickable error details.
The Android app controls games; firmware-file uploads run on the laptop.
For 4.5, include an older Main in the selection. It updates first to install
the repaired TCP image streamer; then the original receivers update sequentially.
This does not advance generation or erase identity/pairing. Later batches skip
exactly matching builds and keep a compatible Main last. No gun/target may be
left on an older version within a kit used for a new 4.5 game.
Guns and targets skip only after a fresh, matching version/build fingerprint;
version labels alone cannot distinguish older hotfixes. Target build verification
needs the new 4.4 Main capability; include Main once if it needs that upgrade.
The batch then verifies the original targets without flashing ones already current.
Main relays its exact running gun image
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
IDs must be unique and in **1–15**. Names use
1–7 uppercase letters, digits, spaces, `_` or `-`. Use the documented initial
provisioning procedure to assign a unique ID to a genuinely new board.

The preview, host tests, PlatformIO and Android build regenerate the shared
defaults automatically. Do not hand-edit `web/equipment-config.mjs` or
`lib/LaserGame/equipment_defaults.h`. The packed profile has fifteen slots;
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
Build all five firmware environments, then `make test-ir-library` to exercise
the pinned IR send/decode implementation. Android:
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

The 48-device inventory caches existing reports; it does not open 48 sockets or
add radio polling. Common identity/status/diagnostic data has 48 entries, while
score/rules/clock/action data has only 15 gun entries. On ESP8266 those tables
use 5,604 bytes; fleet bookkeeping/build identities bring that to 6,064, plus
716 bytes of boot/token ordering. Settings datasets allocate only while pending,
and deferred HTTP field snapshots only while their request is owned. USB line
storage allocates 512 bytes only for an active request/reply; its 511-byte request
limit and 1,024-byte UART ring are unchanged. Command buffers hold the largest
supported frame (57 bytes). Compact diagnostic timestamps retain separate
freshness validity and full-width offline checks, so clock wrap cannot revive
old readings. The current gun build uses 52,796 fixed bytes, 4,548 below its
unchanged 56-KiB cap. This is
static fit, not a measurement of live free heap, fragmentation or RF range.

Fleet-memory hotfixes bound SDK TX peers to six, with at most four pending
sends each, and serialize large HTTP bodies. This is a transmit cache, not a
six-device roster. The 48-entry registry keeps every diagnostic; host tests
exercise 36/48 devices and overlapping reads. Include Main once in an update
selection to install the `fleetMemoryV2` tier before receiver updates. Live
fleet/heap acceptance is still required. The current game protocol has fifteen
gun slots; the 48-device registry and six-peer SDK cache are separate limits.

The runtime-memory/traffic tier (`runtimeMemoryV3`) frees cache-copy workspace
outside copying, bounds inactive HTTP sockets and immediately releases failed
response bodies. It also removes steady pairing-finalization traffic while
keeping the 500-ms playing / 1,000-ms lobby heartbeat, three-second link deadline
and immediate state changes. With 4.11 mode reports, the quiet kit budget is
684 packets/minute playing and 398 in the lobby;
this is source-derived, not a hardware measurement.
Gun APs remain available, with 250-ms beacons. Target strip drive defaults to
180/255; colours/animations are unchanged but brightness is lower. Adjust these
defaults in [power_policy.h](lib/LaserGame/power_policy.h); 255 restores the old
strip drive. Battery life and home-Wi-Fi latency still require bench measurements.
Target fixed DRAM is 36,732 bytes. IR uses an immutable 40-entry saved capture,
hash-only library decoding and bounded per-capture work. LEDs normally wait for
an IR gap, but continuous noise can defer a 270-µs frame by no more than 100 ms;
animation position follows time instead of lagging behind queued steps.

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
