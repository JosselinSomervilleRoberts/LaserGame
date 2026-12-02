# Firmware 4.3 team-policy contract

Approved eight-real-team contract. ESP8266, radio v5 and its 12-byte envelope remain unchanged for OTA.
The 4.2 contract continues to describe historical data and older equipment.
Firmware 4.6 retains this settings/radio policy. Its 14-bit IR format, optional
rule bit 6 / state bit 15 for repair, Lives-only rule bit 7 / state bit 16 for
unsafe capture, and 406 gameplay-start requirement supersede the clauses below; see
[the current protocol](protocol.md#ir-hits-and-scores).

## Compatibility boundary

- Firmware code 403 / version 4.3. New games require Main, each participant gun
  and both linked targets at 403 or later with the new policy advertised.
- Game controls use LGC3/LGA3: numeric magic version 3, a 21-byte command
  header, existing payload shapes and the unchanged 20-byte acknowledgement.
  Bytes 0..15 retain their 4.2 fields. Byte 16 is the caller's expected Main ID
  (1..9); bytes 17..20 are its nonzero expected Main generation u32. Payload
  begins at 21, followed by CRC32. Maximum frame is 148 bytes/payload 123.
  Every API gun and Main compares these fields before enqueue/dispatch and
  preserves them when forwarding. A stale intent is rejected, never rewritten
  to a newly selected Main. Local physical controls capture the same scope.
- Monitoring uses LGM4: numeric magic 4, 168-byte header, unchanged 96-byte
  records and 248-byte profile, and 4998-byte maximum including CRC32.
- IR uses payload version 2 in existing bits 18..19, including pairing. CRC-8,
  32-bit NEC frames, four-bit shot sequence, hit-delivery sequence and the
  120-ms physical floor are unchanged. Hit decoding restores IR version 2;
  version-1/legacy shots are not accepted as 4.3 hits. This adds no airtime.
- Gameplay hits also require the shooter in the current authoritative
  participant mask. An old/unregistered shooter cannot join by sending a shot.
- A 4.2 active round is never resumed under the new interpretation of team 0.
  Migration stops local legacy participation while preserving identity, kit,
  names, earned scores, lives and audio. It does not invent a global end/result.
  An unfinished legacy descriptor must be explicitly stopped before a new game.

## Teams and normalized policy

All IDs 0..7 are real teams. Equality of two known team IDs means friendly,
including 0. Team scores/lives aggregate by that ID; there are no singleton
SOLO sides. A missing/null team is unknown, never team 0.

Initial catalogue: 0 PINK `#ef60a6`; 1 RED `#ff0000`; 2 BLUE `#0000ff`;
3 GREEN `#00ff00`; 4 YELLOW `#ffff00`; 5 PURPLE `#800080`;
6 ORANGE `#ff8000`; 7 CYAN `#00ffff`. Preserve custom catalogues. Only the
untouched legacy SOLO/white or SOLO/gray `#8d8d94` default is migrated to PINK, with a new catalogue
revision. A custom name or colour never determines policy.

Exact normalized strings:

- `arena.teamPolicy`: `"all-teams"` or `"zero-is-solo"`.
- `meta.teamPolicy`: the descriptor-bound policy, or null for an unknown LGM4
  descriptor. LGM1/LGM2/LGM3 decode as `"zero-is-solo"`, never from colour/name.
- `setup`: `{known, busy, failed, errorCode, mask, requestId}`; unknown setup fields are
  null. Mask means pending participants while busy, unresolved participants
  after failure, and zero after success/idle.

The nine gun-ID/name slots, physical identities and `config/guns.json` remain
unchanged. Eight unique FFA teams limit one FFA selection to eight guns;
a ninth observed gun is not renumbered or hidden.

## LGM4 header changes

Only previously reserved/header-version bytes change:

| Offset | Field |
| --- | --- |
| 148 | Control version 3 |
| 151 bit 0 | Arena policy: 0 zero-is-solo, 1 all-teams |
| 151 bit 1 | Known descriptor policy: 0 zero-is-solo, 1 all-teams |
| 151 bit 2 | Setup state known |
| 151 bit 3 / bit 4 | Setup busy / failed |
| 151 bits 5..7 | Setup error code 0..7 |
| 162 u16 | Setup pending/failure mask, bits 0..8 only |
| 164 u32 | Exact setup request ID; zero only in idle/unknown state |

Without a descriptor, bit 1 is zero and `meta.teamPolicy` is null. Without
setup-known, busy/failed/error/mask are zero on the wire and null after decode.
Header 160 remains the immutable game participant mask. Record 80 remains the
local administration revision, also fencing team assignments below. Other
fields, lengths and CRCs retain their 4.2 definitions. Stored legacy results
may carry legacy policy independently of the current arena policy.

## Policy-bound game descriptor

Message 135 adds all-teams policy in bit 25; bit 24 remains ended, bits 26..31
are zero. Descriptor CRC input byte 11 becomes ended bit 0 / all-teams bit 1.
GM43 retains the 24-byte record at 680..703: byte 697 uses the same two flags,
and the existing CRC covers them. Identity, original participant mask, mode
and policy are immutable for a game ID. Terminal same-ID monotonicity remains.
New all-teams starts are not accepted with a legacy descriptor. Older 4.2
receivers already reject message 135 with bit 25 set.

New Game message 30 packs the Main-issued revision in bits 8..31; its low byte
is `0x81` start or `0x82` stop. This both rejects legacy 4.2 interpretation and
gives a start/stop revision that fences earlier lobby commands. Start establishes
the new clock's shared administration revision; stop advances the local revision
before preserving final state. Game IDs, clocks and scoring still survive Main
loss; ordinary timeout does not restart or erase a round.

## Revision-fenced mutations

Use the existing persisted 24-bit local administration revision for teams and
player state. It does not reset at game start/stop. Main allocates tickets above
both its persisted issued high-water and the freshest relevant applied revisions,
and persists the reservation before dispatch. An unchanged assignment is a true
no-op, not a flash write. Counter exhaustion fails closed, never wraps.

Existing player/global administration messages 122/123 and reports 124 require
policy marker bit 7 in each low flag byte. Their other action flags retain the
4.2 meaning. Legacy messages lacking that marker are ignored by 403; older 402
validation rejects the marker. Cheats/lights controls likewise use a ticket in
bits 8..31 and policy marker in the low byte, rather than unrevisioned legacy
values. The exact current match, Main MAC and Main generation remain mandatory.

| Radio ID | Value / metadata |
| --- | --- |
| 139 TeamAssign43 | revision24 << 8, low byte `0x80 | team`; other low bits zero |
| 140 TeamAck43 | revision24 << 8, low byte `0x80 | team | (status << 3)`; bit 6 zero |
| 141 SetupReport43 | mask bits 0..8, busy 9, failed 10, error code 11..13, request ID high 16 in 14..29, policy marker 31; bit 30 zero |

139/140 use session 0 in the lobby or the current match during play; term is
the captured Main generation. 141 uses request ID low 16 in session, Main generation in term,
and is accepted only from current Main. Peer API setup reports expire after
four seconds instead of pretending a lost Main completed its job.

Team ACK status: 0 applied, 1 wrong scope, 2 stale/conflicting revision,
3 storage failure, 4 busy; others invalid. Application acknowledgement follows
the guarded commit of team/confirmation and revision together. An exact duplicate
of an already committed assignment may be acknowledged without rewriting.
Message 84 remains diagnostic legacy traffic and never changes a 403 gun's team.
Single-player opcode 2 uses this same path, including hot current-match assignment.
It cannot reset ammunition, lives, points or timers.

## Main-owned FFA setup

Opcode 13 has global target zero and an 11-byte payload:

| Bytes | Field |
| --- | --- |
| 0..1 | Selected gun mask u16, bits 0..8, nonzero, at most eight bits |
| 2..10 | Desired team for gun IDs 1..9; selected values 0..7 must be unique; unselected bytes are 255 |

Expected revision is the catalogue revision. This is lobby-only. Preflight
requires every selected gun currently fresh/online, firmware 403, known applied
administration state and the current Main/generation settled. No offline promise
or best-effort skipped participant is called success. Catalogue changes, team
edits and Start are blocked while setup is busy; selected player administration
is serialized with the same revision allocator.

Main captures its ID, generation, catalogue revision, request ID and selection,
then records intent before dispatching one gun at a time. At most three sends
may repeat the same idempotent ticket; never issue a new ticket automatically
after an ambiguous reply. Progress is confirmed by bound persisted ACKs, not
radio delivery or optimistic UI. All deadlines, including preflight, fit within
20 seconds and never extend on duplicates. Existing fulfilled assignments need
no new writes. Main/catalogue change or interruption cancels the remaining queue.

Opcode 2 ACK revision is the per-gun administration ticket. Opcode 13 ACK
revision is its reserved ticket; the full request ID correlates recurring setup
status. Clients require `setup.requestId == ACK.requestId`, busy false, failed
false, mask zero, desired teams and the captured catalogue revision before
calling setup complete. Global Start/Stop ACK revision remains the match ID;
their ticket is radio metadata only. A verified no-op returns status 200/code 0
without journal writes; clients verify current teams. Status 202 means pending,
never already applied. Single-team no-op retains the current local revision.

Failure preserves already applied assignments, reports unresolved guns and
releases the busy gate at the deadline. No silent rollback or state erasure.
The UI shows actual applied teams and the partial error before an explicit retry.
Setup error codes: 0 none, 1 timeout, 2 Main/catalogue changed, 3 storage,
4 receiver rejection, 5 interrupted, 6 unavailable; 7 reserved/invalid.

### Small journal, unchanged EEPROM size

Use the unused final 20 gun bytes (748..767), inside the existing board-bound
A/B checkpoint. No new filesystem or larger EEPROM is necessary:

| Offset | Field |
| --- | --- |
| 748 | `SF43` tag, 4 bytes |
| 752 | Highest reserved Main-issued ticket u32, 24-bit/no-wrap |
| 756 | Current/last setup request ID u32 |
| 760 | Selected/unresolved mask u16 |
| 762 / 763 | Phase / setup error code u8 |
| 764 | CRC32 over 748..763 |

The captured catalogue/Main details need only live for the bounded operation;
there is no automatic restart/resume. A boot finding active intent marks it
interrupted, retaining the ticket and unresolved selection. Only job/ticket
changes write this record; heartbeats/progress polling do not. ST43 retains the
existing runtime checkpoint size and preserves applied revisions. AP43 retains
the profile dimensions/offsets. Never reuse retired bytes 194/200 or identity.

SF43 phase 4 is a one-time policy-migration marker, with no request/mask/error.
It stays pending until AP43, the owned Main's generation advance and phase 0
commit together. Interrupted migration therefore neither skips nor double-applies
the authority fence.

Policy migration must also invalidate in-flight 402 catalogue/config packets.
The minimal route is a one-time generation advance when the migrating gun owns
Main, persisted with AP43; no automatic replacement election occurs. A verified
self-OTA handoff must recognize exactly this authenticated migration generation
advance with matching job token/firmware, rather than treating arbitrary Main
changes as success. This needs Root's updater coordination before deployment.

## Historical records and verification

Existing history result version 1 and old LGM3 `/lg-result.bin` retain
zero-is-solo meaning. New result version 2 explicitly has
`teamPolicy: "all-teams"`; the outer bounded history file may remain version 1
with mixed records. Do not recolour, regroup or rewrite old winners/results.
Never capture current AP43 settings as if they belonged to an old ended round.

Regressions must cover team-0 friendly fire/aggregation, null-not-zero,
IR version isolation, old-control rejection, policy CRC/reboots, all eight
unique teams, offline preflight refusal, late/duplicate/reordered ACKs,
Main/catalogue changes, ticket reservation/power cuts, interrupted setup,
partial application without rollback, old 84 traffic and legacy history parity.
Hardware deployment and acceptance remain separate; no hardware, games,
provisioning, PIO or commits are part of this implementation task.
