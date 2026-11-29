# Deployment checks · 2026-11-29

Gun 5 has a verified 4 MB ESP8266 and runs firmware 4.0 / radio v5.
Normal firmware was uploaded, never an initializer. Private recovery copies
are in the ignored backups directory.

Verified on the connected gun:

- USB flash hash and live API version/identity.
- Player ID, saved kit 5/6, rules, scores and sound map preserved through migration.
- Explicit USB monitoring selects Main; charging/flashing does not claim a new role.
- Invalid player/action/rule and unavailable start/base-return requests fail clearly.
- Home Wi-Fi association, DHCP address, HTTP API and password-free game access.
- Private image operations reject the wrong password.
- Bonjour discovery works when the router filters broadcast discovery.
- Firmware cache receives and verifies a complete image without holding it in RAM.
- Real home-network self-update: verified cache, flash, reboot and matching job
  token. The Main role and saved configuration survive the update.

The legacy flash sector at 0x3f9000 is preserved outside the cache region.
Blue-button ADC sampling is limited to 20 ms: faster sampling prevented HTTP
responses on the actual gun despite a working association/ping/TCP handshake.

Not yet hardware-accepted: the new front/back pairing transaction, IR damage,
multi-kit scoring, maximum fleet load, receiver-pull OTA and Android 5G/rejoin.
These require the remaining equipment and phone bench checks.
Front 17 still has 3.5 and back 18 has 3.6; install 4.0 before a v5 game.

The laptop dashboard has an executable Desktop shortcut. The Android package
is version 1.2/code 3. Builds, host tests and Android tests/lint are separate
from the physical checks above.
