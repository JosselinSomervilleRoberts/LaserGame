# Software 4.1 implementation contract

Firmware stays on ESP8266. The dashboard and APK share the game UI; laptop-only
tools build and upload firmware. No hardware uploads or games start during this
implementation. Existing identities, sibling IDs, tracks and saved state remain
protected by the configuration journal and the checked USB workflow.

## Decisions

- Player/team names: uppercase ASCII, 1–7 characters, padded to eight bytes.
  Allowed characters are letters, digits, spaces, `-` and `_`. No silent truncation.
- Player defaults by ID: MICHAEL, PAM, JIM, DWIGHT, TOBY, RYAN, KEVIN, CREED, ANGELA.
- Eight editable team entries: SOLO, RED, BLUE, GREEN, YELLOW, PURPLE, ORANGE, CYAN.
  Each has a seven-character name and actual 24-bit RGB color. Team zero remains
  free-for-all; nonzero team scores aggregate team members.
- Settings and roster are cached persistently on guns so standalone play works.
  A gun team choice is confirmed before it becomes ready for a new game.
- Preserve current numeric defaults where valid. New defaults: 8 s respawn,
  2 s reload, 100 ms shot interval, 40 rounds, 1 HP, hit points 0/0,
  kill points 100/100. Killing shots use kill points instead of adding hit points.
  Friendly kills remain -50; friendly hits earn no points; enemy deaths cost -50.
- Rule changes affect future accepted events, never reprice past scores. A complete
  validated settings transaction applies atomically; partial updates do not apply.
- Duration adjustments are match-scoped and revisioned; stale peer clock reports
  must not undo an extension or reduction. Existing timers do not restart on reload.
- Keep radio envelope v5 (12 bytes) for OTA compatibility. New messages extend it;
  game start requires firmware 4.1 on Main, the player gun and both targets.
- The first 4.0→4.1 rollout bootstraps Main first: old Main firmware expects
  receiver firmware code 400. After Main is upgraded, receivers can report 401
  and be verified. Routine later updates keep Main last.
- IR uses a new 32-bit NEC payload with CRC-8, a four-bit shot sequence and a
  different magic nibble. Old IR is rejected; both sides must be updated.

## LCD and mode priority

16 columns, two rows. Names fit in seven columns. Normal screens reserve two
right-hand columns for state icons; progress screens switch glyph banks rather
than trying to keep more than eight custom characters loaded.

| Priority | Display | Exit / timeout |
| --- | --- | --- |
| 1 | Five-second error message | Return to a safe status; unsafe faults stay blocked |
| 2 | Receive/send/update progress and flashing LED | Verified completion or explicit failed state |
| 3 | Menu / passcode / three-second blue+black hold | Release cancels hold; menu idle timeout 30 s |
| 4 | `DECO FRONT <id>` / `CONN BACK <id>` | Fresh finalized links; missing either blocks shooting |
| 5 | Accepted hit/kill or victim notice with side/name | Three seconds, then normal status |
| 6 | Reload progress | Completes automatically; shooting cancels; death/stop cancels |
| 7 | Centered Player ID / V4.1 / Main Gun or Follow Gun | Two seconds; networking continues |
| 8 | Team selection / ready screen / live HUD | Confirm team / start / stop |

Normal HUD: time and name on row one; ammo/capacity and signed score on row two.
Dead HUD shows remaining respawn delay and score. Icons distinguish Main, home
Wi-Fi, arena AP and a fresh link to Main; do not claim a connection from TX success.
Menu: Disconnect, Become Main (existing passcode); Main also has Start, Stop,
Rules and Cheats. No blocking input loops; every path services network/timers.

## Rules wire data · 32 bytes

All integers are little-endian; reserved bytes are zero.

| Offset | Type | Field |
| --- | --- | --- |
| 0 / 4 | u32 each | Respawn / reload ms |
| 8 / 10 / 11 | u16 / u8 / u8 | Shot interval ms / magazine capacity / max HP |
| 12 / 13 / 14 / 15 | u8 each | Respawns / base returns / duration minutes / lights+friendly-fire flags |
| 16 / 18 / 20 / 22 | i16 each | Hit front/back / kill front/back points |
| 24 | 8 bytes | Reserved zero |

Limits: respawn 0..600,000 ms; reload 100..60,000 ms; fire interval 80..5,000 ms;
ammo 1..99; HP 1..9; counts/duration 0..255. Score arithmetic uses checked signed
totals; overflowing scores never wrap. Team records are 12 bytes (name 8, RGB 3,
reserved 1), roster is nine eight-byte names. Independent nonzero revisions.

Dataset radio transactions use begin/chunks/CRC commit/ack, current Main MAC
and generation, bounded buffers and a three-second incomplete-frame timeout.
Duplicates are idempotent. Newer revision supersedes older pending data; queued
old callbacks cannot apply after a source/Main change. No callback writes flash.

IR word: a 20-bit payload in bits 12..31, CRC-8 in bits 4..11, magic nibble
`0xA` in bits 0..3. Payload: player bits 0..3, team 4..6, secondary-role bit 7,
weapon 8..9, pairing channel 10..13, shot sequence 14..17, version 1 in 18..19.
CRC uses polynomial 0x07, initial zero, over the payload's three little-endian
bytes (unused high bits zero). Channel is 1..13 for pairing and zero for game
shots. Sequence wraps modulo 16; duplicate shots from either target are ignored
for 600 ms, below the 1.28 s minimum sequence reuse time at the allowed fire rate.
New IR magic differs from old `...866`, so legacy game IR is rejected.

Match clock adjustment packets carry absolute remaining ms in low 24 bits and
a nonzero epoch in high 8 bits, scoped by match ID and Main generation. Peers
report the epoch with their clock; older epochs cannot shorten an extension.
Duplicate adjustments do not apply twice. Epoch 255 is a bounded limit, never
wrap silently. Untimed/unknown clocks do not expose +/- controls.

## Packed monitor v2

LGM2 uses the existing 136-byte header, 76-byte device records, 21-byte events,
bounded error strings and a 212-byte settings block. Header offset 126 is the
settings length (212); offset 134 is the host clock epoch (u16, 0..255).
Device offsets 0..55 retain v1;
56 health, 57 capacity, 58 action flags, 59 clock epoch, 60 action remaining ms,
64 name revision, 68 team revision, 72 rule revision. Settings: names 72,
teams 96, rules 32, three u32 revisions 12. Maximum frame: 4,062 bytes for 40
devices, 20 events and two 127-byte errors. Action flags: bit 0 fresh,
1 reloading, 2 team confirmed, 3 action known, 4 saved kit; other bits zero.
Unknown/stale health, capacity and action delay are null.
Keep old LGM1 decoding for diagnostics.

Packed commands carry a versioned opcode, target, request ID and bounded payload;
the laptop/native bridge translates UI requests into bytes. The firmware returns
queue acknowledgement, then the UI confirms actual reported revisions/state.
Readable JSON remains diagnostic-only, not the recurring game feed.

Control HTTP route `/api/command`, MIME `application/vnd.lasergame.control`,
requires the normal network/CSRF checks. LGC1 header16: magic4, request u32 at4,
opcode u8 at8, target u8 at9, payload length u16 at10, expected revision u32 at12;
then payload and CRC32 over header+payload. Maximum148bytes. Ack LGA1 is20bytes:
magic4, request u32, HTTP status u16, code u16, applied revision u32, CRC32.
Codes0ok/1invalid/2conflict/3notMain/4busy/5storage/6timeout/7unavailable/8upgrade.
Opcodes: 1 rename(player,name8), 2 team(player,id1), 3 editteam(team,record12),
4 rules(global,32), 5 clock(global,signedminutes2+match2), 6 player action
(player,action1+match2), 7 cheats(player,flags1), 8 match(global,action1+match2),
9 test sound(player,logicaltrack1), 10 soundmap(player,mode1+map28).
Actions1start/2stop/3disconnect/4base-return/5lights-on/6lights-off. Expected
revisions prevent lost edits. Controls are never automatically repeated after
ambiguous failure. Non-main APIs forward bounded command transactions to Main.

## Audio

Use named events and a bounded priority queue, not raw indexes scattered through
the sketch. Validate the whole saved 28-track mapping; do not mix valid rotated
indexes with individual fallback indexes. Confirmations play only once per fresh
accepted event, not on every cumulative credit report. Critical death/error audio
can supersede shot audio; stale queued sounds expire.

Existing cards use FAT-order playback. Filename-based `/mp3` playback requires
the corresponding SD layout; firmware cannot rearrange an assembled DFPlayer
card through its current UART wiring. Preserve legacy mode and expose calibration
and event test playback. Supply a deterministic card layout as an optional setup.

## Verification

- Actual-code tests for name/rule validation, atomic settings, dropped/reordered
  fragments, duplicate awards, shot CRC/sequence wrap, both targets disappearing,
  reload interruption, every LCD mode deadline and overlay priority.
- Power cuts at configuration journal writes, including extension migration;
  first valid typed identity and pairing record must be in the same commit.
- Maximum 40-device packed frames: C++/Node/Java golden parity and malformed input.
- Main unavailable: play and local scoring continue; no automatic leader switch.
- Measure periodic packet budgets; status changes prompt but unchanged metadata slow.
- All firmware builds, host suites and Android lint/tests/build before rollout.
  Radio range, actual SD mapping, LED/IR timing and phone reconnect remain bench tests.
