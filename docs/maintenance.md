# Wi-Fi uploads and field control

## Configure access

Copy `config/secrets.example.h` to `config/secrets.h`, replace the placeholder
with a private 8–63 character password, then rebuild. That file is Git-ignored.
Without a valid password the gateway/maintenance AP does not start. HTTP login
is `admin` with that password; ArduinoOTA uses the same password.

## OTA on the existing ESP8266 boards

The first firmware containing ArduinoOTA must be installed over USB. Subsequent
uploads can use Wi-Fi without an external router. The station's custom game MAC
and EEPROM configuration are not changed by maintenance mode.

- **Gun:** hold blue and black at boot. GPIO0 must be high during reset, so if
  holding black prevents boot, press it immediately after reset during the
  LCD initialization. Release after "WiFi maintenance" appears.
- **Target:** disconnect the IR receiver, boot with GPIO2 high, then temporarily
  pull GPIO2 low during the two-second startup window. Do not short a driven IR
  output to ground. Remove the jumper after maintenance starts. A future board
  revision should use a dedicated maintenance button on a non-strap GPIO.
- Connect to `lasergame-gun-<chip>` or `lasergame-target-<chip>` with the password.
  Open `http://192.168.4.1` for maintenance information and restart.
- Upload the matching role using the bundled espota tool:

```sh
pio run -e gun
python ~/.platformio/packages/framework-arduinoespressif8266/tools/espota.py \
  -i 192.168.4.1 -p 8266 -f .pio/build/gun/firmware.bin -a YOUR_PRIVATE_PASSWORD
```

For a target, use `-e plastron` and `.pio/build/plastron/firmware.bin`. Password
arguments can appear in shell history/process listings; use a private machine.
Keep the laptop on the device AP until the upload finishes. Restart without the
maintenance gesture to return to ESP-NOW play. The gateway currently uses USB
updates. Never upload a provisioning sketch or the wrong role over OTA.

OTA is password-protected, not signed or encrypted end-to-end. Keep USB recovery
available. The selected 4 MB D1 mini layout leaves room for OTA; verify the actual
flash size before use. No real OTA upload was performed during implementation.

## Live dashboard

Use one spare **ESP8266 D1 mini** running `gateway` firmware. No sensors or EEPROM
provisioning needed. Build/flash it after setting the password. It listens on
game channel 1 and hosts `LaserGame-Control`. Connect a phone/laptop and open
`http://192.168.4.1` (admin/password).

The UI shows gun presence, full/partial links, target presence and pairing, ammo
and game state. Start/stop individual games, stop all running games, or switch
target lights. Starts require both targets online. Controls are retried and
reported as queued; watch the next state report for confirmation. No internet,
CDN, npm framework or backend service is required.

The gateway's AP stays on channel 1. Do not connect its station to a router on
another channel: that would move its radio away from the equipment. The gun and
target maintenance modes do **not** run gameplay at the same time. ESP32 migration
would require a board/pinout review and an ESP32 radio adapter; it is not a build
option in this branch.

Upstream references checked for this implementation:

- [ESP8266 BasicOTA example (core 3.1.2)](https://github.com/esp8266/Arduino/blob/3.1.2/libraries/ArduinoOTA/examples/BasicOTA/BasicOTA.ino)
- [ESP8266 ESP-NOW SDK API](https://github.com/esp8266/Arduino/blob/3.1.2/tools/sdk/include/espnow.h)
- [IRremoteESP8266 NEC decoding](https://github.com/crankyoldgit/IRremoteESP8266/blob/v2.8.6/src/ir_NEC.cpp)
