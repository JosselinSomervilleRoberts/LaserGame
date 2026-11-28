# Connect, back up, upload and debug

## Access on an existing gun

Create `config/secrets.h` from `config/secrets.example.h`. Set a private
API/OTA password and `LASERGAME_HOST_PLAYER` to one existing gun ID (default 1).
Wi-Fi requires 8–63 characters; optionally set `LASERGAME_WIFI_PASSWORD`
separately. By default both use `LASERGAME_PASSWORD`. Prefer the controller gun
as host. The file is Git-ignored.

After uploading gun firmware, the configured host serves `LaserGame-1` (or
your ID). Join it, run the laptop website with `node scripts/preview.mjs`, and open
`http://127.0.0.1:8766`. Select Real and enter the API address
`http://192.168.4.1` and configured password. The gun provides an API only.
See `docs/api.md` for the stable API and Android/laptop data path.

The radio stays on channel 1 in AP+STA mode; STA is **not** associated to a router.
ESP-NOW uses the custom station MAC; browsers use the AP. Do not connect the host
to a router on another channel. The AP allows two clients. Web requests are
asynchronous and enqueue commands; only the main loop changes game state.

## USB and a recovery copy

Stop games. Connect one board with a USB data cable:

```sh
uv run pio device list
```

If there is no port, try another data cable / USB port and check CH340 driver
support. NodeMCU V3 uses the `nodemcuv2` PlatformIO ESP-12E profile.

Check actual flash size before making a backup:

```sh
uv run python ~/.platformio/packages/tool-esptoolpy/esptool.py --port YOUR_PORT flash_id
```

For a confirmed 4 MB board:

```sh
mkdir -p backups
uv run python ~/.platformio/packages/tool-esptoolpy/esptool.py --port YOUR_PORT \
  read_flash 0x0 0x400000 backups/GUN01-before.bin
```

Backups may contain passwords/configuration. Keep them private; `backups/` is
Git-ignored. Do not erase flash or re-provision during an ordinary firmware update.

```sh
uv run pio run -e gun -t upload --upload-port YOUR_PORT
uv run pio run -e plastron -t upload --upload-port YOUR_PORT
uv run pio device monitor --port YOUR_PORT -b 115200
```

Use only the command matching the connected role. Update a gun and both targets
together. Initializers are destructive and only for new/erased boards. Save
physical labels, IDs, sibling IDs and each DFPlayer track order.

## OTA

First install firmware containing ArduinoOTA and your private password via USB.
Maintenance disables gameplay; it does not share the live console AP.

- Stop the match. In Real mode open Device debug, choose Wi-Fi update beside
  the gun or target, and confirm. Wait for the device acknowledgement.
- After three seconds, join `lasergame-gun-<id>` or `lasergame-target-<id>`
  with your password. No receiver disconnection or pin jumper is needed.
  Update the API host last.
- The first installation still needs the NodeMCU USB data port. Old firmware
  cannot acquire an OTA updater wirelessly; if only the charger is accessible,
  one initial service opening may be required.

```sh
uv run pio run -e gun
uv run python ~/.platformio/packages/framework-arduinoespressif8266/tools/espota.py \
  -i 192.168.4.1 -p 8266 -f .pio/build/gun/firmware.bin -a YOUR_PRIVATE_PASSWORD
```

For a target use `-e plastron` and `.pio/build/plastron/firmware.bin`. Keep the
computer on the AP until completion. Restart to return to normal gameplay.
Never upload an initializer or the wrong role. Keep USB recovery available.
Password arguments may be saved in shell history; use a private machine.
OTA is password-protected, not signed/encrypted end-to-end.

## Diagnostics

The console's **Device debug** view shows:

- Host validated RX, queued/delivered TX, radio delivery failures, invalid
  frames, receive-queue overflow, free heap and longest service gap.
- Per-device presence, link state, uptime, RX/drops, heap and longest loop gap.
  Missing/stale fields are unknown, not zero.
- Twenty application events, without heartbeat noise or unchanged credit
  reports. Payloads are numeric; passwords never enter the trace.
- **Export diagnostics** downloads the current snapshot as JSON.

Radio delivery is not application confirmation. Linked targets require a
matching heartbeat reply. A high loop gap, falling heap or rising drops is a
reason to inspect load/power and repeat the hardware checklist. RX/drop fields
saturate at 65535; heap/gap use 16-bit values. ESP-NOW RSSI and battery level are
not measured. Test simultaneous web use, IR shots and target LEDs before a game.

Current implementation has build/host/UI verification, not a completed physical
OTA or field test. These are ESP8266 boards; ESP32 requires a separate adapter and
pinout review.

Upstream APIs: [ArduinoOTA](https://github.com/esp8266/Arduino/blob/3.1.2/libraries/ArduinoOTA/examples/BasicOTA/BasicOTA.ino),
[ESP-NOW](https://github.com/esp8266/Arduino/blob/3.1.2/tools/sdk/include/espnow.h),
[asynchronous HTTP](https://github.com/ESP32Async/ESPAsyncWebServer/tree/v3.6.0).
