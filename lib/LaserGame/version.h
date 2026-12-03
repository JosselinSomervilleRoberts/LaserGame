#pragma once
#include <stdint.h>
#define LASERGAME_GUN_VERSION "4.17"
#define LASERGAME_TARGET_VERSION "4.15"
#if defined(LASERGAME_TARGET)
#define LASERGAME_FIRMWARE_VERSION LASERGAME_TARGET_VERSION
#else
#define LASERGAME_FIRMWARE_VERSION LASERGAME_GUN_VERSION
#endif
namespace lasergame {
constexpr uint16_t kGunFirmwareCode=417,kTargetFirmwareCode=415;
// Raise these only for incompatible gameplay/controls, never for an OTA/UI fix.
constexpr uint16_t kMinimumGunFirmware=412,kMinimumTargetFirmware=412;
#if defined(LASERGAME_TARGET)
constexpr uint16_t kFirmwareCode=kTargetFirmwareCode;
#else
constexpr uint16_t kFirmwareCode=kGunFirmwareCode;
#endif
constexpr const char* kFirmwareVersion=LASERGAME_FIRMWARE_VERSION;
}
