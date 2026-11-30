#pragma once
#include <EEPROM.h>
#include "identity.h"
#include "main_role.h"
#include "storage_commit.h"
namespace lasergame {
inline bool migrateIdentity(const Mac& self, uint8_t kind) {
  if ((kind==GunKind && !isGun(self)) || ((kind==FrontKind || kind==BackKind) && !isTarget(self)) ||
      kind<GunKind || kind>BackKind) return false;
  uint8_t bytes[8]; for (uint8_t i=0;i<8;++i) bytes[i]=EEPROM.read(240+i);
  if (identityValid(bytes,self,kind)) return true;
  if (!identityAbsent(bytes)) return false;
  encodeIdentity(self,kind,bytes);
  for (uint8_t i=0;i<8;++i) EEPROM.write(240+i,bytes[i]);
  return lasergame::commitStorage();
}
inline void loadRole(MainRole& role) {
  uint8_t bytes[8]; for (uint8_t i=0;i<8;++i) bytes[i]=EEPROM.read(232+i);
  if (!restoreMain(role,bytes)) role.dirty=true;
}
inline void saveRole(MainRole& role) {
  if (!role.dirty) return;
  uint8_t bytes[8]; encodeMain(role,bytes);
  for (uint8_t i=0;i<8;++i) EEPROM.write(232+i,bytes[i]);
  if (lasergame::commitStorage()) role.dirty=false;
}
}
