#pragma once
#include <string.h>
// Local file is deliberately ignored by Git. No default network credentials.
#if __has_include(<secrets.h>)
#include <secrets.h>
#endif
#ifndef LASERGAME_PASSWORD
#define LASERGAME_PASSWORD ""
#endif
#ifndef LASERGAME_WIFI_PASSWORD
#define LASERGAME_WIFI_PASSWORD LASERGAME_PASSWORD
#endif
#ifndef LASERGAME_HOST_PLAYER
#define LASERGAME_HOST_PLAYER 1
#endif
#ifndef LASERGAME_HOME_SSID
#define LASERGAME_HOME_SSID ""
#endif
#ifndef LASERGAME_HOME_PASSWORD
#define LASERGAME_HOME_PASSWORD ""
#endif
static_assert(LASERGAME_HOST_PLAYER >= 1 && LASERGAME_HOST_PLAYER <= 9, "Host player must be 1..9");
namespace lasergame {
inline bool passwordsValid(const char* api, const char* wifi) {
  const size_t size = strlen(api);
  const size_t wifiSize = strlen(wifi);
  return size >= 1 && size <= 63 && wifiSize >= 8 && wifiSize <= 63 &&
         strcmp(api, "replace-with-a-private-password") != 0 &&
         strcmp(wifi, "replace-with-a-private-password") != 0;
}
inline bool passwordConfigured() { return passwordsValid(LASERGAME_PASSWORD, LASERGAME_WIFI_PASSWORD); }
}
