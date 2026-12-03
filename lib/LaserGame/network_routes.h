#pragma once
#include <ESP8266mDNS.h>
#include <WiFiUdp.h>
#include "radio.h"
#include "main_role.h"
#include "home_cache.h"
namespace lasergame {
class NetworkRoutes {
 public:
  bool homeConnected() const { return WiFi.status() == WL_CONNECTED; }
  bool scanning = false;
  bool homeCacheError=false;
  void leaveHome(Radio& radio){
    if(!homeConnected())return;
    WiFi.disconnect();radio.tune(radio.channel);mdns=false;
  }
  void observeMain(const Mac& from,const Packet& packet,const MainRole& role,uint32_t now) {
    const bool claim=packet.idMessage==MainClaim&&packet.value==role.id;
    const bool heartbeat=packet.idMessage==Telemetry||packet.idMessage==kKitReport47;
    const bool kit=packet.idMessage==kKitReport47&&from==gunMac(role.id)&&packet.reserved[0]==kProtocolVersion&&
      seenMain&&seenMainId==role.id&&seenMainTerm==role.generation;
    if(kit||((claim||heartbeat)&&role.controls(from,packet))) {
      seenMain=true;seenMainId=role.id;seenMainTerm=role.generation;lastMainSeen=now;
    }
  }
  bool mainFresh(const MainRole& role,uint32_t now) const {
    return self!=role.id&&seenMain&&seenMainId==role.id&&seenMainTerm==role.generation&&
      !elapsed(now,lastMainSeen,5000);
  }
  void begin(uint8_t gun) { self=gun; if (self) {homeKnown=loadHomeCache46(homeBssid,homeChannel,LASERGAME_HOME_SSID);lastJoin=millis()-20000;discovery.begin(14766);} }
  void service(Radio& radio, const MainRole& role, bool playing,bool mainEnabled=true) {
    const uint32_t now=millis();
    const bool ownMain=self&&self==role.id&&mainEnabled;
    if (playing && wifi_get_channel()!=radio.channel) {
      // Router channel changes must not drag an active arena off its channel.
      WiFi.disconnect(); wifi_set_channel(radio.channel);
      if(self && passwordConfigured()) startAccessPoint("LaserGame-"+String(self),4,radio.channel);
      mdns=false;
    }
    if(ownMain&&homeConnected()){
      homeChannel=wifi_get_channel();memcpy(homeBssid,WiFi.BSSID(),6);homeKnown=true;joining=false;
      if(self&&!homeCacheError&&!saveHomeCache46(homeBssid,homeChannel,LASERGAME_HOME_SSID))homeCacheError=true;
    }
    if(joining&&elapsed(now,joinAt,15000)){
      WiFi.disconnect();joining=false;if(!playing)homeKnown=false;mdns=false;
    }
    if (self && homeConnected() && !mdns) {
      mdns=MDNS.begin(("lasergame-gun-"+String(self)).c_str());
      if (mdns) MDNS.addService("lasergame","tcp",80);
    }
    if (mdns) MDNS.update();
    if (self && discovery.parsePacket()) {
      char data[8]={}; const int size=discovery.read(data,7);
      if (size==4 && !memcmp(data,"LG5?",4)) {
        discovery.beginPacket(discovery.remoteIP(),discovery.remotePort());
        discovery.print("{\"player\":"+String(self)+",\"main\":"+String(role.id)+
          ",\"origin\":\"http://"+(homeConnected()?WiFi.localIP():WiFi.softAPIP()).toString()+"\",\"protocol\":5}");
        discovery.endPacket();
      }
    }
    // Scanning briefly leaves the channel. Never start one in an active round.
    if (playing) {
      if (scanning && (WiFi.scanComplete()!=WIFI_SCAN_RUNNING||elapsed(now,lastScan,8000))) { WiFi.scanDelete(); scanning=false;radio.tune(radio.channel); }
      // No scan/retune: retry only an AP already observed on the arena channel.
      if(!homeConnected()&&!joining&&homeKnown&&ownMain&&homeChannel==radio.channel&&elapsed(now,lastJoin,20000)){
        WiFi.config(0U,0U,0U);WiFi.setAutoReconnect(false);
        WiFi.begin(LASERGAME_HOME_SSID,LASERGAME_HOME_PASSWORD,homeChannel,homeBssid);joining=true;joinAt=lastJoin=now;
      }
      return;
    }
    if (homeConnected() && !ownMain) { WiFi.disconnect(); mdns=false; }
    if (homeConnected()) {
      if (WiFi.localIP()[0]==192 && WiFi.localIP()[1]==168 && WiFi.localIP()[2]==4) {
        WiFi.disconnect(); mdns=false; return; // Ambiguous home/AP subnet; keep arena route.
      }
      if (wifi_get_channel()!=radio.channel) radio.tune(wifi_get_channel());
      return;
    }
    if(joining)return; // Let association/DHCP finish before starting another scan.
    if(scanning&&elapsed(now,lastScan,8000)){WiFi.scanDelete();scanning=false;radio.tune(radio.channel);return;}
    if(!scanning&&self!=role.id&&seenMain&&seenMainId==role.id&&seenMainTerm==role.generation&&!elapsed(now,lastMainSeen,5000)) {
      radio.tune(radio.channel);return;
    }
    if (!scanning && (first || elapsed(now,lastScan,20000))) {
      first=false; lastScan=now;
      WiFi.scanNetworks(true,false); scanning=true; return;
    }
    if (!scanning) return;
    const int count=WiFi.scanComplete(); if (count == WIFI_SCAN_RUNNING) return;
    scanning=false;
    int selected=-1, home=-1, arena=-1;
    const String mainAp="LaserGame-"+String(role.id);
    for (int i=0;i<count;++i) {
      if (WiFi.SSID(i)==mainAp) selected=i;
      if (*LASERGAME_HOME_SSID && WiFi.SSID(i)==LASERGAME_HOME_SSID) home=i;
      const String ssid=WiFi.SSID(i);
      if(ssid.length()==11 && ssid.startsWith("LaserGame-") && ssid[10]>='1' && ssid[10]<='9' &&
          (arena<0 || WiFi.RSSI(i)>WiFi.RSSI(arena))) arena=i;
    }
    if (ownMain) selected=home>=0?home:arena;
    else if (selected<0) selected=home>=0?home:arena;
    if (selected>=0) {
      const uint8_t channel=WiFi.channel(selected);
      const bool changed=channel!=radio.channel;
      uint8_t bssid[6]; memcpy(bssid,WiFi.BSSID(selected),6);
      radio.tune(channel);
      if (changed && self && passwordConfigured()) startAccessPoint("LaserGame-"+String(self),4,channel);
      if (ownMain && selected==home) {
        memcpy(homeBssid,bssid,6);homeChannel=channel;homeKnown=true;
        WiFi.config(0U,0U,0U); WiFi.setAutoReconnect(false);
        WiFi.begin(LASERGAME_HOME_SSID,LASERGAME_HOME_PASSWORD,channel,bssid);
        joining=true;joinAt=lastJoin=now;
      }
    } else radio.tune(radio.channel);
    WiFi.scanDelete();
  }
 private:
  uint8_t self=0;
  uint32_t lastScan=0;
  bool first=true, mdns=false;
  bool joining=false,homeKnown=false;uint8_t homeChannel=0,homeBssid[6]={};
  uint32_t joinAt=0,lastJoin=0;
  bool seenMain=false;uint8_t seenMainId=0;uint32_t seenMainTerm=0,lastMainSeen=0;
  WiFiUDP discovery;
};
}
