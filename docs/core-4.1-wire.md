# Shared 4.1 interfaces

`Console.arena` is the single `ArenaSettings` instance. Read names with
`playerName(1..9)`, teams with `team(0..7)` and rules with `rules()`. Invalid
indices return null. Rule field names match the dashboard contract:
`respawnMs`, `reloadMs`, `fireIntervalMs`, `ammoMax`, `healthMax`, `respawns`,
`returns`, `minutes`, `hitFront`, `hitBack`, `killFront`, `killBack`;
`lights()` and `friendlyFire()` read the two flag bits.

Setters validate and increment only the changed dataset's revision. Identical
sets do not increment; revision overflow refuses the change. `apply()` accepts
newer revisions or an identical already-applied revision, never conflicting data
at the same revision. A receiver prepares a candidate; integration persists it
before assigning it and sending the acknowledgement.

## Dataset radio

| Dataset | Begin | Chunk | Commit | Ack | Bytes |
| --- | --- | --- | --- | --- | --- |
| Names | 90 | 91 | 92 | 93 | 72 |
| Teams | 94 | 95 | 96 | 97 | 96 |
| Rules | 98 | 99 | 100 | 101 | 32 |

The 12-byte v5 envelope is unchanged. `term` is the current Main generation.
Begin carries the full u32 revision in `value`. Chunk carries four data bytes
in `value`, little-endian. Commit carries CRC32 of the complete dataset; Ack
carries the persisted applied revision.

`session = (tag << 5) | chunkIndex`, with chunk indices 0..23 and
`tag = ((revision - 1) % 2047) + 1`. Non-chunk messages use index zero.
The full revision in Begin pins the transaction. Source/Main changes discard
pending data. Duplicate chunks must agree byte-for-byte. The three-second
deadline starts at the first Begin and is not extended by retries. Only one
dataset transfer is active; Main serializes dataset jobs.
Dataset request shares ID 101: Main sends session zero and dataset 1..3 in
`value`. A rules acknowledgement has a nonzero transaction tag instead.
New Main explicitly selects one peer snapshot; ordinary receivers trust Main
only. Higher peer revisions are never silently overwritten by a stale Main.

## Other radio messages

- 102 earned credit: signed cumulative points in `value`; `term` contains
  nonzero u16 revision in bits 0..15 and recipient shooter ID in bits 16..23.
  Top byte is zero. Sender is the victim gun; `session` is the match.
- 103 accepted notice: shooter bits 0..3, victim 4..7, rear side bit 8, kill bit 9,
  friendly bit 10, shot sequence 11..14; other bits zero. `term` is the u16
  award revision; `session` is the match. Never play audio from cumulative credit.
- 104/105/106 report names/teams/rules revisions in `value`.
- 107 clock adjustment: remaining ms in low 24 bits, nonzero epoch in high 8;
  current match in `session`, Main generation in `term`.
- 108 gun details: health byte 0, capacity byte 1, action flags byte 2;
  high byte zero. Action remaining ms is in `term`.
- 109 target RGB: 24-bit RGB in `value`; high byte zero. Integration binds it
  to the paired owner and current pairing token.
- 110..114 forward bounded commands and their replies. Begin pins full request
  ID, source and Main generation. Chunks/CRC commit retain a bounded tag; reply
  114 carries full request ID in `term`, session zero and applied revision in
  `value`. Reply 113 carries full request ID in `value`, Main generation in
  `term`, status/code in `session`. Both replies must agree, in either order,
  within the original request budget: six seconds for the API/upstream Main
  hop, three seconds for a direct receiver hop. Incomplete command bodies and
  radio fragment collection expire after three seconds; retries do not extend
  those deadlines. RX checks the whole-request deadline before accepting ACKs.
- 115 cheats is a Main-authorized value 0..7; 116 disconnect requires value 1.

Team configuration 84 retains hue bits 0..7, team ID 8..10, friendly fire 16
and adds confirmed bit 17. Other bits are zero, so legacy 20-bit forwarding
still carries it. Actual RGB comes from TeamsDataset and owner-bound message 109.

Peer clocks keep message 78: remaining ms in `value`, nonzero epoch in `term`,
match in `session`. Epoch-zero legacy clocks are ignored by 4.1.

LGM2 byte 58 flags: fresh bit 0, reload bit 1, team confirmed bit 2, known bit 3,
saved kit bit 4. Other bits are zero.
Byte 59 is clock epoch; header u16 at 134 is the API gun's epoch.

## Gun persistence · 768 bytes

Legacy bytes 0..255, including tracks 201..228 and score schema 4, do not move.
Extension: `AP41` tag at 256, names at 260, teams at 332, rules at 428,
three revisions at 460, profile CRC32 at 472. The 128-byte earned-point ledger
starts at 480. A 16-byte match/epoch clock record starts at 608; byte 624 stores
team confirmation. Audio mode remains at 229 and tracks at 201..228.
Byte 231 is the local lights override: 0 off, 1 on, 2 inherit global rules.
Only a global lights-flag change clears that override.
Targets remain 256 bytes.

Names/teams/rules serialize to the 212-byte monitor block without persistence
tags. Credits use independent u16 revisions with an explicit no-wrap limit;
signed changes never reinterpret the prices of old events.

The journal recognizes schema-1 256-byte records and schema-2 records with size
768 in header bytes 6..7. Header/payload CRCs and factory binding remain required.
Validation/comparison use 256-byte chunks and one 768-byte working payload,
not several full records on the ESP8266 stack. Downgrades and unsupported owned
schemas fail closed. First typed kind, pairing metadata and extension commit together.
