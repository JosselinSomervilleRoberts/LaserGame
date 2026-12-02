#include <Arduino.h>
#include <EEPROM.h>
#include <ESP8266WiFi.h>
#include <protocol.h>

// EDIT before flashing. Both targets must refer to each other and share a hue.
// Overwrites identity, pairing and saved state. IDs must be unique in 1..254.
constexpr uint8_t kTargetId = 20;
constexpr uint8_t kSiblingId = 19;
constexpr uint8_t kPosition = 2; // 1 = front, 2 = back
constexpr uint8_t kHue = 192;    // 0,32,64,96,128,160,192,224

void setup() {
  Serial.begin(115200);
  static_assert(kTargetId >= 1 && kTargetId <= 254 && kSiblingId >= 1 && kSiblingId <= 254 && kTargetId != kSiblingId, "Invalid target pair IDs");
  static_assert(kPosition == 1 || kPosition == 2, "Position must be 1 or 2");
  static_assert(kHue % 16 == 0, "Hue must be a team color");
  EEPROM.begin(256);
  for (int i = 0; i < 256; ++i) EEPROM.write(i, 0);
  const uint8_t self[] = {0x32,0x32,0x32,0x32,0x50,kTargetId};
  const uint8_t sibling[] = {0x32,0x32,0x32,0x32,0x50,kSiblingId};
  for (int i = 0; i < 6; ++i) {
    EEPROM.write(i, self[i]);
    EEPROM.write(6 + i, sibling[i]);
  }
  EEPROM.write(24, kPosition);
  EEPROM.write(25, kHue);
  if (!EEPROM.commit()) { Serial.println("EEPROM write failed"); return; }
  Serial.printf("Provisioned target %u (%s), sibling %u. Upload plastron firmware next.\n",
                kTargetId, kPosition == 1 ? "front" : "back", kSiblingId);
}
void loop() { delay(100); }
