#pragma once
#include <stddef.h>
#include <stdint.h>

#include "protocol.h"

namespace lasergame {
// The 212-byte wire profile omits its EEPROM tag/CRC. Extended persistence
// begins at 256 so identity, score schema and the legacy audio map do not move.
constexpr size_t kNameBytes41 = 8, kRosterBytes41 = 72, kTeamsBytes41 = 96, kRulesBytes41 = 32,
                 kProfileBytes41 = 212;
constexpr size_t kGunEepromBytes41 = 768, kTargetEepromBytes41 = 256;
constexpr size_t kProfileEepromOffset41 = 256, kProfileNamesOffset41 = 260,
                 kProfileTeamsOffset41 = 332;
constexpr size_t kProfileRulesOffset41 = 428, kProfileRevisionsOffset41 = 460,
                 kProfileCrcOffset41 = 472;
constexpr size_t kProfilePersistentBytes41 = 220, kLedgerEepromOffset41 = 480, kLedgerBytes41 = 128;
constexpr size_t kClockEepromOffset41 = 608, kClockBytes41 = 16;
enum SettingsDataset : uint8_t { NamesDataset = 1, TeamsDataset = 2, RulesDataset = 3 };
enum RuleFlags41 : uint8_t { RuleLights41 = 1, RuleFriendlyFire41 = 2 };
struct TeamRecord {
  char name[8];
  uint8_t rgb[3];
  uint8_t reserved;
  uint32_t color() const { return (uint32_t(rgb[0]) << 16) | (uint32_t(rgb[1]) << 8) | rgb[2]; }
};
struct GameRules {
  // Encode explicitly: milliseconds, byte-sized limits/flags, four signed
  // prices, then eight zero bytes. C++ layout is checked but is not the codec.
  uint32_t respawnMs = 8000, reloadMs = 2000;
  uint16_t fireIntervalMs = 100;
  uint8_t ammoMax = 40, healthMax = 1, respawns = 255, returns = 255, minutes = 20, flags = 3;
  int16_t hitFront = 0, hitBack = 0, killFront = 100, killBack = 100;
  uint8_t reserved[8] = {};
  bool lights() const { return flags & RuleLights41; }
  bool friendlyFire() const { return flags & RuleFriendlyFire41; }
  bool valid() const;
};
static_assert(sizeof(TeamRecord) == 12, "Team record layout changed");
static_assert(sizeof(GameRules) == 32, "Rule layout changed");
struct ArenaSettingsData {
  char names[kPlayers][8] = {};
  TeamRecord teams[8] = {};
  GameRules rules;
  uint32_t namesRevision = 1, teamsRevision = 1, rulesRevision = 1;
};
static_assert(sizeof(ArenaSettingsData) == kProfileBytes41, "Arena profile layout changed");
bool validName41(const char* text);
bool validNameField41(const uint8_t* bytes);
bool validTeam41(const TeamRecord& team);
size_t settingsSize41(SettingsDataset dataset);
void encodeRules41(uint8_t (&bytes)[32], const GameRules& rules);
bool decodeRules41(const uint8_t* bytes, size_t size, GameRules& rules);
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
inline uint32_t profileCrc41(const uint8_t* bytes, size_t size) {
  uint32_t crc = UINT32_MAX;
  for (size_t i = 0; i < size; ++i) {
    crc ^= bytes[i];
    for (uint8_t bit = 0; bit < 8; ++bit) crc = (crc >> 1) ^ (crc & 1 ? 0xedb88320u : 0);
  }
  return ~crc;
}

// Console owns one instance. Dataset application is atomic and revisioned;
// callers persist a validated candidate before acknowledging it over radio.
class ArenaSettings {
 public:
  ArenaSettings();
  const ArenaSettingsData& data() const { return value; }
  const char* playerName(uint8_t player) const {
    return player >= 1 && player <= kPlayers ? value.names[player - 1] : nullptr;
  }
  const TeamRecord* team(uint8_t id) const { return id < 8 ? &value.teams[id] : nullptr; }
  const GameRules& rules() const { return value.rules; }
  uint32_t namesRevision() const { return value.namesRevision; }
  uint32_t teamsRevision() const { return value.teamsRevision; }
  uint32_t rulesRevision() const { return value.rulesRevision; }
  uint32_t revision(SettingsDataset dataset) const;
  bool setPlayerName(uint8_t player, const char* name);
  bool setTeam(uint8_t id, const TeamRecord& team);
  bool setRules(const GameRules& rules);
  bool apply(SettingsDataset dataset, const uint8_t* bytes, size_t size, uint32_t revision);
  size_t encodeDataset(SettingsDataset dataset, uint8_t* bytes, size_t capacity) const;
  void encode(uint8_t (&bytes)[212]) const;
  bool decode(const uint8_t* bytes, size_t size);
  bool encodePersistent(uint8_t* eeprom, size_t size) const;
  bool decodePersistent(const uint8_t* eeprom, size_t size);
  static bool persistentAbsent(const uint8_t* eeprom, size_t size);
  bool importLegacyRules(uint8_t respawns, uint8_t returns, uint32_t respawnMs, uint8_t minutes,
                         bool lights, bool friendlyFire);

 private:
  ArenaSettingsData value;
};
inline bool nameCharacter41(uint8_t c) {
  return (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == ' ' || c == '-' || c == '_';
}
inline bool validName41(const char* text) {
  if (!text) return false;
  for (uint8_t i = 0; i < 8; ++i) {
    if (!text[i]) return i > 0;
    if (!nameCharacter41(uint8_t(text[i]))) return false;
  }
  return false;
}
inline bool validNameField41(const uint8_t* bytes) {
  if (!bytes) return false;
  bool ended = false;
  for (uint8_t i = 0; i < 8; ++i) {
    if (!bytes[i]) {
      if (!i) return false;
      ended = true;
    } else if (ended || !nameCharacter41(bytes[i]))
      return false;
  }
  return ended;
}
inline bool validTeam41(const TeamRecord& team) {
  return !team.reserved && validNameField41(reinterpret_cast<const uint8_t*>(team.name));
}
inline bool GameRules::valid() const {
  if (respawnMs > 600000 || reloadMs < 100 || reloadMs > 60000 || fireIntervalMs < 80 ||
      fireIntervalMs > 5000 || !ammoMax || ammoMax > 99 || !healthMax || healthMax > 9 ||
      (flags & ~uint8_t(3)))
    return false;
  for (uint8_t byte : reserved)
    if (byte) return false;
  return true;
}
inline size_t settingsSize41(SettingsDataset dataset) {
  return dataset == NamesDataset   ? 72
         : dataset == TeamsDataset ? 96
         : dataset == RulesDataset ? 32
                                   : 0;
}
inline void encodeRules41(uint8_t (&bytes)[32], const GameRules& rules) {
  memset(bytes, 0, 32);
  profileWrite32(bytes, rules.respawnMs);
  profileWrite32(bytes + 4, rules.reloadMs);
  profileWrite16(bytes + 8, rules.fireIntervalMs);
  bytes[10] = rules.ammoMax;
  bytes[11] = rules.healthMax;
  bytes[12] = rules.respawns;
  bytes[13] = rules.returns;
  bytes[14] = rules.minutes;
  bytes[15] = rules.flags;
  profileWrite16(bytes + 16, uint16_t(rules.hitFront));
  profileWrite16(bytes + 18, uint16_t(rules.hitBack));
  profileWrite16(bytes + 20, uint16_t(rules.killFront));
  profileWrite16(bytes + 22, uint16_t(rules.killBack));
}
inline bool decodeRules41(const uint8_t* bytes, size_t size, GameRules& rules) {
  if (!bytes || size != 32) return false;
  GameRules next;
  next.respawnMs = profileRead32(bytes);
  next.reloadMs = profileRead32(bytes + 4);
  next.fireIntervalMs = profileRead16(bytes + 8);
  next.ammoMax = bytes[10];
  next.healthMax = bytes[11];
  next.respawns = bytes[12];
  next.returns = bytes[13];
  next.minutes = bytes[14];
  next.flags = bytes[15];
  next.hitFront = int16_t(profileRead16(bytes + 16));
  next.hitBack = int16_t(profileRead16(bytes + 18));
  next.killFront = int16_t(profileRead16(bytes + 20));
  next.killBack = int16_t(profileRead16(bytes + 22));
  memcpy(next.reserved, bytes + 24, 8);
  if (!next.valid()) return false;
  rules = next;
  return true;
}
inline ArenaSettings::ArenaSettings() {
  const char* names[] = {"MICHAEL", "PAM",   "JIM",   "DWIGHT", "TOBY",
                         "RYAN",    "KEVIN", "CREED", "ANGELA"};
  const char* teams[] = {"SOLO", "RED", "BLUE", "GREEN", "YELLOW", "PURPLE", "ORANGE", "CYAN"};
  const uint32_t colors[] = {0xffffff, 0xff0000, 0x0000ff, 0x00ff00,
                             0xffff00, 0x800080, 0xff8000, 0x00ffff};
  for (uint8_t i = 0; i < kPlayers; ++i) strcpy(value.names[i], names[i]);
  for (uint8_t i = 0; i < 8; ++i) {
    strcpy(value.teams[i].name, teams[i]);
    value.teams[i].rgb[0] = colors[i] >> 16;
    value.teams[i].rgb[1] = colors[i] >> 8;
    value.teams[i].rgb[2] = colors[i];
  }
}
inline uint32_t ArenaSettings::revision(SettingsDataset kind) const {
  return kind == NamesDataset   ? value.namesRevision
         : kind == TeamsDataset ? value.teamsRevision
         : kind == RulesDataset ? value.rulesRevision
                                : 0;
}
inline bool ArenaSettings::setPlayerName(uint8_t player, const char* name) {
  if (player < 1 || player > kPlayers || !validName41(name)) return false;
  if (!strcmp(value.names[player - 1], name)) return true;
  if (value.namesRevision == UINT32_MAX) return false;
  memset(value.names[player - 1], 0, 8);
  strcpy(value.names[player - 1], name);
  ++value.namesRevision;
  return true;
}
inline bool ArenaSettings::setTeam(uint8_t id, const TeamRecord& team) {
  if (id >= 8 || !validTeam41(team)) return false;
  if (!memcmp(&value.teams[id], &team, 12)) return true;
  if (value.teamsRevision == UINT32_MAX) return false;
  value.teams[id] = team;
  ++value.teamsRevision;
  return true;
}
inline bool ArenaSettings::setRules(const GameRules& rules) {
  if (!rules.valid()) return false;
  if (!memcmp(&value.rules, &rules, 32)) return true;
  if (value.rulesRevision == UINT32_MAX) return false;
  value.rules = rules;
  ++value.rulesRevision;
  return true;
}
inline size_t ArenaSettings::encodeDataset(SettingsDataset kind, uint8_t* bytes,
                                           size_t capacity) const {
  const size_t size = settingsSize41(kind);
  if (!size || !bytes || capacity < size) return 0;
  if (kind == NamesDataset)
    memcpy(bytes, value.names, 72);
  else if (kind == TeamsDataset)
    memcpy(bytes, value.teams, 96);
  else {
    uint8_t rules[32];
    encodeRules41(rules, value.rules);
    memcpy(bytes, rules, 32);
  }
  return size;
}
inline bool ArenaSettings::apply(SettingsDataset kind, const uint8_t* bytes, size_t size,
                                 uint32_t rev) {
  const uint32_t current = revision(kind);
  if (!current || !rev || rev < current || !bytes || size != settingsSize41(kind)) return false;
  // An equal revision is idempotent only when its bytes agree exactly.
  if (rev == current) {
    uint8_t prior[96];
    encodeDataset(kind, prior, sizeof(prior));
    return !memcmp(prior, bytes, size);
  }
  ArenaSettingsData next = value;
  if (kind == NamesDataset) {
    for (uint8_t i = 0; i < 9; ++i)
      if (!validNameField41(bytes + i * 8)) return false;
    memcpy(next.names, bytes, 72);
    next.namesRevision = rev;
  } else if (kind == TeamsDataset) {
    TeamRecord teams[8];
    memcpy(teams, bytes, 96);
    for (const auto& team : teams)
      if (!validTeam41(team)) return false;
    memcpy(next.teams, teams, 96);
    next.teamsRevision = rev;
  } else {
    if (!decodeRules41(bytes, size, next.rules)) return false;
    next.rulesRevision = rev;
  }
  value = next;
  return true;
}
inline void ArenaSettings::encode(uint8_t (&bytes)[212]) const {
  memcpy(bytes, value.names, 72);
  memcpy(bytes + 72, value.teams, 96);
  uint8_t rules[32];
  encodeRules41(rules, value.rules);
  memcpy(bytes + 168, rules, 32);
  profileWrite32(bytes + 200, value.namesRevision);
  profileWrite32(bytes + 204, value.teamsRevision);
  profileWrite32(bytes + 208, value.rulesRevision);
}
inline bool ArenaSettings::decode(const uint8_t* bytes, size_t size) {
  if (!bytes || size != 212) return false;
  ArenaSettingsData next;
  for (uint8_t i = 0; i < 9; ++i)
    if (!validNameField41(bytes + i * 8)) return false;
  memcpy(next.names, bytes, 72);
  memcpy(next.teams, bytes + 72, 96);
  for (const auto& team : next.teams)
    if (!validTeam41(team)) return false;
  if (!decodeRules41(bytes + 168, 32, next.rules)) return false;
  next.namesRevision = profileRead32(bytes + 200);
  next.teamsRevision = profileRead32(bytes + 204);
  next.rulesRevision = profileRead32(bytes + 208);
  if (!next.namesRevision || !next.teamsRevision || !next.rulesRevision) return false;
  value = next;
  return true;
}
inline bool ArenaSettings::encodePersistent(uint8_t* eeprom, size_t size) const {
  if (!eeprom || size < 476) return false;
  uint8_t bytes[212];
  encode(bytes);
  memcpy(eeprom + 256, "AP41", 4);
  memcpy(eeprom + 260, bytes, 212);
  profileWrite32(eeprom + 472, profileCrc41(bytes, 212));
  return true;
}
inline bool ArenaSettings::decodePersistent(const uint8_t* eeprom, size_t size) {
  return eeprom && size >= 476 && !memcmp(eeprom + 256, "AP41", 4) &&
         profileRead32(eeprom + 472) == profileCrc41(eeprom + 260, 212) &&
         decode(eeprom + 260, 212);
}
inline bool ArenaSettings::persistentAbsent(const uint8_t* eeprom, size_t size) {
  if (!eeprom || size < 476) return false;
  bool zero = true, erased = true;
  for (size_t i = 256; i < 476; ++i) {
    zero = zero && !eeprom[i];
    erased = erased && eeprom[i] == 255;
  }
  return zero || erased;
}
inline bool ArenaSettings::importLegacyRules(uint8_t respawns, uint8_t returns, uint32_t delay,
                                             uint8_t minutes, bool lights, bool friendly) {
  GameRules next;
  next.respawns = respawns;
  next.returns = returns;
  next.respawnMs = delay <= 600000 ? delay : 8000;
  next.minutes = minutes;
  next.flags = (lights ? 1 : 0) | (friendly ? 2 : 0);
  value.rules = next;
  return true;
}
}  // namespace lasergame
