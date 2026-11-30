# Software 4.3

Firmware 403 and the Android/macOS 1.8 console add eight real teams and a
Main-owned free-for-all setup. The ESP8266 platform, pinout, radio-v5 envelope
and nine gun-ID/name slots are unchanged. See [the wire contract](core-4.3-wire.md)
for exact layouts and [the rollout record](rollout.md) for completed checks.

## Equipment and controls

- `config/guns.json` is the single list of configured IDs and initial names.
  It currently contains 1, 2, 3, 4, 5, 7, 8 and 9. Generated JS/C++ defaults
  reserve slot 6 as `PLAYER6`; the list never renumbers hardware or replaces
  custom persisted names. Observed unregistered guns remain visible.
- Every gun serves the API; Main/Admin remains one explicit role. Auto prefers
  USB, joined gun Wi-Fi, then home discovery. Serial reset consent remains
  explicit, and a failing plug is not repeatedly reopened automatically.
- The desktop header stays at the top. Equipment can show four cards per row;
  player dialogs keep Name/Team and their fields inline, actions together,
  and identity labels beside values in two columns. Phone diagnostics use one.
- Team cards put bold Score/Lives above the value, K/D beside it, target-icon
  Accuracy below, and fresh-player coverage at the bottom. With an even team
  count the timer is a slim full-width strip above cards; odd counts use a tile.
  Unknown members remain Awaiting report, never invented zero scores/lives.
- Stop uses a scoped confirmation popup. A changed source, Main or game
  invalidates the pending confirmation rather than stopping a different game.

## Eight teams and Free for all

All IDs 0–7 are real sides. The initial colours are PINK, RED, BLUE, GREEN,
YELLOW, PURPLE, ORANGE and CYAN. There is no active SOLO side or gray preset.
Equal known team IDs are friendly, including 0; colour does not determine
friendliness. An unknown affiliation is null, not team 0.

Free for all is a lobby setup action assigning a unique team to each configured
gun, not another game mode. Score and Lives modes remain separate. Every selected
gun must be online, firmware-current and synchronized before Main accepts the
job; at most eight may have unique teams. The UI cannot silently skip offline guns.

One scoped LGC3 request captures Main/generation, catalogue revision and exact
request ID. Main reserves revision tickets before dispatch, blocks conflicting
Start/team/catalogue changes, and confirms persisted application ACKs. The whole
job is bounded to 20 seconds. Failure reports unresolved guns and retains already
applied teams; there is no rollback or automatic new-ticket retry. A no-op does
not write flash. Individual hot team edits remain current-match scoped and do not
heal, refill, reset scores or extend timers.

## Compatibility and history

New games require Main, participant guns and both targets on 4.3. LGC3's 21-byte
header binds the caller's expected Main ID/generation; LGA3 stays 20 bytes.
LGM4's 168-byte header includes policy/setup and full request ID; the bounded
feed is at most 4,998 bytes. Radio/IR remain packed, not JSON broadcasts.
IR payload version 2 rejects older shots without adding airtime or changing
CRC-8, sequence deduplication or the 120-ms firing floor.

The descriptor's team policy is immutable for its game ID. Migration stops
local legacy participation without erasing identity, kit, names, earned scores,
lives or audio, and without inventing a global end. Finish an old active
descriptor explicitly before starting a new game. New late joins are unsupported;
an original participant may reconnect with state and peer-clock recovery preserved.

Old history record version 1 and stored LGM3 results retain `zero-is-solo`
semantics, original colours/names and winners. New record version 2 explicitly
uses `teamPolicy: "all-teams"`; the bounded history file may contain both.
A current AP43 profile is not an old game's end profile. If no matching verified
legacy snapshot exists, report results unavailable once rather than fabricate a
winner or poll forever. Historical reads never refresh live connection proof.

## Upgrade and acceptance

With stopped games, stable power and explicit update authorization, select an
older Main with the receivers: one batch bootstraps Main and verifies full-feed
recovery before continuing the original selection. Later batches keep Main last.
The owned Main's one-time policy-generation advance is accepted only
with the same host, expected recovered firmware and matching flash/job token.
Arbitrary authority changes still fail closed. Unknown storage is never formatted.

Run `make test`, all five `uv run pio run` environments, Android unit tests/lint/
assembly and the macOS build. Check desktop, tablet and phone layouts using Demo
without controlling real equipment. Physical RF/IR/audio, power stability, DHCP,
phone installation and fleet OTA need [bench acceptance](bench-tests.md).
No software-only check establishes those results. The earlier APK installation
rejection remains undiagnosed without Android's exact error; preserve local
history/presets and do not uninstall as a generic troubleshooting step.
