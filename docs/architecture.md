# Code map and cleanup scope

The original project has five Arduino sketches. The gun owns health, ammo,
respawns, scores and game rules; targets report IR hits and mirror gun state.
Front/back targets have fixed sibling identities and separate direct gun links.
ESP-NOW uses custom station MACs; Wi-Fi association is optional during play.

The gun's LCD menus are still button-driven. Only the pistol is enabled;
shotgun/continuous-laser code is historical, not a reason to enable new game modes.
Legacy score arrays were replaced with match-scoped cumulative credit counters.
Every gun serves the same async API while still playing. Main/Admin is one
explicit runtime role. USB monitoring or a valid button passcode can select it;
charging and flashing do not. Non-main APIs forward controls; fleet telemetry
is broadcast once and scored locally. The website and Android UI are outside
firmware. Main loss removes remote control, not other guns' running rounds.
The DFPlayer's per-board track order is stored in EEPROM.
Provisioning sketches are separate because they overwrite identity
and saved state. CAD, PCB and sound-project files are source assets, not code.

## Confirmed original failures

- Receive handlers copied eight bytes without checking packet length and
  mutated the same global packet that send loops reused.
- Target heartbeats, team changes and several controls did not check sender.
- Gun pairing used the last received MAC, so unrelated traffic could change
  the device being accepted; a second request was assumed to be the rear target.
- Gun reconnect logic only retried when exactly one target was online.
- Targets forgot reconnection permission after boot; retries were incomplete.
- A 750 ms timeout conflicted with blocking menus, animations and send bursts.
- Connected targets bypassed the IR marker check. IR decoding used floating
  point arithmetic, accepted unrelated frames and repeated full shots.
- Target EEPROM allocated 25 bytes but read byte 25; initializers left game
  rules / saved gun addresses uninitialized.
- Admin code comparison could read past its 11-byte array; player 9 could
  index past eight-entry score arrays; GPIO 3 was used instead of button GPIO 0.
- Respawn settings mixed seconds and milliseconds; stopping a game did not
  inform targets; several broadcast loops had their payload overwritten by
  heartbeat service.

See the protocol and bench checklist for the new connection contract. Preserve
the old EEPROM offsets so existing identities and DFPlayer maps remain usable.

## Shared modules

| Module | Owns |
| --- | --- |
| protocol / radio | validated envelope, bounded RX queue and TX peers |
| connection / pair_record / hits | persisted kit transaction, readiness, challenge replies and hit retries |
| scoring / round_clock | cumulative match credit and same-round timer recovery |
| main_role / identity / device_config | explicit authority and legacy-compatible EEPROM metadata |
| hold_action / lcd_status | once-firing holds and bounded 16×2 display formatting |
| console / serial_console | the same API and control queues over HTTP/USB |
| network_routes | idle channel/home discovery, active-round channel retention |
| image_cache / relay_receiver | Main-owned verified image cache and receiver pull |

Networking, ownership, game state and updates are separate. A timeout never
erases identity or scores. New pairing prepares both direct links, persists
commit-ready echoes, then saves the gun's kit/token before finalizing targets.
Play requires both final echoes; reboot recovery uses the same saved token.
Recovery is not Start: it keeps health and scores and needs a surviving clock
for exact remaining round time. No surviving clock is reported as unknown.

The ESP8266 has one shared Wi-Fi/ESP-NOW channel. Main may join configured home
Wi-Fi while idle; active rounds do not scan/retune merely to restore that route.
All participants need radio v5; the score EEPROM schema remains 4.

Laptop updates use its selected USB/LAN route to cache role images on Main.
Receivers update sequentially from Main's AP; Main updates last. Image chunks
are bounded, phase boundaries journaled and unknown storage is never formatted.
There is no automatic continuation after an ambiguous programming result.
