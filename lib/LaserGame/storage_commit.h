#pragma once
#include <EEPROM.h>
#include <flash_hal.h>
#include <string.h>
#include "identity_guard.h"
#include "config_journal.h"
namespace lasergame {
inline IdentityGuard& storageGuard(){static IdentityGuard guard;return guard;}
inline bool armStorageGuard(){return storageGuard().arm(EEPROM.getConstDataPtr());}
struct ConfigFlash {
  bool read(uint32_t address,uint8_t* data,size_t size){return ESP.flashRead(address,reinterpret_cast<uint32_t*>(data),size);}
  bool write(uint32_t address,const uint8_t* data,size_t size){return ESP.flashWrite(address,reinterpret_cast<const uint32_t*>(data),size);}
  bool erase(uint32_t address){return ESP.flashEraseSector(address/kConfigSectorBytes);}
};
inline ConfigJournal<ConfigFlash>& configJournal() {
  static ConfigFlash flash;static ConfigJournal<ConfigFlash> journal(flash,ESP.getChipId());return journal;
}
inline bool recoverStorage() {
  auto& journal=configJournal();
  if(journal.initialized()) {
    storageGuard().failed=true;Serial.println("Configuration recovery is startup-only");return false;
  }
  const size_t size=EEPROM.length();
  const bool valid=(size==256||size==768||size==1152)&&ESP.getFlashChipRealSize()==0x400000&&
    EEPROM_start-0x40200000==kConfigMirror&&journal.begin(size);
  if(valid&&journal.mirrorRestored())EEPROM.begin(size); // Early boot only, before application RAM edits.
  if(!valid||!journal.matches(EEPROM.getConstDataPtr(),size)) {
    storageGuard().failed=true;Serial.println("Configuration recovery blocked; inspect through USB");
    Serial.println(journal.error());return false;
  }
  return true;
}
inline bool commitStorage() {
  auto& guard=storageGuard();
  if(!guard.armed||guard.failed)return false;
  // The journal snapshots exactly this role's configuration outside the small
  // application stack. Refuse before flash if that would consume the network reserve.
  const size_t snapshot=EEPROM.length()+32;
  if(ESP.getFreeHeap()<snapshot+6000||ESP.getMaxFreeBlockSize()<snapshot){
    // Callers have already staged RAM edits. As with a flash failure, fence
    // later commits so an unrelated action cannot persist this rejected draft.
    guard.failed=true;Serial.println("Storage guard: snapshot memory unavailable; further writes blocked");return false;
  }
  uint32_t raw[64];
  const uint32_t address=EEPROM_start-0x40200000;
  const bool valid=guard.matches(EEPROM.getConstDataPtr())&&
    ESP.flashRead(address,raw,sizeof(raw))&&guard.matches(reinterpret_cast<uint8_t*>(raw));
  if(!valid||!configJournal().commit(EEPROM.getConstDataPtr(),EEPROM.length())||!ESP.flashRead(address,raw,sizeof(raw))||!guard.matches(reinterpret_cast<uint8_t*>(raw))||
     memcmp(raw,EEPROM.getConstDataPtr(),sizeof(raw))) {
    guard.failed=true;Serial.println("Storage guard: identity mismatch or failed commit; further writes blocked");return false;
  }
  return true;
}
}
