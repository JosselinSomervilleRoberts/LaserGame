# Hardware and saved configuration

The PCB schematic identifies NodeMCU V3 CH340 / ESP8266 boards. PlatformIO uses
`nodemcuv2`, its NodeMCU ESP-12E profile. ESP32 is not pin-compatible
with these PCBs and uses a different ESP-NOW API. Do not select an ESP32 board
in the uploader for this firmware.

| Gun pin | GPIO | Function |
| --- | --- | --- |
| D0 | 16 | trigger (active high, external pull-down) |
| D1 / D2 | 5 / 4 | I²C LCD, address 0x27, 16×2 |
| D3 | 0 | black button, active low |
| D4 | 2 | red/aim button, active low |
| D5 | 14 | aiming laser |
| D6 | 12 | IR emitter |
| D7 | 13 | DFPlayer TX, 9600 baud, no RX |
| D8 | 15 | connection LED |
| A0 | analog | blue button (threshold 100) |

| Target pin | GPIO | Function |
| --- | --- | --- |
| D2 | 4 | nine WS2812 LEDs, GRB |
| D4 | 2 | IR receiver |
| D5 / D6 / D7 | 14 / 12 / 13 | power / alive / connection LEDs |

GPIO 0 and 2 must be high, GPIO 15 low during reset. Buttons/receivers that hold
boot-strapping pins at the wrong level can prevent boot independently of the
software. Check power stability, common ground, IR alignment and receiver
orientation before blaming the radio. WS2812 timing can interfere with IR on
ESP8266; bench-test reception with LEDs on and off. All pin numbers are GPIOs.

## Gun screen

Idle example:

```text
G5 M* F-B- 4.0
Aim + trigger
```

During a round:

```text
G5 T2 12:34 F+B+
A40 H1 R3 +100
```

| Display | Meaning |
| --- | --- |
| G5; M* / M5 | this gun ID; this gun is Main / selected Main ID |
| F+ / F-; B+ / B- | front/back links, finalized and online / not ready |
| T2 / FF; C06 | logical team / free-for-all; radio channel |
| 12:34 / 4h15m | round time remaining, not uptime |
| Free / Sync? | untimed round / no surviving clock recovered yet |
| A40 / L02 / D08 / OUT | ammo / reload seconds / respawn seconds / no respawns left |
| H1; R3; +100 | health; remaining respawns; signed score |

Large scores use k/M shorthand; *** means the value cannot fit. The monitor
retains the exact score. L++/D++ means more than 99 seconds, not a capped timer.
Idle shows firmware and pairing/link status; when home Wi-Fi is connected it
alternates with the LAN IP address. M5 identifies the designation, not its liveness.

Blue+black held for two seconds shows Disconnect and a custom-character bar.
Red+blue held for two seconds opens controls or Become Main. Release early to
cancel either hold. Blue/black browse the menu; trigger confirms. Important
status is restored when the menu/hold closes. The passcode is in the README.
Main's menu contains Start the game, Stop the game, Game rules, Return to base,
and Exit. The menu's base return applies to Main itself; the monitor can request
it for the selected eligible player.

## EEPROM (256 bytes on both roles)

| Gun bytes | Meaning |
| --- | --- |
| 0..5 | self MAC |
| 6..11 / 12..17 | saved front / rear target MAC |
| 18..23 | pairing commit record: marker, 32-bit token, CRC-8 |
| 24..29 | legacy controller gun MAC (not runtime Main) |
| 30 / 31 | player / legacy controller ID |
| 99 / 100 | visual hue / game running |
| 189..192 | admin / invincible / unlimited ammo / rapid fire |
| 193..197 | respawn count / base returns / respawn seconds / game minutes / lights |
| 198..200 | health / remaining respawns / used base returns |
| 201..228 | DFPlayer track mapping |

The first v5 migration replaces the unused secondary-gun MAC at 18..23 with
the pairing token record. Back up first; self/target MACs and tracks do not move.
After migration, a corrupt token record fails closed instead of being re-created.
EEPROM 101..178 holds the 78-byte score record (match ID, deaths and cumulative
given/received credits). Byte 230
marks score schema v4. An erased/old score record is ignored. EEPROM 195 stores **seconds**;
zero game minutes means no automatic time limit. Old erased rule bytes get
defaults where appropriate. A restored game preserves health/respawns;
its duration is recovered from a live same-match gun, not restarted at boot.
With no live clock the remaining duration is unknown. There is no real-time clock.
A reboot no longer consumes a base return or restores health. A resumed gun
starts with empty ammo unless unlimited ammo is enabled. Explicit unpair ends
its local game.
Return to base is an explicit Main-authorized action for an out participant,
not a power-cycle effect. It increments byte 200 once, within the configured
limit, and restores health/ammo/respawns while keeping the round clock and score.

| Target bytes | Meaning |
| --- | --- |
| 0..5 / 6..11 | self / sibling MAC |
| 12..17 | saved gun MAC (zero = unpaired) |
| 24 / 25 | position (1 front / 2 rear) / base hue |
| 26 | active-round reservation (persists across target reboot) |
| 32..55 | versioned pairing transaction: phase, proposed/rollback owner, token, states, CRC |

Target record phase 1 is prepared, 2 is commit-ready and 3 is finalized; these
are storage phases, not the six wire values. The target persists its transition,
owner and reservation byte 26 before sending the corresponding application echo.
The gun stores its complete
kit/token after both commit-ready echoes and before requesting finalization.
It enables play only after both finalized echoes. Reboots recover this token;
unprepared attempts can expire, but prepared promises are not erased by timeout.

Shared new metadata on both roles:

| Bytes | Meaning |
| --- | --- |
| 232..239 | Main record: marker, schema 1, gun ID, generation, XOR integrity |
| 240..247 | device kind record: markers, schema 1, gun/front/back, ID, MAC class, integrity |
| 248 | last confirmed radio channel (1..13) |
| 249 (gun) | logical team bits 0..2, friendly-fire bit 3 |
| 250..253 | last successfully flashed relay job token |

Absent kind metadata is inferred from validated legacy MAC/position and creates
the initial pairing records once. Corrupt or mismatched metadata fails closed;
normal firmware never initializes identity.
Score schema marker 230 remains 4. EEPROM is one emulated flash sector at
0x3fb000: integrity detects corruption, but cannot guarantee recovery if power
fails while that sector is erased. Keep private backups.

Provisioning erases all 256 bytes, including pairing and gun game state. It is
not an ordinary firmware update. Keep a list of physical labels, IDs, sibling
IDs and per-gun DFPlayer track order. Do not flash identical IDs to two boards.

The audio assets and track list are in `Sounds/carte SD/README.txt`. Some
DFPlayers use a rotated track order, which is why provisioning stores the map.
PCBs are EasyEDA JSON in `PCB/`; housings and parts are in `SolidWorks/`.
