# Software 4.2 implementation contract

This implements the compact Equipment/Game UI and explicit match administration.
Firmware remains ESP8266. No hardware flashes, identity provisioning or physical
games run during implementation; deployment and bench acceptance remain separate.

## Product decisions

- Equipment replaces Players. Physical front/back sibling kits remain grouped
  while offline or unassigned. Association is not the same as a live gun link;
  report sibling identity instead of guessing it from consecutive IDs.
- Compact connection modes: Auto, USB, Gun Wi-Fi and Home Wi-Fi. Default Auto
  prefers USB, then a joined gun network, then home discovery. Single-flight,
  bounded attempts retry every few seconds; explicit Refresh can retry now.
  Advanced origin/settings sit behind a gear. Opening serial can reset CH340
  equipment, so retain one explicit reset-consent gate and reuse live handles.
- Show actual route facts, not guessed SSIDs or configured default gun IDs.
- Keep team color visible on dead players. Death, pause and offline are distinct
  states, with explicit icons/text rather than the same gray background.
- Each accepted IR hit is lethal. Remove HP and base-return gameplay/configuration.
  Score mode is timed with respawns, attacker kill awards +100 and victim death
  penalties -50 by default. Lives mode has finite lives and no timer by default.
  Prices are explicit front/back kill awards and front/back death penalties.
- Ammo has capacity and unlimited options. Fire interval has a hard physical
  floor derived from NEC frame timing plus a network/audio servicing margin;
  no cheat or unchecked input bypasses it. Electrical/range claims need bench tests.
- Reload shares the capacity/unlimited group. Unlimited preserves both draft
  values but disables the inputs and makes Reload a no-op on the gun. Shot and
  kill-confirmation audio have independent, propagated opt-outs; other feedback
  and explicit diagnostic sound tests remain available.
- Editable rule presets live in bounded atomic laptop/Android storage, separate
  from live rules and firmware. Select/Save/Delete never contact equipment;
  Apply remains explicit. Custom and New preset are available in the selector.
- Persist separate current/default rules. Reset restores saved defaults; Make
  default saves the draft intentionally. Score/Lives switches select a preset
  draft without a confirmation prompt or hardware write; Apply sends it.
  Mode-specific duration/lives fields precede a divider and shared rules.
  Hold to fire sits beside Fire interval; Unlimited beside Ammo capacity disables
  capacity without discarding its value. Info buttons work on hover and mobile tap.
- Team editing includes color swatches, hex values and a team lights choice.
  Individual lights controls work in lobby and game; default/override semantics
  remain explicit. Player cheats, kill/revive and enable/disable are admin actions.
- Admin kill/revive do not award competitive kills/deaths/points. Revival can
  grant one life to an exhausted player explicitly. Global pause freezes the
  game clock and actions; individual pause/disable freezes actions and firing,
  not the arena clock.
  Hot team assignments change affiliation/colour without resetting game totals.
- Game controls include pause/resume, disable all cheats, and synchronization.
  Main loss does not reset an existing round. Commands and state are revisioned,
  bounded and idempotent; persisted states cannot be silently undone by old reports.
- Count actual IR shots, never trigger clicks or empty shots. Kill accuracy is
  kills/shots, not an invented hit percentage. K/D and accuracy use restrained
  semantic colors; zero-shot and unknown data remain unknown. Aggregate teams too.
- Local history uses bounded, validated JSON outside firmware and Git. Save one
  result after a confirmed stop/end, with its rule/name/team snapshot. Incomplete
  reports stay explicitly incomplete; do not invent a winner. Show a responsive
  result screen with winner and friendly, data-backed highlights.
- Factory MAC is useful for identity/recovery debugging: capture before custom
  station MAC setup, report it compactly, and show it only in inspection/debug.
  Never substitute a logical radio MAC as the factory identity.
- Debug actions front the same documented CLI/API: inventory, communication log
  and diagnostic bundle copying/export. Credentials are always excluded.

## Compatibility and ownership

Firmware code 402 / version 4.2, Android 1.7 / code 8. Packed radio/IR remain
efficient; retain radio v5 for existing OTA bootstrap. New control/monitor and
persistent rule layouts are explicitly versioned. New game controls require the
matching firmware; older frames can still be monitored before rollout. Preserve
identity, sibling links, valid names/teams, audio mapping and earned scores during
migration. Retired EEPROM fields are reserved, never reused to erase identity.

- Core agent owns authoritative `docs/core-4.2-wire.md`, shared firmware logic,
  gun/target adapters, Console/Fleet and firmware host regressions.
- UI agent owns `web/`, UI/domain/demo/transport tests, compact responsive design.
- Android agent owns native routing/local history, monitor/control decoding in
  Java and `scripts/monitor-wire.mjs`, with cross-language golden tests.
- Root owns laptop Auto/connection/history/debug API and CLI, macOS app packaging,
  integration, screenshots, final tests/CI/PR and Slack APK delivery.

Define the authoritative 4.2 wire/schema contract before cross-component edits.
No agent flashes hardware, starts games, commits or pushes. Use focused comments,
the existing formatter and regression tests; preserve unrelated hardware drafts.

## Acceptance

Test old/new decode and migration, malformed and reordered packets, death/revive,
global/per-player pause, lost Main, stale settings/commands, shot-count bounds,
offline sibling grouping, Auto priority/cancellation/serial consent, history
deduplication/validation, and no credentials in exports. Run all host suites,
all five firmware builds, Android unit/lint/build, and CI before rollout.

Use real UI automation for desktop, tablet and phone aspect ratios; inspect and
retain screenshots of connection controls, player/rules dialogs and results.
Build/install a local macOS app using the shared dashboard/backend, document
Node/uv prerequisites plus APK/Mac installation, and send the final tested APK
to the authorized Slack self-DM. Hardware timing/audio/OTA remain bench checks.
