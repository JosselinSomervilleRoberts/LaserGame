# Code map and cleanup scope

The original project has five Arduino sketches. The gun owns health, ammo,
respawns, scores and game rules; targets report IR hits and mirror gun state.
Front/back targets are a configured pair. ESP-NOW uses custom station MACs;
normal Wi-Fi association is not needed during play.

The gun's LCD menus are still button-driven. Only the pistol is enabled;
shotgun/continuous-laser code is historical, not a reason to enable new game modes.
Legacy score arrays were replaced with match-scoped cumulative credit counters.
The configured existing host gun serves the async console while still playing.
The DFPlayer's per-board track order is stored
in EEPROM. Provisioning sketches are separate because they overwrite identity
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
