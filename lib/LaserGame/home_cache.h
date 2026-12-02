#pragma once
#include <EEPROM.h>
#include "game_profile.h"
#include "storage_commit.h"
namespace lasergame {
// Gun-only unused bytes 32..47. Do not use target pairing bytes at this offset.
constexpr size_t kHomeCacheOffset46=32;
inline bool homeCacheValid46(const uint8_t* b){
  return b[0]=='H'&&b[1]=='W'&&b[2]==1&&b[3]>=1&&b[3]<=13&&
         !(b[4]&1)&&Mac(b+4).valid()&&profileRead32(b+12)==profileCrc41(b,12);
}
inline uint16_t homeSsidTag46(const char* ssid){return uint16_t(profileCrc41(reinterpret_cast<const uint8_t*>(ssid),strlen(ssid)));}
inline bool loadHomeCache46(uint8_t* bssid,uint8_t& channel,const char* ssid){
  uint8_t bytes[16];for(uint8_t i=0;i<16;++i)bytes[i]=EEPROM.read(kHomeCacheOffset46+i);
  if(!homeCacheValid46(bytes)||profileRead16(bytes+10)!=homeSsidTag46(ssid))return false;
  memcpy(bssid,bytes+4,6);channel=bytes[3];return true;
}
inline bool saveHomeCache46(const uint8_t* bssid,uint8_t channel,const char* ssid){
  uint8_t previous[16],next[16]={};bool empty=true,erased=true;
  for(uint8_t i=0;i<16;++i){previous[i]=EEPROM.read(kHomeCacheOffset46+i);empty=empty&&!previous[i];erased=erased&&previous[i]==255;}
  // Optional routing metadata must never overwrite unknown legacy/corrupt data.
  if(!empty&&!erased&&!homeCacheValid46(previous))return false;
  next[0]='H';next[1]='W';next[2]=1;next[3]=channel;memcpy(next+4,bssid,6);
  profileWrite16(next+10,homeSsidTag46(ssid));profileWrite32(next+12,profileCrc41(next,12));
  if(!homeCacheValid46(next))return false;
  if(!memcmp(previous,next,16))return true;
  for(uint8_t i=0;i<16;++i)EEPROM.write(kHomeCacheOffset46+i,next[i]);
  if(commitStorage())return true;
  for(uint8_t i=0;i<16;++i)EEPROM.write(kHomeCacheOffset46+i,previous[i]);
  return false;
}
}
