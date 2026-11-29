# Radio contract v5 / firmware 4.0

All participants must use v5. Legacy v4 gameplay is rejected by packet size,
version and authority checks. EEPROM identities and score schema 4 are preserved.

Guns: station MAC 32:32:32:32:32:01..09.
Targets: 32:32:32:32:50:01..fe. Sibling IDs are reciprocal, opposite positions,
with the same kit base hue. Both targets communicate directly with their gun.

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

## Pairing

Pairing shots advertise the channel in the unused IR top nibble. Shoot either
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
ordinary timeout does not erase ownership or health. Explicit Disconnect sends
Unpair and clears only the gun's kit association/local participation.

## IR, hits and scores

IR is 32-bit NEC/NEC-like, no repeat frames:
`0xCPWRT866`: channel C only for pairing (weapon 0); player P 1..9;
weapon W 0..3 (only pistol 1 enabled); role R 1..2; logical team T 0..7.
Team zero is free-for-all; color is independent.

Hits include target position and an 8-bit event sequence. Four attempts at
80 ms, expiry 500 ms; acknowledgements and sequence deduplication suppress
repeats. Shared 200 ms immunity suppresses front/rear duplicate damage.
This repairs ordinary loss, not guaranteed delivery or cryptographic replay.

Victims accumulate enemy/friendly death credit per shooter. Shooters consume
monotonic cumulative counters per victim/match: loss heals on a later report;
duplicates/reordering cannot add kills. Enemy kill +100; friendly kill −50;
enemy death −50; friendly death 0. A new match resets scores; recovery does not.
Score EEPROM schema stays 4 at byte 230, independent of radio version.

Running guns publish remaining time for their match. A restarted participant
recovers from a live same-match gun and never extends a known countdown.
No surviving clock means unknown countdown, not a new full-duration round.
Local rules/health/scores continue without Main or a monitor.

Base return is message 46, value expected used returns + 1 (1..255), with the
current match and Main-authority generation. It is explicit: a dead/out
participant with both finalized links,
a known round clock and an unused permitted return can restore health/ammo/
respawns once. It increments the used-return counter, not the clock or score.
Ordinary reboot and stale/foreign-round commands cannot perform a base return.

## Messages

| IDs | Meaning |
| --- | --- |
| 1 / 15, 2, 3 | Front/rear candidate, acceptance, sibling invitation |
| 4 / 8, 7 | Saved owner reconnect/probe reply, probe |
| 5 / 6 | Nonzero challenge / exact fresh echo |
| 10 / 18 | Hit / acknowledgement |
| 16 / 17 | Complete target state / token-correlated prepare, commit, finalize and echoes |
| 30 | Start/stop, match-scoped |
| 40..44 | Respawns, base returns, respawn seconds, game minutes, lights |
| 46 | Main-authorized base return: expected used returns + 1 (1..255), current match |
| 50 | Explicit unpair |
| 70..77 | Presence, points, K/D, cumulative credit, RX/drops, resources, uptime, capabilities |
| 78 / 79 | Remaining milliseconds / firmware code (400 for 4.0) |
| 82 / 83 / 84 | Main claim / rule snapshot / team-color configuration |
| 85 | Control forwarded from an API gun to Main |
| 86 / 87 | Main relay request / post-flash job result |

Target state: hue bits 0..7; team-chosen/alive/playing/lights bits 8..11;
team ID bits 12..14. Gun telemetry: hue 0..7, front/back 8/9, playing/alive/lights
10..12, team 13..15, ammo 16..23, remaining respawns 24..31.
Target telemetry: base hue 0..7, linked 8, rear 9, paired 10, finalized 11,
gun ID 16..23. Finalized means the persisted pairing phase is 3.
Gun front/back flags require finalized application commits as well as fresh
links. Target link presence alone does not prove that the complete kit is ready.
Message 83 packs the four numeric rules in successive bytes; `term` contains
friendly-fire bit 0 and used base returns in bits 8..15. All other bits are zero.
These report flags are not administrative authority.
Target capabilities carry the device's known Main ID in `session` and generation in
`term`; dispatch waits for fresh settled matching reports. Older v5 capability
reports without that metadata use a two-second online settlement interval.

Telemetry is paced, not replicated to every gun by unicast. Presence and
measurements expire after four seconds. Registry limit 32, RX queue 31 usable
entries, registered TX peers 16. Missing data is unknown, never a fake zero.

Relay capability is bit 3 of message 77. Requests pin Main, channel, receiver,
role image and 24-bit job token. Receivers stop local gameplay/ESP-NOW, pull from
Main's AP at unique addresses .20..51 and report after verified flash/reboot.
Main caches images and updates last. Failed/interrupted jobs do not auto-repeat.
Each of the three dispatch attempts first sends Main's ID/generation directly
to the receiver, then its bound job after 125 ms. Broadcast discovery alone is
not enough to assume that a newly powered/scanning receiver knows Main.
HTTP image operations retain password authentication. ESP-NOW is unencrypted
and MACs are spoofable: use a trusted local arena, not an internet service.
