# LaserGame implementation contract

Author: Josselin Somerville
Date: 2026-11-29
Status: reviewed implementation contract; physical acceptance tracked in docs/rollout.md

## Required outcomes

One coherent API supports phone/laptop access through any gun AP, a main gun on
home Wi-Fi, and USB monitoring of a gun. USB monitoring promotes that gun; a
firmware-flasher connection or charging cable does not. Main and Admin are one
role. Device identity, pairing, networking, game state and updates remain separate.

The client UI stays outside firmware. Every gun serves the same API and sees
fleet telemetry. A non-main gun forwards controls to the current main.
No second game API password. OTA/image operations remain authenticated.

## Device identity and persistence

Keep current gun/target IDs and reciprocal sibling MACs. Add versioned explicit
EEPROM kind metadata (gun/front/back) with integrity checks, inferred from valid
legacy identity on first migration. Never run initializers or erase identity.
Keep the existing score-record schema independent of the radio protocol version.

Pairings, rules, team and scores persist only when changed. Radio heartbeats,
progress display and network retries never write EEPROM. Bad identity is an
explicit error, not permission to reinitialize an assembled board.

## Main role

A persisted main record contains selected gun ID and monotonic claim generation.
Resume the existing designation after reboot. Explicit USB monitoring or a valid
Become Main button passcode claims a newer generation. Higher generation wins;
a stable ID tie-break resolves simultaneous claims. Old commands carry/are
checked against the current main record. A returning old main steps down if
another gun was explicitly selected.

Do not auto-elect a replacement during a game. Existing games finish on local
gun clocks/rules, with local health and cumulative peer-to-peer score credit.
Returning guns/main resynchronize the existing match/countdown from live peers
or the current main summary; they must not reset scores or restart the round.
No strong global single-main guarantee is claimed during radio partitions.

## Pairing

Front/back sibling identities are fixed, reciprocal and equal-base-hue checked.
Both targets have direct gun links. A rear pairing shot forwards intent through
its known front; neither target can choose an unrelated sibling.

Offline and remembered are different states. After five seconds without its
gun, an idle kit becomes available for a deliberate pairing shot but keeps the
saved owner. If no other gun claimed it, its old gun reconnects automatically.
While its participant is in an active round, reserve the kit until stop or an
explicit release; do not silently steal it on a five-second RF dropout.
A new owner only takes the pair after validated application handshakes and
the persisted prepare/commit/finalize transaction. Both commit-ready echoes
precede gun cache persistence; both finalized echoes precede play. Interrupted
finalization resumes the saved token instead of expiring one sibling's promise.
Normal failures/reboots preserve the latest confirmed kit. No playing with
mixed owners or unvalidated front/back links.

Blue+black held for two seconds shows Disconnect plus a clean 16-cell LCD bar.
Early release cancels. Completion forgets the gun's association once and ends
only its local participation. It does not reconnect without new pairing intent.

## Physical controls and rules

Use one nonblocking hold/progress component. Red+blue held for two seconds opens
the main menu; Start the game is first. Non-main guns show Become Main and the
existing button passcode before promotion. Networking continues in menus.

UI supports start/stop, joining ready guns, respawn/base-return/time/light rules,
free-for-all/team mode, team selection and colors. Keep logical team ID
separate from visual hue so friendly-fire scoring is not based on color.
Rule/team changes are lobby operations initially; ongoing-round updates are not
implicitly applied without a defined rule transition.
Return to base is an explicit Main-authorized action for a playing, fully linked
participant that is dead/out of respawns, has a known same-round clock and has
not exhausted its return limit. It consumes one saved return and restores
health/ammo/respawns, never the countdown or score. A reboot does not perform it.

## Networking

ESP8266 has one 2.4 GHz radio shared with ESP-NOW. Store home credentials only
in ignored private configuration. No passwords in this contract/reviews.
AP SSIDs are per-gun, with a common privately configured access password.

Boot/idle discovery follows the known main AP or the configured 2.4 GHz home
network channel. Cache a confirmed game channel. All radio peers use that
channel. No scan/retune that abandons a running round merely to join a different
home channel; keep gameplay and expose the degraded home route clearly.
Idle followers can rediscover the main AP after channel/leader changes.
Pairing IR can advertise the gun's channel in the unused top nibble.
Standalone operation keeps the known game channel, with channel 1 as initial
fallback. Home loss does not erase pairings or stop gameplay.

The main can join home Wi-Fi; home clients use its discovered private LAN API.
Any-gun AP monitoring still works independently. Android uses per-network sockets
and re-enumerates joined networks after loss; never bind its whole process.
Home discovery uses a small LAN discovery service, not hardcoded IPs.

## Firmware dispatch

The laptop uploads validated normal gun/target images to the main through the
same USB/HTTP adapter. Main caches verified images in available flash storage
and serves/dispatches them sequentially; it updates itself last. Receivers pull
from main in update mode. No per-receiver laptop Wi-Fi switching.

Use bounded chunks and backpressure; never keep an entire image in RAM. Check
cache capacity before programming devices; never format non-empty unknown
storage silently. Bind receiver kind/ID, job token, size and hash to each image.
A successful flash result plus fresh expected-version recovery is required
before moving to the next device. Failed/ambiguous uploads halt the queue and
are never blindly repeated. Preserve USB recovery and EEPROM.

Show main image receive/cache progress, per-device transfer/flash/reconnect,
one active spinner, verified-success icon, failed icon, hover text and clickable
error details. Laptop restart or main loss must not continue an unknown job
silently. No automatic firmware update merely because devices powered on.

Battery monitoring is excluded: the stock boards have no wired sensor.
Do not add a capability, placeholder percentage or GPIO repurposing.

## Verification and rollout

Add host tests for role conflicts/stale claims, five-second availability without
erasure, cached-owner return, sibling/owner validation, canceled/completed holds,
main loss/countdown recovery, colors/team logic and update transfer failures.
Include reboot/loss at each pairing phase, corrupt transition records and
new-owner handoff after only one sibling finalized.
Run make test and all firmware environments, Android tests/lint/build and browser
checks. The connected gun is uploaded only after these checks. Ask for targets
only then. Flash updates preserve known EEPROM. Send the new APK to the user's
authorized Slack self-DM. Radio/IR/real relayed OTA still require physical bench
checks; builds alone are not field acceptance.

## Deployment state

See docs/rollout.md for actual flash versions and completed checks. The new
receiver-pull path requires one USB migration from installed 3.x firmware;
updating Main alone does not make an old target understand radio v5 or relay.
