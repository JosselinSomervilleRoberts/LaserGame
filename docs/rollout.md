# Deployment checks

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
