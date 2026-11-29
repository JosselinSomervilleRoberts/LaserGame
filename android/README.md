# Android console

Android 10+ app with the existing dark dashboard bundled locally. Scores,
equipment status, controls, diagnostics and setup work without a laptop.
Only gun HTTP connections use the requested Wi-Fi network. The process stays
on Android's default network, so 4G/5G remains available to other apps.

## Install and connect

Install the locally built `app/build/outputs/apk/debug/app-debug.apk` on your
phone. This is a signed development APK, not a Play Store release.

1. Leave mobile data on. Open LaserGame and select Real.
2. Enter the host gun ID (the configured gun is **5**) and API password.
   Leave the separate Wi-Fi password blank when both passwords are the same.
3. Connect. Approve nearby-Wi-Fi access and Android's network connection dialog.
   Android 10–12 require location permission/system location for Wi-Fi discovery.
4. Look for Real · connected and device reports. Controls remain disabled for
   stale/offline equipment; a queued command still needs a device report.

If already connected manually to the gun with a static IP, the app reuses that
network and verifies the reported host ID. The current gun's DHCP failure is
not fixed by this app: keep the working static-IP workaround until firmware is
repaired. A new automatic Wi-Fi join can still fail without a DHCP lease.

Disconnect releases the app's network request. No passwords are saved to disk,
backups or exports. Export diagnostics opens Android's share chooser.
There is no background monitoring service; reopening/reconnecting may be needed
after Android suspends the app. Gameplay never depends on the app staying open.

## Build and test

Install JDK 17 and the Android SDK with platform 35/build-tools 35.0.0. Set
`JAVA_HOME` to JDK 17 and `ANDROID_HOME` to your SDK directory. Then, from the
repository root:

```sh
./android/gradlew -p android testDebugUnitTest lintDebug assembleDebug
```

Gradle 8.11.1 is pinned by the wrapper; the Android plugin is 8.9.2. `web/` assets
are copied into the APK at build time, not into gun firmware. Rebuild the APK to
ship UI changes; the laptop reads those assets directly.

## Why not Expo Go?

JavaScript fetch and a plain WebView cannot select Android's local-only Wi-Fi
network reliably while cellular is the default. Expo would need a custom native
module and development build, not Expo Go. This small native shell avoids a
second React UI and reuses the dashboard. It uses `WifiNetworkSpecifier` for
joining and `Network.openConnection` for each game request; it never calls
`bindProcessToNetwork`.

Only bundled assets can load in the WebView. The native bridge accepts an
explicit API path/method allowlist; cleartext HTTP is restricted to
192.168.4.1. Redirects, response sizes and request timeouts are bounded.

Build, policy tests and lint are verified. Physical Wi-Fi/5G coexistence, network
loss/reconnection and controls still need the [bench checks](../docs/bench-tests.md).
