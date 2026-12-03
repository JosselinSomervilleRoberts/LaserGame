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
| D8 | 15 | blue update LED |
| A0 | analog | blue button (threshold 100) |

| Target pin | GPIO | Function |
| --- | --- | --- |
| D2 | 4 | nine WS2812 LEDs, GRB |
| D4 | 2 | IR receiver |
| D5 / D6 / D7 | 14 / 12 / 13 | red boot / green pairing / blue update LEDs |

Green is steady only for a live finalized target pairing, and blinks while
pairing/reconnecting. It is not an alive/dead light; gameplay remains on the
RGB ring and gun LCD. Blue is normally off, flashes at100-ms half-periods
while receiving/programming an update, and slowly at800-ms half-periods while
joining update Wi-Fi. Serving another board's image does not light Main blue.
The original gun PCB has one MCU-controlled status LED (D8); kit readiness is
shown on its LCD, not by leaving this blue LED on.
Low-power mode is the exception: gun blue stays steadily on while the LCD
backlight is off. Current4.11 targets blank the RGB strip, hold red/green at their
previous levels and keep blue on. Those held levels are not fresh pairing proof.
Fast OTA blinking takes priority over steady blue on both roles.

The original target EasyEDA schematic wires L1 through R_LED1 to D5/GPIO14:
the red LED is firmware-controlled, not connected directly across power.
Setup lights it before image hashing/storage inspection. A blocked boot can
therefore leave red off even with power present. The IR outputs connect to
D4/GPIO2, which must be high at reset; inspect this level, power, switch and
connectors when a board intermittently fails to boot. A red LED alone cannot
distinguish a software stall from power/boot-pin trouble. A slow red fault
blink indicates a detected storage fault; blue remains reserved for updates.

GPIO 0 and 2 must be high, GPIO 15 low during reset. Buttons/receivers that hold
boot-strapping pins at the wrong level can prevent boot independently of the
software. Check power stability, common ground, IR alignment and receiver
orientation before blaming the radio. WS2812 timing can interfere with IR on
ESP8266; bench-test reception with LEDs on and off. All pin numbers are GPIOs.

## Gun screen

The 4.2 boot screen centers Player ID / V4.2 and Main Gun or Follow Gun for two
seconds while networking continues. Normal HUD example (right-side icons omitted):

```text
12:34 KEVIN
40/40 +100
```

While dead:

```text
RESPAWN 8s
SCORE +100
```

| Display | Meaning |
| --- | --- |
| Last two columns | Main, home Wi-Fi, arena AP and fresh Main-link icons |
| DECO FRONT / CONN BACK | missing/connected target with its actual ID |
| STBY FRONT / STBY BACK | live target in low power; pairing retained, play blocked |
| X player ready | observed fresh ready-kit count; compact wording above nine |
| 12:34 / 4h15 / FREE / --:-- | remaining time / long time / untimed / unknown clock |
| 40/40; +100 | ammo/capacity; signed score |
| RELOADING / RESPAWN / OUT | progress bar / respawn delay / exhausted respawns |
| HIT / KILL / KILLED | accepted event, side and seven-character player name |

Large scores use k/M shorthand; the monitor retains the exact signed value.
Normal status and progress screens use separate eight-character glyph banks.
Five-second errors have priority; unsafe faults stay blocked afterward.

Blue+black or red+blue held for three seconds shows a custom-character bar,
then opens the menu. Release early to
cancel either hold. Blue/black browse the menu; trigger confirms. Important
status is restored when the menu/hold closes. The passcode is in the README.
Main's menu contains Disconnect, Start, Stop, Rules, Cheats, Pause, Resume
and Exit. A follower has Disconnect, Become Main and Exit. Pause/disable has an
explicit screen state; transfer screens and five-second errors remain serviced.

## EEPROM · 1152-byte gun / 256-byte target

4.8/4.9 preserve the legacy gun0..767 addresses listed below, then append
AP48 names/teams at768..923, KD48 scores at924..987 and SL48 earned credits
at988..1075;1076..1151 remain reserved. Gun249 now holds four team bits plus
friendly-fire bit4. The1152-byte mirror/journals migrate validated older records
without erasing identities, pairings, custom settings or audio mappings.
4.9 uses rules byte15 for `irDecoder`0..3 and target-state bits18..19; no new
EEPROM allocation or per-shot/heartbeat configuration write is introduced.
Target pairing record v2 keeps24 bytes; finalized records clear proposed/rollback
state fields. Before4.8 rollback, Apply Standard to current/default rules and
finish pairing so old validators can read the records.

| Gun bytes | Meaning |
| --- | --- |
| 0..5 | self MAC |
| 6..11 / 12..17 | saved front / rear target MAC |
| 18..23 | pairing commit record: marker, 32-bit token, CRC-8 |
| 24..29 | legacy controller gun MAC (not runtime Main) |
| 30 / 31 | player / legacy controller ID |
| 32..47 | 4.6 optional home AP cache: tag/version, channel, BSSID, SSID tag, CRC32 |
| 99 / 100 | visual hue / game running |
| 189..192 | admin / invincible / unlimited ammo / rapid fire |
| 193..197 | legacy rule mirror; byte 194 retired, never reused |
| 198..200 | alive compatibility byte / remaining respawns / retired byte 200 |
| 201..228 | DFPlayer track mapping |
| 229 / 230 / 231 | audio mode / legacy score schema 4 / local lights override (off/on/inherit) |
| 256..475 | AP42 tag, names, RGB teams, current 32-byte rules, revisions and profile CRC |
| 480..607 | signed earned-point ledger with per-peer revisions and CRC |
| 608..623 / 624 | match clock minimum epoch / confirmed team flag |
| 640..679 | ST42 pause-safe runtime checkpoint: admin state, shots, clock/action and CRC |
| 680..703 | GM42 stable game descriptor and terminal flag |
| 704..739 | saved default rules and default revision |
| 740..747 | no-wrap game start serial and CRC |
| 1076..1095 | KR49 reset receipt: Main/generation/ticket, display hue and CRC |

The first v5 migration replaces the unused secondary-gun MAC at 18..23 with
the pairing token record. Back up first; self/target MACs and tracks do not move.
After migration, a corrupt token record fails closed instead of being re-created.
EEPROM 101..178 holds the 78-byte score record (match ID, deaths and cumulative
given/received credits). Byte 230
marks score schema v4. An erased/old score record is ignored. EEPROM 195 stores **seconds**;
zero game minutes means no automatic time limit. Old erased rule bytes get
defaults where appropriate. A restored game preserves alive/respawn state;
its duration is recovered from a live same-match gun, not restarted at boot.
With no live clock the remaining duration is unknown. There is no real-time clock.
A reboot never revives a player or resets earned scores. A resumed gun
starts with empty ammo unless unlimited ammo is enabled. Explicit unpair ends
its local game.
4.2 has no HP or base-return mechanic. Legacy bytes 194/200 remain reserved.
AP41→AP42 migration retains valid identity, names, teams, audio and earned scores
while replacing retired gameplay rules. See [the exact 4.2 layout](core-4.2-wire.md).

| Target bytes | Meaning |
| --- | --- |
| 0..5 / 6..11 | self / sibling MAC |
| 12..17 | saved gun MAC (zero = unpaired) |
| 24 / 25 | position (1 front / 2 rear) / base hue |
| 26 | active-round reservation (persists across target reboot) |
| 32..55 | versioned pairing transaction: phase, proposed/rollback owner, token, states, CRC |
| 56..75 | KR49 reset receipt: Main/generation/ticket, idle display hue and CRC |

KR49 is written only for an explicit reset and rejects unknown occupied bytes.
Gun and target receipts commit alongside the current Main role and cleared
pairing checkpoint; reboot cannot resurrect an earlier reset authority.
Its display hue overrides the unpaired ring only; factory pairing hue at25,
physical sibling MAC and identity are unchanged. Exact repeated reset tickets
ACK without writing or disconnecting a newly paired kit again.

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
| 249 (gun) | 4.8 logical team bits 0..3, friendly-fire bit 4; older layout migrates once |
| 250..253 | last successfully flashed relay job token |
| 254..255 (gun) | volume 0–30 and marker 0x56; absent record defaults to 22 |

Absent kind metadata is inferred from validated legacy MAC/position and creates
the initial pairing records once. Corrupt or mismatched metadata fails closed;
normal firmware never initializes identity.
Score schema marker 230 remains 4. The mirror is at 0x3fb000. Board-bound A/B
records at 0x3f8000/0x3fa000 protect interrupted configuration writes; legacy
0x3f9000 remains preserved. New records verify before replacing the mirror;
boot repairs the mirror from the newest valid generation. Unknown banks do
not get formatted. Interrupted first ownership leaves the mirror intact but
requires inspection. Keep private backups and use the checked uploader.

Provisioning erases all 256 bytes, including pairing and gun game state. It is
not an ordinary firmware update. Keep a list of physical labels, IDs, sibling
IDs and per-gun DFPlayer track order. Do not flash identical IDs to two boards.

The audio assets and track list are in `Sounds/carte SD/README.txt`. Some
DFPlayers use a rotated track order, which is why provisioning stores the map.
PCBs are EasyEDA JSON in `PCB/`; housings and parts are in `SolidWorks/`.
