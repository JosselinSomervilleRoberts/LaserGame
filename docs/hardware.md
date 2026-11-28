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

## EEPROM (256 bytes on both roles)

| Gun bytes | Meaning |
| --- | --- |
| 0..5 | self MAC |
| 6..11 / 12..17 | saved front / rear target MAC |
| 24..29 | controller gun MAC |
| 30 / 31 | player / controller ID |
| 99 / 100 | team hue / game running |
| 189..192 | admin / invincible / unlimited ammo / rapid fire |
| 193..197 | respawn count / base returns / respawn seconds / game minutes / lights |
| 198..200 | health / remaining respawns / used base returns |
| 201..228 | DFPlayer track mapping |

Legacy secondary-gun storage is unused. EEPROM 101..178 now holds the 78-byte
score record (match ID, deaths and cumulative given/received credits). Byte 230
marks score schema v4. An erased/old score record is ignored. EEPROM 195 stores **seconds**;
zero game minutes means no automatic time limit. Old erased rule bytes get
defaults where appropriate. A restored game preserves health/respawns; its
duration and dead-player respawn countdown restart at boot (no real-time clock).
When respawns are exhausted, a power cycle consumes one allowed base return and
restores health/respawns, as in the original game. A resumed gun starts with empty
ammo unless unlimited ammo is enabled. Explicit unpair ends its local game.

| Target bytes | Meaning |
| --- | --- |
| 0..5 / 6..11 | self / sibling MAC |
| 12..17 | saved gun MAC (zero = unpaired) |
| 24 / 25 | position (1 front / 2 rear) / base hue |

Provisioning erases all 256 bytes, including pairing and gun game state. It is
not an ordinary firmware update. Keep a list of physical labels, IDs, sibling
IDs and per-gun DFPlayer track order. Do not flash identical IDs to two boards.

The audio assets and track list are in `Sounds/carte SD/README.txt`. Some
DFPlayers use a rotated track order, which is why provisioning stores the map.
PCBs are EasyEDA JSON in `PCB/`; housings and parts are in `SolidWorks/`.
