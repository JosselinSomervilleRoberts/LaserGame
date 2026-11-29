#pragma once
// Copy to secrets.h and replace locally. 8–63 characters, printable ASCII.
// Used for private USB and firmware updates. Game HTTP trusts the local Wi-Fi.
#define LASERGAME_PASSWORD "replace-with-a-private-password"
// Optional separate WPA2 Wi-Fi key (8–63 characters). Defaults to the API password.
// #define LASERGAME_WIFI_PASSWORD "replace-with-a-private-password"
// Initial Main designation only; runtime USB/passcode selection can change it.
#define LASERGAME_HOST_PLAYER 1
// Optional home route; Main joins this 2.4 GHz network while idle.
// #define LASERGAME_HOME_SSID "your-home-network"
// #define LASERGAME_HOME_PASSWORD "your-home-password"
