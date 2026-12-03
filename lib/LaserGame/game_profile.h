#pragma once
#include <stddef.h>
#include <stdint.h>
#include <string.h>

#include "equipment_defaults.h"
#include "protocol.h"
namespace lasergame {
constexpr size_t kNameBytes = 8, kRosterBytes = 120, kTeamsBytes = 192, kRulesBytes = 32,
                 kInitialProfileBytes = 212;
constexpr size_t kProfileBytes42 = 248, kLegacyProfileBytes42 = kProfileBytes42,kProfileBytes=392,
                 kGunEepromBytes41 = 1152,kGunEepromBytes48=kGunEepromBytes41,kTargetEepromBytes = 256;
constexpr size_t kProfileEepromOffset = 256, kProfileNamesOffset = 260,
                 kProfileTeamsOffset = 332;
constexpr size_t kProfileRulesOffset = 428, kProfileRevisionsOffset = 460,
                 kProfileCrcOffset = 472;
constexpr size_t kProfilePersistentBytes = 220, kLedgerEepromOffset = 480, kLedgerBytes = 128;
constexpr size_t kClockEepromOffset = 608, kClockBytes = 16, kDefaultsOffset = 704,
                 kDefaultsRevisionOffset = 736;
constexpr size_t kProfileExtensionOffset=768,kProfileExtensionBytes=156,
                 kScoreExtensionOffset=924,kScoreExtensionBytes=64,
                 kLedgerExtensionOffset=988,kLedgerExtensionBytes=88;
constexpr uint8_t kLegacyPlayers=9,kLegacyTeams=8;
inline bool extensionAbsent48(const uint8_t* bytes,size_t size){
  bool zero=true,erased=true;for(size_t i=0;i<size;++i){zero=zero&&!bytes[i];erased=erased&&bytes[i]==255;}return zero||erased;
}
enum SettingsDataset : uint8_t {
  NamesDataset = 1,
  TeamsDataset = 2,
  RulesDataset = 3,
  DefaultsDataset = 4
};
enum RuleFlags : uint8_t {
  RuleLights = 1,
  RuleFriendlyFire = 2,
  RuleUnlimitedAmmo = 4,
  RuleHoldToFire = 8,
  RuleDisableShootingSound = 16,
  RuleDisableKillConfirmationSound = 32,
  RuleIrCorrection = 64,
  RuleUnsafeIr = 128
};
enum class GameMode : uint8_t { Score = 0, Lives = 1 };
constexpr uint16_t kFireFloorMs = 80;  // 4.4: 68-ms IR14 command plus servicing margin.
struct TeamRecord {
  char name[8];
  uint8_t rgb[3];
  uint8_t reserved;
  uint32_t color() const { return (uint32_t(rgb[0]) << 16) | (uint32_t(rgb[1]) << 8) | rgb[2]; }
  bool lightsOff() const { return reserved & 1; }
};
struct GameRules {
  uint32_t respawnMs = 8000, reloadMs = 2000;
  uint16_t fireIntervalMs = 120;  // Preserve the default and existing saved rules.
  uint8_t ammoMax = 40, mode = 0, lives = 255, flags = 67, minutes = 20, reservedByte = 0;
  int16_t killFront = 100, killBack = 100, deathFront = -50, deathBack = -50;
  uint8_t reserved[8] = {};
  bool lights() const { return flags & 1; }
  bool friendlyFire() const { return flags & 2; }
  bool unlimitedAmmo() const { return flags & 4; }
  bool holdToFire() const { return flags & 8; }
  bool disableShootingSound() const { return flags & 16; }
  bool disableKillConfirmationSound() const { return flags & 32; }
  bool irCorrection() const { return flags & 64; }
  bool unsafeIr() const { return livesMode() && (flags & 128); }
  uint8_t irDecoder()const{return reservedByte;}
  bool livesMode() const { return mode == 1; }
  bool valid() const {
    if (respawnMs > 600000 || reloadMs < 100 || reloadMs > 60000 ||
        fireIntervalMs < kFireFloorMs || fireIntervalMs > 5000 || !ammoMax || ammoMax > 99 ||
        mode > 1 || (mode == 1 && !lives) || (mode == 0 && (!minutes || (flags & 128))) ||
        reservedByte>3||(reservedByte==3&&!unsafeIr()))
      return false;
    for (uint8_t byte : reserved)
      if (byte) return false;
    return true;
  }
  static GameRules preset(GameMode mode) {
    GameRules value;
    if (mode == GameMode::Lives) {
      value.mode = 1;
      value.lives = 5;
      value.minutes = 0;
    }
    return value;
  }
};
static_assert(sizeof(GameRules) == 32, "Rule42 layout changed");
static_assert(sizeof(TeamRecord) == 12, "Team layout changed");
struct ArenaSettingsData {
  char names[15][8] = {};
  TeamRecord teams[16] = {};
  GameRules rules, defaults;
  uint32_t namesRevision = 1, teamsRevision = 1, rulesRevision = 1, defaultsRevision = 1;
};
static_assert(sizeof(ArenaSettingsData) == kProfileBytes, "Arena48 layout changed");
inline uint16_t profileRead16(const uint8_t* b) { return uint16_t(b[0]) | (uint16_t(b[1]) << 8); }
inline uint32_t profileRead32(const uint8_t* b) {
  return uint32_t(b[0]) | (uint32_t(b[1]) << 8) | (uint32_t(b[2]) << 16) | (uint32_t(b[3]) << 24);
}
inline void profileWrite16(uint8_t* b, uint16_t n) {
  b[0] = uint8_t(n);
  b[1] = uint8_t(n >> 8);
}
inline void profileWrite32(uint8_t* b, uint32_t n) {
  for (uint8_t i = 0; i < 4; ++i) b[i] = uint8_t(n >> (i * 8));
}
inline uint32_t profileCrc(const uint8_t* bytes, size_t size) {
  uint32_t crc = UINT32_MAX;
  for (size_t i = 0; i < size; ++i) {
    crc ^= bytes[i];
    for (uint8_t bit = 0; bit < 8; ++bit) crc = (crc >> 1) ^ (crc & 1 ? 0xedb88320u : 0);
  }
  return ~crc;
}

inline bool nameCharacter(uint8_t c) {
  return (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == ' ' || c == '-' || c == '_';
}
inline bool validName(const char* text) {
  if (!text) return false;
  for (uint8_t i = 0; i < 8; ++i) {
    if (!text[i]) return i > 0;
    if (!nameCharacter(uint8_t(text[i]))) return false;
  }
  return false;
}
inline bool validNameField(const uint8_t* bytes) {
  if (!bytes) return false;
  bool ended = false;
  for (uint8_t i = 0; i < 8; ++i) {
    if (!bytes[i]) {
      if (!i) return false;
      ended = true;
    } else if (ended || !nameCharacter(bytes[i]))
      return false;
  }
  return ended;
}
inline bool validTeam(const TeamRecord& value) {
  return !(value.reserved & ~uint8_t(1)) &&
         validNameField(reinterpret_cast<const uint8_t*>(value.name));
}
inline size_t settingsSize(SettingsDataset dataset) {
  return dataset == NamesDataset                                 ? kRosterBytes
         : dataset == TeamsDataset                               ? kTeamsBytes
         : dataset == RulesDataset || dataset == DefaultsDataset ? 32
                                                                 : 0;
}
inline void encodeRules(uint8_t (&b)[32], const GameRules& r) {
  memset(b, 0, 32);
  profileWrite32(b, r.respawnMs);
  profileWrite32(b + 4, r.reloadMs);
  profileWrite16(b + 8, r.fireIntervalMs);
  b[10] = r.ammoMax;
  b[11] = r.mode;
  b[12] = r.lives;
  b[13] = r.flags;
  b[14] = r.minutes;
  b[15] = r.irDecoder();
  profileWrite16(b + 16, uint16_t(r.killFront));
  profileWrite16(b + 18, uint16_t(r.killBack));
  profileWrite16(b + 20, uint16_t(r.deathFront));
  profileWrite16(b + 22, uint16_t(r.deathBack));
}
inline bool decodeRules(const uint8_t* b, size_t size, GameRules& r) {
  if (!b || size != 32) return false;
  GameRules next;
  next.respawnMs = profileRead32(b);
  next.reloadMs = profileRead32(b + 4);
  next.fireIntervalMs = profileRead16(b + 8);
  next.ammoMax = b[10];
  next.mode = b[11];
  next.lives = b[12];
  next.flags = b[13];
  next.minutes = b[14];
  next.reservedByte = b[15];
  next.killFront = int16_t(profileRead16(b + 16));
  next.killBack = int16_t(profileRead16(b + 18));
  next.deathFront = int16_t(profileRead16(b + 20));
  next.deathBack = int16_t(profileRead16(b + 22));
  memcpy(next.reserved, b + 24, 8);
  if (!next.valid()) return false;
  r = next;
  return true;
}
class ArenaSettings {
 public:
  ArenaSettings() {
    const char* teams[] = {"PINK", "RED", "BLUE", "GREEN", "YELLOW", "PURPLE", "ORANGE", "CYAN",
                          "TEAL", "LIME", "NAVY", "MAROON", "OLIVE", "CORAL", "INDIGO", "WHITE"};
    const uint32_t colors[] = {0xef60a6, 0xff0000, 0x0000ff, 0x00ff00,
                               0xffff00, 0x800080, 0xff8000, 0x00ffff,
                               0x008080,0x80ff00,0x000080,0x800000,0x808000,0xff8060,0x6040c0,0xffffff};
#if defined(ESP8266) || defined(ARDUINO_ARCH_ESP8266)
    memcpy_P(value.names, kEquipmentPlayerNames, sizeof(value.names));
#else
    memcpy(value.names, kEquipmentPlayerNames, sizeof(value.names));
#endif
    for (uint8_t i = 0; i < 16; ++i) {
      strcpy(value.teams[i].name, teams[i]);
      value.teams[i].rgb[0] = colors[i] >> 16;
      value.teams[i].rgb[1] = colors[i] >> 8;
      value.teams[i].rgb[2] = colors[i];
    }
  }
  const ArenaSettingsData& data() const { return value; }
  const char* playerName(uint8_t id) const {
    return id >= 1 && id <= 15 ? value.names[id - 1] : nullptr;
  }
  const TeamRecord* team(uint8_t id) const { return id < 16 ? &value.teams[id] : nullptr; }
  const GameRules& rules() const { return value.rules; }
  const GameRules& defaults() const { return value.defaults; }
  uint32_t namesRevision() const { return value.namesRevision; }
  uint32_t teamsRevision() const { return value.teamsRevision; }
  uint32_t rulesRevision() const { return value.rulesRevision; }
  uint32_t defaultsRevision() const { return value.defaultsRevision; }
  uint32_t revision(SettingsDataset kind) const {
    return kind == NamesDataset      ? namesRevision()
           : kind == TeamsDataset    ? teamsRevision()
           : kind == RulesDataset    ? rulesRevision()
           : kind == DefaultsDataset ? defaultsRevision()
                                     : 0;
  }
  bool setPlayerName(uint8_t id, const char* text) {
    if (!playerName(id) || !validName(text)) return false;
    if (!strcmp(playerName(id), text)) return true;
    if (value.namesRevision == UINT32_MAX) return false;
    memset(value.names[id - 1], 0, 8);
    strcpy(value.names[id - 1], text);
    ++value.namesRevision;
    return true;
  }
  bool setTeam(uint8_t id, const TeamRecord& team) {
    if (id >= 16 || !validTeam(team)) return false;
    if (!memcmp(&value.teams[id], &team, 12)) return true;
    if (value.teamsRevision == UINT32_MAX) return false;
    value.teams[id] = team;
    ++value.teamsRevision;
    return true;
  }
  bool setRules(const GameRules& rules) {
    return setRuleBlock(value.rules, value.rulesRevision, rules);
  }
  bool setDefaults(const GameRules& rules) {
    return setRuleBlock(value.defaults, value.defaultsRevision, rules);
  }
  bool restoreDefaults() { return setRules(value.defaults); }
  size_t encodeDataset(SettingsDataset kind, uint8_t* bytes, size_t capacity) const {
    const size_t size = settingsSize(kind);
    if (!size || !bytes || capacity < size) return 0;
    if (kind == NamesDataset)
      memcpy(bytes, value.names, kRosterBytes);
    else if (kind == TeamsDataset)
      memcpy(bytes, value.teams, kTeamsBytes);
    else {
      uint8_t b[32];
      encodeRules(b, kind == RulesDataset ? value.rules : value.defaults);
      memcpy(bytes, b, 32);
    }
    return size;
  }
  bool apply(SettingsDataset kind, const uint8_t* bytes, size_t size, uint32_t revision) {
    const uint32_t prior = this->revision(kind);
    if (!prior || !revision || revision < prior || !bytes || size != settingsSize(kind))
      return false;
    if (revision == prior) {
      uint8_t old[kTeamsBytes];
      encodeDataset(kind, old, sizeof(old));
      return !memcmp(old, bytes, size);
    }
    auto next = value;
    if (kind == NamesDataset) {
      for (uint8_t i = 0; i < 15; ++i)
        if (!validNameField(bytes + i * 8)) return false;
      memcpy(next.names, bytes, kRosterBytes);
      next.namesRevision = revision;
    } else if (kind == TeamsDataset) {
      memcpy(next.teams, bytes, kTeamsBytes);
      for (const auto& t : next.teams)
        if (!validTeam(t)) return false;
      next.teamsRevision = revision;
    } else {
      auto& r = kind == RulesDataset ? next.rules : next.defaults;
      if (!decodeRules(bytes, 32, r)) return false;
      (kind == RulesDataset ? next.rulesRevision : next.defaultsRevision) = revision;
    }
    value = next;
    return true;
  }
  void encodeLegacy42(uint8_t* b) const {
    memcpy(b, value.names, 72);
    memcpy(b + 72, value.teams, 96);
    uint8_t r[32];
    encodeRules(r, value.rules);
    memcpy(b + 168, r, 32);
    encodeRules(r, value.defaults);
    memcpy(b + 200, r, 32);
    profileWrite32(b + 232, namesRevision());
    profileWrite32(b + 236, teamsRevision());
    profileWrite32(b + 240, rulesRevision());
    profileWrite32(b + 244, defaultsRevision());
  }
  template<size_t Size> void encode(uint8_t (&b)[Size])const{
    static_assert(Size==kProfileBytes||Size==kLegacyProfileBytes42,"Profile buffer has an unsupported layout");
    if(Size==kLegacyProfileBytes42){encodeLegacy42(b);return;}
    memcpy(b,value.names,kRosterBytes);memcpy(b+kRosterBytes,value.teams,kTeamsBytes);
    uint8_t rules[32];encodeRules(rules,value.rules);memcpy(b+312,rules,32);
    encodeRules(rules,value.defaults);memcpy(b+344,rules,32);
    profileWrite32(b+376,namesRevision());profileWrite32(b+380,teamsRevision());
    profileWrite32(b+384,rulesRevision());profileWrite32(b+388,defaultsRevision());
  }
  void encode48(uint8_t (&bytes)[kProfileBytes])const{encode(bytes);}
  void encode42(uint8_t (&bytes)[kProfileBytes42])const{encodeLegacy42(bytes);}
  bool decode48(const uint8_t* bytes,size_t size){return size==kProfileBytes&&decode(bytes,size);}
  bool decode(const uint8_t* b, size_t size) {
    if(size==kInitialProfileBytes)return decodeLegacyProfile(b,false);
    if (!b || (size != kProfileBytes&&size!=kLegacyProfileBytes42)) return false;
    const bool legacy=size==kLegacyProfileBytes42;
    auto next = ArenaSettings().value;
    const size_t names=legacy?72:kRosterBytes,teams=legacy?96:kTeamsBytes;
    for (uint8_t i = 0; i < names/8; ++i)
      if (!validNameField(b + i * 8)) return false;
    memcpy(next.names, b, names);
    memcpy(next.teams, b + names, teams);
    for (const auto& t : next.teams)
      if (!validTeam(t)) return false;
    if (!decodeRules(b + names+teams, 32, next.rules) || !decodeRules(b + names+teams+32, 32, next.defaults))
      return false;
    const size_t revisions=names+teams+64;
    next.namesRevision = profileRead32(b + revisions);
    next.teamsRevision = profileRead32(b + revisions+4);
    next.rulesRevision = profileRead32(b + revisions+8);
    next.defaultsRevision = profileRead32(b + revisions+12);
    if (!next.namesRevision || !next.teamsRevision || !next.rulesRevision || !next.defaultsRevision)
      return false;
    value = next;
    return true;
  }
  bool encodePersistent(uint8_t* eeprom, size_t size) const {
    if (!eeprom || size < 740) return false;
    uint8_t b[248];
    const bool extended=size>=kProfileExtensionOffset+kProfileExtensionBytes;
    if(!extended&&!extraDefaults())return false;
    const bool migration=extended&&extensionAbsent48(eeprom+kProfileExtensionOffset,kProfileExtensionBytes);
    if(extended){const auto* prior=eeprom+kProfileExtensionOffset;
      if((eeprom[249]!=255&&(eeprom[249]&~uint8_t(migration?15:31)))||
         (!migration&&
         (memcmp(eeprom+256,"AP43",4)||memcmp(prior,"AP48",4)||profileRead32(prior+152)!=profileCrc(prior,152)||
          profileRead32(prior+148)!=profileRead32(eeprom+472))))return false;}
    encodeLegacy42(b);
    memcpy(eeprom + 256, "AP43", 4);
    memcpy(eeprom + 260, b, 200);
    memcpy(eeprom + 704, b + 200, 32);
    memcpy(eeprom + 460, b + 232, 12);
    memcpy(eeprom + 736, b + 244, 4);
    profileWrite32(eeprom + 472, profileCrc(b, 248));
    if(extended){
      if(migration&&eeprom[249]!=255)eeprom[249]=(eeprom[249]&7)|((eeprom[249]&8)<<1);
      auto* extra=eeprom+kProfileExtensionOffset;memcpy(extra,"AP48",4);
      memcpy(extra+4,value.names+9,48);memcpy(extra+52,value.teams+8,96);
      profileWrite32(extra+148,profileRead32(eeprom+472));profileWrite32(extra+152,profileCrc(extra,152));}
    return true;
  }
  static bool migrationDone(const uint8_t* eeprom,size_t size){
    if(!eeprom||size<kProfileExtensionOffset+kProfileExtensionBytes)return false;
    const auto* extra=eeprom+kProfileExtensionOffset;
    return !memcmp(eeprom+256,"AP43",4)&&!memcmp(extra,"AP48",4)&&
      profileRead32(extra+148)==profileRead32(eeprom+472)&&profileRead32(extra+152)==profileCrc(extra,152)&&
      (eeprom[249]==255||!(eeprom[249]&~uint8_t(31)));
  }
  bool decodePersistent(const uint8_t* eeprom, size_t size) {
    if (!eeprom || size < 740 || memcmp(eeprom + 256, "AP43", 4)) return false;
    uint8_t b[248];
    memcpy(b, eeprom + 260, 200);
    memcpy(b + 200, eeprom + 704, 32);
    memcpy(b + 232, eeprom + 460, 12);
    memcpy(b + 244, eeprom + 736, 4);
    ArenaSettings next;if(profileRead32(eeprom+472)!=profileCrc(b,248)||!next.decode(b,248))return false;
    if(size>=kProfileExtensionOffset+kProfileExtensionBytes){const auto* extra=eeprom+kProfileExtensionOffset;
      if(!extensionAbsent48(extra,kProfileExtensionBytes)){
        if(memcmp(extra,"AP48",4)||profileRead32(extra+148)!=profileRead32(eeprom+472)||
           profileRead32(extra+152)!=profileCrc(extra,152))return false;
        for(uint8_t i=0;i<6;++i)if(!validNameField(extra+4+i*8))return false;
        memcpy(next.value.names+9,extra+4,48);memcpy(next.value.teams+8,extra+52,96);
        for(uint8_t i=8;i<16;++i)if(!validTeam(next.value.teams[i]))return false;
      }
    }
    value=next.value;return true;
  }
  static bool persistentAbsent(const uint8_t* eeprom, size_t size) {
    if (!eeprom || size < 476) return false;
    if(size>=kProfileExtensionOffset+kProfileExtensionBytes&&
       !extensionAbsent48(eeprom+kProfileExtensionOffset,kProfileExtensionBytes))return false;
    bool zero = true, ff = true;
    for (size_t i = 256; i < 476; ++i) {
      zero = zero && !eeprom[i];
      ff = ff && eeprom[i] == 255;
    }
    return zero || ff;
  }
  bool migrateDefaultsProfile(const uint8_t* eeprom, size_t size) {
    if (!eeprom || size < 740 || memcmp(eeprom + 256, "AP42", 4)) return false;
    if(size>=kProfileExtensionOffset+kProfileExtensionBytes&&
       !extensionAbsent48(eeprom+kProfileExtensionOffset,kProfileExtensionBytes))return false;
    uint8_t b[248];
    memcpy(b, eeprom + 260, 200);
    memcpy(b + 200, eeprom + 704, 32);
    memcpy(b + 232, eeprom + 460, 12);
    memcpy(b + 244, eeprom + 736, 4);
    if (profileRead32(eeprom + 472) != profileCrc(b, 248) || !decode(b, 248)) return false;
    return migrateSoloDefault();
  }
  bool migrateInitialProfile(const uint8_t* eeprom, size_t size) {
    if (!eeprom || size < 476 || memcmp(eeprom + 256, "AP41", 4) ||
        profileRead32(eeprom + 472) != profileCrc(eeprom + 260, 212))
      return false;
    if(size>=kProfileExtensionOffset+kProfileExtensionBytes&&
       !extensionAbsent48(eeprom+kProfileExtensionOffset,kProfileExtensionBytes))return false;
    return decodeLegacyProfile(eeprom+260,true)&&migrateSoloDefault();
  }
  bool decodeLegacyProfile(const uint8_t* b,bool upgrade){
    if(!b)return false;
    auto next = ArenaSettings().value;
    for (uint8_t i = 0; i < 9; ++i)
      if (!validNameField(b + i * 8)) return false;
    memcpy(next.names, b, 72);
    memcpy(next.teams, b + 72, 96);
    for (uint8_t i=0;i<8;++i)if(next.teams[i].reserved||!validTeam(next.teams[i]))return false;
    const uint8_t* old = b + 168;
    if (profileRead32(old) > 600000 || profileRead32(old + 4) < 100 ||
        profileRead32(old + 4) > 60000 || profileRead16(old + 8) < 80 ||
        profileRead16(old + 8) > 5000 || !old[10] || old[10] > 99 || !old[11] || old[11] > 9 ||
        (old[15] & ~3))
      return false;
    for (uint8_t i = 24; i < 32; ++i)
      if (old[i]) return false;
    next.rules.respawnMs = profileRead32(old);
    next.rules.reloadMs = profileRead32(old + 4);
    next.rules.fireIntervalMs = profileRead16(old + 8) < 120 ? 120 : profileRead16(old + 8);
    next.rules.ammoMax = old[10];
    next.rules.lives = old[12];
    next.rules.minutes = old[14] ? old[14] : 20;
    next.rules.flags = old[15];
    next.rules.killFront = int16_t(profileRead16(old + 20));
    next.rules.killBack = int16_t(profileRead16(old + 22));
    next.defaults = next.rules;
    next.namesRevision = profileRead32(b + 200);
    next.teamsRevision = profileRead32(b + 204);
    next.rulesRevision = profileRead32(b + 208);
    if (!next.namesRevision || !next.teamsRevision || !next.rulesRevision ||
        (upgrade&&next.rulesRevision == UINT32_MAX))
      return false;
    if(upgrade)++next.rulesRevision;
    next.defaultsRevision = 1;
    value = next;
    return true;
  }
  bool importLegacyRules(uint8_t respawns, uint8_t, uint32_t delay, uint8_t minutes, bool lights,
                         bool friendly) {
    GameRules r;
    r.lives = respawns;
    r.respawnMs = delay <= 600000 ? delay : 8000;
    r.minutes = minutes ? minutes : 20;
    r.flags = (lights ? 1 : 0) | (friendly ? 2 : 0);
    value.rules = value.defaults = r;
    return true;
  }

 private:
  ArenaSettingsData value;
  bool extraDefaults()const{
#if defined(ESP8266) || defined(ARDUINO_ARCH_ESP8266)
    if(memcmp_P(value.names+9,kEquipmentPlayerNames+9,48))return false;
#else
    if(memcmp(value.names+9,kEquipmentPlayerNames+9,48))return false;
#endif
    const char* names[]={"TEAL","LIME","NAVY","MAROON","OLIVE","CORAL","INDIGO","WHITE"};
    const uint32_t colors[]={0x008080,0x80ff00,0x000080,0x800000,0x808000,0xff8060,0x6040c0,0xffffff};
    for(uint8_t i=0;i<8;++i)if(strcmp(value.teams[8+i].name,names[i])||value.teams[8+i].color()!=colors[i]||value.teams[8+i].reserved)return false;
    return true;
  }
  bool migrateSoloDefault() {
    auto& team = value.teams[0];
    if (strcmp(team.name, "SOLO") || team.reserved ||
        (team.color() != 0xffffff && team.color() != 0x8d8d94))
      return true;
    if (value.teamsRevision == UINT32_MAX) return false;
    memset(team.name, 0, 8);
    strcpy(team.name, "PINK");
    team.rgb[0] = 0xef;
    team.rgb[1] = 0x60;
    team.rgb[2] = 0xa6;
    ++value.teamsRevision;
    return true;
  }
  static bool setRuleBlock(GameRules& destination, uint32_t& revision, const GameRules& source) {
    if (!source.valid()) return false;
    if (!memcmp(&destination, &source, 32)) return true;
    if (revision == UINT32_MAX) return false;
    destination = source;
    ++revision;
    return true;
  }
};
}  // namespace lasergame
