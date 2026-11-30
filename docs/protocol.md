# Radio contract v5 / firmware 4.3

All participants must use v5. Legacy v4 gameplay is rejected by packet size,
version and authority checks. The v5 envelope remains compatible with 4.0 OTA,
but new game starts require Main, gun and both targets at firmware code 403 or
later with the new team policy. IR uses payload version 2 and rejects older
shots, while keeping the same 32-bit CRC/sequence frame and airtime.
Identities and score schema 4 are preserved. [The 4.3 contract](core-4.3-wire.md)
defines current controls/policy; [4.2 layouts](core-4.2-wire.md) remain historical.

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
gun/front/back kit before pairing or playing with IR version 2.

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
After five seconds without the owner an idle target is available for deliberate
pairing, but its saved owner is retained. A returning owner is accepted unless
another pairing succeeded. Active-round reservations survive target reboot;
ordinary timeout does not erase ownership or saved game state. Explicit Disconnect sends
Unpair and clears only the gun's kit association/local participation.

## IR, hits and scores

IR is 32-bit NEC/NEC-like, no repeat frames: `(payload20 << 12) | (crc8 << 4) | A`.
Payload bits: player 0..3, team 4..6, secondary role 7, weapon 8..9,
pairing channel 10..13, shot sequence 14..17, version 2 in 18..19.
CRC-8 uses polynomial 0x07, initial zero, over three little-endian payload bytes.
Player is 1..9, team 0..7, role 1/2 and weapon 0..3; pairing uses channel 1..13,
game shots channel zero. Version-1 and `...866` words, bad CRCs and repeats are rejected.

Hit radio values replace IR's fixed high version bits with side 1/2; receivers
restore version 2 before CRC validation. A separate 8-bit delivery sequence is
in `term`; ACK echoes both value and sequence. Four attempts at 80 ms expire
after 500 ms. Shooter/shot sequence dedup suppresses front/back duplicates for
600 ms, below the 1.92 s minimum sequence reuse time at the 120-ms fire floor. Respawn retains
200-ms protection; ordinary distinct fast hits have no extra damage cooldown.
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

Score mode is timed; Lives mode is finite and untimed by default. Game descriptors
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
| 78 / 79 | Remaining milliseconds + epoch/admin revision / firmware code (403 for 4.3) |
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

Target state: hue bits 0..7; team-chosen/alive/playing/lights bits 8..11;
team ID bits 12..14. Gun telemetry: hue 0..7, front/back 8/9, playing/alive/lights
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
entries, registered TX peers 16. Missing data is unknown, never a fake zero.

Build probes are requested only for update preflight/verification, not broadcast
heartbeats. 143 uses session zero, a nonzero u16 nonce in value, and current Main
generation in term. A gun accepts only its current Main, replying with 142:
nonce in session and the first eight MD5 bytes packed into value/term. Main binds
sender, nonce, firmware and generation, expires probes after three seconds, and
does not refresh presence from these replies. Unknown builds never skip; full
MD5 still verifies the authenticated image. Older peers safely ignore both IDs.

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
