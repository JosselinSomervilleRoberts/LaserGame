# Game API v1

The configured existing gun collects ESP-NOW telemetry and exposes HTTP. It
does not serve the main website. UI files live in `web/` and can be updated
without rebuilding firmware. An Android app can use the same API directly.

## Data path

```text
gun --IR--> target --ESP-NOW hit--> its paired gun
victim gun --ESP-NOW cumulative credit--> shooter gun
all equipment --ESP-NOW telemetry--> API host gun
laptop website / Android app --HTTP over Wi-Fi--> API host gun
laptop debug proxy --USB serial API--> API host gun
```

A laptop/ordinary Android app cannot receive ESP-NOW directly through its Wi-Fi
API. One gun remains the collector; no spare board is needed. Each gun owns its
health, rules, respawn and score state. Games work without a laptop. If the API
host is off, other kits retain their local game/scoring logic, but the aggregated
API is unavailable. The physical controller can start games without a laptop.

## Access

Join `LaserGame-1` (or configured host ID). Base URL `http://192.168.4.1`.
From firmware 3.5, game HTTP uses the protected arena Wi-Fi as its access boundary;
there is no second API password. Clients must be in 192.168.4.0/24. Anyone on
that Wi-Fi can view/control the game. USB debug and OTA still use the private
password. Older game API firmware requires HTTP Basic auth (`admin`).
AP and ESP-NOW stay on channel 1. No router association is required.

| Method / path | Request | Result |
| --- | --- | --- |
| GET `/` | — | API descriptor, `apiVersion: 1`, `protocol: 4` |
| GET `/api/devices` | — | real device/status/score/diagnostics snapshot |
| POST `/api/control` | `player=1&action=start` | queued action with player/match ID |
| POST `/api/match` | `action=start` or `stop` | one shared round for eligible guns |
| POST `/api/maintenance` | `kind=target&id=20` | queued update token and expected AP |

POST bodies are URL-encoded and require `X-LaserGame-Control: 1`. Control actions
are `start`, `stop`, `lights-on`, `lights-off`. Responses: 200 snapshot, 202 queued,
400 malformed input, 401 authentication required, 403 missing control header,
409 offline/busy/not-ready, 503 host memory pressure. Requests are bounded.

Snapshot fields include `apiVersion`, `protocol`, `demo:false`, `hostPlayer`,
`match`, `devices`, `events`, `update` and host counters. Device fields include
kind/id/MAC, presence, age, link state, score/K/D, ammo/respawns, heap/gap/uptime,
`scoreFresh`, `statusFresh`, `updateReady`. Unknown values are null. Device
presence and field freshness expire after four seconds. Read the wire contract
in `protocol.md`; HTTP API version and ESP-NOW protocol version are separate.

Do not call a 202 response success at the device. Confirm game/light changes
from subsequent reports. For update mode, match `update.token` to the returned
token and wait for `accepted`, `busy`, `disabled` or `timeout`.

## Website

Run `node scripts/preview.mjs`, open `http://127.0.0.1:8766`. Demo is entirely
client-side and sends no commands to hardware. Real mode connects through the
local server to the configured API gun. Enter the private HTTP address; Wi-Fi
access has no second password on 3.5+. USB/OTA credentials stay in memory.
The Wi-Fi form no longer asks for that password; update old hosts to 3.5 first.
The proxy binds to loopback, accepts private IPv4 HTTP hosts, blocks redirects
and oversized replies, and refuses simulated responses as real data.

The main firmware has no website assets or UI build step. Native Android HTTP
clients do not need the laptop proxy. Android must permit local cleartext HTTP
for this endpoint; use a trusted local Wi-Fi network. Browser cross-origin calls
are deliberately not enabled; use the same-origin local proxy.

## USB debug transport v1

Firmware 3.3+ enables this on the configured API host gun only, with its private
API password. Real mode's Wi-Fi/USB toggle changes transport, not the game API
or scoring rules. The local server starts `uv run --locked python scripts/usb_bridge.py`
and closes the serial handle on disconnect. Port enumeration never opens a device.
Opening the CH340 serial port can reset the gun; the UI requires explicit consent.

115200 baud, one ASCII request/response per line:

```text
LG1 request <nonzero-u32-id> <hex-UTF8-password> <GET|POST> <path> <urlencoded-body-or-dash>
LG1 response <same-id> <HTTP-status> <JSON>
```

Allowed paths are the four game endpoints listed above. Requests are at most
511 characters, form bodies 256, passwords 63 bytes; replies are bounded to
64 KB. Normal logs have no LG1 prefix. The bridge ignores stale IDs and log
lines, validates JSON and real protocol-v4 snapshots, and retries read-only
discovery during boot. It never automatically repeats an ambiguous control.
The gun drains UART output without blocking and suppresses human log messages
during a framed response. Malformed/oversized partial requests are discarded
through the next newline. Hex encoding is framing, not password encryption.

## Android and laptop internet

The [Android app](../android/README.md) requests a local-only Wi-Fi network and
opens each game connection through that `Network`. It does not change the
process/default route. Cellular remains available; no internet forwarding
through the gun is involved. Existing manual/static-IP Wi-Fi can be reused.

On a laptop, use Wi-Fi for the gun and Ethernet for internet, or a second
OS-supported Wi-Fi adapter. The gun subnet route must use the game interface;
the internet default route must use the internet interface. USB debug is an
alternative only while the host gun is tethered.

A shared router/travel-router/hotspot mode is a future firmware option, not a
current feature. Its 2.4 GHz radio must stay on game channel 1, with no automatic
channel selection. Router loss/scanning/reconnection must not disrupt ESP-NOW,
and the standalone AP must remain available. Do not enable ordinary router
association in the present build.

## Assembled equipment / OTA

First install the current firmware and private OTA password over USB. Old
firmware without an updater cannot be upgraded wirelessly. Use the NodeMCU data
USB port, not the battery charging connector; one initial service opening may
be unavoidable if only the charger port is exposed.

For legacy migration, stop the match, request Wi-Fi update for a gun/target from Device
debug, and confirm. The device authenticates the configured host MAC, checks
that gameplay is stopped and OTA is configured, acknowledges the token, waits
three seconds, and starts `lasergame-gun-<id>` / `lasergame-target-<id>`. No pin
jumper or IR receiver disconnect is used. Join that AP and upload via espota.
Update the API host last. Power cycling exits maintenance without erasing IDs.

Capabilities message 77 advertises OTA configured (bit 0), remote maintenance
entry (bit 1), and shared-network updates (bit 2). Older builds that lack this report cannot be remotely switched
to update mode. Requests 80 / replies 81 use a 24-bit token and reply status in
the low byte (1 accepted, 2 game busy, 3 OTA disabled). Malformed/foreign requests
are ignored. Match starts are blocked during the update transition.

HTTP is not TLS and ESP-NOW MACs are spoofable. This is a trusted-local-network
contract, not an internet-facing authenticated messaging system.

## Shared fleet uploads (3.5+)

The laptop's `POST /api/ota/fleet` accepts selected `kind:id` keys, explicit
stable-power/stopped-game confirmation, and an optional OTA password override.
`GET /api/ota/status` reports the sequential job. The password stays in memory;
the private laptop configuration is used when the override is empty.

Each device gets a unique address 192.168.4.20..51 and joins the existing host
AP while gameplay/ESP-NOW are disabled. The host stays at .1 and updates last.
The uploader authenticates the maintenance descriptor, checks exact role/ID,
then sends only the matching normal `.pio/build/gun` or `plastron` image. A
successful OTA result and fresh recovery report are required before continuing.
Failure halts remaining updates; ambiguous controls/uploads are never repeated.
No per-board Wi-Fi switching or GPIO shortcut is needed once shared OTA is installed.

These uploads run on the laptop. The Android app currently only handles game
access/reconnection, not native firmware-file uploads. Legacy firmware needs
one migration with its old AP or USB; firmware without any updater needs USB.
