// Generated from config/lcd-icons.json. Do not edit.
#pragma once
#include <stdint.h>
#ifdef ARDUINO
#include <pgmspace.h>
#define LASERGAME_LCD_FLASH PROGMEM
#else
#define LASERGAME_LCD_FLASH
#endif
namespace lasergame {
static const uint8_t kLcdIcons44[7][8] LASERGAME_LCD_FLASH = {
  {4, 4, 31, 14, 10, 17, 0, 0},
  {14, 17, 4, 10, 0, 4, 0, 0},
  {4, 21, 14, 4, 4, 4, 14, 0},
  {0, 12, 18, 20, 5, 9, 6, 0},
  {0, 17, 10, 4, 10, 17, 0, 0},
  {0, 12, 16, 21, 17, 14, 0, 0},
  {0, 0, 0, 6, 6, 0, 0, 0}
};
static const uint8_t kLcdWheel46[4][8] LASERGAME_LCD_FLASH = {
  {0, 12, 16, 21, 17, 14, 0, 0},
  {0, 14, 17, 21, 16, 12, 0, 0},
  {0, 14, 17, 21, 1, 6, 0, 0},
  {0, 6, 1, 21, 17, 14, 0, 0}
};
}
#undef LASERGAME_LCD_FLASH
