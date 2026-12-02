# Firmware 4.2 wire and persistence

Firmware code 402, ESP8266, radio envelope v5 (12 bytes). New games require
4.2 Main, participant guns and both linked targets. LGM1/LGM2 remain diagnostic
formats; 4.2 game controls require LGC2. No HP or base-return operation exists.
All multibyte values below are little-endian. Reserved bits/bytes must be zero.

## Rules · 32 bytes

Normalized field names: `mode`, `respawnMs`, `reloadMs`, `fireIntervalMs`,
`ammoMax`, `lives`, `minutes`, `lights`, `friendlyFire`, `ammoUnlimited`,
`killFront`, `killBack`, `deathFront`, `deathBack`, `holdToFire`,
`disableShootingSound`, `disableKillConfirmationSound`.

| Offset | Type | Field |
| --- | --- | --- |
| 0 / 4 | u32 | Respawn / reload ms |
| 8 / 10 / 11 | u16 / u8 / u8 | Fire interval ms / ammo capacity / mode |
| 12 / 13 / 14 / 15 | u8 | Lives or respawn budget / flags / minutes / reserved |
| 16 / 18 | i16 | Front/back kill awards |
| 20 / 22 | i16 | Front/back victim death points |
| 24 | 8 bytes | Reserved zero |

Mode 0 is Score; mode 1 is Lives. In Score, `lives` is the additional respawn
budget (0..254, 255 unlimited), and minutes is 1..255. In Lives, `lives` is
total finite lives (1..255), minutes 0 means untimed. An optional timed Lives
game can end tied if multiple sides survive; never invent a sole winner.
Flags: lights bit 0, friendly fire 1, unlimited ammo 2, `holdToFire` bit 3,
`disableShootingSound` bit 4 and `disableKillConfirmationSound` bit 5;
bits 6/7 are zero. Hold-to-fire and both mute flags default off.
Limits: respawn 0..600000 ms, reload 100..60000 ms, fire 120..5000 ms,
ammo 1..99. Signed prices use i16 and checked cumulative i32 totals.

Score preset: 20 minutes, unlimited respawns, 8-second respawn, 2-second reload,
120-ms fire interval, capacity 40, kill awards 100/100 and death points -50/-50.
Lives preset: same values except five total lives and zero minutes. Presets
are drafts until Apply; switching mode opens no confirmation prompt or control
request. Every accepted IR hit is lethal. Friendly kills
earn -50; victim side death points still apply. Admin kill/revive changes no
competitive K/D or points. Revive may explicitly grant one life when exhausted.

Pinned `sendNEC` enforces a 108080-us minimum command period, including its
gap. The 120-ms floor leaves 11920 us for servicing. Rapid fire can reduce a configured
interval only to this floor, never bypass it. Held shots use the same interval,
do not send empty-ammo IR, and require trigger release after menus, pause,
disable, death, link loss or an update. Pairing shots remain edge-only.
Tests enumerate legal encoded
words; electrical range/audio timing still require bench acceptance.

Unlimited ammo (rule or effective player cheat) makes a reload press a no-op:
no new timer, display, sound or refill. An earlier finite-ammo reload may finish.
Shooting mute suppresses Shot audio, including pairing, without suppressing IR.
Confirmation mute suppresses accepted-hit/kill/friendly confirmation audio only.
Victim death, reload, empty, general/error sounds and explicit sound tests remain
available. Pending muted events are discarded before another audio command.
In Lives mode the gun HUD shows remaining lives, not HP or points; unknown or
invalid remaining-life data is never clamped into an invented count.

## Profile · 248 bytes

Names 72 bytes at 0; teams 96 at 72; current rules 32 at 168; saved default
rules 32 at 200. Revisions u32 at 232/236/240/244 are names/teams/current/default.
All are nonzero, monotonic and no-wrap. Names stay uppercase ASCII, 1..7
characters plus zero padding to eight. Team records: name 8, RGB 3, byte 11
lights-off flag bit 0; other bits zero. Team zero is SOLO/free-for-all.

Effective lights: player override 0 off/1 on; otherwise current global lights
and not team lights-off. Individual light controls work during play. Names,
colour or default-rule edits do not reset an override.

Datasets 1/2/3 retain messages 90..101; dataset 4 (saved defaults) uses
129 begin, 130 chunk, 131 CRC commit, 132 acknowledgement. Request 101 has
session zero and dataset 1..4 in value. Existing bounded, source/generation-
fenced three-second transactions remain; acknowledgement follows persistence.

## LGM3 · maximum 4,994 bytes

Magic `LGM` plus numeric byte 3. MIME remains `application/vnd.lasergame.monitor`.
Header is 164 bytes, device records 96, events 21. At most 40 devices, 20 events,
two error strings of 127 bytes and two SSID strings of 32 bytes. Trailer order:
devices, events, relay error, cache error, home SSID, arena SSID, profile 248,
then CRC32 over all preceding bytes. Length must be exact.

Header 0..135 retains LGM2 layout except settings length at 126 becomes 248.

| Offset | Type | Field |
| --- | --- | --- |
| 136 | u32 | Global administration revision (24-bit, nonzero when known) |
| 140 | u16 | Global paused bit 0 / administration known bit 1 |
| 142 / 143 | u8 | Active mode / descriptor-known bit 0, terminal game-ended bit 1 |
| 144 | u32 | Current arena rules revision |
| 148 / 149 / 150 / 151 | u8 | Control version 2 / home SSID length / arena SSID length / zero |
| 152 | u64 | Stable game ID; zero only when descriptor unknown |
| 160 / 162 | u16 | Participant mask (bits 0..8) / zero |

SSIDs are actual joined/AP names, not configured guesses. Unknown/not connected
is length zero. Valid UTF-8 only, no credential data. Game IDs normalize as
16-character hexadecimal strings, never JavaScript floating-point numbers.
Normalize terminal state as `meta.gameEnded`. Offline, paused, disabled or
locally exhausted equipment never implies a global game end.

Device 0..55 retains v1 fields except byte 10 is cheats (bits 0 invincible,
1 unlimited ammo, 2 rapid fire), not retired base returns. Flags at 4 add bit
15 validated factory/sibling metadata. Byte 56 is zero (retired HP).

| Offset | Type | Field |
| --- | --- | --- |
| 57 / 58 / 59 | u8 | Capacity / state flags / clock epoch |
| 60 | u32 | Action remaining ms |
| 64 / 68 / 72 / 76 | u32 | Names / teams / current rules / default rules revisions |
| 80 / 84 | u32 | Local administration revision / actual game shots |
| 88 / 94 / 95 | 6 bytes / u8 / u8 | Factory MAC / sibling target ID / position |

State flags: fresh 0, reloading 1, team confirmed 2, known 3, saved kit 4,
disabled 5, admin-paused 6, exact/fresh shots known 7. No HP-derived UI.
Factory metadata requires a validated unicast nonzero MAC captured before logical
radio MAC setup. Guns have sibling/position zero; targets have reciprocal
sibling 1..254 and position 1 front/2 back. Unknown metadata is zeros, never a
logical MAC substituted as factory identity. Offline sibling associations remain
known; they do not imply a live gun link.

Shots count completed game IR transmissions, not clicks, empty attempts or lobby
pairing. Live counts are exact; active-match reboot makes accuracy unknown until
the next match. Peer recovery may recover a lower bound but never turn it into
an invented exact percentage. A confirmed stop persists exact live counts.
`statsComplete` is separate from `outcomeComplete`: missing shots cannot hide a
winner established from known points/lives. Unknown/zero-shot accuracy is null.

Normalized snapshot keeps existing host/Main/channel/home/AP/devices/arena/relay
fields. `arena` has `names`, `teams` (`id`, `name`, lowercase `#rrggbb` color,
`lightsOff`), current `rules`, saved `defaults`, and `revisions`
(`names`, `teams`, `rules`, `defaults`). Rule modes normalize to `score`/`lives`.
`meta` contains `descriptorKnown`, nullable `gameId`/`gameEnded`/
`participantMask`/`mode`, plus `rulesRevision`. Unknown descriptor fields are
null, not inferred from offline players. `globalAdmin` contains `known` and
nullable `revision`/`paused`.

Device `cheats`, `disabled`, `paused`, `enabled` are null unless state-known;
enabled is the inverse of disabled. `shots` is null unless exact/fresh,
`shotsKnown` is the flag. `factoryMac` is uppercase colon hex, or null without
metadata flag 15. `sibling` is the validated target ID and `position` is Front/
Back, otherwise null. `alive`/`playing` and remaining-life data are null when
status is stale. For Lives, `lives` is budget plus one if alive; for Score,
`respawns` is the budget and 255 sets `respawnsUnlimited`. No health property.

## Last completed game · HTTP/USB

`GET /api/result` returns the last committed LGM3 result (same MIME, maximum
4994 bytes and CRC32); USB returns its compact hex form. This is historical
data, never a replacement for the live monitoring feed. Missing, corrupt or
unmounted storage is an explicit error, not an invented result.

An active-to-terminal descriptor transition calls `captureResult42` immediately
after persistence. It freezes that end profile and applied participant teams,
then allows two seconds for final score reports. The serviced loop writes at
most 512 bytes per pass to a temporary file and atomically commits one owned
`/lg-result.bin`. It never formats storage. Starting an update cancels a partial
temporary result while retaining the previous committed file. A boot with an
already-terminal descriptor only serves the stored result; it never captures
later settings as if they belonged to the ended game.

## LGC2 / LGA2

Retain the 16-byte command and 20-byte acknowledgement layouts and CRC32,
but magic versions become numeric 2. Same MIME and network/CSRF policy.
Maximum command 148 bytes. Expected revisions, full request IDs and deadlines
remain; never repeat an ambiguous command automatically.

Opcodes 1 rename, 2 team assignment, 3 team edit, 4 current rules, 5 clock,
6 player action, 7 cheats, 8 global action, 9 sound test, 10 sound map retain
their payload sizes. Add 11 saved-default rules (global, 32 bytes) and 12 reset
current rules from saved defaults (global, zero bytes). Mode changes are lobby-
only; other rule edits affect future events and do not heal/refill/restart timers.
Team assignment is also allowed during a game: Main queues message 84 with the
participant's current match (zero in the lobby). A playing gun rejects lobby-zero
or another match. The assignment persists before its telemetry changes and never
resets ammunition, lives, points, countdown or action timers. Catalogue revision
checks remain. Side completion waits for the applied team report, not queued intent.

Player actions (byte plus match u16): 1 start, 2 stop, 3 disconnect,
4 admin kill, 5 lights-on, 6 lights-off, 7 revive, 8 pause, 9 resume,
10 disable, 11 enable. Global actions: 1 start, 2 stop, 3 pause, 4 resume,
5 disable all cheats, 6 synchronize. LGC1 action 4 is never interpreted as kill.
Disabling all cheats does not change intentionally unlimited-ammo rules.

## Radio administration and metadata

117/118 carry factory/sibling metadata: first four MAC bytes in 117 value;
last two MAC bytes plus sibling byte 2/position byte 3 in 118 value. Both
carry CRC32 of the complete eight bytes in term, session 1. Validate complete
source-bound metadata within three seconds before publishing it.

119 reports shots: value u32 count, term revision low 24/exact flag bit 24,
match in session. 120 requests subject ID in value, current match in session.
121 replies count in value, term revision 0..23/subject ID 24..27/exact flag 28.
Revision never wraps. Reboot recovery remains explicitly inexact.

122 is Main-authorized player state: value revision24 shifted 8 plus flags
disabled 0/admin pause 1/kill pulse 2/revive pulse 3; session match, term Main
generation. 123 is global state: same revision packing, paused 0/clear-cheats
pulse 1. 124 reports local state in value and global state in term. Duplicate
revisions cannot repeat kill/revive or undo persisted pause/disable intent.

Individual pause/disable freezes actions and firing, not the shared arena clock.
Only global pause freezes the game clock. Peer clocks use message 78 with epoch
in term bits 0..7 and global administration revision in 8..31; stale pause epochs
cannot trim a resumed clock. Synchronization preserves intentional disable state.
125 publishes the saved-default rules revision as a nonzero u32.

## Stable game descriptor and completion

ID64 is origin gun ID bits 56..63, origin Main generation 24..55 and nonzero
per-origin start serial 0..23. Serial is persisted and never wraps. Descriptor
includes radio match, immutable original participant mask and active mode.
Start messages 133/134 give ID low/high, 135 gives participant mask/mode,
136 CRC32 commits the descriptor; 137 acknowledges, 138 requests a snapshot.
135 also carries terminal ended bit 24 (after participant mask and mode).
Descriptor CRC covers ID/mask/mode/ended. Stop or Main-authorized Score expiry
persists and publishes ended. Old descriptor retries cannot clear ended for the
same game ID, and that same ID cannot be started again.
All are source/Main-generation bound and match-scoped. Persist before start.
New Main adopts the original descriptor; route/Main changes do not mint an ID.

Lives completion requires one surviving side: each nonzero team is one side,
each SOLO player its own. Temporarily disabled/paused participants remain in
the original mask; unknown/offline reports never imply elimination. Main owns
automatic side completion; without it players continue until it returns.
If all participants are known out, Main may end a draw with no surviving winner.
Score completion uses highest known side score. Unknown points/lives keep
outcome incomplete; unknown shots affect statistics completeness only.

## Gun persistence · 768 bytes

Keep identity, sibling/kit, audio 201..229, score schema 4, current pause-safe
clock metadata and earned scores. Retire 194/200 base-return fields without
reusing them. AP41→AP42 maps valid old names/teams/prices to lethal rules;
old hit prices/HP/base-return gameplay are not retained as active settings.

AP42 tag 256; names 260, teams 332, current rules 428, three revisions 460;
CRC32 at 472 covers the complete 248-byte wire profile. Saved defaults at
704..735, default revision 736..739. Local light override 231; confirmed team 624.
ST42 checkpoint 640..679: match/flags, local/global revisions, shots/revision,
frozen clock/action remaining, action kind/exact flag and CRC32. GM42 descriptor
680..703: game ID, match/mask/mode, ended flag at 697 bit 0 and CRC32. Start serial at 740..743 with CRC
744..747. A/B remains authoritative and validates all 768 bytes before mirror
replacement. No shot or heartbeat flash write. Hardware behavior remains untested.
