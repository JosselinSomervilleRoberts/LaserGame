// Generated from config/guns.json. Do not edit.
#pragma once
#if defined(ESP8266) || defined(ARDUINO_ARCH_ESP8266)
#include <pgmspace.h>
#define LASERGAME_EQUIPMENT_STORAGE PROGMEM
#else
#define LASERGAME_EQUIPMENT_STORAGE
#endif

namespace lasergame {
constexpr char kEquipmentPlayerNames42[15][8] LASERGAME_EQUIPMENT_STORAGE = {
  "MICHAEL",
  "PAM",
  "JIM",
  "DWIGHT",
  "TOBY",
  "PLAYER6",
  "RYAN",
  "KEVIN",
  "CREED",
  "GUN10",
  "GUN11",
  "GUN12",
  "GUN13",
  "GUN14",
  "GUN15"
};
static_assert(sizeof(kEquipmentPlayerNames42) == 120, "Equipment name slots changed");
}
#undef LASERGAME_EQUIPMENT_STORAGE
