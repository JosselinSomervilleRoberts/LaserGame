# Game API · gun 4.23 / target 4.17

Home OTA is direct-only. Main journals at most three receiver jobs but never
stores/streams their images. Gun/target release labels are independent; both
gameplay floors remain412. Boards below413 need checked USB first.

Private POST `/api/home` takes exactly `kind,id,token,job,scope`. Scope is the
expected `MainID,generation`; job is seven decimal comma-separated values:
server IPv4 octets, port, exact image size and role release. Only the same home
subnet is allowed, never an arbitrary URL/redirect or arena192.168.4/24 endpoint.
Main requires stopped games/testing, fresh migrated receivers, the12422-byte
RAM guard and an immutable serviced-loop request before journalling dispatch.
A lost reply never repeats that dispatch. An explicit503 untouched RAM rejection
may wait within30 seconds with fresh scope checks; no reserve is lowered.

Private GET `/api/home?t=TOKEN` is at most512 bytes. State1/2 is pending/dispatched,
4 failed/interrupted,5 matching reboot/version with fresh presence. A nonce-bound
build identity is still required. POST `action=cancel,token` can cancel only a
never-sent job. Both Main and laptop journals retain interruptions, never replay.

GET `/api/ota` gives Main/generation, running full MD5/size, last flash token,
self identity, journal readiness and heap/maxBlock/monitorBytes, below512 bytes.
The read-only `/api/relay` compatibility name contains empty legacy slots; it
cannot cache, dispatch or serve an image. All old image/chunk/blob/dispatch/pull
routes are removed. Packed LGM5's historical cache/relay slots remain zero.
ArduinoOTA and its separate maintenance AP/server are removed too. LGM5's old
entry slots117..123 remain zero and readable `update` is null; lengths are unchanged.
Checked USB installation remains available for every older assembled board.

Laptop `/api/ota/fleet` uses home transport only. It serves authenticated immutable
images on a private LAN port, while UI/control endpoints remain loopback-only.
Up to three downloads settle before build verification and the next wave. Main
goes last and must prove exact image/reboot and fresh full feed with12422 heap /
6166 block; transient post-boot RAM waits read-only for at most30 seconds.
Power settings, pairings, identities, scores and history are not reset by OTA.
Gun4.18 uses the existing three paced Main-claim/read-only-resync pairs to repair
missing target metadata/power, with a five-second cooldown and no healthy-device
traffic. It never evicts controls or runs during games, commands or updates.
Target4.16's resync reply includes the unchanged saved power receipt; old scope
is not upgraded, and reports never refresh presence or write flash. Unknown still
blocks readiness. Lobby LED rendering ignores an old death without changing it.
UI power `?` means unknown; Device debug LED labels describe expected output from
reports, not electrical feedback. No API/radio/EEPROM layout or gameplay-floor change.
Gun4.19 uses retained TCP-owned copies for binary command replies too. Partial
headers/body writes cannot discard the remaining LGA4 bytes; the request-owned
20-byte reply and native15-second inactivity limit remain. No command is replayed
to repair a timeout, and no extra1024-byte body workspace is needed for this reply.
Standby fixes the arena channel; a cached same-channel home reconnect remains
possible. Blue OTA blinking temporarily overrides the standby indication.
Gun4.20 preserves the same command/ACK and journal semantics while moving the
role-sized immutable configuration snapshot from the4-KiB application stack to
temporary aligned storage. Admission preserves the6000-byte network reserve;
allocation failure occurs before flash and blocks later writes of staged drafts.
Reentrant journal commits reject. Rule-edit drafts use a separate stack frame.
Target4.17 also fences scans while sleeping. The preview protocol is optional
radio-only; existing HTTP team Apply and persistent catalog/history formats remain.
Selecting the already-current settled Main is a scoped reaffirmation, not a
handoff: it changes no generation, testing, power or stored data, and re-announces
the existing owner for two seconds. It rejects active/frozen/unsettled scope.
Selecting another gun still requires confirmed testing-Off and exact persisted
profile/terminal-descriptor proof; unknown Off is never bypassed.
Gun4.21 checkpoints the terminal descriptor and stopped local runtime together
before reporting Stop, sending target state or acknowledging a terminal
descriptor. It no longer relies on the next background descriptor broadcast.
Scores, lives, identities and unknown clock data are preserved; a failed commit
cannot publish a successful Stop. Generic kit disconnect is not a global end.
Start during final-result capture returns409/AckBusy with revision0, not an
unavailable-kit mask. The14-second Score /2-second Lives settlement and bounded
history commit are unchanged. No rejected Start is automatically repeated.
Only a fresh monitor served by the ready current Main carries
`X-LaserGame-Result-Pending: 0` or `1`. Laptop and Android adapters expose that
optional header as `resultPending`; absent, malformed, follower and historical
responses do not prove readiness. Packed frames/reserved bits remain unchanged,
so older apps keep monitoring. The UI blocks Start and retains provisional
results while this authoritative capture is pending; it never finalizes a live
fallback during that wait. USB has no header and remains unknown.
Packed Stop retains its request-owned response while accepted gun-control retries
drain in the serviced loop, within the original three-second admission deadline.
It then executes once; changed Main/match scope rejects without cancelling the
accepted controls. Follower APIs use the same queue and original caller identity.
Home-coordinator status, build and snapshot reads close their completed HTTP
connections so idle sockets do not pin ESP8266 RAM between waves. Normal console
pooling, image downloads, native15-second inactivity limits and memory guards are
unchanged. An unconfirmed power request cannot hide valid target presence;
awake targets with a sleeping owner report directly at their existing rate.
Each uploading device's `progress` is the percentage of image body bytes
accepted by the laptop's response writes, independent of other parallel pulls.
It is transfer progress, not flash success; exact reboot/build proof is still
required before `complete`. Waiting and verification stages have no percentage.
Receiver-local failures remain failed without replay; other selected boards
continue in bounded waves while the captured Main/game/source stays valid.
Main is still last. Stop or global scope/storage failures halt new dispatches;
active pulls settle before the laptop image server closes. A batch with any
unconfirmed board remains failed, even when the other boards completed.
Laptop `/api/source` exposes only `otaPasswordConfigured`, never the credential.
The password input is hidden when that flag is true; OTA authentication remains.
An unavailable fingerprint on a current-version board gets one fresh nonce-bound
probe, not an automatic flash. If still unknown, that board remains unconfirmed
without a dispatch while other boards continue. Only fresh matching build proof
permits a skip; a known different image may still be updated at the same version.
Successful cached laptop feeds use Main's existing ten-second presence window
only for explicitly reported standby; normal/unknown power remains four seconds.
Score freshness and transport-failure retention are not extended. This adds no
radio traffic or firmware timing change.
Gun4.23 keeps the normal startup/lobby LCD frame visible without enabling its
backlight when booting or remaining in standby; wake-hold feedback overlays it.
Physical blue+black wake remains gun-only and journals once. Its
applied power receipt is broadcast immediately, with the existing three-second
repair cadence for twenty seconds; there are no hold/heartbeat flash writes.
Main distinguishes an unconfirmed power-command placeholder from a known applied
receipt: a matching-ticket actual wake can replace only the former. A confirmed
equal-ticket contradiction and lower tickets still reject. Pending commands do
not complete unless their exact expected receipt arrives. Sender/Main/generation,
firmware/freshness and restart invalidation are unchanged; power never proves presence.
The individual UI power icon also requires fresh device status: cached sleep
values on offline/stale/paused feeds are unknown, never optimistic normal power.

## Historical notes through 4.12

The following relay tiers describe removed transport, not current instructions.
Their retained-write/native15-second TCP protections still apply to current
packed/status/deferred responses. Checked USB and direct-job recovery remain.

The `otaLifecycleV1` Main hotfix retains native15-second TCP inactivity limits
when ESPAsyncWebServer resets them to zero. Relay status and deferred write
replies use the same retained, copy-owning response path as packed monitoring;
every queued copy preserves the6000-byte reserve. Cached image files close after
their last read, not after a delayed final ACK. No IR/radio or storage change.
Bootstrap only an explicitly selected Main and verify its exact build, marker,
reboot and full feed before receivers. The firmware label alone is insufficient.
Scoped relay status includes heap/maxBlock/monitorBytes. A RAM dispatch rejection
records its exact heap, required12422 and largeSnapshot flag; the laptop retains
per-device before/after/rejection observations using existing reads, not polling.
Unknown firmware/capability reports are awaiting data, not disabled or USB-required.
Normal laptop monitoring stays paused through every update phase, including power
preparation/restoration and a completed receiver's transition. Scoped command
replies also exclude normal monitoring and hold the route only for their bounded
duration; stale scores remain unknown. Gun standby never scans/retunes. Local
blue+black wake after two seconds commits only the gun's next power revision,
without a Main request, pairing reset or target power change.
Standby restoration retains the complete set of touched targets across reboots
and metadata loss. It waits up to30 seconds for missing readiness, never silently
drops a target, and confirms Off for every captured ID before batch completion.

4.12 extends control17 with `[3,gunId,on]` for gun-only power; kind1 remains kit,
kind2 target. Main and that gun require412. The gun-image/relay `gunOnlyPower412`
marker bootstraps only an explicitly selected Main before receivers, with exact
image/reboot/full-feed proof. All frame sizes remain unchanged; played kits need412.
UI column toggles address single devices, card-header toggles address kits, and
the global header addresses all. Mixed/unknown state explicitly selects normal.
Notifications float at bottom right, not inside form/table layout.

4.11 preserves LGC4/LGA4/LGM5 sizes and adds Main-owned lobby device tools:

- Operation17 also accepts `[kind,id,on]` (kind1 gun/2 target). A gun includes
  only its fresh finalized targets; a target works independently of its sibling.
- Operation18 accepts `[targetId,idleHue]`, hue0–240 in steps16. It preserves
  factory pairing hue/identity and acknowledges only after persistence.
- Operation19 accepts `[on]` for independent testing, bounded to six seconds.
  Main captures the applied IR settings, persists intent and requires exact
  receipts. Start/reset/Main handoff/global power stop testing before proceeding.

These operations have target0/expected revision0. New Start/reset/test tools need
411 kits. LGM5 record byte3 adds testing On/known in bits3/4; unknown is null.
Target status bits13/14 show testing/dark, bit15 marks idle hue in bits24–31.
`testMode`/`testDark` require fresh known reports, never implied by an old frame.
`deviceTools411` requires an explicitly selected Main bootstrap, exact build,
verified reboot and fresh full feed before receiver updates. Multi-device updates
automatically use supported-target standby, never gun/Main power commands, and
restore target normal power only after
the relay settles; failed restoration remains a failure, not an upload success.
Power ACKs require version4, exact request ID and a valid persisted revision.
No lost or malformed command reply is automatically replayed.

Current4.11 target low power blanks the RGB strip, holds red/green levels and
shows steady blue, with OTA blinking taking priority. Sleeping paired targets
report independently, since a normal-power gun cannot confirm their power echo.
This supersedes the earlier all-target-LEDs-off policy below; physical red/green
are held indications, not fresh link proof during standby.

4.10 adds LGC4 operation 17: global target 0, expected revision 0, one boolean
payload byte (On 1/Off 0). It is a Main-owned lobby transaction with a 6-second
bound and exact persisted per-device ACKs. Partial/unknown replies never mean
the whole fleet changed; a new explicit Off action can repair it. No automatic
mutation replay occurs. Start requires Main and all selected gun/front/back
boards on 410 with known low-power Off; unknown power state blocks readiness.
OTA remains available while all controlled target LEDs/IR and gun backlight/
audio/laser are off. Radios remain awake; this is not deep sleep.

Current 410 LGM5 record byte 3 uses bit 0 kitControls49, bit 1 LP On and bit 2 LP Known.
Readable `lowPower` is null until known/fresh, otherwise boolean. Old frames
retain their previous fields/limits. Relay/image markers `mainLease410` and
`lowPowerControl410` require an explicitly selected Main bootstrap and fresh
exact image/reboot/full-feed recovery before receiver updates. No unselected
Main is added. Active-game/OTA ownership cannot elect a replacement; idle
ten-second lease/election details are in [the radio contract](protocol.md).

The `kitControls49` tier keeps LGC4/LGM5 sizes and adds operations15/16.
Operation15 has target0, expected revision0 and `[kind,id,idleHue]` (kind1 gun,
2 target; hue0..240 in steps16). Main reserves a persisted ticket and returns
200 only after the exact receiver reset receipt. Its per-device deadline is
three seconds; an ambiguous response is never automatically submitted again.
Reset is lobby-only, clears gun–target ownership and transient gameplay state,
and preserves factory identities, physical siblings, names and match history.
Target idle display colors do not change factory pairing hue/channel.
Operation16 selects target gun1–15 with no payload/expected revision. The
selected gun persists Main generation+1 before ACK; source/authority changes
do not upgrade stale intent. The console follows only that exact newMain/term,
requiring fresh full monitoring within45 seconds. Home Wi-Fi rediscovers it;
arena Wi-Fi may require the operator to join the selected gun's AP.
Main derives the downstream proof in expected revision: bit31 means its
descriptor is known; low31 bits bind the canonical profile and descriptor
bytes (zero descriptor bytes when unknown). A known terminal descriptor must
match exactly after persisted transfer. With no known old-Main descriptor,
the selected gun retains its own terminal history while still requiring the
same profile; an active candidate never promotes. A zero low CRC is valid.

LGM5 record byte3 bit0 advertises fresh capability bit4 (`16`) for this tier;
other record-byte3 bits remain zero before 410. New controls require this proof, not the
409 version label. Explicitly selected Main bootstraps `kitControls49` before
current images, with verified build/reboot/full-feed recovery. No unselected
Main is added. Radio discovery/OTA for old assembled equipment remain intact.

4.9 keeps all 4.8 sizes below. Optional normalized `rules.irDecoder` is integer
0–3 (omitted at zero); wire rules byte15 carries it. Mode3 requires Lives plus
`unsafeIr:true`. Old presets/history default to Standard, not an implicit opt-in.
Draft/select/save never controls hardware; Apply remains explicit. Main, guns
and both targets must be409 before Start. `/api/relay` advertises `irTiming49`;
only an explicitly selected Main may bootstrap it before a receiver batch.

The console's Start dialog defaults to ready kits and sends an explicit confirmed
participant mask. Opening/cancelling is local-only; Main/source/game scope and
every selected kit are rechecked before dispatch, without silently shrinking it.
Direct API Start with no selection still includes all online guns, even those not ready; a missing kit or
applied mode/revision proof rejects the whole mask. Partial post-dispatch failure
is unknown, never confirmed success, and requires explicit Stop before retrying.
Final credit-pending reports suppress score freshness until settlement; a missing
ACK cannot silently declare a winner. Lobby mode changes preserve old credits.

Current control is LGC4/LGA4 (21/20-byte header, maximum148-byte command), IDs
1–15 with player zero reserved. Teams0–15 are real. LGM5 retains168-byte headers
and96-byte records, expands profiles to392 bytes and the registry to48 boards;
the maximum feed is5910 bytes. `/api/devices` plus `/1..5` provides six pages.
LGB2 holds15 build records (260 bytes max). Older wire/history readers remain
bounded to their original layouts, not silently upgraded to current authority.
New history records are version3; old winners/names/colours remain unchanged.

Updates bootstrap an explicitly selected Main via arena15V1/scopedTelemetryV2.
The `healthScope49` gun-image/relay marker repairs post-reboot report ordering:
after a new gun kit scope invalidates old metadata, its first later health sample
cannot clear already accepted firmware/capabilities/builds again. Targets and
legacy/no-scope guns still use health-bound invalidation. Select Main explicitly
to install this observer fix before newer gun receivers; version409 alone is not
proof. No IR/radio field, EEPROM or fixed-RAM layout changes.
The current API Main self-updates locally: its fresh online/capability and pinned
HTTP authority/image checks remain required, but its own radio `controlReady`
observation does not block that update or trigger self-reconciliation. Other
receivers still require radio readiness. This does not mark Main radio-ready,
relax gameplay controls, permit follower APIs, or change broken-feed repair guards.
Initial old-board migration requires Main1–9; old firmware cannot recognize
Main10–15. Dispatch/full-feed recovery require12422 free bytes and a6166-byte
block while preserving the6000-byte network reserve. The fixedDRAM caps remain.
Lost metadata ACKs use bounded paced bursts/cooldown; read-only discovery may
start without a boot nonce and never replays controls or locks gameplay.

RAM storage is independent of these wire sizes: 48 common board records share
15 gun-only report blocks, not 48 copies of player state. Fleet copies rebind
their internal pointers. Configuration transfer workspaces allocate the exact
dataset size only while active, preserving simultaneous send/receive. Deferred
write field snapshots remain immutable through flash yields/disconnects and
release at every terminal path. These changes add no polling or flash writes.
Active command storage is57 bytes, enough for every supported operation; the
148-byte parser ceiling is unchanged. Diagnostic receipt timestamps use16 bits
with separate known/fresh flags and full-width offline checks. Expired samples
stay unknown across clock wrap even when status or other measurements continue.

The 4.3–4.7 sections below describe historical protocols superseded above.

Every gun serves an API, not website files. Fleet reports are broadcast once;
each API records its own reception time. A non-main gun forwards controls to
the current Main. Local lives, clocks and cumulative scores do not depend on it.
Firmware 4.7 changes the gameplay radio reports, not the LGM4/LGC3 API layout.
An explicitly selected older Main bootstraps `efficientReportsV1` first; each
played gun/front/back kit requires 407. Old boards retain discovery and OTA,
not gameplay fallback. See the breaking boundary and exact packed sizes in
the protocol document.
The scoped telemetry hotfix keeps LGM4 unchanged. Health samples expire after
twelve seconds while connection/status proof still expires after four. Cached
capabilities/rules require live status and restart invalidation, not repeated
unchanged radio packets. Select Main to bootstrap `scopedTelemetryV1` before
its receiver batch; even older 407 builds need that decoder.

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
Firmware 4.5 uses rule flag bit 6 (`irCorrection`) in the same 32-byte payload.
New factory rules and fresh built-in presets default it to true. Saved Off
values and old preset/history fields remain unchanged; changing a default does
not silently apply rules to existing equipment or a running game.
Absent flags in older local presets/history normalize to false. Current clients
accept fire intervals down to 80 ms (the old 120-ms validator caused
`Invalid 4.2 rules`). Enabling repair requires Main/guns/targets 4.5; older
Main cannot apply the new flag. See the protocol for correction limits.
Firmware 4.6 adds `unsafeIr` (bit 7), legal only in Lives mode; older presets
default it to false. Main/guns/targets need 406 before new games. Pausing/resuming
requires an active descriptor; the UI and physical menu cannot offer it in the
lobby. Unknown or orphan playing reports show Stop, not a misleading Start.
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
For firmware 4.4 Start, LGC3 opcode 8 accepts an optional five-byte payload:
action 1, match zero (u16), then the exact selected-gun mask (u16, bits 0–8,
nonzero). Main rejects the whole request before persistence if any selected
gun/kit/settings is no longer ready. A 409/code 7 Start ACK's revision carries
the missing selection mask; a successful Start ACK still carries its match ID.
The legacy three-byte payload remains for older clients and physical Main menus.
The app/CLI use the explicit mask. No other action accepts the extended payload.
Main waits for persisted descriptor acknowledgements before any Start, then
verifies fresh playing/revision reports within ten seconds. The UI waits for
the exact participant mask and all selected reports, allows Cancel start with
the captured match even before a follower API sees the descriptor, and shows
missing IDs on timeout. No ambiguous command is automatically replayed.
Firmware 4.4 adds LGC3 opcode 14: target gun 1–9, one volume byte 0–30,
expected revision zero. Main delegates it through the existing request-bound
sound-command transport. The addressed gun journals the level before applying
it to DFPlayer; a 200 ACK's revision is that applied level. Duplicate requests
cannot replay a write. Zero mutes all sounds. Older Main/gun firmware cannot
accept it. The UI uses an explicit draft and does not claim a live volume report.
The All volume control reuses opcode 14, sequentially for fresh online compatible
guns. Each exact ACK must report 200 and the saved level. Its total deadline is
30 seconds; source/Main changes or ambiguous replies stop remaining commands.
Offline/old guns are listed, not claimed updated. No automatic command retry.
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

Firmware 4.5 retains one 1,024-byte image chunk until TCP accepts it and copies
queued TCP buffers. Zero/partial writes cannot skip bytes; a queued write with
failed `tcp_output` cannot be counted as zero and resent. Progress counts accepted
body bytes, not disk reads. An idle stream expires after 15 seconds. The fixed
memory budgets and 6,000-byte networking reserve remain unchanged. Include an
older Main in a 4.5 batch to install this streamer first; receiver-only jobs
cannot silently add Main. Verified full-feed recovery precedes receiver dispatch.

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
self-image is never dispatched through this shortcut. Running-image reuse also
requires a verified cached role proving Main's update filesystem is mounted.
On a first-use Main with no cache, the laptop copies the gun image through the
normal guarded storage inspection/initialization before dispatch. Unknown
non-empty storage still blocks initialization; no blind format or dispatch retry.
Laptop errors distinguish `UPDATE_STORAGE_UNAVAILABLE` (job journal could not
be written; receiver not dispatched) from `UPDATE_MEMORY_BUSY` (bounded RAM
wait exhausted). Terminal errors replace old waiting labels. `/api/builds?nonce=N`
requires the private password and stopped games, queues bounded identity probes
in the loop, and returns unknown fingerprints until replies arrive. LGB1 binds
host/Main/generation and nonce; old or mismatched results cannot skip a gun.
USB uses the same frame as bounded `buildsWire` hex inside LG1.
After a verified reboot, a missing identity reply permits one new nonce-bound
read after the same receiver/token/version is rechecked. It never repeats the
image or dispatch. A genuinely different fingerprint still fails verification;
an unavailable report is not described as an installed-build mismatch.
The 4.4 Main also advertises `targetBuildIdentity:true`. A private
`/api/builds?nonce=N&target=T` request probes one fresh selected target (1–254),
using only one extra identity slot. LGB1 record kind 2 identifies a target;
kind 1 remains a gun. The selected-target response contains one record with
the same nonce/Main/generation/CRC checks. Target replies are accepted only
for that selected MAC, current nonce and observed firmware, within three seconds;
they never refresh presence. A reboot/version change invalidates the identity.
Exact version/fingerprint matches skip caching/dispatch entirely. Unknown or
different builds are not current. An older Main needs one explicitly selected
Main upgrade before it can verify targets; no unselected Main is added.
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
The512-byte line/header buffer exists only during a request and through its
complete response, including the final newline. The1024-byte UART RX ring stays
resident. Low heap leaves unread input in that ring; it never executes or repeats
a command to recover memory.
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
Android 1.15 bounds NSD resolves to eight seconds, rejects late callbacks after
timeout/cancellation, and retains legacy IPv4 host addresses when newer APIs
omit their address list. Multicast reception is held only in discovery windows;
discovery is suspended in the background. Same-network/private-subnet/host-ID
checks and per-Wi-Fi sockets remain; no process-wide binding or automatic
command replay is introduced. Physical phone acceptance remains separate.

## Local statistics timelines

The existing local `/api/history` accepts an optional `timeline`, not a gun API
or radio extension. Old records omit it. Both laptop and Android validate:
`{version:1, startedAt:ISO, stepMs, players:[sorted IDs], samples:[[elapsedMs, ...rows]]}`.
Each row is exactly `[team, score, kills, deaths, shots, lives]`, in the record's
player-ID order. Unknown values are null. At most 120 samples, nine participants,
strictly increasing timestamps starting at zero, and 24 hours of observations
are accepted. The first observation and final sample must fit the result end time.
The existing 64-KiB result and 5-MiB history limits are unchanged.
Known terminal timelines are immutable; later enrichment can add a missing one,
but cannot rewrite an earlier recording. Arbitrary extras are stripped.
Sampling consumes existing snapshots every two seconds and decimates long games.
Team membership is sample-time scoped, including hot team changes; incomplete
membership makes totals unknown. Zero/unknown shots have no accuracy percentage.
Graphs cannot reconstruct periods when no console was recording and do not
change scoring, winners, game descriptors or firmware communication.

## Historical relay recovery controls

`metadataReconcile410:true` identifies bounded refresh after explicit update
synchronization. Main sends three paced Main-claim/read-only-154 pairs in the
existing queue; acknowledged cached metadata is requested again even when the
receiver already knows Main. Fresh receiver reports, not the sends, prove readiness.
Select Main once to install this tier. Its exact reboot/build, fresh full feed
and marker precede reconciliation of the unchanged receiver selection, including
initially unknown firmware/capabilities. Unknown receivers never dispatch early.
Active descriptors and observed-round fences block reconciliation/epoch changes.

The gun-only `dispatchMemory49:true` capability isolates dispatch admission from
monitoring contention. After learning it from the full `/api/relay`, the laptop
uses `/api/relay?scope=1` for receiver preflight, explicit-busy rechecks and
progress. This reply is below512 bytes and retains Main/generation, job token,
receiver identity, progress and reboot evidence; cache/image/capability recovery
still uses full status and a fresh full feed. An explicitly selected Main must
bootstrap this tier before current images, including target-only batches which
check the normal gun image's uploader requirement;409 alone is not proof.

After all response bytes are copied into TCP, producer bodies, retained headers
and the image's1024-byte workspace release immediately, without waiting for ACK.
Unaccepted bytes remain retained and the large-response lease stays until socket
completion, so another queued monitor cannot duplicate that body. An explicit
RAM-busy dispatch reserves a renewable one-second large-read admission fence;
existing sockets drain normally. Successful journal/dispatch clears it, otherwise
it expires without client renewal. The30-second retry bound,12422-byte dispatch
threshold,512-byte allowance and6000-byte networking reserve are unchanged.
Lost replies, other errors and partial flashes never trigger automatic replay.

Laptop `/api/ota/stop` pins host, generation and job ID. It stops future devices;
an active flash is observed to completion, never cut. A supporting Main accepts
private POST `/api/relay` with the exact token only while waiting for a pull,
journals cancellation and clears only that queued update. `/api/ota/clear`
dismisses a terminal job while retaining its outcome; Retry selects one device
and rechecks its version/build before dispatch. Offline selections remain visible
and refresh as equipment returns. Lost/invalid dispatch replies are not replayed.
Only explicit HTTP 409 command-busy rejections receive bounded scope-checked waits.

The fleet-memory tier advertises `fleetMemoryV2:true` and diagnostic
`txPeerCount` (at most six). Only one immutable response larger than 512 bytes
may be held at once. A second monitor/result/device-page read returns 503
without reserving its body. Large reads also refuse pending/serviced HTTP
writes, including reentrant calls while dispatch journals its job. Tiny relay
progress remains available; reads retain the 6,000-byte network reserve.
Before a receiver is told to update, dispatch requires 11,510 free bytes and
no large response lease. The explicit 503 `Relay memory busy; wait for status
response` may wait/retry at most 60 times, 500 ms apart within a 30-second budget,
with fresh Main/token
checks. Other 503s and ambiguous/lost dispatch replies are never replayed.
Include Main explicitly once to install this tier before receiver updates;
an unselected Main is never added. Version 406 alone cannot identify the tier.
Host tests cover 36/40-device feeds and overlapping clients; live RF/TCP heap
acceptance is still required before calling the fleet field-tested.

`relayFailureReport:true` identifies job-bound stream failures. A failed response
or premature client disconnect fails only its captured token, cancels unsent
copies of that dispatch, and reports failure code -201 immediately. If a receiver
has requested the image but zero bytes are accepted for 15 seconds, its job also
fails instead of showing Uploading 0% for three minutes. The timer is wrap-safe
and excludes Main's local self-flash. No-body waiting is not partial flash;
full-body enqueue still waits for the exact post-reboot/build receipt. Stale
callbacks cannot fail a replacement job or increment its progress. Select Main
explicitly to install this capability before receivers; version 406 alone is
insufficient. Stream failures do not claim the receiver resumed its old image.

`runtimeMemoryV3:true` identifies native TCP idle limits and the dynamic cache
workspace. API/image sockets have a 15-second native inactivity timeout even
when their response cannot poll a full send window; TCP ACKs refresh it, so
progressing long images are not cut after 15 seconds. Failed snapshots release
their body and large-response lease immediately; retained image buffers/headers
also release on failure. Queued TCP data owns copies, not those freed buffers.
Cache workspace allocates once in the serviced loop and releases after finish,
abort or failure. Receive callbacks still only validate/copy. Snapshot admission
includes 512 bytes for response/header overhead in addition to the 6,000-byte
network reserve. Tiny memory diagnostics add `apClients` and `largeSnapshot`.
Select Main to bootstrap this tier before receivers; never infer it from 406.

Desktop Auto keeps its normal five-second retry, but waits 20 seconds on memory
pressure and does not probe a failed origin twice in one attempt. Refresh remains
an explicit immediate retry; game/command writes are not automatically repeated.

The relay hotfix preloads image bytes before publishing a successful header,
sends the first body without waiting for a header-only ACK, disables Nagle and
retains all unaccepted bytes. TCP copy memory is budgeted on every write.
Immutable monitor/build responses use the same retained-write engine without
a second body buffer. Receiver clients use an explicit stream timeout.
Successful nonce-bound build replies cancel their queued probe retries.
An unanswered pull expires after 12 seconds, not three minutes.

Selected updates carry an explicit stopped-game assertion, rejected by Main
while an active descriptor exists. Supporting targets persistently clear only
the stale round reservation, retaining owner, sibling and pairing token. Legacy
targets still need their owner to send the stopped state. Receiver reservation
refusals are explicit. The `relayFirstBody` capability requires an explicitly
selected Main upgrade before new relay images; Main is never silently added.
