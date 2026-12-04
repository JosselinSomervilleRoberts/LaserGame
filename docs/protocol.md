# Radio contract v5 update envelope / gun 4.23 and target 4.17

## Direct home OTA

170 is one exact24-byte, current-Main-only maintenance command. Bytes0..11 retain
the v5 envelope: session is laptop server port, value is nonzero24-bit job token,
term is captured Main generation. Extra bytes12..15 are private IPv4 octets,
16..19 exact image size4096..900000,20..21 role release u16,22..23 stopped-round
assertion0x4f54. Other lengths, public/arena endpoints and malformed ranges reject
in the receive callback; only the loop persists/stops IR and ESP-NOW/joins home.
The sender MAC and generation must match current Main. Targets retain owner,
sibling/full pairing token; an authenticated explicit stop assertion clears only
the old round reservation. A consumed token cannot re-enter after a failed pull.
Main paces bounded command copies, not image transfers; at most three jobs exist.
Before self-update, Main sends two paced existing frozen-lease claims so followers
retain its bounded180-second election hold while it flashes; no new heartbeat.
Images/manifest use the private password and bind role/ID/token/Main/generation.
Only exact full-MD5/size staging plus persisted87 token after reboot confirms
receipt. New jobs still need a fresh build probe; link delivery is not success.
No radio record grows past24 bytes or RX slot past32; no steady traffic changes.
Gun/target releases are independently423/417; gameplay compatibility floors stay412.
Standby followers block only election/probe ticks, not incoming authority.
Standby permits only a cached same-channel home reconnect; active descriptors/observed rounds retain
the channel fence. No packet, pin, IR, target or storage layout changes.


80/81 ArduinoOTA maintenance entry/reply and86 RelayUpdate are retired and ignored;
their IDs remain reserved. The separate maintenance AP/server is removed.
87 reboot receipts and89 token-bound
failures remain for direct OTA. Main's image cache/pull/dispatch transport is
removed; older boards use checked USB. Historical wire slots stay zero without
changing radio/IR/EEPROM lengths, IDs, gameplay floors or persistent-data readers.


## Current4.12 additions

Gun420 accepts a self-originated mature, strictly newer Main claim over a fresh
follower lease in the lobby. Former-Main kit reports cannot indefinitely prevent
that transition. Active-round freezes, bounded180-second OTA holds, stale/immature
claims and established-Main competition retain their existing guards. Read-only
target recovery preserves the mature tag and directly repairs stale authority,
using the existing three paced claim/154 pairs and five-second cooldown.
An explicit operator reaffirmation of the already-settled current Main re-arms
its two-second explicit announcement window without advancing generation or
writing configuration. This is not a handoff; frozen/unsettled/current-scope
guards still apply, and a different-Main selection retains the testing-Off barrier.

Optional171 request/172 reply are exact16-byte RAM-only team previews: RGB24 plus
operation8 in value, nonzero sequence16 in session, full pairing token32 in term,
and current owner gun boot32 in bytes12..15. Operations1 Set,2 Clear,3 Query.
Only the finalized live owner with its latest observed boot may request; Set is
lobby-only, not standby/testing. Query does not wake or persist. New sequences
are wrap-ordered; duplicate Set does not extend its three-second lifetime.
Normal accepted RGB148 and explicit idle-color Apply clear a preview. Guns renew
only an open menu's Set once per second, with three bounded copies per target.
No IR, packet/profile/storage size, steady healthy traffic or compatibility-floor
change. Target417 renders living game state steady on all nine LEDs, nonblocking
100-ms white death from its first visible frame, then black; lobby wheel remains.
Owner loss retains game/lights state rather than showing pairing lights.

Gun418 repairs missing target firmware/power with existing MainClaim/154 pairs,
three250-ms-paced pairs per burst and a five-second cooldown. Stable devices add
no traffic; gameplay, pending controls, HTTP writes and OTA fence recovery. No
busy command is replaced. Target416 replies to154 with its saved162 power receipt
without upgrading its owner/generation or writing flash. Late target health still
invalidates previous-boot observations; read-only repair restores fresh evidence.
Target416 ignores a retained death flag only in the lobby LED renderer. Lights-Off,
standby, test mode, active-game death and persisted game/pairing state are unchanged.

Control17 kind3 is gun-only (ID1–15); kind1 remains gun+fresh kit, kind2 target.
The same gun-only boundary applies to the physical two-second blue+black wake.
Gun423 renders the hold on an unlit LCD and consumes the completed chord until
both buttons release. Existing162 receipts retain their exact layout and scope.
An unconfirmed Main expectation is not a physical state: a same-ticket receipt
may replace that unknown placeholder, never a contradictory known receipt.
Lower tickets and stale/foreign scope still reject, and only an exact expected
value can finish a pending command. No presence or target power is inferred.
Gun/target actual power is separate from heartbeat liveness. Targets retain an
8-second link limit while a validated owner uses low-power2.5-second pings;
normal rates remain unchanged. STBY never means play-ready and does not repeat
pairing finalization. Ready LCD counts current ready kits; red exits ordinary
menus without Apply, while passcode red remains usable.

RGB is sent only after confirmed team selection and matching state echoes, not
from the menu draft. Targets retain last applied RGB in RAM through ordinary
disconnect/re-pairing. Explicit reset/idle-color Apply clears that display latch;
reboot starts with saved idle hue until fresh RGB. No color heartbeat writes,
factory-hue changes, new packets, longer IR or storage extension are introduced.
Played Main/gun/front/back require412. Select Main to bootstrap gunOnlyPower412
before receivers, with exact image/reboot/full-feed proof and unchanged reserve.

## Current 4.11 additions

Played Main/gun/front/back kits require411. IR14, pins, carrier, 68-ms commands,
80-ms fire floor and normal heartbeat rates are unchanged. Bootstrap only an
explicitly selected Main via `deviceTools411` before the original receivers.

Independent testing uses separate12-byte messages163 state,164 hit,165 hit ACK,
168 state ACK and169 state report. State carries ticket24<<8 plus flags, captured
Main generation in term and session0x5411. Flags are On bit0, decoder bits1–2,
repair3, unsafe4, Lives5 and initial-wake6. Off is zero. Reports use session
0x5410|MainID; ACKs echo value/term and put AckCode in session. Main paces claim/
state pairs at25ms within six seconds; active testing is announced every3s for
newly powered boards. Mode proof never refreshes presence or writes heartbeats.

Test hits carry the mode ticket and delivery sequence in value, generation in
term, shooter bits0–3/Main bits4–7 in session. Bit15 marks an unattributed hit
with shooter zero. Up to four copies80ms apart expire after600ms. Targets darken
for2s; valid shooters ACK and suppress duplicate sounds. No test event changes
competitive points, K/D, lives, ammo or shot ledgers. Unsafe envelopes still use
the selected decoder; invalid attribution never invents a shooter.

TM11 receipts occupy gun1116..1135/target96..115; CL11 idle-color receipts use
target116..135. Color command166/ACK167 uses session0x4311 and ticket24<<8|hue.
All are guarded board-bound checkpoints; unknown occupied records fail closed.
Reset commits unpair, testing Off, normal power and idle color together before
its receipt. Cached testing On stays dormant after boot and suppresses ordinary
pairing/IR until fresh current-Main state; starting a game requires known Off.
Blue OTA blinking overrides steady gun low-power indication, then restores it.
The target standby hotfix blanks its RGB strip on entry and refreshes black every
500ms, holds red/green levels and uses steady blue with the same OTA priority.
Sleeping paired targets use existing direct reports/discovery instead of relying
on a normal-power owner whose heartbeat rejects their different power echo.
No new packet, faster heartbeat or flash write is added. Automatic update standby
uses targeted commands only for targets; gun/Main power is never changed.
The gun standby hotfix validates Pong sender/challenge/match and stores each
peer's actual power separately from liveness. A different power bit no longer
marks a reachable target offline. Sleeping kits cannot play; finalization repair
does not repeat merely because a finalized target sleeps. LCD uses STBY/CONN/DECO.
Two target mode reports and an idle gun report every30s make the calculated quiet
kit budget684/min playing and398/min lobby, excluding shared Main/events/HTTP.

## Current 4.10 additions

The optional gun-only `metadataReconcile410` tier repairs update readiness with
three MainClaim/154 pairs, 250 ms between frames, in one existing command slot.
154 uses zero session/value/boot for read-only resync. Targets re-arm scoped
metadata/health; guns re-arm only the requesting current Main for zero-boot
queries. Ordinary boot-bound discovery stays quiet. There is no new packet,
steady traffic, fixed RAM, identity change or synthetic application ACK.

Played Main/gun/front/back kits require 410. IR14, decoder modes, packet/profile
limits and persistent identity sizes remain unchanged. Bootstrap only an
explicitly selected Main via `mainLease410`/`lowPowerControl410`; exact build,
reboot and fresh full feed precede receivers. Bounded plain 12-byte discovery/
OTA replies remain for old assembled boards, not old-game fallbacks.

Actual accepted Main Kit reports renew a ten-second lease. Returning cached
Mains listen first; idle candidates are paced 125 ms per ID after ten seconds
without Main. A stale higher saved counter requests a same-owner renewal via
read-only probe 159 (session 0x4e10), rather than immediately becoming Main.
MainClaim session 0x4c10 uses mature/busy/explicit flags 1/2/4. Active descriptors,
observed playing state and OTA freeze owner/generation. The observed-round fence
survives report expiry and clears only on validated current-Main terminal intent.
Explicit lobby handoff remains supported. RF partitions cannot guarantee one
global owner between unreachable established Mains.

Low-power command 160, persisted ACK 161 and state report 162 retain 12-byte frames.
Command/state session is 0x5010; value is ticket24<<8 plus On 0/1, term is captured
Main generation. Role and LP receipt commit together before ACK. The 20-byte
receipt uses target 76..95/gun 1096..1115; no heartbeat writes. Exact duplicates
do not replay writes. Main's fleet transaction is bounded to 6 seconds; unresolved
Off proofs remain visible and block selected Start. State reports do not refresh
presence, and stale Off reports cannot override the expected ticket.

LP disables target IR and all controlled target LEDs, plus gun backlight/audio/
laser. The gun's blue LED stays steadily on as a low-power indicator, including
during OTA; targets remain dark. Wi-Fi remains awake and OTA accessible. LP heartbeat is 2.5 seconds,
link deadline 8 seconds, Kit/presence 3 seconds and health 30 seconds. Target state
bit 20 carries actual LP; ordinary owner pings cannot clear it. Internal registry
capability bits 6/7 hold On/known without growing 48 records; wire capabilities stay
within 0..31. LGM5 record byte 3 bits 1/2 carry On/known, bit 0 remains kitControls49.
Unknown state is null, never Off. Start needs complete 410 kits with known Off.

## Current 4.9 additions

The `kitControls49` optional tier adds lobby reset157 and receipt158, retaining
12-byte v5 frames. Reset session is0x4b49; value is persisted revision24<<8 plus
idle display hue, term is captured Main generation. The receipt echoes exact
value/term and puts AckCode in session, only after guarded persistence. Gun
localRevision and targetKR49 fence duplicates/stale requests across reboot.
Factory sibling/identity/hue remain unchanged; unknown occupied reset storage
is not formatted. Exact duplicates do not clear a newly paired kit or write.
LGC4 operations15/16 and capability16 are described in [the API](api.md).
Before receiver updates, bootstrap only an explicitly selected Main and verify
its tier and fresh full feed. This tier does not change IR, quiet heartbeats
or steady radio traffic. Factory metadata now reads verified ESP8266 OTP,
independent of overridden interface MACs, and assembles either packet order.

`dispatchMemory49` is a gun-only HTTP/update capability, not a radio or IR
change. Compact scoped status, early release of TCP-copied producer storage
and a one-second dispatch admission fence avoid repeated full-status allocations
starving receiver updates. All memory reserves, authentication, journal and
reboot/build proofs remain. Bootstrap only an explicitly selected Main and
verify the capability/full feed before receivers. See [API recovery](api.md#update-recovery-controls).

The gun-only `healthScope49` hotfix preserves current-boot firmware/capabilities/
build observations when the first health packet follows an already-proven new
kit boot. Kit scope remains the gun boot fence; targets/legacy guns retain health
boot invalidation and old/duplicate health samples reject. This adds no radio
fields or traffic. Bootstrap only the explicitly selected Main before newer gun
receivers, and verify its fresh full feed and capability, not the409 label alone.

New starts require Main, participant guns and both targets at 409. The 4.8
player/team/wire/EEPROM limits below remain unchanged. Bootstrap only an
explicitly selected Main via `irTiming49`, with verified build/reboot/full-feed
recovery before receivers; a 409 label alone is not that capability.

Rules byte15 is now `irDecoder` (0–3); bytes24–31 remain zero. Default/legacy
zero is Standard. Target state bits18–19 carry it; the bounded state mask is
0xfffff. Pair record v2 retains its size and validates these bits; v1 migration
is unchanged. Mode3 is legal only with Lives + unsafe. Non-default decoder JSON
is optional; omission means zero. The 14-bit transmitted signal is unchanged.

| Decoder | Reception policy |
| --- | --- |
| 0 Standard | Nominal timing; CRC-5 and optional single hard-bit repair |
| 1 Adaptive | Standard first, then median data/footer mark bias bounded to ±160 µs; adjust marks/spaces, keep CRC |
| 2 Soft erasures | Standard first, then adaptive timing; at most two ambiguous data spaces, at most four candidates, one unique valid shot CRC |
| 3 Confirmed unsafe | Lives + unsafe; two identical shot-shaped raw words 40–200 ms apart, bound to owner/full pairing token/match |

Erasure recovery never stacks single hard-bit repair. Pairing remains Standard,
strict CRC with no repair. Complete envelope means exactly32/33 raw entries,
valid leader/data marks/footer and optional idle gap; repeat/overflow reject.
Unsafe bypasses CRC/attribution, not those envelope checks. Mode2 can retain up
to two uncertain spaces in unsafe reception, but not an uncertain mode bit.
Neither lost pulses nor carrier frequency can be reconstructed from this GPIO.
Confirmed mode adds no IR transmissions; isolated/slow shots intentionally miss.
Matching remote/noise envelopes and reflected own shots remain possible in unsafe.

The pinned library has only hash decoding enabled on targets; the application
reads one fresh immutable40-entry saved capture. No header search/noise-floor
mutation or general remote decoder sweep. A nine-pixel (~270-µs) LED write
normally uses a gap, with100-ms maximum deferral under continuous noise; this
can sacrifice a corrupt frame rather than freeze animation/network servicing.

Stats24 tag bit25 marks pending earned-credit delivery, without increasing the
24-byte frame. Bit24 retains shot knowledge. Settlement true→false at the same
observation revision is monotonic; delayed pending duplicates cannot undo it.
Credit16 is accepted only for original same-match participants and ACKs after
persistence. Final transmission settlement is bounded to12 seconds after play;
lobby mode changes never discard that match's credit. Missing settlement stays
unknown for results. Warning overlays occur only while playing, once per revision.

Default Start selects every online gun, not just ready guns, with explicit
applied mode/revision proofs and the existing persisted descriptor barrier.
Post-dispatch radio loss remains a visible partial/unknown failure requiring
explicit Stop; it is not an atomic RF guarantee. Terminal results freeze team
membership, wait14 seconds Score /2 Lives, then hold10 seconds with win/lose SD
cues. Unknown data cannot manufacture a winner or replay a cue after reboot.

Rollback: Apply Standard to current/default rules and finish pairing before
4.8 installation; old validators reject nonzero byte15. Preserve journals.

## Current 4.8 contract

15 players use IDs 1–15 directly; zero remains reserved. All 16 teams 0–15
are real, with unknown affiliation still null. Played kits require Main, gun
and both targets at 408. v5 discovery/OTA remains available for older boards;
their gameplay/profile formats below are historical, not current fallbacks.

IR is unchanged: 14 bits, mode/player/team-or-channel/CRC-5, 560-µs pulses,
38-kHz/33% carrier, a 68-ms command with at least 22.4-ms gap. Shot teams are
0–15; pairing channels remain 1–13. The 435 legal frames take 34.160–43.120 ms
before padding/gap. Default fire interval stays 120 ms, floor 80 ms. There is
no player-zero alias, shot sequence, repetition burst or longer IR frame.

Internal normalized radio hits use payload marker 3, player bits 0–3,
team 4–7, weapon bit 8, role-minus-one bit 9, channel 10–13, sequence 14–17,
marker 18–19. IR always normalizes sequence zero. This is not a 32-bit IR
receiver fallback. Target state uses team 12–15, repair 16 and unsafe 17;
unsafe remains Lives-only. Gun status uses team 13–16 and ammo 17–23.

Kit reports stay 24 bytes: status 24 bits, details 17, action countdown 13,
kit hue 4, two reply ages 3 each, sequence/token/boot 32 each. Only monitor
action/ages round upward (100/500 ms); gameplay timers do not. Scope 155 is
16 bytes: front/back IDs in session, full token, boot and sequence anchor.
Repeated or older scopes cannot rewind kit ordering. Forwarded metadata must
match the full token/boot/current target association. Old health boots and
duplicate/older samples cannot clear capabilities or refresh measurements.

Missing metadata ACKs receive eight paced copies then a five-second cooldown
and another bounded burst. ACKs end retries. Read-only resync 154 permits an
unknown boot and returns current scope/Main claim directly. This never holds
a gameplay/control slot or writes flash. Targets use independent reports until
their owner can actually relay, including during an older-owner upgrade.
Current metadata keeps its original 12-byte prefix plus a four-byte sender
boot nonce (16 bytes); rule summaries also include their full revision (20).
Legacy 12-byte metadata remains usable on legacy boots. Current mismatched or
missing nonces trigger read-only scope/health repair instead of changing state.
Capability generations and dataset revisions cannot move backward within a
boot; a proven restart clears only observations, not persisted configuration.
Heartbeat remains 500 ms playing / 1 s lobby, three-second expiry and 1 s
reconnect. No new steady polling, radio sleep, TX-power or active-channel scan.

LGC4/LGA4 retain 21/20-byte headers and 148-byte maximum commands. FFA is a
17-byte, 15-player `0x7fff` transaction with the same 20-second limit.
Setup report 156 is 16 bytes, retaining the full request ID/Main generation.
LGM5 retains a 168-byte header/96-byte records; its profile is 392 bytes and
maximum feed 5,910. LGB2 supports 15 records/260 bytes. Registry 48, RX 31 usable,
SDK TX peers six and at most four SDK sends/peer are separate bounds.

Gun EEPROM is 1,152 bytes, targets 256. Legacy bytes 0–767 keep their addresses;
AP48/KD48/SL48 append validated names/teams/score extensions. Gun 249 migrates
team/FF bits once inside that journal transaction. Legacy names/colours/K/D,
earned credits and factory-bound A/B checkpoints are preserved. Unknown banks
or suffixes require inspection, never formatting. Target pair-record v2 migrates
old state flags without erasing owner, sibling, token or round reservation.

Bootstrap an explicitly selected Main via `arena15V1`/`scopedTelemetryV2`, not
the version label. The first update of older assembled boards needs Main 1–9;
only after migration may Main 10–15 administer those boards. Full-feed recovery
requires 12,422 free bytes and a 6,166-byte block; the 6,000-byte reserve and
56-KiB gun DRAM limit are not relaxed. Legacy wire/history readers stay bounded
to their original capacities and semantics. New history records use version 3.

Quiet matched-kit budget remains about 680 packets/minute (392 lobby), plus
shared Main setup/descriptor traffic and real events/retries/AP/HTTP. These are
source-derived budgets, not measured range, interference or battery results.

## Historical 4.3–4.7 notes

All participants must use v5. Legacy v4 gameplay is rejected by packet size,
version and authority checks. The v5 envelope remains compatible with 4.0 OTA,
but new game starts require Main, gun and both targets at firmware code 407 or
later with the eight-real-team policy. New 4.7 games require 407 kits as described
below. 4.4 shortens IR to 14 bits; the 12-byte
radio envelope, canonical hit value and settings/EEPROM schema are unchanged.
Identities and score schema 4 are preserved. [The 4.3 contract](core-4.3-wire.md)
defines current controls/policy; [4.2 layouts](core-4.2-wire.md) remain historical.
4.5 adds optional IR repair in rule flag bit 6 and owner-bound target-state bit
15. The 14-bit transmitted IR and 12-byte radio sizes are unchanged. Older
targets cannot apply that state bit; complete kits must be updated before play.
4.6 adds Lives-only unsafe reception in rule bit 7 / target-state bit 16.
State messages now carry their current match in session. UnsafeHit46 (144)
contains only side 1/2, match and delivery sequence; no IR payload or shooter.
Targets discard pending hits on match changes. Guns accept these reports only
from their committed live kit, for their current Lives match with the option on.
The same scoped delivery acknowledgement/retry window applies. Unsafe capture
accepts any fresh nonempty raw burst, including failed decodes, repeats and
overflow; normal mode and pairing retain existing checks. Victim deaths count
without assigning attacker credit or points. Event rate is capped at one per
600 ms per target. New 4.6 games require complete 406 kits; do not label this
extension 405 merely because the underlying 12-byte envelope is unchanged.

## 4.7 breaking gameplay boundary

Every participating gun and both targets must run 407 before play. There are no
4.6 gameplay transmit fallbacks. Existing 12-byte v5 discovery, capabilities,
firmware, authority and OTA messages remain so assembled old boards can still
be found and updated. Persistent identities, pairings, profiles and history are
preserved; their readers are data migration, not gameplay compatibility.

Heartbeat is 500 ms while playing, 1,000 ms in the lobby. An unanswered challenge
repairs at 150 ms initially, then 500 ms; the link deadline remains three seconds.
Ping/Pong carry match plus state17 with marker bit 30 in term. A zero/invalid
marker is not accepted as a 4.7 heartbeat. State changes force an immediate ping;
its exact echoed state/match/challenge replaces the separate State message.
Pairing still requires persisted prepare/finalize replies, not a heartbeat.

New packed messages use numeric envelope version 5 and exact lengths:

| ID | Length | Payload after message/version/match (bytes 0–3) |
| --- | --- | --- |
| 145 Stats | 24 | points i32; kills/deaths u16; shots u32; shot revision24 + known bit24; observation revision u32 |
| 146 Credit | 16 | cumulative enemy/friendly kills u16; earned points i32; earned revision u16; shooter ID u8; zero u8 |
| 147 Credit ACK | 12 | victim/shooter u8, revision u16; CRC32 of the exact 16-byte credit message |
| 148 RGB / 149 RGB ACK | 16 | match field is colour sequence u16; RGB24 + zero high byte; pairing token u32; gun boot nonce u32 |

The stats observation revision is twice (shot revision + kills + deaths + all
given/received earned revisions), plus one while shot knowledge is unknown.
These persisted counters are monotonic within the match; old/conflicting reports
cannot restore stale points/K/D/accuracy. Stats are one atomic frame: changed
combat state immediately (100-ms cap), changed shots at one second, otherwise
two seconds. They do not award points or write flash at the observer.

Credit combines K/D and points; ACK follows the receiver's guarded commit.
Valid duplicates ACK without another flash write. Once acknowledged there is no
periodic credit resend; new revision or peer reconnection invalidates the ACK.
RGB ACK echoes colour, sequence, full pairing token and boot nonce; target
reconnection invalidates cached delivery. Both use bounded retries and cooldown,
without blocking gameplay forever. Invalid/foreign/stale ACKs cannot clear them.

Callbacks validate/copy only into the 31-usable-slot RX queue. Its records are
bounded to 32 bytes, no allocation. Normal controls/OTA remain 12 bytes; only
the listed 16/24-byte message IDs accept extra bytes. Legacy separate score,
K/D/shots/RGB transmissions and 32-bit NEC reception are removed. Internal
canonical radio hit values remain unchanged; transmitted IR is still IR14.
Select Main explicitly once to bootstrap efficientReportsV1 before receivers.
No new API monitor layout is required: Main expands reports into existing LGM4.
The scoped-telemetry hotfix below also requires Main's `scopedTelemetryV1`
decoder; a 407 version label alone does not establish that capability.
The 4.3–4.6 migration/format notes below are historical; this boundary supersedes
their heartbeat, separate state/RGB/score reports and 32-bit IR reception.

### Scoped telemetry hotfix

Heartbeat rates and the three-second application-link deadline are unchanged.
One 750-ms gun summary replaces gun presence/action and paired-target presence.
It contains gun status, action state/countdown, front/back IDs, kit base hue,
each target's last-reply age rounded up to 250 ms, and the gun boot nonce.
Only fresh finalized links are represented. Forwarding never extends a target's
last-reply timestamp; missing targets remain unknown/offline independently.
Unpaired, unfinished or owner-offline targets still announce themselves.

| ID | Length | Fields |
| --- | --- | --- |
| 150 Kit | 24 | match; gun status u32; gun details u32; action milliseconds u32; front/back IDs u8, base-hue index u8 (0–7), two four-bit reply ages (0–12); gun boot nonce u32 |
| 151 Health | 24 | session zero for direct reports, target ID for relays; RX/drops u16; heap/gap u16; uptime seconds u32; measured board boot nonce u32; zero for direct reports or owner gun boot nonce u32 |
| 152 Metadata ACK | 16 | original message ID in session; exact frame CRC32; reporting sender boot nonce; acknowledging gun boot nonce u32 |
| 153 Target metadata | 24 | target ID in session; full pairing token u32; gun boot nonce u32; original 12-byte metadata packet |
| 154 Metadata resync | 12 | zero session/value; addressed reporting sender's current boot nonce in term |

Health is sampled every ten seconds. Paired targets unicast it to their owner,
which relays it; health cannot create or refresh presence. Its measurements expire
after twelve seconds and also require fresh device status. Older direct reports
retain their four-second measurement deadline. Stats and revisioned clocks stay
separate atomic reports at their existing two-second/one-second quiet cadences.

Capabilities, firmware/job/factory metadata, Main claims, rule summaries,
dataset revisions and administration revisions send on boot/change/reconnect.
An exact-byte/both-boots/recipient ACK stops transmission. Repair is at most eight
copies, at least 250 ms apart, then stops until a change or reconnect; it never
replays controls or writes flash. Message 154 requests resync
only for the addressed sender's current boot nonce, on discovery/restart.
Paired targets send metadata only to their gun. The gun caches only its two
targets' five metadata types and relays them with the same ACK bounds.
Cached capabilities/rules require fresh status and are invalidated on restart.
Factory metadata is acknowledged complete only after its CRC-checked second part.

Calculated quiet match budget per gun/front/back kit after synchronization:
480 heartbeat requests/replies, 80 kit summaries, 60 clocks, 30 stats,
6 gun health and 24 target health/relay packets: **680 packets/minute**.
Unchanged metadata/RGB/credit add zero after ACKs. Lobby budget is about 392,
including 12 sibling handoffs, when retained match statistics are reported.
These exclude shared Main setup/descriptor traffic, startup/change repairs, combat/control events, MAC retries,
AP beacons and HTTP. They are budgets, not measured RF or battery results.

Images advertise `scopedTelemetryV1`. An explicitly selected older Main is
bootstrapped first and must confirm that decoder plus fresh full-feed recovery
before receivers. Never infer support from 407, add an unselected Main, or
change the API/profile/EEPROM layouts to carry these local report scopes.

Guns: station MAC 32:32:32:32:32:01..09.
Targets: 32:32:32:32:50:01..fe. Sibling IDs are reciprocal, opposite positions,
with the same kit base hue. Both targets communicate directly with their gun.

## First install and migration

Install the normal gun image and both normal target images by checked USB
before playing v5. Use `scripts/flash_checked.py` with `--role gun` or
`--role target`. Follow [the upload procedure](maintenance.md); initializers
are not updates. The check preserves IDs, sibling associations, rules and audio
mapping, verifies configuration in the bootloader, then observes one normal boot
without reopening serial. An incompatible legacy gun round is stopped only on
its first migration. Corrupt current records require validated recovery, not
automatic reprovisioning. Successful flashing is separate from a completed
pairing transaction and live gameplay acceptance.
When crossing the policy boundary, explicitly select Main with the receivers.
The batch upgrades Main first and verifies its full feed before continuing the
original receiver selection. Its one-time generation advance fences old packets;
accept it only with verified same-host/job-token/firmware recovery. Complete each
gun/front/back kit before playing. For 4.3 to 4.4, update targets first, then
guns, Main last: 4.4 targets accept 4.3 payload-version-2 IR during rollout,
but old targets cannot decode 14-bit IR. This IR-only change does not advance
the controller generation or reset identity, pairing, scores or settings.
For 4.5, explicitly include an older Main to bootstrap the retained TCP image
streamer first, verify its full feed, then update the selected receivers. No
generation advance is needed for this update. Do not start until all members
of each participating kit report 405 and confirmed settings.

## Envelope and channel

Twelve bytes, little-endian:

| Bytes | Field |
| --- | --- |
| 0 | Message |
| 1 | Version 5 |
| 2..3 | Match ID |
| 4..7 | Value |
| 8..11 | Main generation for administrative traffic; type-specific peer metadata |

Receive callbacks only validate size/copy into a bounded queue. The main loop
checks sender/version/ranges and handles LCD, flash and replies.
ESP8266 Wi-Fi and ESP-NOW share one channel. Idle discovery follows known Main
or configured home Wi-Fi; the last channel is cached, initial fallback 1.
Active rounds do not scan/retune for home networking.
4.6 remembers Main's successfully connected home BSSID/channel in gun bytes
32..47, protected by the existing board-bound journal. Unchanged connections
never write; unknown occupied bytes are preserved. Reboot/runtime reconnects
use only a known AP on the current arena channel, with DHCP reset, a 15-second
association deadline and 20-second retries. Idle scans expire after eight seconds.
The first lobby connection seeds the cache; a moved router channel still needs
an explicit game stop before discovery/retuning. Followers do not join home Wi-Fi.
After an idle Wi-Fi scan, the physical channel is restored even if the cached
channel number did not change or no known network was found.

AP+STA guns use ESP-NOW CONTROLLER self-role. The pinned ESP8266 SDK sends
COMBO/SLAVE traffic from the AP MAC in that mode; targets correctly reject that
foreign sender even when radio delivery is acknowledged. Targets remain STA-only
with COMBO self-role. Peer roles and packet layout are unchanged.

Home API clients discover the advertised `_lasergame._tcp` service; discovery
does not elect Main or change the game channel. Android routes API sockets
through the selected Wi-Fi network and validates its private subnet endpoint,
leaving cellular routing unchanged. This uses the same HTTP API and v5 radio
contract, not a separate phone-specific game protocol.

Main is an explicit persisted (gun ID, generation) claim. Higher generation
wins; higher ID breaks equal-generation ties. USB monitoring and the physical
passcode can claim Main. Controls require the selected Main's MAC and current
generation. No automatic replacement is elected during a round. Radio
partitions cannot provide a strong global single-Main guarantee.
LGC3 also carries the caller's expected Main ID and generation. API guns preserve
that expectation through queues/forwarding; a stale request cannot become a
command for a newly selected Main.

## Pairing

Pairing shots carry the channel in the CRC-protected IR payload. Shoot either
ready target; a rear forwards intent through its fixed front sibling.
Unprepared candidates expire after ten seconds. Both direct links validate
reciprocal IDs/base hue and return fresh challenges, then run the persisted
transaction below. Its nonzero token is in `term`, correlated with the sender
gun—not a Main generation.

| Message 17 value | Gun → both targets | Target → gun |
| --- | --- | --- |
| 1 / 2 | Prepare token | Persist prepared record, then echo 2 |
| 3 / 4 | Commit preparation | Persist commit-ready record, then echo 4 |
| 5 / 6 | Finalize | Persist new owner/finalized record, then echo 6 |

Only after both echoes 4 does the gun save its kit/token, before sending phase 5.
Only after both echoes 6 is the kit ready to play. A heartbeat or one successful
target cannot make it ready. Before the gun commits, a failed replacement
retains its previous complete cache. After commit, lost finalization/reboots
resume the same saved token; timeouts do not silently split a prepared kit.

Message 3 front→back carries requested gun ID in the low byte, the canonical
rollback owner in the next byte and its previous target state in `term`.
Rear→front IR intent carries only the requested gun ID, with `term=0`.
The fixed front remains the sibling-association source during an interrupted
handoff. Neither direction can select a different sibling.

Heartbeat 300 ms; link offline at three seconds; reconnect every second.
Steady links exchange Ping/Pong, not a repeated persisted-finalization exchange.
Only incomplete pairing repeats phases; a returning target clears its old live
confirmation and must prove finalization again. State changes send immediately,
with two repairs 300 ms apart, then a one-second refresh. RGB changes/reconnects
send immediately with two 100-ms repairs, then refresh every five seconds. RGB's
freshness key keeps the whole 32-bit pairing token and both peer-presence bits.
The sibling handoff remains one second while pending, five seconds while idle
and finalized, and is suppressed in a reserved round. No IR, ACK, identity or
wire-size change is required. The steady host simulator emits 466 link/state/
handoff packets per 30 seconds versus roughly 1,030 for the previous path.
After five seconds without the owner an idle target is available for deliberate
pairing, but its saved owner is retained. A returning owner is accepted unless
another pairing succeeded. Active-round reservations survive target reboot;
ordinary timeout does not erase ownership or saved game state. Explicit Disconnect sends
Unpair and clears only the gun's kit association/local participation.

## IR, hits and scores

4.4 IR is 14-bit NEC-like, MSB-first, one data frame and no repeats:

```text
payload9 = (mode << 8) | (player << 4) | team_or_channel
frame14  = (payload9 << 5) | crc5(payload9)
```

Mode 0 is a shot (team 0–7); mode 1 is pairing (channel 1–13).
Both carry player ID 1–9. Unused nibble values are rejected before use.
There are no transmitted role, weapon, marker, version or shot-sequence fields.
CRC-5 uses `x^5+x^4+x^2+1` (lower polynomial bits `0x15`), initial zero,
no reflection/final XOR, over exactly the nine payload bits from bit 8 to bit 0.
For each bit: feedback = CRC bit 4 XOR payload bit; shift CRC left, mask to five
bits, then XOR 0x15 if feedback is one. It is not a CRC over padded bytes.
Exhaustive tests over all 512 payloads show minimum distance 4: every one-, two-
and three-bit error, and every burst spanning at most five bits, is detected.
Four polynomials tie for this protection; 0x15 is one of them. CRC detects errors,
not forgery or guaranteed delivery. Some four-bit errors can pass.

4.5 introduced strict factory defaults. Current new factory rules/presets enable
`irCorrection`; existing saved choices and historical records are unchanged. A target
first tries strict decoding, then the fourteen single-bit neighbours. HD4
makes a single-bit repair unique; all two-bit corruptions remain rejected.
Three or more errors can miscorrect to another player/team. Only shot candidates
may be repaired, never pairing. This is not an acknowledgement toggle: IR has
no acknowledgements, and the demodulating receiver cannot measure carrier frequency.
Radio hit acknowledgements remain enabled to heal ordinary ESP-NOW loss.

Pinned IRremoteESP8266 2.8.6's default decoder expects 32-bit NEC and reports
short custom frames as UNKNOWN. Its `decodeNEC` is private in production, so
the adapter decodes exactly 14 bits with the library's public mark/space
matchers and pinned NEC constants, checking header/footer and gap. 4.5 uses 35%
timing tolerance with zero mark excess for these explicit nominal pulses. The
optional captured gap is checked against the receiver's 15-ms capture timeout
with tolerance, not a longer sender-only gap. Noise after a clean gap does not
invalidate an otherwise complete frame. Overflow,
repeats, invalid timing, unrepairable CRC and field values are rejected. No capture may
reuse the previous raw buffer.
Carrier remains 38 kHz / 33% duty on the original pins, with no repeat bursts.
Permitted 14-bit data frames last 34.16–40.88 ms including leader/footer,
and the explicit generic sender pads the command to 68 ms while retaining the
full 22.4-ms minimum gap. Even an all-one 14-bit frame fits (45.36+22.4 ms).
The configurable fire floor is 80 ms, leaving 12 ms to service networking/audio.
The default and existing saved intervals stay 120 ms. Individual pulses remain
560 µs. Shorter capture is not a measured improvement in physical range.
`make test-ir-library` tests real send/decode, ±10% synthetic pulse distortion,
bit substitutions, wrong lengths, repeats and migration; hardware still needs
the [controlled range test](bench-tests.md#ir44-range-comparison).

During rollout only, targets also accept 4.3's 32-bit NEC/NEC-like frame:
`(payload20 << 12) | (crc8 << 4) | A`, version 2, CRC-8 polynomial 0x07
over three little-endian payload bytes. Version 1 and `...866` remain rejected.
The same 32-bit representation remains internal to radio hits: decoded IR14
maps shot to weapon 1 / pairing to weapon 0, role 1 and sequence 0. Legacy IR
preserves its fields. Hit values replace the canonical high version bits with
side 1/2; receivers restore version 2 before CRC validation. A separate 8-bit delivery sequence is
in `term`; ACK echoes both value and sequence. Four attempts at 80 ms expire
after 500 ms. Dedup suppresses same-shooter/front-back duplicates for 600 ms.
Without an IR sequence, another genuine hit from that shooter inside this window
is also suppressed, including after very fast respawn or admin revive. The default
8-second respawn is longer than this window. Legacy 4.3 shots keep per-sequence
dedup. Respawn retains 200-ms protection; different shooters remain independent.
This repairs ordinary loss, not guaranteed delivery or cryptographic replay.
Gameplay also requires the shooter in the current authoritative participant
mask; sending a shot cannot add a new player to an ongoing game.

Victims accumulate signed earned points per shooter with monotonic revisions;
later reports heal loss, duplicates/reordering cannot add awards. Every accepted
IR hit is lethal. Front/back kill awards and victim death points are configurable;
defaults are +100/+100 and −50/−50. Friendly kills earn −50; victim side death
points still apply. Rule edits affect future accepted events only. Legacy
death-credit counters retain K/D, not pricing or confirmation audio.
Score EEPROM schema stays 4 at byte 230, independent of radio version.
All team IDs 0–7 are real teams, including PINK/team 0. Equal known IDs mean
friendly, regardless of RGB; null/unknown affiliation is never substituted as 0.

Running guns publish remaining time for their match. A restarted participant
recovers from a live same-match gun. Main-authorized adjustments carry a new
epoch and global administration revision; peer clock reports include them, so
old reports cannot undo an extension or resume/pause change.
No surviving clock means unknown countdown, not a new full-duration round.
Local rules/lives/scores continue without Main or a monitor. Global pause freezes
the arena clock; individual pause/disable freezes actions, not that clock.
Admin kill/revive does not award competitive K/D or points. Message 46 and
legacy HP/base-return gameplay are retired, not reinterpreted as 4.3 actions.

Score mode is timed and always uses unlimited respawns. 4.5 normalizes older
finite runtime budgets without changing scores/rules, and schedules the normal
respawn delay if an old dead/out checkpoint had no timer. Only Lives decrements
the finite budget or displays OUT. Lives mode is finite and untimed by default. Game descriptors
have a stable 64-bit ID, original participant mask, immutable team policy and explicit terminal flag.
Main/source changes preserve the ID. Unknown/offline/disabled participants never
imply game end; Lives completion requires known side states. See the exact
completion, administration and persistence rules in [the 4.3 contract](core-4.3-wire.md).
A legacy active round is stopped locally on migration, not reinterpreted or
given an invented global result. Finish its descriptor explicitly before a new
game. Old saved results retain their original policy, names, colours and winners.

Free-for-all setup is a lobby transaction, not a special team ID: Main assigns
unique teams to at most eight selected fresh guns. It reserves revision tickets,
confirms persisted ACKs, reports exact request ID/progress, and finishes or fails
within 20 seconds. Partial failure retains applied teams without rollback.

## Bounded game start (4.4)

Main persists one new descriptor and ticket before dispatch. Every selected gun
must return message 137 with that descriptor ID/session and Main generation
after its own guarded commit. Main sends four direct descriptor parts, paced
at 60 ms, and repeats only for missing acknowledgements. Duplicates never extend
the ten-second transaction deadline. All selected kits/settings are rechecked
before any Start; a late preparation leaves at least two seconds for delivery
and application reports, otherwise it fails without releasing Start.

Once prepared, Start uses the same message 30, session and ticket. Initial
sends are spaced 25 ms; a gun is retried no faster than 250 ms. Fresh playing
reports with the captured match and applied revision prove success, not radio
delivery. Failed storage cannot publish a successful playing state. Expiry
names unresolved guns and stops sends. A new round with no Start dispatched is
terminalized without a fabricated result; partial/uncertain starts retain actual
play and require explicit Stop. Main reboot never replays a start automatically.

Stop cancels the transaction and reaches all original participants, including
idle prepared guns. Those guns commit the terminal descriptor and newer local
revision together without resetting scores/lives. Late Start is then rejected.
An idle abandoned preparation may accept a new current-Main descriptor; active
rounds and terminal same-ID records still cannot be overwritten/resurrected.

## Messages

| IDs | Meaning |
| --- | --- |
| 1 / 15, 2, 3 | Front/rear candidate, acceptance, sibling invitation |
| 4 / 8, 7 | Saved owner reconnect/probe reply, probe |
| 5 / 6 | Nonzero challenge / exact fresh echo |
| 10 / 18 | Hit / acknowledgement |
| 16 / 17 | Complete target state / token-correlated prepare, commit, finalize and echoes |
| 30 | Revision-ticketed start/stop: low byte 0x81 / 0x82; current match |
| 40..43 / 46 | Retired legacy per-rule/base-return controls; ignored by 4.3 guns |
| 44 / 45 | Lights rule / explicit lights control |
| 50 | Explicit unpair |
| 70..77 | Presence, points, K/D, cumulative credit, RX/drops, resources, uptime, capabilities |
| 78 / 79 | Remaining milliseconds + epoch/admin revision / firmware code (404 for 4.4) |
| 82 / 83 / 84 | Main claim / legacy rule snapshot / diagnostic legacy team traffic; 84 cannot mutate a 403 gun |
| 85 | Retired unscoped game forwarding; ignored for current writes |
| 86 / 87 | Main relay request / post-flash job result |
| 88 | Optional storage-write audit: value=caller address, session=byte count; term=flash address low 24 bits, operation 24..27, setup phase 28..29, result 30..31. Not gameplay or authority |
| 89 | Receiver-reported failed transfer: job token in value, signed library error in term. Only the current sender/token/active job can fail a relay |
| 90..101 | Names/teams/rules begin, chunk, CRC commit and persisted ACK; 101 also requests a dataset with session zero |
| 102 / 103 | Signed earned credit / accepted-hit notice; notice alone drives confirmation audio |
| 104..109 | Dataset revisions / authoritative clock adjustment / gun details / owner-bound target RGB |
| 110..114 | Bounded command forwarding and full-request revision/ACK replies |
| 115 / 116 | Main-authorized cheats / explicit kit disconnect, revision/policy fenced |
| 117 / 118 | CRC-correlated factory MAC / sibling-position metadata |
| 119..121 | Completed shots report / request / source-bound reply |
| 122..124 | Main-authorized player/global admin state and reports; policy marker bit 7 |
| 125 / 129..132 | Saved-default revision / bounded default-rule transaction |
| 133..138 | Stable game descriptor begin/chunks/CRC/ACK/request, including terminal/policy flags |
| 139 / 140 / 141 | Revision-fenced team assignment / persisted ACK / setup request-ID/progress report |
| 142 / 143 | Optional read-only gun build reply / Main-scoped identity probe |
| 144 | Unattributed unsafe IR burst from the owned target; value side 1/2, session match, term delivery sequence |

Target state: hue bits 0..7; team-chosen/alive/playing/lights bits 8..11;
team ID bits 12..14; optional IR repair bit 15 (4.5), unsafe IR bit 16 (4.6). Gun telemetry: hue 0..7, front/back 8/9, playing/alive/lights
10..12, team 13..15, ammo 16..23, remaining respawns 24..31.
Target telemetry: base hue 0..7, linked 8, rear 9, paired 10, finalized 11,
gun ID 16..23. Finalized means the persisted pairing phase is 3.
Gun front/back flags require finalized application commits as well as fresh
links. Target link presence alone does not prove that the complete kit is ready.
Message 83 retains the legacy numeric-rule status word; its retired base-return
fields are not active configuration. Complete revisioned settings use datasets.
These report flags are not administrative authority.
Target capabilities carry the device's known Main ID in `session` and generation in
`term`; dispatch waits for fresh settled matching reports. Older v5 capability
reports without that metadata use a two-second online settlement interval.

Telemetry is paced, not replicated to every gun by unicast. Presence and
measurements expire after four seconds. Registry limit 40, RX queue 31 usable
entries, registered TX peers at most six (an LRU transmit cache, not a fleet
limit). Keep at most four outstanding sends per peer. Busy peers cannot be
evicted until their SDK callbacks complete; missing callbacks release admission
after 1,500 ms with wrap-safe timers. Application ACKs/retries still establish
success. RAM-only Device/metadata fields are aligned without changing wire
formats; missing data is unknown, never a fake zero. The registry supports 36
total devices, but the player mask/profile/IR IDs still support nine guns, not
12 player kits. Larger player capacity requires an explicit protocol change.
The scoped-telemetry hotfix above supersedes periodic metadata and diagnostics.
Earlier 4.7 builds repeated immutable metadata every five seconds during their
first 20 seconds, then every 30 seconds. No telemetry path writes flash.

`power_policy.h` owns the target strip cap (180/255) and gun AP beacon interval
(250 ms, previously 100). Hues, animations, network access and radio output power
are unchanged; the strip is intentionally less bright. Radios remain awake for
IR/game replies. Packet-count and PWM reductions are not measured battery life
or RF-range acceptance; follow the bench checklist.

Build probes are requested only for update preflight/verification, not broadcast
heartbeats. 143 uses session zero, a nonzero u16 nonce in value, and current Main
generation in term. A gun or 4.4 target accepts only its current Main, replying with 142:
nonce in session and the first eight MD5 bytes packed into value/term. Main binds
sender, nonce, firmware and generation, expires probes after three seconds, and
does not refresh presence from these replies. Unknown builds never skip; full
MD5 still verifies the authenticated image. Older peers safely ignore both IDs.
Main probes targets one at a time via the selected-target build API. Target
identity storage is one bounded slot, not a per-ID array. Version/fingerprint
matches are required to skip OTA; a version label alone is never sufficient.

Relay capability is bit 3 of message 77. Requests pin Main, channel, receiver,
role image and 24-bit job token. Receivers stop local gameplay/ESP-NOW, pull from
Main's AP at unique addresses .20..51 and report after verified flash/reboot.
Main caches images and updates last after its initial pre-4.3→4.3 bootstrap. The
existing 32-address pool is allocated against associated clients, cached ARP
and known failed jobs; unknown occupancy or a full AP refuses dispatch.
Failed/interrupted jobs do not auto-repeat. A safe receiver failure can resume
old radio/API firmware once and report message 89; unsafe faults stay blocked.
Each of the three dispatch attempts first sends Main's ID/generation directly
to the receiver, then its bound job after 125 ms. Broadcast discovery alone is
not enough to assume that a newly powered/scanning receiver knows Main.
HTTP image operations retain password authentication. ESP-NOW is unencrypted
and MACs are spoofable: use a trusted local arena, not an internet service.
