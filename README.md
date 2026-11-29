# LaserGame

DIY laser tag by Josselin Somerville Roberts. One gun and a configured front/rear
target pair per player. The PCBs use **NodeMCU V3 CH340 / ESP8266**, not ESP32.
IR carries shots; ESP-NOW carries hits, links, state and scores.

[Project photos](https://josselinsomervilleroberts.github.io/)

## Build and test

Install uv, Node.js 22+ and a C++ compiler. uv manages Python 3.12 and PlatformIO:

```sh
uv sync --locked
make test
uv run pio run
```

PlatformIO installs the pinned board/core and libraries; the board profile is
`nodemcuv2` (NodeMCU ESP-12E). Five environments are built: `gun`, `plastron`,
`gun_init`, `plastron_init`, `check_new_mac`. Tests cover packet validation,
reconnection, scoring, command retries, stale data and the browser UI.
On Linux use `make test SANITIZERS=address,undefined`; default is UBSan because
the local Apple AddressSanitizer runtime can hang before main.

## Console: use an existing gun

No spare microcontroller needed. The configured host gun provides the game API and still participates in the game.
The website runs on the laptop, independently of firmware.

1. Create `config/secrets.h` from the example and set a private password.
2. Set `LASERGAME_HOST_PLAYER` to an existing gun ID; default is 1.
3. Build/upload the normal gun/target firmware by USB.
4. Join `LaserGame-1` (or your host ID). Run `node scripts/preview.mjs`, open
   `http://127.0.0.1:8766`, select Real, and connect to `http://192.168.4.1`
   without a second API password (firmware 3.5+). Stay connected despite "no internet".

The UI has live score/K/D, front/rear links, device presence, match controls,
lights, packet/resource diagnostics, JSON export and setup/protocol instructions.
Use **Start match** for a shared round; **Join match** adds a ready gun to it.
A new match resets scores; a gun reboot preserves them. Controls are queued and
only marked confirmed when equipment reports the expected state. Unknown score
or diagnostics display as unknown, never invented zeroes.

The host AP and ESP-NOW both stay on channel 1. Do not associate the host with
another router. HTTP is asynchronous so browser traffic does not block the gun's
main loop. Without a configured password the console and OTA AP stay disabled;
the game still works.

**USB debug:** in Real mode select USB debug, choose the host gun port and enter
its API password. Firmware 3.3+ is required. Opening USB may restart the gun;
stop games and confirm first. The laptop can stay on its normal internet Wi-Fi.
Disconnect debug before flashing or opening another serial monitor.

**Android + 5G:** [install/build the Android app](android/README.md). It packages
the same dashboard and routes only game HTTP requests through the gun's Wi-Fi.
Mobile data can stay on. No Expo Go, cloud server or spare board is required.
The app detects the host ID and reconnects after Wi-Fi rejoins; no in-app gun
number or game password is required.

**Fleet updates:** on the laptop, open Device debug → Wi-Fi updates. Select guns,
targets or both and confirm stopped games/stable power. Equipment with shared
OTA firmware 3.5+ temporarily joins the existing host AP, one board at a time.
The uploader verifies identity, uploads its role image, waits for recovery, and
updates the host last. Stay on one Wi-Fi network. Legacy OTA needs one initial
migration; boards without OTA need their first USB install. Firmware uploads
run on the laptop, not inside the Android app.

**Wireless laptop + internet:** join the gun over Wi-Fi and use Ethernet for
internet, or use a second OS-supported Wi-Fi adapter. Router/hotspot association
on the gun is not implemented; it needs channel-safe firmware changes.

## Upload

Back up the old flash first; [backup and upload steps](docs/maintenance.md).

For already provisioned equipment, **do not run initializers**:

```sh
uv run pio device list
uv run pio run -e gun -t upload --upload-port YOUR_PORT
# Targets:
uv run pio run -e plastron -t upload --upload-port YOUR_PORT
```

Update the gun and both targets together, while games are stopped. Protocol v4
adds match metadata and cumulative score reports; do not mix it with v2/v3.

For new/erased boards only: edit unique gun/target IDs, reciprocal sibling IDs,
front/rear position, base hue and DFPlayer track map in the corresponding
initializer. Flash that initializer once, then the normal role. Initializers
erase all EEPROM identity, pairing and game state.

## Test a kit

Aim an unpaired gun at its front target and pull the trigger. The rear joins
through its configured sibling. Both links must be online to play. The gun LED
is solid for both, blinking for one, off for neither.

Turn off either target, then both, then restart the gun. Links must recover
without re-pairing. Leave button menus open and check they remain linked.
Damage tests need **two complete kits**: self-hits are ignored.

Trigger shoots, blue/black reload, red aims. The controller gun (default ID 1)
can start games/set rules with its menus. Only pistol is enabled. The existing
admin code is red/red/red/black/blue/black/red/blue/black/black/red, then trigger.

[Hardware checklist](docs/bench-tests.md) · [Pinout / EEPROM](docs/hardware.md) ·
[Protocol and scores](docs/protocol.md)

One gun has passed USB upload, configuration read-back and API startup checks.
The phone reached the real API with a static IP; automatic DHCP still fails.
Gun 5 now runs 3.5: flash hash verified, USB snapshots passed and its EEPROM
sector matches the pre-upload backup. Android Wi-Fi/5G routing still needs a
physical phone test.
Shared fleet OTA has build/host verification, not physical multi-board acceptance.
Front Target 17 now runs 3.5 with unchanged EEPROM; it remains paired to Gun 9
with sibling 18. Other equipment and radio/IR recovery still need bench checks.
RF range, target compatibility, power stability, IR/WS2812 timing, concurrent
web traffic and actual OTA still require the bench checklist.

## UI development

```sh
node scripts/preview.mjs
# Open http://127.0.0.1:8766
```

Preview fixtures are labeled demo; controls never send radio commands.
Edit `web/` and reload the website; no firmware upload is needed for UI changes.
Demo is client-side; Real uses the gun API through the local authenticated proxy.
[API / Android / standalone-game architecture](docs/api.md)

Shared firmware logic is in `lib/LaserGame/`; build entry points in `firmware/`.
PCBs, CAD, sound projects and photos remain in their original directories.
[Code map](docs/architecture.md) · [UI design notes](docs/ui-design.md)
