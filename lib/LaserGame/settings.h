#pragma once
#include <string.h>
// Local file is deliberately ignored by Git. No default network credentials.
#if __has_include(<secrets.h>)
#include <secrets.h>
#endif
#ifndef LASERGAME_PASSWORD
#define LASERGAME_PASSWORD ""
#endif
#ifndef LASERGAME_HOST_PLAYER
#define LASERGAME_HOST_PLAYER 1
#endif
static_assert(LASERGAME_HOST_PLAYER >= 1 && LASERGAME_HOST_PLAYER <= 9, "Host player must be 1..9");
namespace lasergame {
inline bool passwordConfigured() {
  const size_t size = strlen(LASERGAME_PASSWORD);
  return size >= 8 && size <= 63 && strcmp(LASERGAME_PASSWORD, "replace-with-a-private-password") != 0;
}
}
