# Deployment checks

## Wake feedback / receipt fix prepared · 2026-12-04

Gun 4.23 keeps normal initial/lobby content on the unlit LCD, including saved
standby boots, and adds wake-hold feedback, cancellation and a
both-buttons-release latch. It also accepts an actual same-ticket power receipt
over an unknown Main command placeholder, without changing confirmed-receipt,
scope, freshness, presence or pending-command completion guards. Physical wake
remains gun-only; targets retain 4.17 and their own power state. The existing
immediate receipt and bounded three-second repair cadence are unchanged.

Console 1.32 / macOS 1.18 also show an individual stale power icon as unknown,
not cached sleeping; a fresh applied gun wake leaves target power independent.
Production-code/stubbed-LCD, actual Main receipt/monitor and UI transition tests
cover lost/reordered reports, equal-ticket collisions, stale scope/restart,
failed persistence, unlit progress/cancel and unchanged sleeping targets. These
are software checks, not a physically observed button/LCD test.
No 4.23 board has been flashed in this step: fresh home discovery found no guns,
and the USB inventory contains no equipment data port. The checked images can
be deployed once equipment is reachable with fresh Main/identity/power proof.

## Final control / LED rollout · 2026-12-04

Guns 1,2,3,4,5,7,8,9 now run 4.22; Targets 1–9,16–22 run 4.17.
Both independent gameplay floors remain 412. Repeat home-update job 604836821
previously verified all 24 exact 4.21/4.17 builds and skipped all without dispatch.
The gun-only 4.22 follow-up leaves the target image byte-for-byte unchanged.
Job 2068894174 transferred all eight guns, with three overlapping pulls and Main
last. Guns 4/5 had transient post-reboot identity-check failures; fresh nonce
checks in job 1634743511 then verified all eight exact builds and skipped all
eight without sending another image. The earlier failed outcomes remain recorded.
Identities, siblings, pairing records and stored-data readers were preserved;
no initializer, storage format or physical renumbering was used. ArduinoOTA and
the migration relay are removed; assembled boards older than 4.13 still have
the checked one-time USB recovery path.

Main Gun 3 / generation 46 passed the eight-kit 4.21 live control test: Start
took about 4.7 seconds to all playing; immediate Stop took about 1.8 seconds
to all stopped, without a Main reboot or connection loss. Rule revisions reached
all eight guns in 2.3–2.5 seconds. The original 3000-ms respawn rule was restored.
Three later five-kit cycles passed, including immediate Stop during an accepted
kill command's retry drain. Final 4.22 acceptance explicitly selected Guns
1,2,4,5,9 (mask 283): both cycles passed Start in 3.1–4.0 seconds and Stop in
1.2–1.7 seconds, without changing Main boot/generation. A restart during final
score capture returned untouched Busy/revision 0 in 130 ms; the terminal game
stayed unchanged. Both scoped frozen results were verified before another Start.
The 14-second Score / 2-second Lives settling window is preserved and visible
in the UI. After Main OTA, testing-Off was explicitly established before the
new Start intent; an earlier testing-exit Busy/ticket was not replayed.
The control tests used no physical IR shots. Range, audio, manual button holds
and visual LED timing still require physical acceptance.

Live-game targets now show all nine LEDs steadily, with a 100-ms visible white
death flash followed by darkness. Lobby animation is retained. Team selection
previews the paired targets without persisting each button press, starts from
their current color and reopens on the black-button hold outside a game.
The palette uses bright LED colors; stored custom and historical colors remain
accepted. Scoped preview, lost-packet and standby regressions are retained.

All five firmware environments, host native/Python tests and the pinned IR-library
checks pass. Firmware code head `75f60849cb5fa2b14fb0c3c2d4a9dc9e7e9133c9` passed
all five CI jobs. The final console-only patch labels absent saved-kit targets
Unknown instead of falsely claiming Not paired; it invents no identity/presence.
macOS 1.16 and Android 1.30/code 31 package that UI. The APK retains the signer;
the private handoff manifest records its verified Drive name/hash and final checks.
PR #8 is prepared for review, not merged.

The final global standby request was not fully confirmed: Target 21 disappeared
during the awake test, last seen at 06:00:09 Europe/Paris. The other 23 boards
were confirmed in standby at 06:11:03. Overnight read-only observations also
recorded Target 3's sustained loss (last seen 08:15:05), Target 20's return/reboot
near 08:58, and later short or sustained target losses. Gun 3 / Target 19 changed
to normal power near 08:57 and returned to standby near 08:59. At the 09:00 report
cutoff, 19 boards were reachable in standby. Target 19 was last seen at 09:01:15;
the final 18 reachable boards are all confirmed in standby. Missing Targets
3,4,19,20,21,22 need physical power/charging inspection. These stock boards have no battery sensor; missing
radio reports are not proof of physical shutdown or battery exhaustion. The
private timestamped morning report separates these events and power intervals.
Do not describe this as a fully healthy 24-board standby acceptance.

## Historical checkpoint: direct-only cleanup blocked · 2026-12-03

The complete physical inventory is migrated: Guns1,2,3,4,5,7,8,9 run415;
Targets1–9,16–22 run413, with exact image/reboot/build proof and scoped standby.
No pairing reset, provisioning, real game or storage format was used.

Direct gun job1911511869 updated1/2/3, then4/5/7, then8; Main9's current build
was skipped by fresh nonce identity. All seven flashed guns passed exact reboot
and build checks. Download timestamps prove three concurrent transfers; each
631456-byte gun image took about14–17 seconds. Current gun415 MD5 is
`d7e7f0871e44e52141fd06a3972b2531`. Main9 previously verified this image in
job515552554/token10372988 with heap15032/maxBlock14712/monitor3386.

Direct target job768388400 verified Targets1/2/3 with tokens14570055/3830613/
16588058. Three416704-byte transfers overlapped, taking about7–8 seconds.
Target4 then explicitly rejected for RAM before dispatch: heap12344 vs12422,
largeSnapshotfalse. Targets5 onward were not dispatched. No uncertain write
was repeated. Evidence remains private in `.build/direct-*-wave-check.log`.

The separate cleanup removes Main image storage/streaming/dispatch, the migration
UI and parent FleetUpdater. Journals/results and unused old image files remain;
mounts never autoformat. `/api/ota` is bounded to512 bytes, with a read-only old
status-name alias. Retry requires a fresh running build; Main recovery waits
read-only within30 seconds. All networking/dispatch/full-feed guards are unchanged.

| Prepared cleanup image | Bytes | Fixed DRAM | SHA256 |
| --- | --- | --- | --- |
| Gun416 | 599888 | 51952/57344 | `7fbe18d7e427f8af92ae81a79ed5574e0ba52f9138dc86627242508122aa7c5d` |
| Target414 | 411040 | 36840/49152 | `e513daad1cfd3d3fd8f8ed1cb1217c19e88ea025fb41cd891eaa0af3521ed4bd` |

516 JS tests plus native/Python checks, all five firmware environments,435 pinned
IR frames and Android unit tests/lint/assembly pass. Android1.27/code28 has14
validated assets and the unchanged signing certificate; its255886-byte APK SHA256
is `4dbefaec7bd9090cd735ddfceb21c7a78a5279cf305980a4191052a17fc70709`.
The macOS1.13 signature/project path and unchanged local history were verified.
The new direct-only update UI was checked in Demo, not claimed live hardware.

Gun9 became unreachable at192.168.1.99; ping, HTTP and discovery did not find it.
The cleanup bootstrap stopped at its initial read, before any dispatch/image was
sent. No cleanup416/414 image has been flashed yet. Cause is unconfirmed; connect
exactly Gun9's data USB with stable power for checked recovery/boot and the final
fleet rollout. The PR remains draft. RF/IR range and physical pairing acceptance
remain separate from these OTA/build proofs.

## Direct home OTA live rollout · 2026-12-03

The installed macOS console/backend now uses the `direct-home-ota` worktree.
All eight physical guns (1,2,3,4,5,7,8,9) have verified gun415 images; target413
is independent and its image is unchanged by the gun-only fixes. Gameplay floors
remain412. Main is Gun9/generation45 on channel11; its terminal descriptor
`040000000c000009`, configuration, identities and existing pairings were preserved.
No real game or pairing/reset operation was started.

Gun415 avoids standby follower election, releases former-Main home routes and
releases immutable dispatch fields before RAM admission. Minimal private dispatch
HTTP avoids general-client header/socket overhead; lost replies still never replay.
Main's direct self-update685913375/token15880761 verified its exact running MD5
`6ba673d3d056c2a529e9555c65f625ea`,631456 bytes, reboot and fresh full feed with
heap13272/maxBlock8912/monitor3386. Main and the updated receivers stay in standby.

Verified target413 migration outcomes:

| Target | Job | Token | Main heap before → after |
| --- | --- | --- | --- |
| 1 | 1535399988 | 12007203 | 13880 → 13552 |
| 2 | 1391682518 | 11394080 | 13552 → 13224 |
| 3 | 4005934444 | 68897 | 13200 → 12872 |
| 4 | 87576247 | 15412522 | 14872 → 14544 |
| 5 | 217631298 | 16682787 | not recorded here |
| 6 | 3576400926 | 11651861 | 14536 → 14208 |
| 7 | 220574427 | 8991253 | 14544 → 14216 |
| 8 | 2655341118 | 15187738 | 14216 → 13888 |
| 9 | 1829862837 | 9303331 | 13840 → 13512 |
| 16 | 3892446395 | 4304929 | 13336 → 13008 |
| 17 | 3730995165 | 4131357 | 14824 → 14496 |
| 18 | 1109960926 | 8890655 | 14496 → 14168 |
| 19 | 3277480526 | 12581921 | 14168 → 13816 |
| 20 | 2370387448 | 9864473 | 14208 → 13880 |
| 21 | 3767635242 | 201762 | 13816 → 13488 |
| 22 | 3127206763 | 5780771 | 13488 → 13160 |

Target20 first positively recovered its old409 build before a new scoped job;
the earlier uncertain token was not repeated. Target1 temporarily lost fresh
presence after its successful update, then returned on413/standby without a
second flash. Target4's first RAM rejection and Main's first self-dispatch RAM
rejection explicitly left their receivers untouched. No RAM limit was lowered.
Job2655341118 was deliberately stopped after its active Target8 flash settled;
the job is cancelled but that device's exact receipt/build outcome is complete.

629 JS tests plus native/Python checks, all five firmware environments and the
focused direct-job slot/transport regressions passed before cleanup. The complete
inventory and later direct trials/cleanup status are recorded above.

## Direct home OTA prepared · 2026-12-03

Gun/target413 add authenticated laptop-served maintenance images, three-receiver
waves, persisted Main/laptop job intent and exact reboot/build proof. Main sends
the existing bounded election hold before its last self-update; consumed tokens
never auto-replay after a failed pull. The radio/RX/IR/storage sizes and6000-byte
network reserve are unchanged. Gun/target release labels are independent; their
gameplay floors remain412. Compatible412 targets can play with413 guns.

Host regressions, all five memory-gated firmware builds, pinned IR library and
Android unit tests/lint/assembly pass. The Main relay remains explicitly labelled
one-time migration until the complete physical inventory has verified direct
support. No board has been flashed by this branch yet: the other firmware session
is actively updating the same fleet. Direct TCP/DHCP/parallel reboot/physical
acceptance is pending; these software checks are not fleet or range proof.

## Update settlement / physical gun wake prepared · 2026-12-03

Job676077429 verified Target4, then failed in power restoration. Ordinary laptop
monitoring had resumed during power checks and completed-receiver transitions,
competing with the updater's full-feed reads. Monitoring now stays paused through
the whole batch, including power cleanup, and during bounded commands. A pending
command holds its transport route, not score freshness. Ordinary reconnection
is not pinned to the obsolete recovery generation16; controls/jobs retain exact
captured Main scope. Main9 was subsequently observed at generation26.

Main9's verified4.12 update1841939050 restored direct visibility of Targets1–7:
its older410 decoder rejected their new test/idle-color status bits, while paired
targets could remain visible through older gun reports. Missing metadata remains
unknown, not fabricated capability or identity. No kit reset was used.

Gun standby now fixes the arena channel and keeps Wi-Fi/API serviced. Holding
blue+black for2 seconds locally journals only that gun's next power revision;
it needs no Main reply and consumes the hold until release, without opening a
menu or waking targets. Delayed old sleep commands cannot overwrite it.
Prepared Gun412 is621248 bytes, fixed DRAM52804/57344, SHA256
`a45f7a86898dbb11df18dea1894ab51c3518949f23e739a24734540cf3a7a9f8`.
Target image remains413232 bytes/SHA256
`97596de602f5a71394596b8c52442ae44d164ca134dbfa2e822f6d4443ae29c5`.
All five builds and focused power/monitoring/wake regressions passed. The native
TCP test uses an enum constant so the no-PIO host model also builds under clang.
Physical button acceptance and the complete fleet rollout remain separate checks.

Android1.26/code27 passes native tests/lint/assembly and the14-asset import closure;
the signing certificate is unchanged. [LaserGame-1.26.apk](https://drive.google.com/file/d/1wkqG9nUWFZA-3B6qsWVrgm1F7i3EjzFB/view?usp=drivesdk)
is256386 bytes, SHA256`361f7891afa507770d7ae340002349f0a9228411dcf842cc34528c91ee5742c5`;
uploaded/downloaded bytes match. macOS1.13 is reinstalled with verified signature.

## 4.12 OTA lifecycle hotfix prepared · 2026-12-03

The pinned server disables the native client timeout before responding, after
the API handler set it. Image/packed responses rearmed it, but basic status and
deferred OTA replies did not. A socket with no send space or outstanding ACK
timer could retain its request indefinitely. The link-time timeout wrapper now
maps that zero to15 seconds; explicit nonzero limits and ACK activity survive.
Relay status and deferred commit replies use the retained/copy-owned response
path with the existing network reserve. Cached image files close after the last
read, while pending/TCP copies retain the bytes until acceptance. No premature
flash success, ambiguous replay, identity write or weaker RAM guard is introduced.

Prepared Gun412:620912 bytes, fixed DRAM52796/57344, SHA256
`129af4cfbc423dc27e6bfd07a8f35c45e1774e2b41bcefc189e58d9130377ee3`.
Target412:413232 bytes, fixed DRAM36732/49152, SHA256
`97596de602f5a71394596b8c52442ae44d164ca134dbfa2e822f6d4443ae29c5`.
The label remains4.12; exact image/build proof and `otaLifecycleV1`, not the
version alone, require selected-Main bootstrap before receiver updates.
595 JavaScript tests,48 Python cases, native executables and all five firmware
builds passed. Regressions include48 stalled status/dispatch pairs,48 file-stream
lifetimes, delayed ACKs, zero/partial writes and allocation failures. The timeout
wrapper is linked into the checked image and called from the pinned server.

This hotfix has not been flashed or verified in a live batch yet. The operator's
older-image batch1178896365 verified Targets3/6/9/16/17, then rejected Target18
before dispatch for RAM contention. Later Main7 status showed8344 free bytes and
a live large-response lease; Gun7 subsequently stopped responding. Discovery
then found reachable Main Gun9 at192.168.1.99/generation16 on410. These are
observations, not proof of which retained allocation caused the hardware failure.
Unknown firmware/update capability labels now say awaiting reports; they do not
manufacture USB requirements or enabled update proof.

## 4.12 / console1.25 / macOS1.13 · 2026-12-03

Gun-only power is separate from kit/global controls. Target standby blanks RGB,
holds red/green and keeps blue steady, with OTA blinking taking priority.
Sleeping links remain visible but never play-ready. Confirmed colors survive
ordinary disconnect/re-pairing in RAM; menu drafts no longer change RGB.
Red exits ordinary gun menus, preserving the Main passcode exception, and the
ready screen counts existing ready-player observations. Notifications overlay
bottom right without shifting equipment; demo checks verified gun-only and kit
toggles and identical card position before/after notices.

OTA job2106396460 verified Main Gun7 and Front21/Back22 on412, with exact tokens
14605057/7199509/4553494 and full-feed recovery. Main7/generation15, terminal
descriptor040000000c000009, identities, reciprocal siblings and finalized kit
pairing remained intact. No real game was started. The later full-fleet rollout
is recorded separately; this entry is not proof that other boards were updated.

All five firmware builds passed once;16 focused checks and native LCD checks
passed. No repeated full local suite was run after the operator requested fast
iteration. Physical LED timing and IR/RF range remain bench acceptance items.

| Checked image | Bytes | Fixed DRAM | SHA256 |
| --- | --- | --- | --- |
| Gun412 | 619600 | 52796/57344 | `a28c1149ed4cd80dd321b3501c014a39d46f9750afd2e006216872f2c59c7b11` |
| Target412 | 413216 | 36732/49152 | `5e00894947db80bd6242adf64428bd937283d0235d16bf94e75ed311d3b37ec8` |

macOS1.13 is installed with verified signature. Android1.25/code26 assembled
successfully; all14 packaged web assets match, and the signing certificate is
unchanged. [LaserGame-1.25.apk](https://drive.google.com/file/d/12Uga_2O-lhCxvdsfr0B6VRSOCbP7sdBP/view?usp=drivesdk)
is256298 bytes, SHA256`9722fe18745d3f975f7abbf15fe9e1f491e39e36d4914e14f32710b10e3a7784`.
Uploaded/downloaded bytes match exactly; phone installation is not claimed.

## Target standby hotfix / Front21 verified · 2026-12-03

Automatic update standby now sends power controls only to targets, never guns
or Main. Unverified paired builds wait until their checked upgrade before standby;
there is no global-power fallback or ambiguous-command replay. The laptop backend
was reloaded between terminal jobs, retaining completed job2629481460.

Target low power blanks the RGB strip on entry and refreshes black every500ms,
holds red/green levels and shows steady blue, overridden by OTA blinking.
Sleeping paired targets report/discover Main directly: a normal-power owner
rejects their different power echo and cannot safely relay their status.
Normal IR, heartbeat rates, pins, pairings and EEPROM layout are unchanged.

Front21's USB inspection found valid factory-bound A/B generations13/12, a
matching mirror, sibling22, saved owner7 and valid LP10 On ticket71. Its data
was not erased; the old target firmware's standby policy explained red going
off after startup. The operator then explicitly requested an immediate fix.
The normal checked USB upload preserved that configuration, verified image and
pre-boot sector hashes, observed one4.11 boot on the same handle, and completed
with exit0. No provisioning, override or extra serial reopen was used.

Prepared target413136 bytes /36724 fixed DRAM, SHA256
`25fe710d0bb8dbfc81629e879dbfbbc02f59bd2307078a48920b986e6960337b`.
Main7/generation15 subsequently reported Front21 online with lowPower=true,
sibling22 and owner7 while Main and Back22 remained normal power. This verifies
the reporting fix in that state, not physical LED timing, IR/RF range or power
life. Back22 has not received this hotfix in this pass. Evidence is private
`.build/target21-standby-hotfix-flash.log`. All five builds/pinned IR checks and
589 JS /48 Python plus native regressions passed before deployment. No extra
tests were started after the operator requested immediate flashing.

## Front Target21 recovered by explicit sector replacement · 2026-12-03

The operator explicitly waived preservation of this board's old EEPROM sector
and approved Front21/sibling Back22 recovery. Factory E8:DB:84:98:6E:40 and real
4-MB flash were verified. Earlier ROM/stub comparisons showed changing bits in
the old mirror; this did not establish a dead chip. The first write reached an
exact pending Bank A payload, then short unaligned readback failed before its
commit marker, mirror erase, firmware programming or normal boot.

Three later aligned reads of Bank A matched the exact factory-bound header and
Front21/Back22 payload. Bank B was erased and the preserved legacy sector was
stable. The verifier now reads aligned sectors for small writes; regressions
cover headers, payloads, markers, truncated reads and cross-sector refusal.
48 Python tests and586 JavaScript tests plus native suites passed.

Completion did not replay Bank A's payload. It verified and committed that
pending journal, replaced only the waived0x3fb000 sector, verified repeated new
mirror reads and preserved Bank B/0x3f9000, then uploaded the already-checked
normal413040-byte target411 image at115200 baud. Image MD5 and configuration
checks passed before one normal boot on the same handle. Exit0 and stagecomplete
reported Front21, sibling22, unpaired gun0. No initializer, full-chip erase,
other board update or extra post-boot serial reopen occurred.

Private evidence: `.build/target21-completion-2026-12-03.log` and factory-bound
capture1796256766014088000. Image SHA256 remains
`a24560901a12608b727b86e9e36c122a00893207160ec5c903d390488f32db92`.
Old raw captures remain available but are not stable recovery checkpoints.
Main was unreachable, so this proves USB recovery/boot, not radio pairing,
LED output, RF/IR range or long-term flash health. No further write was repeated.

## 4.11 prepared / console1.23 · 2026-12-03

Independent test mode, per-device power/color, atomic reset/wake, dismissible
15-second notices and multi-device OTA standby/restoration are prepared. No board
was flashed, reset, provisioned, paired or used for a real game in this pass.
USB Target21 remains unrecovered; its unstable-read inspection below still applies.
Include an older Main explicitly for deviceTools411 bootstrap; all played kits
need411. Physical LED/IR/power/reconnect acceptance is still pending.

The interrupted test fixture extracted a forward declaration rather than the
test-mode function. It and three ordinary-path fixtures now exercise the actual
cached-mode guards. Power ACKs validate version/request/revision; new regressions
cover malformed replies and Main/game changes without command replay. Blank
target provisioning treats the new96..135 receipts as meaningful, preserving
only unused136..231 padding. Existing identities/journals are not reformatted.

Release verification:586 JavaScript tests,45 Python tests, native suites, all
five PlatformIO environments and435 pinned-library IR frames passed. Android
1.23/code24 unit tests/lint/build and14 exact packaged assets passed; signing
certificate remains2e9d6c2ca3b8ddc2094e030f673b6fe95d282c2cab1ae31caf5163f5214d2bb7.
The installed macOS1.12 signature verifies; the backend uses this checkout.
Demo desktop1280x720 and phone390x844 checks cover testing, per-target setup,
power icons and2x8 swatches, with no browser errors or real device commands.

| Prepared image | Bytes | Fixed DRAM | SHA256 |
| --- | --- | --- | --- |
| Gun411 | 619280 | 52848/57344 | `7b2d692543ebbac0af2bc2428d6ff75d79f1f7b536f9a37f182ece365924eaa9` |
| Target411 | 413040 | 36724/49152 | `a24560901a12608b727b86e9e36c122a00893207160ec5c903d390488f32db92` |

[LaserGame-1.23.apk](https://drive.google.com/file/d/1Rm9IvMEz0itLBn1e9hsJ4GmkGnrHw06B/view?usp=drivesdk)
is255858 bytes, SHA256`0c2a7b6f50bbf31fe30dda3b2d7600390ac49d6b78ed00bbd6b1100da98f596e`.
Uploaded/downloaded bytes match exactly. Previous shared APKs remain unchanged.
This is build/package verification, not phone installation or fleet acceptance.

## 4.10 verified online equipment and low power · 2026-12-02

The operator deliberately powered off the other equipment, leaving Guns7/9
and Front Target3 online. Final job2522276318 explicitly selected those three,
bootstrapped Main7 first, then verified every receiver's reboot and build.
Main remained7/generation13/channel11 throughout; terminal descriptor
`040000000c000009` and its policy were preserved.

| Device | Verified final relay token |
| --- | --- |
| Main Gun7 | 8619009 |
| Front Target3 | 1982229 |
| Gun9 | 12947734 |

The final gun image is608384 bytes, SHA256
`74908c87ef8ed2a99cd38166789cf8e4bbfb1abacb5ec3b0ebaa0ff1afeb1743`,
MD5`c625dabd30ae1cda40072c8bf9bc36dc`, fixedDRAM52512/57344.
Target is407872 bytes, SHA256
`968ef335bba2d2b1d0e50bbec37ebbf56eefe9e81fc9a7184c8ad4905456d328`,
MD5`08f1a6cd9172a8922d1ff9ff233d8750`, fixedDRAM36652/49152.
558 JavaScript and45 Python tests, native tests, all5 PlatformIO environments
and the435-frame pinned IR tests passed before this final rollout.

Target3 previously accepted a fresh Main7-bound build challenge while its
cached capability authority was stale. `metadataReconcile410` now follows
explicit Main reconciliation with bounded existing read-only metadata resync;
the live target preflight then succeeded. Its factory MAC
`F4:CF:A2:EF:E8:51`, physical Back4 sibling and saved owner8 were preserved.
Earlier whole-fleet requests stopped before receiver dispatch when powered-off
boards became unavailable. They were not silently removed or claimed updated.
The local backend was restarted only between terminal jobs, never during a
flash, and its verified outcomes were retained.

The operator explicitly requested Low power on afterward. One scoped op17
request713926025 received persisted application ACK200/code0/revision49.
Fresh reports confirmed Main7, Gun9 and Target3 all at410 with lowPower=true;
the Main's OTA/relay API and exact running-image manifest remained accessible.
After this check Main reported14936 free bytes and10736 maximum block. No game,
kit reset, identity rewrite or Main promotion was performed. Physical LED output,
battery savings, IR range and active-game election remain separate bench tests.

The local connection was then cleared and freshly rediscovered in Home Wi-Fi
mode with an empty configured origin and no USB reset consent. Main7 was found
again and the full three-board low-power feed verified. The displayed DHCP
address at this check was192.168.1.136, not a saved required address. Future
online equipment can use the same checked role images and Main-owned Update
workflow; powered-off boards were not updated or switched to low power here.
USB Target21 is not included in these radio/firmware proofs; its unrecovered
inspection is recorded below.

## 4.10 console release · 2026-12-02

Android 1.21/code 22 passed unit tests (103, no failures), lint and assembly.
All 14 packaged dashboard assets are byte-identical to this checkout and the
import-closure check passed. The header contains Reset all kits and Low power
on/off; idle reset gating has no persistent per-gun report warning. This is
packaged-source verification, not a physical phone or low-power hardware test.

[LaserGame-1.21.apk](https://drive.google.com/file/d/171ogxX5OBZzaP-AuNHf26kZH1ijp3HMS/view?usp=drivesdk)
was uploaded to Drive and downloaded bytes were verified exactly: 247,446 bytes,
SHA256 `f7587ba070136f677e395bf86b7fd862a3410906c1eef4296a6bec4cd5d81124`.
Its signing certificate matches the previous 1.20 release:
`2e9d6c2ca3b8ddc2094e030f673b6fe95d282c2cab1ae31caf5163f5214d2bb7`.
The previous shared APK remains unchanged.

macOS 1.11/code 11 was built, installed at the existing user Applications
shortcut and passed strict signature verification. The running app/backend
was not restarted during firmware rollout. Firmware deployment and actual
USB recovery proofs are recorded separately; these app checks do not imply
that all boards have received 4.10 or prove RF/IR range or wiring.

## 4.10 USB recovery inspection · 2026-12-02

The operator approved provisioning the connected board as Front Target21,
sibling Back22. Its verified factory MAC is `E8:DB:84:98:6E:40`; the existing
mirror has no valid target/gun identity, owner, token or typed record. Earlier
inspection found erased A/B banks and no recoverable legacy identity. Two
nonzero bytes in unused target padding (167/177, value64) meant the complete
first256 bytes were not blank; the original guard rejected before programming.

The scoped preservation path requires the exact factory and full mirror SHA256,
preserves bytes96..231 and256..4095, and still rejects nonblank meaningful fields,
occupied journals or recoverable legacy identity. Its new host tests cover
padding preservation in the verified bank/mirror, checkpoint changes and
nonblank identity/pairing/power/Main/update fields.

The actual board then failed the exact checkpoint guard. Three repeated mirror
reads on the same handle at115200 were inconsistent, even though each read's
MD5 matched the stub's corresponding bytes. That MD5 covers the already-read
buffer; it is not independent proof of stable flash cells.

Read-only diagnostics decoded the initial flash clock as20MHz with basic
single-I/O mode. At10MHz, raw0x03 reads of the first256 bytes matched, but full
4096-byte reads had different hashes. A bounded four-byte reader exhausted its
deadline before a third full pass; a64-byte reader completed three full passes.
Requesting1MHz with PRE9/N7 was changed by the ROM path to PRE9/N3, giving an
observed2MHz register0x243043; its three full-sector raw hashes still differed.
No meaningful target configuration variation was observed in those captures,
but the preserved sector tail was inconsistent across sessions. A partial or
majority-voted capture was not substituted for the required full checkpoint.

All volatile controller registers were restored and the board was left in its
bootloader. No image/configuration programming occurred during any attempt, and
no normal application boot was attempted. Target21 is not claimed recovered or
provisioned. Power/cable/flash access needs physical inspection and stable reads
before another recovery attempt; neither these results nor stable short reads
prove a dead flash chip or a specific faulty component.

Host verification passed552 JavaScript regressions and45 Python tests, including
unstable-read rejection before programming/reset. These checks do not establish
USB board health, IR/RF range, battery stability or complete fleet deployment.

## Thirteen-board update / dispatch-memory isolation · 2026-12-02

The operator authorized the general upload fix, selected Main4 bootstrap and
the remaining Targets19/20 and Guns2/3/5/7. The original job1725402142 had
completed Targets3–8 but exhausted RAM admission before dispatching19. Those
six targets were not reflashed. No game, pairing/rules control, USB reset,
initializer or storage format was sent. Main remains Gun4/generation12 and
descriptor040000000c000009 remains terminal.

`dispatchMemory49` releases producer storage after TCP copies every byte,
keeps the large-response lease through socket completion, uses compact scoped
receiver progress and gives busy dispatch a renewable one-second read fence.
The6000-byte reserve,12422-byte dispatch threshold,512-byte allowance and
30-second admission bound are unchanged. Target-only batches also require the
checked gun image's Main tier, without adding an unselected Main or changing
target firmware. Commitsfd785bb /84d776c are separate restore points.

Main job4197114181 bootstrapped through the normal protected relay, with exact
image/reboot/full-feed recovery and the advertised capability. Remaining
job2790123354 completed every selected receiver with reboot and build proof:

| Device | Verified relay token |
| --- | --- |
| Main Gun4 | 1652993 |
| Target19 /20 | 9244697 /6736156 |
| Gun2 /3 | 13340951 /14247701 |
| Gun5 /7 | 6552091 /349722 |

Gun image593952 bytes, SHA256
`0bd04aea0687e88d2b1c34258ce37197c93ea4d204ccf23d0572bbe1a70fc641`,
fixedDRAM52252 /57344. Target image402304 bytes remains byte-identical:
`14a4d650733cd249bf6772d186047ce44d1fb441083e1ae4e1feaada9ac62401`,
fixedDRAM36480 /49152. Main verified full running MD5/size; fresh independent
nonce probes then matched all five guns2/3/4/5/7 and eight targets3–8/19/20.
Fingerprints are build diagnostics, not image authentication.

Four fresh samples over30 seconds kept all13 online at409 and stopped. Gun3
has finalized19/20 links; the other saved/offline/unpaired kits were untouched.
Known gun names/factory identities and reciprocal target associations persisted.
Target5's factory/sibling metadata remains unknown in Main's live view after
restart (Target6 still reports sibling5); its fresh exact build proof passed.
Unknown diagnostic samples were not counted as zero. The live profile reports
revision17 after reboot, versus16 in the earlier cached terminal observation;
no Apply was issued and this log does not substitute that live profile for a
historical end profile.

Main reported16224 free bytes just after bootstrap; with active monitoring and
final probes it sampled12512–12552, maximum block7992. During a gun transfer,
it reported8792 free and8528 maximum block, while large monitoring was refused.
Compact replies were242–246 bytes. Three two-reader overlaps each admitted one
monitor, rejected the competing reader as busy and retained compact status.
A six-reader overload caused read timeouts but recovered without reboot or
lost relay state; unlimited concurrent clients are not supported. This is
stopped13-board acceptance, not15-player combat/RF-range/power-failure proof.

504 JavaScript regressions plus native/Python, all5 local PIO environments and
the pinned IR library passed. Tests cover scope changes after busy rejection,
100 competing reads/fence expiry across wrap, sustained bounded OOM, delayed
ACKs and zero/short writes through900000-byte images, cancellation, offline
owners and ambiguous replies. Linux CI address/undefined native regressions,
both credential build matrices, Android and macOS checks all passed.

## Two complete 4.9 kits updated · 2026-12-02

The operator powered Gun1/Gun4 and targets9/16/17/18 and explicitly requested
their update and the latest Mac app. No game, pairing change, USB reset,
initializer or storage format was used. Main remains Gun4/generation12.

The first cache copy verified, but old Main's self-radio readiness blocked
dispatch. The laptop planner now treats only the current fresh API Main as a
local self-update, without inventing radio proof or relaxing receiver gates.
Old firmware still had that self guard, so Gun4 bootstrapped once through its
existing authenticated maintenance route, with exact maintenance identity,
checked normal image, successful updater completion and fresh full-image/full-feed
verification. No relay reboot token was claimed for that maintenance upload.

All four targets and Gun1 then passed normal relay receipt and nonce-bound build
verification. A final check exposed the first-health-after-new-kit-scope race:
Main cleared already ACKed gun firmware/build metadata a second time, leaving
Gun1 at unknown firmware. The `healthScope49` observer hotfix preserves metadata
for that already-proven gun boot, keeping target/legacy boot invalidation.
Both guns received the checked hotfix; completed targets were not reflashed.

| Final device | Owner / kit | Verified relay token |
| --- | --- | --- |
| Gun4, Main | targets9 Front /16 Back | 15277569 |
| Gun1 | targets17 Front /18 Back | 5462293 |
| Target9 /16 | Gun4, reciprocal siblings | 15344664 /13598233 |
| Target17 /18 | Gun1, reciprocal siblings | 4378134 /6724119 |

Final gun image592512 bytes, SHA256
`875f29a9adb0acc1ec03d48de8766a2e14bd79f384d00fac0ad551e7b8dfc2b3`;
target402304 bytes, SHA256
`14a4d650733cd249bf6772d186047ce44d1fb441083e1ae4e1feaada9ac62401`.
Fixed DRAM remains52240 gun /36480 target; no reserve/budget increase.
496 host regressions plus native/Python, all5 PIO builds and all CI checks passed.

Four fresh monitoring samples over30 seconds kept all six at409, both kits Ready,
all target links finalized and zero RX drops, beyond Gun1's first post-boot health
samples. Main health sampled12096..16968 free bytes; a fresh small relay reported
15472 free and10200 maximum block. Gun1 had18912; targets42872..42936, with2-ms
loop gaps. These are stopped two-kit measurements, not15-player/runtime-load or
IR-range/ghost-rate/audio acceptance. Identity, Main generation, pairings, names,
descriptor and rule revisions stayed unchanged. Mac Rules is open; saved Lives /
unsafe-on /Standard /120ms /hold-off was not changed or applied by the assistant.

## Offline 4.9 preparation · 2026-12-02

The operator left the guns off and authorized offline reliability/IR improvements
with individual commits. No equipment was flashed, reset, paired or used to start
a game during this work. PR1 remains open pending validation/bench feedback.

Changes: match/participant-scoped bounded credit settlement without lobby warning
spam; mode/revision-proved all-online Start; retained terminal win/lose/draw/unknown
LCD and existing SD cues; bounded saved IR captures/hash-only decoding/LED deferral;
selectable Adaptive, Soft-erasure and Confirmed-unsafe profiles. Manual multi-side
Lives stops stay draws. Lost RAM ACK knowledge after reboot stays unknown.
IR14/38kHz/33%/68ms/22.4ms gap/fire80/default120 are unchanged, with no added shot
transmissions. Main/guns/both targets require409; explicitly select Main to
bootstrap `irTiming49` before receivers. See [protocol](protocol.md#current-49-additions)
and [bench comparison](bench-tests.md#ir49-comparison), including rollback limits.

Local verification: full native/Python/JS host regressions passed; the pinned IR
library passed435 legal frames across every profile, all two-bit substitutions,
two-erasure pairs, timing bounds, noise, repeats and confirmation scope/wrap.
All five ESP8266 environments passed the unchanged SHA-bound memory/image limits.
Android1.19 unit tests/lint/assembly and dashboard import closure passed; macOS1.9
build/signature verification passed. These are software tests, not RF/IR/audio,
phone-installation, runtime-heap or ghost-rate acceptance.

| Prepared role | Fixed DRAM | Image bytes | SHA256 |
| --- | --- | --- | --- |
| Gun4.9 | 52,240 /57,344 | 592,464 | `716c3b53796b7e3941485564352d26d94b9fb1aca8e00d40ab286fa1349ecfd6` |
| Target4.9 | 36,480 /49,152 | 402,304 | `14a4d650733cd249bf6772d186047ce44d1fb441083e1ae4e1feaada9ac62401` |

Private APK `output/LaserGame-1.19.apk` is versionCode20, SHA256
`71a1b1d9e1642af123b4ba3de5f0a3a405f6325492921df2315de4ff124f41e7`.
It verifies with the same signing certificate as the existing1.18 APK. Firmware
and APK binaries/configuration backups are not committed or published.

## Gun 5 updated after first-use Main storage fix · 2026-12-02

The operator explicitly authorized Gun 5's update. Main Gun 4 at
`192.168.1.38`, generation 12, retained its own firmware and authority.
The patched laptop updater first prepared Main's guarded cache, copied and
verified the existing 589,328-byte gun image, then successfully journalled the
receiver job. This resolves the earlier `Cannot journal update job` failure;
it was not RAM exhaustion. No ambiguous write or dispatch was repeated.

Gun 5 passed reboot-token 16699162 and exact nonce-bound 408 build verification;
the batch completed. Fresh reports retain Gun 5's factory MAC
`F4:CF:A2:EF:B1:E7`, TOBY name and purple/team-5 affiliation. It was online,
stopped, control-ready and reported 18,864 free bytes with zero RX drops.
Main's subsequent relay read reported 15,760 free bytes and a 13,264-byte block.
No other board was flashed, no game was started and no initializer was used.
The earlier local diagnostic timing issue is still separate and unresolved.

## Additional targets updated · 2026-12-02

The operator powered two different targets and authorized only their update.
Fresh Main 1/generation 11 reports identified Target 9 and Target 16 on 400.
Both updated to the target image recorded below through Main's verified cache,
with no Main/gun flash or repeated failed Target 22 dispatch.
Target 9's verified reboot token is 9737753; Target 16's is 1939482. Both passed
exact nonce-bound build checks and fresh post-update presence on 408.
Factory metadata confirms Front 9 / Back 16 are reciprocal siblings. They remain
unpaired and each reported 42,760 free bytes, a 2-ms loop gap and zero drops.
Targets 17/18 were also online on 408 with finalized links to Gun 1. Target 22
was offline and Target 21 absent. The earlier diagnostic timing issue remains
unfixed; no game or IR-range acceptance was performed.

## Partial 4.8 hardware update · 2026-12-02

The operator powered two guns and four targets and authorized their update.
Home discovery identified Main Gun 1 at `192.168.1.176`, generation 11; Gun 4
was also online. Both guns reported 406. Targets 17/18/22 reported 400;
Target 21 appeared at startup but then stopped replying. Games were stopped.
No USB connection, initializer, identity erase, pairing change or game was used.

Main bootstrapped first and retained ID/generation, persisted names/rules,
credits and terminal game ID `0900000008000006`. Its exact running image and
fresh full packed feed passed recovery checks before receiver dispatch.

| Board | Verified result | Flash token |
| --- | --- | --- |
| Gun 1 | 408, matching reboot and exact build | 4190721 |
| Target 17 | 408, matching reboot and exact build | 11020821 |
| Target 18 | 408, matching reboot and exact build | 13536792 |
| Gun 4 | 408, matching reboot; fresh nonce 56788 confirmed exact build after the initial probe was unavailable | 4418582 |
| Target 22 | Failed before pulling any image bytes; fresh reports still show 400, paired to absent Gun 8 | 6227991 (failed job) |
| Target 21 | Offline; no dispatch | — |

Gun image: 589,328 bytes, SHA256
`39f0b55de15440eff2fbd6846e9794434e62ede0f87ea15831fd25c21d16288f`.
Target image: 445,184 bytes, SHA256
`5d7fa60b8ca584a36e2e81e8fb9fbb90048acfbb01517bbeab545dc00dbf5bc7`.
Main retains verified role caches; failed dispatches/images were not repeated.

Twelve sequential packed-feed/relay checks had no request failures, Main RX
overflow or malformed frames. Relay free heap ranged from 13,208 to 14,296 bytes
and its largest block stayed 9,024; a later idle check recovered to 14,504 bytes.
The updated targets reported 42,760 free bytes and zero drops. This is a small
stopped fleet, not 15-kit load or IR/RF-range acceptance.

The live check uncovered intermittent Main diagnostic freshness/control-ready
flags. A host reproduction confirms that reusing a loop time one millisecond
older than a local metadata observation clears fresh compact measurements and
resets `onlineSince`. This needs correction before gameplay acceptance; no
corrected image has been built or flashed in this check. Targets 17/18 remain
unpaired, and the other kit is incomplete. Do not call this fleet game-ready.

## Breaking 4.7 reports prepared, not flashed

The user requested lower heartbeat rates, ACK-driven RGB/credit and grouped
statistics, then explicitly rejected gameplay legacy fallback. 4.7 keeps only
the 12-byte v5 discovery/OTA path required to upgrade old assembled boards and
preserves their configuration/history. Gameplay requires every played kit on 407.

Ping/Pong is 500 ms playing / 1,000 ms lobby, with fast 150-ms repair and the
same three-second link deadline. State/match is carried and echoed there; the
separate State path is removed. RGB16 is ACKed by exact colour/sequence/pairing
token/boot nonce and stops after ACK. Credit16 combines competitive counts and
earned points, ACKs only after persistence, and stops until revision/reconnect.
Stats24 groups score/K/D/shots with monotonic observation revision. Old separate
stats/RGB/credit transmit paths and 32-bit IR reception are removed, not dualcast.

Tests cover lost/wrong ACKs, conflicting/delayed stats, token/sequence rollover,
target reboot, same-loop colour ACK invalidation, credit persistence failure,
duplicate no-write and old-board OTA metadata. 438 host tests plus native/Python
suites, all five PIO builds, Android tests/lint/assembly and the pinned IR library
pass. The idle link/state/handoff simulator emits 126 frames per 30 seconds.
Payloads remain packed; RX stays 31 usable slots with <=32-byte records, no RX
allocation. Gun fixed DRAM is 55,784/57,344; no budget/reserve was relaxed.

Gun 572,368 bytes, SHA256
`7e797afc22a0a7f2df9ec3bbdc2c4b512c6652346be4db1a75cab552bc4817a9`.
Target 441,696 bytes, SHA256
`03ff748ccf5e81307aecf53e8a7a31469386265a5eee6e5b9428f0260b584872`.
Android 1.17/code18 is built locally, SHA256
`361106719f77ec1df670bd09f51a35dcec09d5894f4c1316133b8a97fba0e637`.
Neither the new firmware nor APK was installed/distributed by this work. Physical
fleet/RF/power acceptance is still pending; successful host tests do not prove it.

## One-bit repair default changed, existing choices preserved · 2026-12-01

At the user's request, new GameRules/factory presets and fresh laptop/Android
built-in presets enable irCorrection. Unsafe reception remains off and pairing
remains strict. Saved Off values, legacy imports and historical records are not
rewritten; no active rules or hardware were changed. The laptop backend was
refreshed with the completed two-gun outcome preserved; its four default presets
now report correction enabled. Reload the dashboard for new draft defaults.

Verification: 436 host regressions plus native/Python suites pass, all five
firmware environments pass within unchanged budgets, 93 Android tests plus lint/
assembly pass, and all 14 dashboard assets pass import-closure validation.
The default-only gun build is 568,608 bytes / 55,140 fixed DRAM bytes, SHA256
`cbd088293ebac02e28f9ac3fa4a9e50af79b5bc3076a27ab21bdfaad42126279`.
It was not flashed; installed Guns 1/4 retain their previously saved rules and
the verified traffic/runtime build recorded below. The local Android debug build
was checked, not distributed or installed on the user's phone.

## Runtime V3 deployed on Guns 1 and 4 · 2026-12-01

The user explicitly authorized uploading both online guns. Read-only checks
identified Main 1 and Gun 4, generation 11, stopped game and no active transfer.
One selected batch updated Main first, verified its full feed/build after reboot,
then relayed the same checked gun image to Gun 4. No initializer or real game
was run; no target was updated.

Verified reboot tokens: Main 1 `5258241`, Gun 4 `11566100`. Both completed with
matching nonce-bound fingerprints for the 568,608-byte gun image, SHA256
`e781ef4d8256c40dce51c0b654a5dc39a8b71b208763dcc29c2c37d00cb48d63`.
Main reports runtimeMemoryV3 and generation 11. Final relay is state 5,
568,608/568,608 bytes, failureCode 0, no error. One idle relay read reported
13,744 free bytes / max block 13,544, no AP clients or held large snapshot.

Ten consecutive normal laptop polls then passed with both guns online/fresh at
406, names MICHAEL/DWIGHT retained, and no active game. A monitoring read showed
12,504 free bytes while its body was being prepared. This verifies this two-gun
batch and return to normal polling, not 36-device stability, battery savings,
phone discovery or physical IR range. Target 5 remains a separate acceptance
test when powered on; target LED drive has not been changed on hardware yet.

## Traffic/power and runtime-memory V3 prepared · 2026-12-01

Main 1 remained reachable but monitoring failed with 8,552 free bytes, and a
post-restart read showed 7,048. Pausing local automatic connection retries later
showed 12,760 free bytes. This is evidence of request/connection pressure, not
proof of a battery fault or of the exact cause of Target 5's earlier failure.

Prepared changes remove steady pairing-finalization traffic, keep 300-ms
Ping/Pong and the three-second offline bound, and retain fresh finalization
proofs after restart. Changed state/RGB is immediate with paced repairs; stable
refresh is 1/5 seconds. The actual host simulator emits 466 packets per steady
kit over 30 seconds, compared with roughly 1,030 for the earlier path. Immutable
metadata retains startup repair before its quieter cadence. Radio sleep, TX
power, IR timing/CRC, rules, pinout and persistence formats are unchanged.

Target strip drive is capped at 180/255 (29.4% lower maximum channel drive,
not measured battery-life savings); gun AP beacons are 250 ms instead of 100.
Both defaults are configurable in power_policy.h. Network methods, colours and
animations remain, with intentionally lower strip brightness.

Runtime V3 bounds native TCP inactivity even when response polling is blocked,
immediately frees failed bodies/leases, and allocates cache workspace only while
copying. Fixed gun DRAM is 55,140 bytes, 1,428 below the installed hotfix.
Dispatch requires 11,510 free bytes before touching a receiver; its explicit
memory wait is bounded to 30 seconds. Auto backs off 20 seconds on memory errors
and avoids duplicate-origin probes; normal retry remains five seconds.

Verification: all 436 JS regressions plus native/Python suites pass; all five
PIO environments pass, with a final non-overlapping build recheck. The pinned
IR library passes 189 frames. CI also runs the installed native TCP timeout
regression in its firmware job. These tests do not prove live 36-device load,
phone discovery, battery life, range or every physical transfer failure.

Gun image: 568,608 bytes, SHA256
`e781ef4d8256c40dce51c0b654a5dc39a8b71b208763dcc29c2c37d00cb48d63`.
Target image: 440,496 bytes, SHA256
`256a603d6a88b70a1f82ae00eb656171246e39ed8424679b5e1b8c1f0bd548a9`.
Both remain firmware 406; runtimeMemoryV3 and exact fingerprints identify this
hotfix. It is prepared, not flashed by the agent. No real game was started and
no receiver was restarted. The operator performed the Main restart. Main must
be explicitly selected to install this tier before receiver tests.

## Empty image-response failure fix prepared · 2026-12-01

Gun 3 completed through Main 1. Gun 4's token `6302228` then remained in
relay state 2 with 0/566,352 accepted bytes. Main 1 still lacked fleetMemoryV2
during that attempt; its heap was 9,488 bytes / max block 5,920 at one read.
The immediate cause of the receiver connection failure is not established:
there is no battery-voltage sensor, and zero progress is not proof of low power.

Code inspection found that failed image responses and premature disconnects did
not fail their application job. A regression reproduced the missing notification
before the fix. Responses are now token-bound, fail incomplete jobs immediately,
cancel remaining dispatch copies, and cannot alter a replacement job's progress.
A requested image with zero accepted bytes expires after 15 seconds. Local Main
flash is excluded; full-body enqueue still requires the verified reboot/build
receipt. The capability is relayFailureReport, separate from version 406.

`make test` passes (432 JS regressions plus native/Python suites), all five PIO
environments pass within unchanged budgets, and the pinned IR library's 189-frame
test passes. Gun image: 567,056 bytes / 56,568 fixed DRAM bytes, SHA256
`e26b597cb87e3929b6e6d3c8f91c9dc5ee4e7a90acb612405e1a1afe8e1c3d89`.
Target image unchanged: SHA256
`7899bc3807b8189203792b38c98920917bc819645479ed8b0edd5e4e19c3d9f2`.
This response-failure patch is prepared, not installed on hardware by the agent.

The user separately completed Main 1's memory-tier update, token `10537729`.
Fresh relay shows fleetMemoryV2, five TX peers and 12,848 free bytes at one idle
read; relayFailureReport is not yet present. The old local updater process had
retained Main-last preflight code. After checking no transfer was active, it was
refreshed with its completed result preserved. Home monitoring returned through
Main 1 at generation 11 with 18 online reports, including Gun 4 at firmware 400.
No device was restarted/flashed by the agent. Further receiver tests require
the new Main capability; no physical stability or battery-life claim is made.

## Fleet-memory tier prepared, not flashed · 2026-12-01

With about 20 powered devices, earlier receiver attempts showed Main heap near
5 KB and failed before image bytes with HTTP error -5. Latest read-only check:
Main 9/generation 10, failed Gun 3 job `2749215`, 0/565,568 bytes, idle cache,
12,008 free bytes / 11,760 max block. It still lacks `fleetMemoryV2`; the prior
deployed hotfix is not the new memory tier.

Prepared changes cap SDK TX peers at six and tracked outstanding sends at four
per peer, serialize large immutable responses, and refuse large reads during
pending/serviced HTTP writes. Memory contention rejects dispatch before touching
the receiver and permits only bounded, explicit-rejection retries. Main must be
explicitly selected to bootstrap this tier before receivers; 406 alone is not
proof of the hotfix. No wire, IR, identity or persistence format changed.

The RAM-only registry layout retains 40 devices and all metadata, saving 640
bytes. Gun fixed DRAM is 56,568 bytes, 708 below the deployed image's 57,276.
An overlapping read cannot allocate a second body of up to 4,998 bytes. SDK
peer/queue savings are not yet measured on hardware. Budgets/reserve are unchanged.

Verification: `make test` passes (431 JavaScript regressions plus native/Python
suites); all five PlatformIO environments pass; pinned IR library passes 189
frames and its timing/corruption/migration tests. Actual encoders cover 36/40
devices, Score/Lives, stale/terminal data and overlapping HTTP ownership. The
registry RAM guard, interleaved 36-sender metadata, lost/wrapped callbacks and
pre-dispatch memory contention are regression-tested.

Gun: 566,352 bytes, SHA256
`47518438abb0c36c545c742bde4f0b6c1c3937c57ced4212724ac7f0400fb176`.
Target: 440,368 bytes, SHA256
`7899bc3807b8189203792b38c98920917bc819645479ed8b0edd5e4e19c3d9f2`.
Both report firmware 406. Exact binary/ELF budget checks pass.

No hardware was flashed/restarted and no real game was started by this work.
The APK was not rebuilt. Live 20/36-device heap, overlapping laptop/phone reads
and receiver updates remain pending under the bench checklist. Current gameplay
still has nine gun slots: 36 registry devices does not mean 12 playable kits.

## Checked APK 1.16 delivery · 2026-12-01

APK 1.16/code 17 includes the current shared dashboard and home-discovery fixes.
92 Android unit tests, lint/assembly and the 14-asset import-closure check pass.
The APK's app.js matches the current source; its signer matches earlier releases.
233,306 bytes, SHA256
`2a0c3c20a0815515d33af4d814064ca482dec3d11636435af014258a217e4886`.
Private work-account Drive:
https://drive.google.com/file/d/1Ie8JhCebFuX84urIS1fcCwxcr1Xf-m35/view
The 428 host regressions and all five firmware environments pass. Main 9 and
T19/T20's completed live update/build verification remains valid; fresh reports
show all three online at 406. No new firmware was flashed in this delivery.
This is not exhaustive field acceptance: no phone is attached, so Android home
Wi-Fi, physical IR/range and wider power-loss/configuration tests remain pending.
## Relay hotfix deployed on Main 9, T19/T20 · 2026-12-01

After the user confirmed Main 9 rebooted/ready, read-only checks verified Main 9,
generation 10, stopped descriptor and idle failed relay. SHA-bound normal images
passed the unchanged budgets. One explicitly selected batch bootstrapped Main 9
first, verified its fresh full feed and build, then updated T19/T20 sequentially.
No other device was selected and no real game was started/stopped by the agent.

Verified update tokens: Main 9 `11948033`, T19 `14954006`, T20 `14931992`.
All three report firmware 406 and matching nonce-bound build fingerprints.
Main advertises `relayFirstBody:true` and `relayCancel:true`; last relay is state 5,
440,144/440,144 bytes, no error, and the laptop job is complete. T19/T20 retain
their Gun 3 pairing. The prior header rejection was not called an installed image.

Gun image: 565,568 bytes, SHA256
`07591b31b2cba259b42ab84fafb4d15d2c5e374b2300e6b002bc87c4b9771a54`.
Target: 440,144 bytes, SHA256
`35295905ce95ee787a9f84bcec45827dc6417ece5ce2ad6752cd67f725ac27ea`.
This confirms this live batch, not every power-loss/RF/IR configuration; broad
field acceptance still follows the bench checklist.

## Unsafe Lives / reconnect / 2×2 icons / APK 1.15 · 2026-12-01

Prepared firmware 4.6, not flashed. Unsafe Lives accepts any fresh captured IR
burst without content validation, but reports only an owner/match-bound side
and delivery sequence; no shooter credit is invented. A 600-ms cap and existing
pause/immunity/retry rules remain. Normal IR/pairing stay checked. Complete 406
kits are required; calling this 405 would conceal the new state/message boundary.

Main caches home BSSID/channel in journalled gun bytes 32..47, preserving all
legacy identity/pairing/audio data and refusing unknown occupied bytes. Tests
cover unchanged-write suppression, failed storage, cached active-game reboot,
15-second joins, 20-second retries and eight-second scan expiry. Active games,
including nonparticipating Main's known/observed rounds, never scan/retune for
home access. First lobby association seeds the cache; router channel changes
still require stopping the game. Read-only checks found Main 3 back on Somerville
at 192.168.1.181 after the user's stop, firmware 404, descriptor ended.

Menus show valid Start/Stop/Pause/Resume only and close stale selections. LCD
2×2 places role/link/cross top-left, home top-right, hosting bottom-right and
wheel/dot bottom-left. Wheel CGRAM slot 5 updates at 250 ms, frozen on pause.
The memory gate caught a 28-byte overrun; moving glyph maps to flash restored
the original limits without relaxing them. Final gun: 564,000 bytes, DRAM
57,276/57,344, SHA256
`11eb352defaa8ea45c0eb5675411b84848bdac29d13841435f25ce5abbfd51fd`.
Target: 439,904 bytes, DRAM 36,228/49,152, SHA256
`9ffb4574c10961a487fc2b5932d94f3d0ff8afd0760fb983647c8745487d351f`.
Local private archive: `.build/LaserGame-firmware-4.6.zip`, normal role images,
memory reports and checksums only, no provisioning sketches.

Android now bounds NSD resolution, fences late/cancelled callbacks, preserves
legacy IPv4 addresses and opens bounded multicast windows. Backgrounding pauses
discovery. Per-network sockets/private-subnet/host proof and no command replay
remain unchanged. No attached phone was available: device acceptance is pending.
421 host JavaScript regressions plus C++/Python, 92 Android tests/lint/assembly,
the pinned 189-frame IR test and all five firmware builds pass. Mac reinstalled.
APK 1.15/code 16: 357,202 bytes, same signer, 14 verified assets; SHA256
`4162c7ba92907b94615130d6d968cc02ad320396322a90c2c3a943724c76b65b`.
Private Drive delivery (final revision):
https://drive.google.com/file/d/1XY-LcPd_aKYdd7uPOPIK69ZBS6jQwzBM/view

## Console statistics graphs / APK 1.14 · 2026-12-01

Game and completed History now show four shared-cursor charts: Score or Lives,
kills, deaths and accuracy. Filters compare all teams, one team, all players or
one player. Samples reuse existing reports and remain console-local: no radio,
gun polling, EEPROM or firmware protocol change. Unknowns create gaps; hot team
changes use sample-time membership and accuracy is weighted by total shots.
At most 120 compact samples are stored inside the unchanged 64-KiB result /
5-MiB history bounds. Older results remain readable without invented timelines.
First recording wins; later terminal enrichment cannot replace it.

416 JavaScript regressions plus host C++/Python, 89 Android unit tests, lint,
APK assembly, all five firmware environments and the Mac reinstall pass.
Desktop 1280×900 and phone 390×844 were checked in Demo. Four charts, filters,
the 5:00 inspector and exact values were verified; no horizontal phone overflow
or browser script errors. Screenshots: `.build/qa/trends-desktop.jpg` and
`.build/qa/trends-phone.jpg`. Viewport restored. No hardware was controlled.

APK `LaserGame-1.14.apk`: 262,624 bytes, same signer as preceding releases;
SHA256 `23e06c95fc56c959adb2948589fce49d0c5e9bd6fa03c246d3005a1e810fb3c5`.
Its 14-asset import closure and packaged timeline hash match the checked source.
Private Drive delivery:
https://drive.google.com/file/d/16l0LsSR17PMiMmtBNov_PMycJLRypMFm/view
The local console server was restarted while disconnected and its update job
idle. This feature needs the new console, not another firmware flash.

## Firmware 4.5 / console 1.13 prepared · 2026-12-01

Score mode ignores older finite lives budgets, including dead/out checkpoints;
it schedules the configured respawn delay and never shows OUT. Lives remains
finite. The dashboard likewise uses the descriptor mode for death status.
The rules decoders accept 80-ms intervals, fixing `Invalid 4.2 rules`.
Start's serviced loop refreshes millis after persistence; the regression models
flash time so an older loop timestamp cannot instantly expire the job.

IR timing tolerance is 35% with nominal mark/space matching and the capture
timeout gap. The frame remains 14 bits / 38 kHz / 33% duty / 68-ms command.
Optional Repair one IR bit is off by default. Tests repair every one-bit shot
corruption and reject two-bit errors; pairing is strict. Three-or-more errors
may miscorrect. No physical range gain or attribution acceptance is claimed.
New games require Main, guns and both targets 405. All volume sends sequential,
scope-bound per-gun commands with confirmed saved levels and a 30-second deadline.

The image streamer retains partial TCP writes and copies queued buffers. It
counts enqueue even when tcp_output fails, preventing skipped/duplicated bytes.
The final ELF contains the AsyncClient.write wrapper. A selected older Main
bootstraps first; no unselected Main, storage formatting or guard removal.
Gun 5's observed retry was blocked by the safe maintenance-address allocator;
its AP occupancy has not been established, so that guard was not bypassed.

All five firmware builds and unchanged memory limits pass. Gun: 561,232 bytes,
DRAM 57,132/57,344; SHA256
`44239a806d7fd25e346021af6bb1741c913688c924833ca5c57e014b40225a92`.
Target: 438,800 bytes, DRAM 36,092/49,152; SHA256
`db1fcb8d2ef2992b7dbff2852620c8ae6df718ba46e85b7e36f06de455188588`.
Host suites (408 JavaScript regressions plus C++/Python) and the pinned IR library
pass; Android passes 86 unit tests, lint and
assembly. APK import-closure verification checks all 13 packaged assets, including
the two LCD modules previously missing from the native allowlist.
The laptop server was restarted while its update job was idle; no hardware,
active transfer or real game was started/stopped/restarted/flashed.
Desktop and 390-px phone rule layouts were visually checked in Demo, including
the IR safety tooltip. Screenshot: `.build/qa/ir-repair-phone.jpg`. The viewport
was restored. The linked macOS app was rebuilt/reinstalled and signature-verified
at `/Users/josselin/Applications/LaserGame.app`.

APK `LaserGame-1.13.apk`: 220,939 bytes, SHA256
`b704b232850e15c189423c714f533d3a99feb20b0004b3ecdb6615d72f8e9879`;
signer matches previous releases. Uploaded privately to the user's work Drive:
https://drive.google.com/file/d/1yOxLg1Z51-OZpbKtPR3fFwfEfCvcKSF_/view
It has not been installed on a phone. Firmware 4.5 is prepared, not deployed
or field-tested. Stop real games and verify stable power before an authorized
fleet update; complete the 4.5 bench checklist afterward.

## Independent LCD links and APK delivery · 2026-12-01

APK 1.11 was sent to the user's Slack self-DM and email. Slack file
`F0CN26NE5SP` was read back: 215,025 bytes, matching SHA256
`195a61e3366eb9da36f04d73e6c934fca29da85af9b84d9f0c80cb6a1c04fdc5`.
The sent Gmail message is `1a22f844cff86917`, with the named APK attachment.

LCD `CONN`/`DECO` now uses each target's live application link independently
of final kit readiness. Both finalized targets are still required to play.
`BACK` has two spaces before the ID, aligning its column with `FRONT`. Tests
cover front-only, back-only and online-but-not-finalized links. All firmware
environments and 398 JS regressions pass. Prepared gun image: 560,080 bytes,
DRAM 57,132/57,344, SHA256
`0a661e66546554773377b5d239f29715b03667ff8d4c5f6bf46ef9c931d1c68c`.
No hardware was flashed. Read-only update preflight found idle Main 9 on home
Wi-Fi, four update-ready guns (2, 3, 5, 9) and four online targets. Other equipment
was not observed online; this is not a claim that the entire fleet is powered.

## Start-ordering repair prepared · 2026-12-01

The previously reproduced lost-descriptor race is fixed in the prepared 4.4
gun image. One bounded Main job waits for every selected gun's persisted
descriptor acknowledgement and rechecks kit/settings readiness before Start.
The app/CLI send the exact selected mask; Main cannot silently drop a selected
gun. Initial Start sends are paced at 25 ms, per-gun retries at least 250 ms;
the whole job expires in ten seconds and reserves two seconds for delivery and
fresh playing/revision reports. Failed commits cannot advertise playing.

Cancellation uses the captured match even before a follower API receives its
descriptor. Stop reaches idle prepared participants as well as playing ones,
journaling the terminal descriptor and local revision together. An abandoned
idle preparation can accept a later current-Main descriptor; active rounds and
terminal same-ID records remain protected. A never-dispatched failed start
closes without an invented result; partial/unknown starts are not rolled back
or replayed after reboot. Updates/build probes/reconciliation are blocked while
start is pending. Missing IDs appear in the UI and the Main's five-second error.

Verification passes eleven C++ suites, 21 Python tests, 397 JavaScript tests,
85 Android tests/lint/assembly and all five firmware environments. Cases cover
lost/reordered descriptor chunks, lost ACKs/Start, all-nine pacing, timer wrap,
late preparation, scope changes, cancellation, idle recovery and Main's stricter
selection. Gun: 560,064 bytes, DRAM 57,132/57,344, SHA256
`f763f22d5ea6e782724175dbe45a0edd32d4251e9b0416e5e5f9c3da331b2e7f`.
The target image is unchanged from the preceding 4.4 build, so matching targets
can be verified/skipped. No hardware was flashed or real game started/stopped.
Controlled physical acceptance through Main, home Wi-Fi and a follower API is
still required before calling this field-tested.

Prepared Android 1.11/code 12 is `.build/LaserGame-1.11.apk`, SHA256
`195a61e3366eb9da36f04d73e6c934fca29da85af9b84d9f0c80cb6a1c04fdc5`.
The signer matches earlier delivered APKs. It has not been sent or phone-installed.

## Timing, volume, icons and target build checks · 2026-12-01

Prepared in firmware 4.4; no hardware was flashed. IR14's explicit sender keeps
560-µs pulses and the 22.4-ms gap, but shortens the command to 68 ms. Fire floor
is 80 ms with 12 ms servicing margin; default/saved rules remain 120 ms. The
pinned-library test passes all 189 valid messages and synthetic pulse faults.
Physical range/AGC/LED timing at the faster rate still needs bench acceptance.

Volume 0–30 is available in every gun's menu and its UI card. Apply journals
gun bytes 254..255 before changing DFPlayer; draft presses/timeouts do not write
flash. Zero mutes; missing records default to 22. LGC3 opcode 14 and Android's
validator accept one scoped volume byte. The old branding splash is removed;
the two-second player/version/Main-or-follower identity screen remains.
Four distinct LCD glyphs and the Guide legend share `config/lcd-icons.json`.
Browser checks cover the desktop legend and a confirmed Demo mute on a 390-px
phone layout. Real equipment and viewport were restored after testing.

Main now accepts one selected-target nonce-bound identity probe, using one
extra slot. Targets reply with the running-image fingerprint. Exact version
and build matches skip all cache/dispatch writes; unknown/different builds do
not skip. An older Main needs one explicitly selected upgrade to gain target
verification. The original selection is then retained; Main is never added
without selection. Reboot, stale nonce, wrong target and changed version are
covered by regressions.

All five firmware environments pass the unchanged memory gates. Gun: 556,896
bytes, DRAM 57,036/57,344, SHA256
`b5061e1872e66e6d6985e28a87b2f56b58598b7e22b1f36eefa49d39f49f1ab9`.
Target: 438,592 bytes, DRAM 36,092/49,152, SHA256
`78c7b50d463efff70a5b658e9e6b5332206becf17d87429e142586a725c0e5e1`.
Host verification passes ten C++ suites, 21 Python tests and 391 JS tests.
Android 1.10/code 11 passes 84 unit tests, lint and APK assembly, including the
portable scoped-volume frame and 80-ms rules. The prepared
`.build/LaserGame-1.10.apk` has SHA256
`8188dcd8c4e69db6b537d025a5a08e033944d4c0cc2b86962f1b55f86054ead5`.
Its signer matches the previously delivered app. It has not been sent or
installed on a phone; the already-delivered 1.9 APK remains preserved.

The laptop-start investigation reproduced an existing ordering race, but did
not change Start behavior: lose one descriptor chunk, and all three Start sends
at 0/250/500 ms can be rejected before descriptor recovery at 2.18 s. That gun
then stays idle. Main also selects only its own fresh ready kits, which can
differ from a follower API's UI snapshot. Both paths can explain missing players;
the old 20-event trace does not establish which caused the reported match.
The proposed fix is explicit participant selection and persisted descriptor ACKs
before bounded Start delivery, with unresolved players reported. No live game
was started/stopped during this investigation.

## IR14 / firmware 4.4 prepared, not deployed · 2026-12-01

The requested 1-bit mode, 4-bit player, 4-bit team/channel and CRC-5 format is
implemented. Polynomial 0x15 is tied for optimal minimum distance 4 over all
512 nine-bit payloads. Exhaustive tests detect all one-/two-/three-bit errors
and bursts spanning up to five bits; 189 semantic messages round-trip. The
pinned IRremoteESP8266 2.8.6 send/capture test passes all 189 frames, synthetic
±10% pulse scaling, corruption, wrong lengths, repeats and legacy reception.
Its production NEC decoder is private, so the short adapter uses the same
public mark/space matchers and pinned constants without modifying the library.

`make test` passes ten C++ suites, 21 Python tests and 382 JavaScript tests.
All five firmware environments and SHA-bound memory gates pass. Wi-Fi image
validation recognizes both checked role images as code 404:

- Gun: 555,248 bytes; fixed DRAM 57,016/57,344; SHA256
  `f9b90ac1633248eb2eb6a5392bd4da14f768355eb5b5a7a583f6b07b7e4c5005`.
- Target: 438,176 bytes; fixed DRAM 36,036/49,152; SHA256
  `88912c8ab69df0d7bbf3909463fb1185b5aa6074eb0368e2b9d1851f7e10784f`.

No hardware was flashed and no real game was started/stopped in this change.
Update targets first, then guns, Main last. Targets still receive 4.3 IR during
rollout; 4.3 targets cannot decode IR14. Radio/EEPROM/pairing remain unchanged.
There is no IR shot sequence; the existing zero-sequence duplicate guard
suppresses all same-shooter hits within 600 ms, including a genuine second hit
after very fast respawn/admin revive. Default respawn is eight seconds.

Carrier remains 38 kHz / 33% duty; data capture is 34.16–40.88 ms, while the
command still occupies 108.08 ms and fire floor stays 120 ms. No physical range,
power or timing improvement is claimed until the IR44 bench comparison passes.

## Gun 5 verification false failure · 2026-11-30

Gun 5's image transfer, firmware version and reboot token 11768852 were verified,
but the first build probe returned no usable identity. The updater incorrectly
described that as a different installed build. A fresh nonce-bound read reported
the correct `62a401be5c8f3980` fingerprint for Guns 2, 3 and 5.
The laptop verifier now repeats only a missing identity read once, after
rechecking the same receiver/token/version. A known different fingerprint still
fails immediately; no firmware write is repeated. Missing identity is reported
as unavailable, not mismatched. The exact reboot/report ordering of the original
lost probe was not captured.

46 focused update regressions pass, including a reboot-invalidated first probe
and a genuinely wrong build. The loaded backend's live cache-only recheck marks
Guns 2, 3 and 5 skipped/current, with zero copied bytes. No device was reflashed
in this repair; firmware artifacts remain unchanged.

## Build-aware relay · 2026-11-30

375 JavaScript tests, 21 Python tests, nine C++ suites and all five firmware
environments pass. Gun remains version 403: 553,488 bytes, SHA256
`9546cbb3b469ca0485f97e42602382dcbec6a94391b50f0e3d9cba90ff318a7f`,
MD5 `62a401be5c8f3980f86638e6f025bb25`; fixed DRAM 56,988/57,344 bytes.
Target image is unchanged. No networking reserve was reduced.

Live cache-only test copied the full image over home Wi-Fi in 30,966 ms
(17,874 bytes/s), with exact digest verification and no device dispatch.
The new minimal native HTTP cache transport completed without failure; the
precise cause of the earlier transient connection loss was not conclusively
captured. Normal batches now reuse retained cache instead of recopying it.

Main Gun 2 installed that cached image, verified token 113153, Main generation
7, exact build and a recovered full feed. Gun 3 then installed directly from
Main's running sketch: zero recopied bytes, token 282134, verified reboot/build.
The same selection explicitly skipped current Main 2. Gun 5 and targets were
not flashed in these verification runs. Physical RF/IR/audio and full-fleet
acceptance remain separate from these two successful update paths.

## 4.3 Main recovery investigation · 2026-11-30

The operator installed the original 403 gun image on Main Gun 2. Discovery and
`/api/relay` identify Gun 2 on home LAN at `192.168.1.19`, Main generation 7,
flash token 4679937. Full `/api/monitor` and readable device pages return
`503 Host memory low`. This is a runtime-memory failure, not evidence that its
Wi-Fi settings or identity were erased. The earlier updater incorrectly called
the self-update complete from its small relay reply without full-feed acceptance.

The original image below uses 63,040 fixed DRAM bytes including `.noinit` and
is rejected by the new 57,344-byte gun budget. Its earlier successful builds
and host tests were insufficient runtime acceptance. Do not deploy that image.
The repair keeps the 6,000-byte network reserve and configuration intact;
new-build measurements and hardware recovery must be recorded separately.

Hotfix checks: nine C++ suites, 20 Python tests, 366 JavaScript tests and all
five ESP8266 environments pass. The new gun uses 56,560 fixed DRAM bytes,
saving 6,480 bytes without feature removal. The 6,000-byte network reserve is
unchanged. `config/firmware-budgets.json` limits guns to 57,344 fixed bytes,
others to 49,152, and images to 900,000 bytes. CI enforces those limits and
keeps numeric reports; Wi-Fi and checked USB uploads require exact image/ELF
hashes and a passing report. Both the old image and the first 58,100-byte
hotfix were experimentally rejected before upload.

Prepared gun hotfix 403: 549,248 bytes; SHA256
`1fc01239f7058cdead90fe258dda71959b06c10d12bc9fea04a45a5c28372d80`.
Target image remains 437,504 bytes with the original 403 hash below.
The laptop updater now bootstraps a selected older Main inside the same batch,
requires full-feed recovery, then continues only the original selection.
This does not establish physical RF/IR, audio, fleet load or power-cut acceptance.

Live repair attempt: the authenticated Main-2-only cache copy reached 358,400
of 549,248 bytes (65%) before its API timed out. The batch failed in `caching`,
before `/api/dispatch`; it did not program an application image or any receiver.
Fresh reads still identify Main 2/generation 7/old flash token 4679937, with
idle cache and the old 403 relay response, while all tested full-feed routes
remain 503. No USB port is present. The hotfix is build-ready but not installed;
Main Gun 2 requires operator-connected checked USB recovery. No automatic
ambiguous chunk, dispatch, serial-open or firmware retry was performed.

Subsequent checked USB recovery completed on Gun 2, factory MAC
`f4:cf:a2:ef:e9:7f`, with the same 549,248-byte hotfix. The firmware hash and
unchanged full EEPROM sector were verified before one normal boot, on the same
serial handle. `stage: complete` and exit 0 were observed. The optional
`--expected-id 2` guard refused any different identity before programming.

Home discovery and the full feed now recover at `192.168.1.19` on `Somerville`,
Main 2/generation 7. Names, saved-kit flag, factory identity and rules remain
reported; only Gun 2 is currently online. The old failed Wi-Fi job remains
historical, not an active transfer or a claim of successful Wi-Fi installation.
Connection acceptance is incomplete: one 30-read run had 28 successes/two
timeouts; a subsequent 15-read run had 14 successes/one `TIMEOUT` after 3,005 ms.
No reboot was observed in those runs. Full-fleet memory/load and reliable OTA
remain unverified; do not claim the connection is fully fixed.

## Software 4.3 / console 1.8 · prepared, not deployed

Verified on 2026-11-30: all nine C++ suites, 2,638 protocol checks, 18 Python
tests and 343 JavaScript regressions. All five ESP8266 environments built.
Android 1.8/code 9 passes 82 unit tests, lint and assembly. Eight actual C++
LGM4 snapshots match Node/Java field-for-field, including caller-scoped controls
and setup request IDs. All eleven packaged assets match the frozen website;
ZIP/signature checks pass and the signer matches the delivered 1.7 APK.

Prepared artifacts:

- Gun 403: 541,424 bytes; SHA256
  `43c9a91e8e0d5f112a2dd72c31eec3ac3d09d0a90eb576a72f9b64d3bc0d008e`.
- Target 403: 437,504 bytes; SHA256
  `771482abb133e1b55d099eae1cfd133ee9c2dc8e628d630a684d8ac72845dce1`.
- APK 1.8/code 9: 215,002 bytes; SHA256
  `9db5c8a1fd1ff09468e69252b9c35f1140a88a458e622008de5519bae30ae422`.

Browser checks cover the compact desktop dialogs, eight configured IDs without
Gun 6/Angela placeholders, eight real team colours, odd/even timer layouts,
team-0 aggregation/results and a new Lives round. The local macOS 1.8 bundle
was rebuilt, reinstalled and signature-verified. APK 1.8 was delivered to the
[Slack self-DM](https://mistralai.slack.com/archives/D0809KEHSK0/p1796066495373849).
These checks do not prove a physical phone install, LEDs, RF/IR or fleet OTA.

No hardware was flashed, reset or provisioned in this software pass. Bootstrap
an older Main alone to 4.3 first, verify its exact self-update token and one
migration generation advance, reconnect, then update receivers. Subsequent
batches keep Main last. New games require Main, every participant gun and both
targets on 4.3; IR version 2 isolates old shots. Complete the current bench
checklist before calling it field-tested. The reported phone installation
failure remains undiagnosed; do not uninstall or erase local data as a generic fix.

## Software 4.2 · prepared, not deployed

Verified on 2026-11-30: all eight C++ suites (2,638 protocol checks), 18 Python
tests, 283 JavaScript regressions and all five ESP8266 environments. Android
1.7/code 8 passes 70 tests, lint and build. Eight actual firmware snapshots
match Node/Java field-for-field, including both sound flags. All ten packaged
dashboard assets match the checked source.

Prepared artifacts:

- Gun 402: 533,600 bytes; SHA256
  `443994439510bb761ee2972fe6b4d779b45cd159e58dd6f3da190f3f6b9b3436`.
- Target 402: 437,504 bytes; SHA256
  `b64ac282653cec514ce717320ffe52837503b0964b2bb6bb9b0b6d1afdd01964`.
- APK 1.7/code 8: 214,210 bytes; SHA256
  `1e40ec85486ba0fd6cc9dbfd4702c2c515f5a33f6a6911364f5f6b87b34131b2`.

Desktop 1440×900, tablet 1024×768 and phone 390×844 layouts were inspected in
the browser. Demo checks cover results after Stop, Lives reporting, independent
sound toggles, disabled reload/capacity with retained values, and local preset
creation. The signed local macOS app was built, installed and opened with the
shared loopback backend. These checks do not prove a physical phone/game/SD card.

The release adds lethal Score/Lives modes, admin pause/disable/kill/revive,
remaining-life LCD, local presets/history, effective-unlimited reload no-op,
independent audio opt-outs and compact Equipment/Game controls. Radio v5 stays
available for OTA bootstrap; 4.2 gameplay requires LGC2 and matching equipment.
No boards were flashed or reset during this implementation. When authorized
and powered, bootstrap an older Main alone first, reconnect, then update the
receivers; future batches keep Main last. Complete the current bench checklist
before claiming RF/IR/audio/phone or fleet OTA acceptance.

## Software 4.1 · prepared, not deployed

4.1 names/teams/rules, signed earned credits, CRC/sequence IR, epoch clocks,
packed monitor/controls and 256→768-byte configuration recovery have host tests.
Power-cut tests cover inactive-bank and mirror writes. C++/Node/Java packed
fixtures are checked separately from hardware. The current host suite passed
211 JavaScript tests plus C++ checks and 18 Python tests; all five firmware
environments built. APK 1.6 built with 45 Android tests and was delivered to the
[Slack self-DM](https://mistralai.slack.com/archives/D0809KEHSK0/p1796039168368439).
No 4.1 firmware is claimed deployed here.

Prepared artifacts verified on 2026-11-30:

- Gun: 516,384 bytes, firmware code 401; SHA256
  `b5c77b086dfbab6be3b07ace9d619f842b23094f7363c39aa3f44407d77d7fb4`.
- Target: 437,104 bytes, firmware code 401; SHA256
  `95c143d189c9dd87ff1fc6e1e0df2da6fc5ed1607d71b622e29d56289c7b4547`.
- APK 1.6/code 7: 135,876 bytes; SHA256
  `5b10b59d089b7c7e2fe5057a3fabf250c86d3a947d0f9bba098f7e82d6b59633`.
  All nine packaged web assets match the source. Game UI and a live name edit
  were checked in Demo; that is not evidence of a physical game or phone test.

When authorized and powered on, bootstrap a 4.0 Main alone to 4.1, reconnect,
then update receivers; future batches keep Main last. Complete the 4.1 bench
checklist before claiming RF/IR/SD/phone acceptance. The earlier erased EEPROM
incident is consistent with a reset/write interruption; its precise trigger
has not been proven. Do not claim every historical corruption had that cause.

## Historical hardware checks · 2026-11-29

| Device | Verified at that check |
| --- | --- |
| Gun 5 | Patched 4.0, verified wireless receiver update through Gun 9; token 3607603 |
| Gun 9 | Patched 4.0, verified USB flash and home-Wi-Fi self-update; token 1893377 |
| Front 17 / Back 18 | Earlier 4.0 installed; new LED/telemetry/OTA-guard patch built but not applied while powered off |

Main was Gun 9, generation 4. Its home API was at 192.168.1.99 during these
checks; discovery should be used rather than assuming that DHCP address.
Normal firmware only—no initializer, identity erase or new game was run.

Verified on hardware:

- Gun 9 USB flash hash, API identity and ESP-NOW station transport role.
- Gun 5's authenticated image pull through Main, reboot, matching flash token
  and fresh station-MAC telemetry. Hue and reported rules remained unchanged.
- Gun 9's home-Wi-Fi self-update, matching reboot token, retained Main/generation
  and return of both gun reports without USB monitoring or a network switch.
- Thirty consecutive home dashboard polls with both guns online: no failed polls
  or missing guns. Maximum reported Main loop gap during that check: 118 ms.
- Complete 468,320-byte gun cache over USB and receiver pull over Wi-Fi.
- Complete 429,712-byte target cache over home Wi-Fi, digest verified in 247 s.
  Two lost replies were resolved from exact committed offsets, without resending
  chunks. An earlier unresolved copy was aborted before programming anything.
- Real dashboard shows two online/unpaired guns and no online targets. Offline
  lamps are neutral; a live upload showed the active spinner and progress.

The pairing failure was a sender-identity bug: AP+STA COMBO gun frames used
the AP MAC, which targets rejected. Guns now use CONTROLLER self-role and their
configured station MAC. Both patched guns are visible to one another.
Blue-button ADC sampling remains limited to 20 ms. USB RX is 1,024 bytes so
full API frames fit; discovery stops retrying once a matching reply begins.
HTTP flash writes run in the serviced loop with commit-confirmed responses.

Builds/tests: all five PlatformIO environments; 2,510 protocol checks plus
scoring/API/lifecycle suites, 12 Python tests, 98 JavaScript tests, and 16 Android
unit tests with lint/build. Android 1.3/code 4 packages the current dashboard.
The executable Desktop shortcut starts the local console.

Gun image SHA256: `c235672f2b8ef12d65c2303136a5cd6e9a11dc30d20ee5f0e0e27c75814a367c`.
Target image SHA256: `b32a3605dcb5afa67a5740c74a24081838943acf52de74f013ec685841e0c66e`.

Still physical acceptance work: apply the target patch, verify front-only pairing
blink, paired blue LEDs/rotating strips and shot audio; test IR damage, interrupted
pairing, multi-kit scoring, fleet load, phone DHCP and Android home-Wi-Fi/5G/rejoin.
No software-only test proves these. Follow [bench checks](bench-tests.md).
APK 1.3 was delivered to the Slack self-DM:
[attachment message](https://mistralai.slack.com/archives/D0809KEHSK0/p1795990168739299).
