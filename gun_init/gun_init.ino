#include <Arduino.h>
#include <EEPROM.h>
#include <ESP8266WiFi.h>
#include <protocol.h>

// EDIT before flashing. Overwrites identity, pairing and game state.
constexpr uint8_t kPlayer = 2;       // 1..9, unique across the arena
constexpr uint8_t kController = 1;   // gun allowed to broadcast game controls
const uint8_t kTracks[28] = {4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,1,2,3};

void setup() {
  Serial.begin(115200);
  static_assert(kPlayer >= 1 && kPlayer <= lasergame::kPlayers, "Player must be 1..9");
  static_assert(kController >= 1 && kController <= lasergame::kPlayers, "Controller must be 1..9");
  EEPROM.begin(256);
  const auto self = lasergame::gunMac(kPlayer);
  const auto controller = lasergame::gunMac(kController);
  for (int i = 0; i < 256; ++i) EEPROM.write(i, 0);
  for (int i = 0; i < 6; ++i) {
    EEPROM.write(i, self.bytes[i]);
    EEPROM.write(24 + i, controller.bytes[i]);
  }
  EEPROM.write(30, kPlayer);
  EEPROM.write(31, kController);
  EEPROM.write(98, 1);
  EEPROM.write(99, 32 * ((kPlayer - 1) % 8));
  EEPROM.write(189, kPlayer == kController);
  EEPROM.write(193, 3);
  EEPROM.write(194, 255);
  EEPROM.write(195, 8);  // seconds, NOT milliseconds
  EEPROM.write(196, 20); // minutes
  EEPROM.write(197, 1);
  EEPROM.write(198, 1);
  EEPROM.write(199, 3);
  for (int i = 0; i < 28; ++i) EEPROM.write(201 + i, kTracks[i]);
  if (!EEPROM.commit()) { Serial.println("EEPROM write failed"); return; }
  Serial.printf("Provisioned gun %u. Upload gun firmware next.\n", kPlayer);
}
void loop() { delay(100); }
