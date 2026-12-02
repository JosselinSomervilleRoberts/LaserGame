#pragma once
#include <ESP8266WiFi.h>
#include <LwipDhcpServer.h>
#include "protocol.h"
#include "power_policy.h"

namespace lasergame {
inline bool startAccessPoint(const String& ssid, uint8_t clients = 4, uint8_t channel = 1) {
  const IPAddress address(192,168,4,1), mask(255,255,255,0);
  // Do not inherit IP/netmask/lease state from an earlier SDK configuration.
  // softAPConfig also sets a valid .100–.200 pool and the router option.
  if (!WiFi.softAPConfig(address,address,mask)) {
    Serial.println("AP error: IP/subnet/lease configuration failed"); return false;
  }
  if (!WiFi.softAP(ssid.c_str(),LASERGAME_WIFI_PASSWORD,channel,false,clients)) {
    Serial.println("AP error: SSID/authentication startup failed"); return false;
  }
  softap_config config{};
  if(!wifi_softap_get_config(&config))return false;
  config.beacon_interval=kArenaBeaconMs;
  // Current config only: do not wear flash or reset the AP repeatedly in loop.
  if(!wifi_softap_set_config_current(&config))return false;
  auto& dhcp=WiFi.softAPDhcpServer();
  if (!dhcp.isRunning()) { wifi_softap_dhcps_stop(); wifi_softap_dhcps_start(); }
  const bool ready=dhcp.isRunning() && WiFi.softAPIP()==address;
  Serial.printf("AP %s IP=%s DHCP=%s channel=%u\n",ssid.c_str(),WiFi.softAPIP().toString().c_str(),dhcp.isRunning()?"running":"stopped",wifi_get_channel());
  return ready;
}
} // namespace lasergame
