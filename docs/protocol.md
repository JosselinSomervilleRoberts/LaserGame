# Communication contract (v4)

Update every gun and both targets together. v2/v3 are not supported in a v4 game.
EEPROM identity, pairing, rules and DFPlayer offsets stay compatible. v4 adds
version/match metadata, scores and diagnostics to the eight-byte packet.

## Transport and identity

Guns use station MAC `32:32:32:32:32:01..09`; targets
`32:32:32:32:50:01..fe`. Targets have reciprocal sibling IDs, opposite positions
and equal base hues. One configured existing gun serves the console AP and also
plays. There is no reserved gateway device.

ESP-NOW uses the station interface, channel 1, no router association. The host
uses AP+STA on that same channel. HTTP uses the AP; its async handlers only queue
controls. ESP-NOW receive callbacks check size/copy into a bounded queue; game
logic, EEPROM and replies run in the main loop.

| Bytes | Field |
| --- | --- |
| 0 | message ID |
| 1 | protocol version (4) |
| 2..3 | little-endian 16-bit match ID, zero for non-match traffic |
| 4..7 | little-endian 32-bit value |

Exact size: eight bytes. Sender and field ranges are validated. Score and game
start messages require v4 metadata; missing/old score reports never mean zero.

## Pairing and heartbeats

An unpaired gun sends an IR pairing shot. The front target sends ID 1 with base
hue and sibling ID. An empty gun accepts only that front; the rear must match
the declared sibling, reciprocal ID and base hue.

Gun sends acceptance (2), then challenge (5); target accepts only its requested
gun and echoes (6). Gun reports online only after a fresh matching echo.
Front repeatedly invites its configured rear (3); rear requests pairing (15).
Candidates expire after 10 s, confirmed identities do not. A late rear can join.

Heartbeat/state every 300 ms; link offline after 3 s; reconnect every second,
including when both targets drop or either board restarts. Ordinary timeouts
never erase pairing or health. Explicit unpair (50) ends the local game and clears
the pair; stale targets reconnecting to a gun that forgot them are told to unpair.

## IR and hits

Raw 32-bit NEC-format value `0x0PWRH866`: player 1..9, weapon 0..3, role 1..2,
team 0..7, marker `0x866`. Weapon zero is pairing. Only pistol (1) is enabled.
Accept NEC/NEC-like, exactly 32 bits, no NEC repeat flag, valid marker/fields.

A target hit uses those player/weapon/role/team positions, target position 1/2
in bits 0..3 and 8-bit event sequence in bits 4..11. Target retries four times at
80 ms, expires at 500 ms; gun echoes ID 18 and suppresses duplicate/reordered
sequences. Shared 200 ms immunity prevents front/rear duplicate damage. Sustained
loss may still lose a hit; this is not a guaranteed-delivery or anti-replay system.

## State, matches and scores

ID 16 resends complete target state: hue bits 0..7, team chosen bit 8, alive bit 9,
playing bit 10, lights bit 11. It replaces the old one-shot target controls.
Lost/out-of-order state heals on the next heartbeat.

A shared start uses a nonzero match ID in packet metadata. Start match creates a
new ID when no match is running; individual start joins the current reported
match. Stops carry the affected match ID, so a delayed stop from an old match
cannot stop a new one. Three command attempts at 250 ms; UI says queued until
a device reports the expected state. Inactive/partly connected guns cannot start.

Score rules: enemy kill +100; friendly kill −50; enemy death −50; friendly death
0. Invincible/self/ignored hits do not produce deaths or credit. Admin elimination
records an enemy death but gives no shooter credit.

The victim records one cumulative enemy/friendly credit per shooter when death
is applied. ID 73 carries low 16-bit enemy count and high 16-bit friendly count,
plus match ID. It periodically resends nonzero credit to each shooter. Shooter
stores the latest counters per victim and ignores duplicates, decreases and
other matches. Missing packets heal on a later snapshot without double counting.

Score/kills derive from cumulative received credit; deaths from local applied
deaths. The 78-byte score record is saved at EEPROM 101..178 on changes, with schema
marker 230. Reboot restores it; new match clears it; joining the same match
preserves it. Heartbeats/unchanged credit reports do not write flash. Counters
saturate at 65535. Match IDs distinguish rounds, not cryptographic replay defense.

## Messages

| IDs | Direction | Value |
| --- | --- | --- |
| 1 / 15 | front / rear → gun | base hue in low byte, sibling ID in next |
| 2 | gun → target | 1 accept / 2 reject |
| 3 | front → sibling | gun ID |
| 4 / 8 | target → gun | base hue + sibling ID, reconnect / probe reply |
| 5 / 6 | gun ↔ target | nonzero challenge / exact echo, fresh for 3 s |
| 7 | gun → target | probe saved pairing |
| 10 / 18 | target ↔ gun | hit / exact acknowledgement |
| 16 | gun → target | complete target state |
| 30 | host/controller → guns | 1 start / 2 stop, match ID in metadata |
| 40 / 41 | controller → guns | respawns / base returns 0..255 |
| 42 / 43 | controller → guns | respawn seconds / game minutes 0..255 |
| 44 | host/controller → guns | lights 0 off / 1 on |
| 50 | gun → target | unpair |
| 60 | controller → guns | eliminate teams with a different hue |
| 70 | equipment → host gun | status |
| 71 / 72 | gun → host gun | signed score / kills low16 + deaths high16 |
| 73 | victim → shooter | cumulative enemy low16 / friendly high16 credit |
| 74 | equipment → host gun | validated RX low16 / invalid+overflow high16 |
| 75 | equipment → host gun | free heap low16 / longest service gap high16 |
| 76 | equipment → host gun | uptime seconds |
| 77 | equipment → host gun | bit 0 OTA configured; bit 1 remote entry; bit 2 shared-network OTA |
| 80 / 81 | host ↔ equipment | update request token / echoed token plus low-byte status |

Status (70): gun hue low8; front/rear online bits 8/9; playing/alive/lights bits
10/11/12; ammo bits 16..23; respawns 24..31. Gun status includes match metadata.
Target status: base hue low8; linked bit 8; rear bit 9; paired bit 10; gun ID
16..23. Reports every second; presence/individual score and diagnostics stale
after 4 s. Score is shown only when points/stats match the status match ID.

RX/drop, heap/gap and kills/deaths wire fields are 16-bit; scores are signed32.
Unknown/missing fields are emitted as null. Maximum registry: 32 devices.
Unknown measurements (battery, RSSI) are not invented.

Shared OTA (firmware 3.5+): request-token low byte allocates a unique client
address 20..51 from the host's registry slot; address 1 denotes the host itself.
An updating client disables ESP-NOW/gameplay, joins the existing protected host
AP on channel 1 with a static address, and starts password-protected ArduinoOTA.
The host keeps its existing AP/SSID during its own final update. Four AP clients
allow the laptop/phone plus one updating board; update sequentially, not all at
once. Successful transfer and fresh post-reboot reports are required before
advancing. Old capabilities=3 use the legacy per-device AP and need migration.

Controls are accepted only from the configured controller MAC (EEPROM 24..29,
fallback gun 1) or configured host gun. From 3.5, game HTTP trusts clients in the
protected arena AP subnet without a second password; anybody on that Wi-Fi can
control the game. Modifying requests require a non-simple control header, with
no CORS. USB debug and OTA retain their private password. ESP-NOW is
unencrypted and MACs can be spoofed: use a trusted local arena, not the internet.
