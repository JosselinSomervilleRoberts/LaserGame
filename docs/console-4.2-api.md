# Local console API · 4.2

These routes are laptop/Android adapters, not new JSON traffic on the ESP radio.
Use the existing protected, packed gun API for reads/commands. All local writes
require `X-LaserGame-Control: 1`; bodies and replies remain bounded. Never export
passwords or Authorization headers. Demo data stays separate from real history.

## Connection

`POST /api/connect` accepts `mode: auto|usb|gun|home`, with optional `origin`,
`port`, `password` and `confirmReset`. `origin` is an advanced private IPv4 HTTP
base address, not an arbitrary URL. USB requires explicit reset consent; Android
rejects USB as unsupported. The laptop may use its ignored private config for USB
authentication rather than exposing it to the UI. Credentials are memory-only.

`POST /api/refresh` retries now. Periodic attempts are single-flight and bounded;
Auto prefers USB, joined gun Wi-Fi, then home discovery. It does not change the
OS Wi-Fi association. A failed serial open is not repeated every few seconds;
reuse a live handle, or require a deliberate retry/new-plug acknowledgement.
Never change source during a firmware job or send an ambiguous command twice.

`GET /api/source` includes:

```json
{"mode":"auto","status":"connected","needsConsent":false,
 "route":{"transport":"wifi","kind":"home","origin":"http://192.168.1.5",
          "port":null,"hostPlayer":8,"ssid":"Somerville"},
 "error":null}
```

The example is illustrative. Only report an SSID from an actual joined/validated
network or the firmware's current Wi-Fi report, never an inferred home name.
An unknown fact is null. Route is null when not connected; status is one of
`idle`, `searching`, `connected`, `error`. Preserve legacy source fields as aliases
while the clients migrate. Mode selection changes fence outstanding replies.

## Debug

`GET /api/debug/inventory`, `/api/debug/log` and `/api/debug/bundle` return JSON
from the last validated feed and bounded cached events. They never trigger extra
MCU polling or open serial just for inspection. Bundle has `version:1`,
`capturedAt` (ISO or null), `source` (the safe route facts above), `inventory`
(validated reported device objects) and `log` (bounded event objects). Individual
routes return `{capturedAt,source,inventory}` or `{capturedAt,source,log}`.
Unknown and offline facts are retained explicitly, not invented. Copy succeeds
only after the clipboard/export action completes.

CLI equivalents use the same adapter routes and packed control encoder. Default
origin is the loopback console; optional direct gun origin remains private IPv4.
Mutating CLI commands require an explicit confirmation argument.

## History

`GET /api/history` returns `{version:1,games:[...]}`. `POST /api/history` adds a
confirmed result idempotently by its immutable authoritative `id` (the gun feed's
`gameId`, preserved across Main/route changes). Do not derive a new key from each
client's wall clock. History is local to the laptop/app, not EEPROM/cloud.

Keep at most 200 games and 5 MiB, with atomic file replacement. Validate before
writing; a corrupt existing file is an error, not permission to erase history.
No delete endpoint is requested. Largest result body is 64 KiB. Do not archive
on a 202 command acknowledgement: wait for a confirmed stop/expiry report.

Result schema (no passwords, no arbitrary extra fields):

- `version:1`, `id` (1..96 letters/digits/`:`, `_`, `-`), `match` (1..65535),
  `mode: score|lives`, `demo:false`.
- `startedAt` (ISO or null), `endedAt` (ISO). An observed start time is not
  represented as an exact hardware wall clock.
- `outcomeComplete` boolean: all relevant score/life reports needed to rank the
  recorded participants are known. `statsComplete` separately covers K/D/shots;
  a missing accuracy count does not invalidate a known score winner.
- `rules`: the complete validated 4.2 rules snapshot. `teams`: eight records
  `{id,name,color,lightsOff}` with the same name/RGB validation as settings.
- `players`: unique participant IDs 1..9, each `{id,name,team,score,kills,deaths,
  shots,lives,alive,enabled}`. Names are 1..7 supported uppercase characters;
  team is 0..7 or null if unreported (never substitute SOLO). Complete outcomes
  require known teams. Nullable scores are signed32, K/D u16, shots u32, lives 0..255 or
  null (255 means unlimited in Score mode), alive/enabled booleans. Unknown measurements stay null.
- `winner`: null or `{kind:player|team,id}` referring to a recorded participant/
  team. It must be null for an incomplete outcome. Nonzero teams form sides;
  each SOLO player is a separate side. Score mode uses highest known side points;
  Lives names a winner only when exactly one side survives. Manual/time-limited
  Lives stops with multiple surviving sides remain a draw, not a made-up winner.

Highlights and ratios are derived from stored counts, not separate editable
metrics. Kill accuracy is kills/shots and is null for unknown/zero shots. It can
exceed 100% if a single IR shot kills multiple players. An active-match reboot
may lose exact shot knowledge; do not turn a saved lower bound into accuracy.
Demo history is memory-only and never posted to a real adapter's history store.

Rules include `holdToFire`: holding the trigger repeats at the configured fire
interval when enabled; menus, pause, death and link loss require a release before
firing again. The 120-ms floor remains mandatory. Applying a team is allowed
during a game and changes affiliation/colour without healing or resetting totals.

## Rule presets

`GET /api/presets` returns `{version:1,presets:[{id,name,rules}]}`.
`POST /api/presets` accepts `{action:"save",preset:{id,name,rules}}` to create or
replace a record, or `{action:"delete",id}`. Both require the control header but
never open USB, send a command, or change live rules. The UI's Apply action is
separate. Presets are local to the laptop/macOS backend or Android app.

IDs use 1–48 letters/digits/`_`/`-`; names are 1–40 characters without ASCII
controls. Rules use the complete validated packed-rule schema; arbitrary fields
and credentials are stripped. Storage is atomic, at most 50 presets and 128 KiB;
corrupt files are preserved for recovery. On first use, seed Classic score,
Last team standing, Quiet score and Unlimited ammo. Deletions are not reseeded.
Demo keeps its presets in memory and cannot write real presets.

Rules also include `disableShootingSound` and `disableKillConfirmationSound`.
Both default false. Muting does not disable IR, scoring, victim/death feedback,
reload/error sounds or explicit diagnostic sound tests. Unlimited ammo disables
reload/capacity inputs without losing their draft values; the gun's Reload
button does nothing while ammo is effectively unlimited.
