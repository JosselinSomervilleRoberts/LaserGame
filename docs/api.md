# Game API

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
| GET /api/monitor | — | LGM3 recurring feed, all 40 devices and current/default arena profile |
| GET /api/result | — | Last committed terminal LGM3 result; historical, never live proof |
| GET /api/devices | — | Page 0: metadata, trace and at most eight devices |
| GET /api/devices/1..4 | — | Readable diagnostic pages; follow the returned `pages` count |
| GET /api/relay | — | Small Main/job/receiver status for upload progress and verified reboot |
| POST /api/command | LGC2 binary frame | LGA2 request/status/revision acknowledgement |
| POST /api/control | player, action | Legacy start / stop / lights-on / lights-off only |
| POST /api/match | action | start / stop for eligible guns |
| POST /api/config | deprecated form | 409; use packed complete arena settings |
| POST /api/session | action=main | USB-only explicit Main selection |
| POST /api/image | kind, size, md5 | Begin authenticated role-image cache |
| POST /api/chunk | offset, data | Up to 96 bytes as hex; reply confirms committed offset |
| POST /api/blob | octet stream + X-LaserGame-Offset | Up to 1,024 bytes; confirms committed offset |
| POST /api/image | action=finish | Verify digest and commit manifest |
| POST /api/image | action=abort | Cancel an unfinished cache copy, never a programming job |
| POST /api/dispatch | kind, id | Dispatch cached image to one receiver |
| GET /api/firmware | kind, id, token | Authenticated receiver pull for that job only |

Team value: hue in bits 0..7, team ID 0..7 in bits 8..10, friendly-fire flag
in bit 16 and team-confirmed flag in bit 17. Team zero is free-for-all; actual
RGB is in the eight-entry team catalogue, not this compatibility word.
Zero duration is untimed in Lives mode; Score requires a timer. `/api/config`
no longer changes per-gun rules because that would diverge from the arena profile.
4.2 uses complete revisioned 32-byte
rules. Per-player lights controls remain explicit persistent overrides; changing
the global lights rule restores inheritance, while names/colours do not.
Team, name, catalogue and shared-rule edits may be hot without resetting totals.
Mode changes are lobby-only. See [packed control/layout contracts](core-4.2-wire.md).

LGM3 is bounded to 4,994 bytes and includes names, RGB teams, current/default
rules/revisions, capacity/action/admin state, shots, factory/sibling metadata,
clock epochs and the stable game descriptor. LGM1/LGM2 remain readable for older
diagnostics. Unknown measurements stay null. Readable JSON is not the recurring
game feed. LGC2 controls are at most 148 bytes; LGA2 is 20 bytes with CRC32.
Expected revisions protect edits. Queue acceptance is not device success: verify
fresh applied revisions, team confirmation or match state. Never retry an
ambiguous command automatically.

4.2 has no HP or base-return operation. Packed player actions include kill/revive,
pause/resume and disable/enable; global actions include pause/resume, disable all
cheats and synchronization. Admin kill/revive never changes competitive K/D or
points. Individual pause/disable freezes actions, not the arena clock; global
pause freezes the clock. LGC1 action 4 is never interpreted as a 4.2 kill.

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
Responses: 200 read/confirmed cache operation, 202 queued control,
400 invalid input, 401/403 access rejected, 409 busy/not-ready, 503 memory pressure.

Receiver transfers reserve Main's memory for the image stream. Large device
snapshots return 503 while the receiver is updating; the laptop polls only
`/api/relay`, keeps the last known kit layout dimmed, and never treats it as live.
The small reply pins Main/generation, receiver kind/ID, job token, byte progress,
firmware code and reboot token. Old Main firmware is rejected before dispatch.
Main can update itself first to introduce this endpoint.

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

Android 1.7 also discovers `_lasergame._tcp` services on home Wi-Fi. Arena Wi-Fi
still takes priority at `192.168.4.1`; home endpoints must be private IPv4,
port 80, inside the selected Wi-Fi subnet, and report the advertised gun ID.
Network/address generations fence old discovery replies and queued controls.
Disconnect pauses discovery and requests; rejoining or a changed home address
is rediscovered without entering a gun number, home IP or second password.

The compact Auto/USB/Gun Wi-Fi/Home Wi-Fi selector, bounded retries, CLI/debug
and local result-history endpoints are in [the console API](console-4.2-api.md).
Android does not offer firmware-file uploads; those run on the laptop.
