# Deployment checks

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
