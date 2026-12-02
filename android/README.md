# Android console

Android 10+ app with the existing dark dashboard bundled locally. Scores,
equipment status, controls, diagnostics and setup work without a laptop.
Only gun HTTP connections use the requested Wi-Fi network. The process stays
on Android's default network, so 4G/5G remains available to other apps.

## Install and connect

Install the locally built `app/build/outputs/apk/debug/app-debug.apk` on your
phone. This is a signed development APK, not a Play Store release.

1. Install gun/target firmware 4.3 (radio v5) for current game controls. Older
   compatible firmware remains read-only.
2. Join the gun Wi-Fi **or your home Wi-Fi** in Android settings. Leave mobile data on.
3. Open LaserGame → Real. It detects the host ID automatically; no app password,
   gun number, nearby-Wi-Fi or location permission is needed.
4. Look for Real · connected and device reports. Controls remain disabled for
   stale/offline equipment; a queued command still needs a device report.

If already connected manually to the gun with a static IP, the app reuses that
network and verifies the reported host ID. The app cannot repair a missing
DHCP lease: use the working static-IP workaround only if automatic addressing
still fails. A running DHCP-server flag is not a physical phone lease test.

On the gun AP, game requests use 192.168.4.1. At home, the app discovers the
gun's `_lasergame._tcp` service and uses its private address on that Wi-Fi.
The phone can use either Wi-Fi band; the ESP8266 Main needs the configured
2.4 GHz home network. No home IP, gun number or second game password is entered.

After power/Wi-Fi loss, rejoin the same Wi-Fi; polling acquires the new network
handle/address without closing or reconfiguring the app. Disconnect pauses access until
Connect is pressed; late discovery callbacks cannot restart paused access.
Wi-Fi settings remain owned by the user/OS. Export diagnostics
opens the Android share chooser. Firmware uploads run on the laptop console.
There is no background monitoring service; reopening/reconnecting may be needed
after Android suspends the app. Gameplay never depends on the app staying open.

## Build and test

Install Node.js, JDK 17 and the Android SDK with platform 35/build-tools 35.0.0. Set
`JAVA_HOME` to JDK 17 and `ANDROID_HOME` to your SDK directory. Then, from the
repository root:

```sh
./android/gradlew -p android testDebugUnitTest lintDebug assembleDebug
```

Gradle 8.11.1 is pinned by the wrapper; the Android plugin is 8.9.2. `web/` assets
are copied into the APK at build time, not into gun firmware. Before copying,
Gradle runs `scripts/sync-equipment.mjs` to generate the shared equipment defaults
from `config/guns.json`; edit that file, not the generated modules. The current
roster has IDs 1, 2, 3, 4, 5, 7, 8 and 9. Radio slots remain 1–9, with ID 6 as a
placeholder. Rebuild the APK to ship UI changes; the laptop reads those assets
directly.

## Why not Expo Go?

JavaScript fetch and a plain WebView cannot select Android's local-only Wi-Fi
network reliably while cellular is the default. Expo would need a custom native
module and development build, not Expo Go. This small native shell avoids a
second React UI and reuses the dashboard. It discovers the already-joined network
and uses `Network.openConnection` for each game request, never
`bindProcessToNetwork`. Generation checks reject late replies from lost networks.

Only bundled assets can load in the WebView. The native bridge accepts an
explicit API path/method allowlist; HTTP endpoints must be private IPv4,
port 80 and inside the selected Wi-Fi's subnet. Android's HTTP permission is
enabled for dynamic local addresses, not arbitrary bridge URLs. Redirects,
response sizes and request timeouts are bounded. NSD callbacks and queued
controls carry network/address generations; old discovery cannot revive or
retarget a request after a route changes.

Build, policy tests and lint are verified. Physical Wi-Fi/5G coexistence, network
loss/reconnection and controls still need the [bench checks](../docs/bench-tests.md).

History and presets are stored privately in the app. If Android rejects an APK,
record the exact error and Android version before making changes. Do not uninstall
or clear app data to troubleshoot an unknown installation error.
New results use eight real teams, including Pink/team 0. Saved legacy results keep
their original SOLO semantics; updating the app does not regroup or recolour them.
