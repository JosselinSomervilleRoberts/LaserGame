#include <Arduino.h>
#include <EEPROM.h>
#include <ESP8266WiFi.h>
#include <protocol.h>

void setup() {
  Serial.begin(115200);
  EEPROM.begin(256);
  uint8_t stored[6];
  for (int i = 0; i < 6; ++i) stored[i] = EEPROM.read(i);
  WiFi.persistent(false);
  WiFi.mode(WIFI_STA);
  Serial.println("Factory station MAC: " + WiFi.macAddress());
  const lasergame::Mac mac(stored);
  if (!mac.valid()) { Serial.println("No valid provisioned MAC"); return; }
  if (!wifi_set_macaddr(STATION_IF, stored)) { Serial.println("Cannot set station MAC"); return; }
  Serial.println("Provisioned station MAC: " + WiFi.macAddress());
}
void loop() { delay(100); }
