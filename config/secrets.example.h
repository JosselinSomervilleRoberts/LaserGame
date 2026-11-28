#pragma once
// Copy to secrets.h and replace locally. 8–63 characters, printable ASCII.
// Used for the maintenance/gateway AP, HTTP admin login and ArduinoOTA.
#define LASERGAME_PASSWORD "replace-with-a-private-password"
// Optional separate WPA2 Wi-Fi key (8–63 characters). Defaults to the API password.
// #define LASERGAME_WIFI_PASSWORD "replace-with-a-private-password"
// One existing gun hosts the dashboard and still participates in the game.
#define LASERGAME_HOST_PLAYER 1
