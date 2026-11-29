# Hardware acceptance checklist

Host tests cover the shared packet/state machines and dashboard rendering.
Firmware builds validate the actual ESP8266 API and library versions. Neither
proves wiring, battery stability, RF range, WS2812 interrupt timing or real OTA.
Gun 5 runs 3.5 with verified flash hash, unchanged EEPROM and live USB snapshots.
Its phone API worked with a static IP; DHCP remains unresolved. Front Target 17
also passed USB upload, unchanged EEPROM and 3.5 boot checks; it remains paired
to Gun 9 with sibling 18. Full radio/game/OTA acceptance has not been run.
The shared uploader needs real temporary-address, three-client AP load,
transfer/reboot and host-last recovery checks. Android reconnect/5G also needs
physical acceptance of the new app.

Before a game, test one gun and a reciprocal front/back pair, then all players:

- [ ] Boot each board independently; verify unique identity and configured pair.
- [ ] Pair by aiming at the front target and pressing the trigger. Both links
      must become online. An unrelated target must not join the rear slot.
- [ ] Keep the rear target off for 15 s, then turn it on. It must join without
      re-pairing the front or restarting the gun.
- [ ] Switch off each target separately, then both; turn them back on. Saved
      pairs must recover. Gun must not fire game shots while partly connected.
- [ ] Restart the gun with both targets on; restart a target while in game.
      Team, alive/dead, lights and game state must resynchronize.
- [ ] Leave every button menu open for 30 s. Links must remain healthy.
- [ ] Fire at front/rear together. One shot must not cost two lives. Test
      player 9, rapid fire, respawn and a hit while dead.
- [ ] Repeat with LEDs on/off and at intended distance/angle, bright ambient
      light, Wi-Fi traffic and low battery. Check power/IR before tuning timeouts.
- [ ] Ordinary TV-remote commands, NEC repeats and pairing shots cause no damage.
- [ ] Stop a game; targets stop game animation. Start again with full health.
      Verify respawn seconds and game minutes after power cycling.
- [ ] Explicitly unpair; all targets eventually forget the gun, even if one
      was off during unpair. Pair again several times without peer exhaustion.
- [ ] On the host gun's console, distinguish offline devices from online-but-
      unlinked targets. Unplug the host: browser controls disable and score data
      goes stale; other kits keep running their local game state.
- [ ] Start a shared match, make enemy/friendly kills and check +100 / −50 kill
      credit and −50 / 0 death penalties. Repeated reports must not add kills.
- [ ] Stop/start a new match: scores reset together. Reboot a gun mid-match:
      scores survive. Check that old match reports cannot change the new score.
- [ ] Keep the host UI open while shooting and receiving hit reports. Download
      its diagnostics snapshot and compare maximum loop gap with heartbeat time.
      Repeat with two browser clients and check heap and packet loss.
- [ ] Test HTTP controls with correct/wrong credentials, unknown player, offline
      gun, unknown action and missing control header. Invalid requests do nothing.
- [ ] USB debug: stop games, acknowledge the possible serial-open reset, connect
      the host and verify the same identity/snapshot as Wi-Fi. Disconnect/replug,
      wrong password and old firmware must produce specific errors, not demo data.
      Commands must not be repeated after an ambiguous timeout. Repeat under
      IR/ESP-NOW load and check UART integrity, free heap and loop gaps.
- [ ] Android: leave mobile data on, connect to the gun with the app and observe
      live reports. Open a normal internet page in another app over cellular,
      return and verify current reports. Repeat with the static-IP workaround,
      denied permission, cancelled Wi-Fi prompt, wrong ID/password, gun power
      loss and reconnect. Export diagnostics and inspect unknown/stale states.
- [ ] Android 1.1 / firmware 3.5: no app password or host ID input. Power the gun
      off/on, rejoin the same Wi-Fi and verify automatic recovery without closing
      the app. Late replies from the old network must not revive stale state.
- [ ] Shared OTA: select one target, then two kits, then all equipment. Stay on
      the host Wi-Fi throughout; verify only one board associates for an update
      at a time, exact role/identity, successful upload, fresh recovery report
      and host-last order. Wrong password/identity and interrupted uploads must
      halt the remaining queue. Blue+black must not enter maintenance on boot.
- [ ] Wireless laptop: game subnet uses the gun Wi-Fi interface while the
      internet default route uses Ethernet/a second Wi-Fi adapter. Verify live
      reports and internet together. Do not change the gun's radio channel.
- [ ] First install via USB; enter maintenance and upload matching-role firmware
      over Wi-Fi. Test wrong password, interrupted upload and USB recovery.

Record board labels, firmware revision, range, LED state and failures. Do not
describe the firmware as field-tested until this checklist has actually run.
