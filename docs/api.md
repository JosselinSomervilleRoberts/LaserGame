# Game API · 4.3

Every gun serves an API, not website files. Fleet reports are broadcast once;
each API records its own reception time. A non-main gun forwards controls to
the current Main. Local lives, clocks and cumulative scores do not depend on it.

## Access and routes

Gun AP: `http://192.168.4.1`. Home LAN: discovered private address, or
`lasergame-gun-<ID>.local`. The laptop discovers guns with UDP port 14766:
request `LG5?`, bounded JSON reply with player/Main/private origin.
On macOS, the laptop falls back to the advertised Bonjour service when the
router filters broadcasts. No fixed home IP is required.

Game access trusts the protected AP or the associated home subnet. No CORS.
All POSTs require `X-LaserGame-Control: 1`. Legacy forms use URL encoding;
packed controls and binary cache chunks use their specified binary MIME types.
USB and image operations additionally require the private password.
HTTP/ESP-NOW are not internet-facing security protocols.

| Endpoint | Request | Result |
| --- | --- | --- |
| GET /api/monitor | — | LGM4 recurring feed, all 40 devices, policy/setup and current/default profile |
| GET /api/result | — | Last committed terminal LGM3/LGM4 result; historical, never live proof |
| GET /api/devices | — | Page 0: metadata, trace and at most eight devices |
| GET /api/devices/1..4 | — | Readable diagnostic pages; follow the returned `pages` count |
| GET /api/relay | — | Small Main/job/receiver status for upload progress and verified reboot |
| GET /api/builds | Optional private nonce query | CRC-protected LGB1 gun-build report; 16-byte header, 16-byte records, four-byte CRC, max 164 bytes |
| POST /api/command | Scoped LGC3 binary frame | LGA3 request/status/revision acknowledgement |
| POST /api/control | retired form | 409; use scoped packed controls |
| POST /api/match | retired form | 409; use scoped packed controls |
| POST /api/config | deprecated form | 409; use packed complete arena settings |
| POST /api/session | action=main | USB-only explicit Main selection |
| POST /api/image | kind, size, md5 | Begin authenticated role-image cache |
| POST /api/chunk | offset, data | Up to 96 bytes as hex; reply confirms committed offset |
| POST /api/blob | octet stream + X-LaserGame-Offset | Up to 1,024 bytes; confirms committed offset |
| POST /api/image | action=finish | Verify digest and commit manifest |
| POST /api/image | action=abort | Cancel an unfinished cache copy, never a programming job |
| POST /api/dispatch | kind, id; optional size, md5 | Dispatch cached image to one receiver; guarded image identity must match |
| GET /api/firmware | kind, id, token | Authenticated receiver pull for that job only |

The legacy diagnostic team word has hue in bits 0..7 and team ID in bits 8..10.
It is not a 4.3 mutation. All teams 0–7 are real, including PINK/team 0; actual
RGB is in the eight-entry catalogue. Missing affiliation is null, never team 0.
Zero duration is untimed in Lives mode; Score requires a timer. `/api/config`
no longer changes per-gun rules because that would diverge from the arena profile.
4.3 uses complete revisioned 32-byte
rules. Per-player lights controls remain explicit persistent overrides; changing
the global lights rule restores inheritance, while names/colours do not.
Team, name, catalogue and shared-rule edits may be hot without resetting totals.
Mode changes and free-for-all setup are lobby-only.
See [packed contracts](core-4.3-wire.md).

LGM4 is bounded to 4,998 bytes and includes names, RGB teams, current/default
rules/revisions, capacity/action/admin state, shots, factory/sibling metadata,
clock epochs, explicit team policy/setup state and the stable game descriptor.
Its header is 168 bytes, each device 96 and the profile 248. LGM1/LGM2/LGM3 remain
readable for older diagnostics. Unknown measurements stay null. Readable JSON is not the recurring
game feed. LGC3 controls are at most 148 bytes; LGA3 is 20 bytes with CRC32.
The command header is 21 bytes: byte 16 is expected Main ID, bytes 17–20 its
nonzero generation, and payload starts at 21. Expected authority and revisions
protect queued edits; stale intent is rejected, not rewritten to a new Main.
Queue acceptance is not device success: verify fresh applied revisions, team
confirmation or match state. Never retry an
ambiguous command automatically.

4.3 has no HP or base-return operation. Packed player actions include kill/revive,
pause/resume and disable/enable; global actions include pause/resume, disable all
cheats and synchronization. Admin kill/revive never changes competitive K/D or
points. Individual pause/disable freezes actions, not the arena clock; global
pause freezes the clock. Older control frames are not interpreted as current actions.

Opcode 13 performs one Main-owned free-for-all setup: a nonzero u16 gun mask
followed by nine team bytes, with 255 for unselected guns. Select at most eight
fresh current guns and unique teams 0–7. Main captures authority/catalogue/request,
reserves tickets before dispatch, and blocks conflicting Start/team/catalogue edits.
The entire operation is bounded to 20 seconds. Failure retains applied teams
and reports unresolved guns; no rollback or automatic new-ticket retry occurs.

`setup` reports `known`, `busy`, `failed`, `errorCode`, `mask` and exact `requestId`.
Confirm the same request ID, idle/nonfailed/zero-mask state, desired teams and
captured catalogue revision. A 200/code 0 no-op needs fresh current-team verification;
202 is pending. Opcode 2 ACK revision is an admin ticket; Start/Stop revision remains
the match ID. Unknown or expired setup reports cannot prove completion.

Snapshots include `hostPlayer` (the API gun), `mainPlayer`, `mainTerm`,
`channel`, home status, match, devices, cache progress and relay job.
Presence/status/measurements expire after four seconds. Unknown scores are null.
`remainingMs:null` on a running gun means clock recovery is pending.
Gun front/back flags require fresh, finalized target commits. A target's link
presence is not by itself a complete ready kit; starts remain blocked until both
targets finish the persisted pairing transaction. Terminal state is explicit:
`meta.gameEnded` cannot be inferred from offline/disabled players. Historical
`/api/result` must not refresh live presence. Missing/corrupt storage is an error,
not an invented result. The end profile freezes before final reports settle.
`arena.teamPolicy` is explicit; `meta.teamPolicy` belongs to that descriptor.
Unknown LGM4 descriptor policy stays null. Old results retain `zero-is-solo`;
new results use `all-teams`. A migrated current catalogue cannot stand in for an
unavailable old end profile. No new player can join outside the original match mask.
Responses: 200 read/confirmed cache operation, 202 queued control,
400 invalid input, 401/403 access rejected, 409 busy/not-ready, 503 memory pressure.

Receiver transfers reserve Main's memory for the image stream. Large device
snapshots return 503 while the receiver is updating; the laptop polls only
`/api/relay`, keeps the last known kit layout dimmed, and never treats it as live.
The small reply pins Main/generation, receiver kind/ID, job token, byte progress,
firmware code and reboot token. Old Main firmware is rejected before dispatch.
For a pre-4.3 Main included in the selection, the laptop bootstraps it first,
verifies its fresh full feed, then continues the originally selected receivers.
Its policy migration may advance generation exactly once. Only matching self host,
job/flash token and expected recovered firmware permit that handoff; other Main
changes still fail closed. Later batches keep Main last.

The memory hotfix adds `/api/relay` fields `memory:{heap,maxBlock,monitorBytes}`,
`dispatchImageGuard:true` and `cachedImages:{gun,target}`. Each cached image is
null or `{size,md5}`. Exact manifest plus dispatch guards permit safe cache reuse
after Main reboot. Memory errors remain 503; the 6,000-byte network reserve is
not lowered. A reachable discovery/relay reply is diagnostic identity evidence,
not proof the live feed or gameplay is healthy. The laptop may retain an
identity-proved repair-only connection; controls and receiver dispatch stay blocked.
An explicit `repairMain:true` job must select only the discovered Main with
`expectedHostPlayer`, exact self/flash evidence and idle cache/relay. It never
uses receiver recovery bypasses. Success still requires the full fresh feed.
When the new memory measurements are available, verification also requires
11,510 free heap bytes and a 5,254-byte contiguous block for the maximum feed,
not merely enough memory for the currently small fleet.

Build-aware Main advertises `buildIdentity`, `buildNonce`, `runningImageRelay`
and `runningImage:{size,md5}|null`. Exact running-image MD5/size can serve gun
jobs directly from sketch flash; it cannot serve target images. A current Main
self-image is never dispatched through this shortcut. `/api/builds?nonce=N`
requires the private password and stopped games, queues bounded identity probes
in the loop, and returns unknown fingerprints until replies arrive. LGB1 binds
host/Main/generation and nonce; old or mismatched results cannot skip a gun.
USB uses the same frame as bounded `buildsWire` hex inside LG1.
After a verified reboot, a missing identity reply permits one new nonce-bound
read after the same receiver/token/version is rechecked. It never repeats the
image or dispatch. A genuinely different fingerprint still fails verification;
an unavailable report is not described as an installed-build mismatch.
Cache replacements retain old verified images during the copy. Commit removes
the old manifest before replacing image/manifest, so interruption never labels
new bytes with an old digest. Failed cache copies identify the cache phase, not
a receiver flash failure. `probeCache:true` is a diagnostic cache-only job:
`cache-ready` is terminal and explicitly does not mean equipment was flashed.

`/api/ports` lists USB without opening it. `/api/usb/record` stores an operator's
inspected board/progress observation, tied to the current devfs plug; it does not
claim radio-online status. Unplugging or replacing the plug clears that record.

Image/chunk/dispatch handlers attach deferred responses and perform flash writes
in the serviced loop. Status is sent only after commit, not from the TCP callback.
If a chunk reply is lost, the laptop may confirm its exact committed end offset
on the same Main/generation before continuing. It never retransmits that chunk;
an unconfirmed or changed offset halts the copy. Finish still verifies the MD5.

Laptop and Android adapters assemble pages and reject a changed source/Main
during collection. A 202 response is not device success: verify fresh reports.
Relay states: 1 waiting for pull, 2 transferring, 3 reboot reported,
4 failed/interrupted, 5 expected firmware recovered. Only state 5 is success.
These firmware-relay states are separate from radio message 17's six pairing
phases; see [radio contract](protocol.md#pairing).

## USB framing

115200 baud; bounded ASCII frames:
```text
LG1 request <id> <hex-password> <GET|POST> <path> <form-or-dash>
LG1 response <same-id> <status> <JSON>
```
Request limit: 511 bytes; body: 256; password: 63. Reply limit: 64 KB.
Logs have no LG1 prefix. Only read-only discovery retries across boot.
Never repeat an ambiguous control, cache chunk or programming request.

The loopback laptop server adds /api/connect, /api/disconnect, /api/ports,
/api/discover, /api/ota/fleet and /api/ota/status. Credentials stay in memory.
The selected USB/LAN adapter is used for every image operation—never a
hardcoded receiver address.

Android bundles the same website and uses per-network HTTP sockets. It
re-enumerates joined arena Wi-Fi after loss and leaves cellular routing alone.
No Expo Go, process-wide network binding or laptop is needed for game controls.

Android 1.8 also discovers `_lasergame._tcp` services on home Wi-Fi. Arena Wi-Fi
still takes priority at `192.168.4.1`; home endpoints must be private IPv4,
port 80, inside the selected Wi-Fi subnet, and report the advertised gun ID.
Network/address generations fence old discovery replies and queued controls.
Disconnect pauses discovery and requests; rejoining or a changed home address
is rediscovered without entering a gun number, home IP or second password.

The compact Auto/USB/Gun Wi-Fi/Home Wi-Fi selector, bounded retries, CLI/debug
and local result-history endpoints retain the [console API routes](console-4.2-api.md).
Current team-policy/history behaviour is in [Software 4.3](software-4.3.md).
Android does not offer firmware-file uploads; those run on the laptop.
