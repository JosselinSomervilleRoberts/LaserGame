# LaserGame

DIY laser tag by Josselin Somerville Roberts. Each player uses one gun and a
configured front/back target pair. The existing hardware is **ESP8266 / Wemos
D1 mini**, not ESP32. Guns transmit IR; targets report hits over ESP-NOW.

[Project photos and background](https://josselinsomervilleroberts.github.io/)

## Build and test

Install Python 3, Node.js 22+ and a C++ compiler, then:

```sh
python -m pip install platformio==6.2.0
make test
pio run
```

PlatformIO pins the board/core and firmware libraries. All six environments
are built: `gun`, `plastron`, `gateway`, both initializers and `check_new_mac`.
`make test` runs host regression tests and dashboard tests. On Linux, use
`make test SANITIZERS=address,undefined` for both sanitizers; the local Apple
AddressSanitizer runtime can hang before main, so the default uses UBSan.

## First installation

1. Label the hardware. Choose unique gun IDs 1–9, unique target IDs 1–254,
   reciprocal sibling IDs, front/back positions and a shared base hue.
2. Edit the constants in `gun_init/gun_init.ino` or
   `plastron_init/plastron_init.ino`. Check the gun's DFPlayer track map.
3. Connect the intended board over USB, then flash its initializer:
   `pio run -e gun_init -t upload --upload-port YOUR_SERIAL_PORT`
   (or `-e plastron_init`). **This erases identity, pairing and saved game state.**
4. Flash the normal role: `pio run -e gun -t upload --upload-port YOUR_SERIAL_PORT`
   or `-e plastron`. Monitor with `pio device monitor -b 115200`.

For an already provisioned board, ordinary firmware updates do not need the
initializer. Update each gun and **both targets together**: v3 is not supported
mixed with v2. Existing custom identities and EEPROM offsets are retained.

## Play

- Turn on both targets. Aim an unpaired gun at the **front** target and press
  the trigger. Pairing is automatic; the rear joins through its configured
  sibling. Both links must be online before gameplay shots are allowed.
- The connection LED is solid for both links, blinking for one, off for neither.
  Lost links retry automatically, even after both targets drop or a device reboots.
- The controller gun (default ID 1) starts games and sets rules with its button
  menus. A gateway can also start/stop games and control target lights.
- Trigger shoots; blue or black reloads; red controls the aiming laser.
  Before a game, black selects team on a non-admin gun. Only pistol is enabled.
- Hold blue/red/black to enter the existing admin-code menu. The legacy code is
  `red red red black blue black red blue black black red`, then trigger.
  This is a convenience menu, not a security boundary.
- Unpair explicitly from the admin menu. Ordinary radio timeouts preserve the pair
  and saved health/respawns. See the hardware notes for restored-game timer limits.

## Wi-Fi updates and dashboard

Set a private password in Git-ignored `config/secrets.h` (use the example file).
First install is USB; later uploads use ArduinoOTA in a dedicated maintenance
mode. Gameplay is disabled while updating.

The dashboard runs on one spare ESP8266 with `gateway` firmware. Connect to
`LaserGame-Control`, open `http://192.168.4.1`, and log in as `admin`.
It shows gun/target presence and partial links, with start/stop and light controls.
Without configured credentials the gateway and maintenance AP stay disabled.

Preview the UI without hardware with `node scripts/preview.mjs --demo`, then
open `http://127.0.0.1:8766`. The page clearly labels these as demo fixtures;
demo controls never send radio commands. Edit `web/index.html`, then run
`node scripts/embed-dashboard.mjs` to update the embedded version.

[Upload steps, maintenance entry and gateway setup](docs/maintenance.md)

## Repository

| Path | Purpose |
| --- | --- |
| `gun/`, `plastron/` | hardware/game sketches |
| `lib/LaserGame/` | packet validation, pairing, retries, hit delivery and radio adapters |
| `firmware/` | ordinary C++ build entry points for the sketches |
| `gateway/`, `web/` | ESP-NOW gateway and small embedded dashboard |
| `tests/` | host protocol/connection and dashboard regression tests |
| `PCB/`, `SolidWorks/` | EasyEDA circuits and mechanical parts |
| `Sounds/`, `Photos/` | original audio projects and hardware photos |

[Hardware/pinout and EEPROM](docs/hardware.md) ·
[Protocol](docs/protocol.md) ·
[Code map and original failures](docs/architecture.md) ·
[Hardware acceptance checklist](docs/bench-tests.md)

The host tests and firmware builds are not a substitute for testing physical
boards. RF range, simultaneous IR/LED timing, power stability and actual OTA
uploads still need the bench checklist before this firmware is field-tested.
