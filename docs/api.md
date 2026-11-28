# Game API v1

The configured existing gun collects ESP-NOW telemetry and exposes HTTP. It
does not serve the main website. UI files live in `web/` and can be updated
without rebuilding firmware. An Android app can use the same API directly.

## Data path

```text
gun --IR--> target --ESP-NOW hit--> its paired gun
victim gun --ESP-NOW cumulative credit--> shooter gun
all equipment --ESP-NOW telemetry--> API host gun
laptop website / Android app --HTTP--> API host gun
```

A laptop/ordinary Android app cannot receive ESP-NOW directly through its Wi-Fi
API. One gun remains the collector; no spare board is needed. Each gun owns its
health, rules, respawn and score state. Games work without a laptop. If the API
host is off, other kits retain their local game/scoring logic, but the aggregated
API is unavailable. The physical controller can start games without a laptop.

## Access

Join `LaserGame-1` (or configured host ID). Base URL `http://192.168.4.1`.
HTTP Basic authentication: user `admin`, password from private `config/secrets.h`.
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
local server to the configured API gun. Enter the private HTTP address and
password in the connection form. Credentials stay in memory, not files/exports.
The proxy binds to loopback, accepts private IPv4 HTTP hosts, blocks redirects
and oversized replies, and refuses simulated responses as real data.

The main firmware has no website assets or UI build step. Native Android HTTP
clients do not need the laptop proxy. Android must permit local cleartext HTTP
for this endpoint; use a trusted local Wi-Fi network. Browser cross-origin calls
are deliberately not enabled; use the same-origin local proxy.

## Assembled equipment / OTA

First install the current firmware and private OTA password over USB. Old
firmware without an updater cannot be upgraded wirelessly. Use the NodeMCU data
USB port, not the battery charging connector; one initial service opening may
be unavoidable if only the charger port is exposed.

After that, stop the match, request Wi-Fi update for a gun/target from Device
debug, and confirm. The device authenticates the configured host MAC, checks
that gameplay is stopped and OTA is configured, acknowledges the token, waits
three seconds, and starts `lasergame-gun-<id>` / `lasergame-target-<id>`. No pin
jumper or IR receiver disconnect is used. Join that AP and upload via espota.
Update the API host last. Power cycling exits maintenance without erasing IDs.

Capabilities message 77 advertises OTA configured (bit 0) and remote maintenance
entry (bit 1). Older builds that lack this report cannot be remotely switched
to update mode. Requests 80 / replies 81 use a 24-bit token and reply status in
the low byte (1 accepted, 2 game busy, 3 OTA disabled). Malformed/foreign requests
are ignored. Match starts are blocked during the update transition.

HTTP is not TLS and ESP-NOW MACs are spoofable. This is a trusted-local-network
contract, not an internet-facing authenticated messaging system.
