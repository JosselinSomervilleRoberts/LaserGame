#pragma once
#include <stddef.h>
#include <stdint.h>
#include <string.h>

#include "settings.h"
#include "version.h"

namespace lasergame {
constexpr uint8_t kChannel = 1;
constexpr uint8_t kPlayers = 9;
constexpr uint8_t kProtocolVersion = 5;
constexpr uint8_t kScoreSchema = 4;
constexpr uint32_t kHeartbeatMs = 300;
constexpr uint32_t kRetryMs = 1000;
constexpr uint32_t kTimeoutMs = 3000;
constexpr uint32_t kPairingMs = 10000;

inline bool elapsed(uint32_t now, uint32_t then, uint32_t period) {
  return uint32_t(now - then) >= period;
}

struct Mac {
  uint8_t bytes[6] = {};
  Mac() = default;
  explicit Mac(const uint8_t* value) { memcpy(bytes, value, 6); }
  bool operator==(const Mac& other) const { return memcmp(bytes, other.bytes, 6) == 0; }
  bool operator!=(const Mac& other) const { return !(*this == other); }
  bool valid() const {
    static const uint8_t zero[6] = {};
    static const uint8_t erased[6] = {255, 255, 255, 255, 255, 255};
    return !(bytes[0] & 1) && memcmp(bytes, zero, 6) && memcmp(bytes, erased, 6);
  }
};

inline Mac gunMac(uint8_t player) {
  const uint8_t bytes[] = {0x32, 0x32, 0x32, 0x32, 0x32, player};
  return Mac(bytes);
}
inline Mac gatewayMac() {
  const uint8_t bytes[] = {0x32, 0x32, 0x32, 0x32, 0x40, 1};
  return Mac(bytes);
}
inline Mac hostMac() { return gunMac(LASERGAME_HOST_PLAYER); }
inline bool isGun(const Mac& mac) {
  return mac.bytes[5] >= 1 && mac.bytes[5] <= kPlayers && mac == gunMac(mac.bytes[5]);
}
inline bool isTarget(const Mac& mac) {
  return mac.bytes[0] == 0x32 && mac.bytes[1] == 0x32 && mac.bytes[2] == 0x32 &&
         mac.bytes[3] == 0x32 && mac.bytes[4] == 0x50 && mac.bytes[5] != 0 && mac.bytes[5] != 255;
}

// Explicit padding preserves the original ESP8266 eight-byte packet layout.
struct Packet {
  uint8_t idMessage = 0;
  uint8_t reserved[3] = {kProtocolVersion, 0, 0};
  uint32_t value = 0;
  uint32_t term = 0;
  Packet() = default;
  Packet(uint8_t id, uint32_t data) : idMessage(id), value(data) {}
  uint16_t session() const { return reserved[1] | (uint16_t(reserved[2]) << 8); }
  Packet& inSession(uint16_t id) {
    reserved[1] = id & 255;
    reserved[2] = id >> 8;
    return *this;
  }
};
static_assert(sizeof(Packet) == 12, "Radio packet layout changed");
static_assert(offsetof(Packet, value) == 4, "Radio value offset changed");

enum Message : uint8_t {
  JoinFront = 1,
  Accept = 2,
  InviteBack = 3,
  Reconnect = 4,
  Ping = 5,
  Pong = 6,
  Probe = 7,
  ProbeReply = 8,
  Team = 9,
  Hit = 10,
  Die = 11,
  Revive = 12,
  JoinBack = 15,
  State = 16,
  PairCommit = 17,
  HitAck = 18,
  Game = 30,
  GameState = 31,
  Kill = 35,
  Respawns = 40,
  Deaths = 41,
  RespawnTime = 42,
  Duration = 43,
  LightsRule = 44,
  Lights = 45,
  // 46 is retired; never interpret it as a 4.2 action.
  Unpair = 50,
  Doom = 60,
  Telemetry = 70,
  ScorePoints = 71,
  ScoreStats = 72,
  KillCredit = 73,
  Diagnostics = 74,
  Resources = 75,
  Uptime = 76,
  Capabilities = 77,
  RoundClock = 78,
  Firmware = 79,
  EnterMaintenance = 80,
  MaintenanceReply = 81,
  MainClaim = 82,
  RulesStatus = 83,
  TeamConfig = 84,
  ForwardControl = 85,
  RelayUpdate = 86,
  FlashResult = 87,
  StorageAudit = 88,
  FlashFailure = 89,  // Diagnostics / bound update failure, not gameplay.
  NamesBegin = 90,
  NamesChunk = 91,
  NamesCommit = 92,
  NamesAck = 93,
  TeamsBegin = 94,
  TeamsChunk = 95,
  TeamsCommit = 96,
  TeamsAck = 97,
  RulesBegin = 98,
  RulesChunk = 99,
  RulesCommit = 100,
  RulesAck = 101,
  DatasetRequest = 101,
  EarnedCredit = 102,
  AcceptedNotice = 103,
  NamesRevision = 104,
  TeamsRevision = 105,
  RuleRevision = 106,
  ClockAdjustment = 107,
  GunDetails = 108,
  TargetColor = 109,
  CheatsConfig = 115,
  DisconnectKit = 116,
  FactoryBegin42 = 117,
  FactoryEnd42 = 118,
  ShotsReport42 = 119,
  ShotsRequest42 = 120,
  ShotsReply42 = 121,
  PlayerState42 = 122,
  GlobalState42 = 123,
  StateReport42 = 124,
  DefaultsRevision42 = 125,
  DefaultsBegin42 = 129,
  DefaultsChunk42 = 130,
  DefaultsCommit42 = 131,
  DefaultsAck42 = 132,
  DescriptorBegin42 = 133,
  DescriptorEnd42 = 134,
  DescriptorState42 = 135,
  DescriptorCommit42 = 136,
  DescriptorAck42 = 137,
  DescriptorRequest42 = 138,
  TeamAssign43=139,TeamAck43=140,SetupReport43=141,
  BuildIdentity=142,BuildProbe=143 // Optional read-only identity challenge/reply.
};

inline bool decodePacket(const uint8_t* data, size_t length, Packet& packet) {
  if (!data || length != sizeof(Packet)) return false;
  memcpy(&packet, data, sizeof(Packet));
  return true;
}

struct Shot {
  uint8_t player = 0, weapon = 0, role = 0, team = 0, channel = 0, sequence = 0;
};
inline uint8_t shotCrc8(uint32_t payload) {
  uint8_t crc = 0;
  for (uint8_t index = 0; index < 3; ++index) {
    crc ^= uint8_t(payload >> (index * 8));
    for (uint8_t bit = 0; bit < 8; ++bit)
      crc = crc & 0x80 ? uint8_t((crc << 1) ^ 7) : uint8_t(crc << 1);
  }
  return crc;
}
inline uint32_t encodeShot(uint8_t player, uint8_t weapon, uint8_t role, uint8_t team,
                           uint8_t channel = 0, uint8_t sequence = 0) {
  if (!weapon && !channel) channel = kChannel;
  if (player < 1 || player > kPlayers || weapon > 3 || role < 1 || role > 2 || team > 7 ||
      sequence > 15 || (weapon ? channel != 0 : channel < 1 || channel > 13))
    return 0;
  const uint32_t payload = player | (uint32_t(team) << 4) | (uint32_t(role - 1) << 7) |
                           (uint32_t(weapon) << 8) | (uint32_t(channel) << 10) |
                           (uint32_t(sequence) << 14) | (2u << 18);
  return (payload << 12) | (uint32_t(shotCrc8(payload)) << 4) | 0xa;
}
inline bool decodeShot(uint64_t value, Shot& shot) {
  if (value > UINT32_MAX || (value & 15) != 0xa) return false;
  const uint32_t payload = uint32_t(value) >> 12;
  if ((payload >> 18) != 2 || ((value >> 4) & 255) != shotCrc8(payload)) return false;
  Shot next;
  next.player = payload & 15;
  next.team = (payload >> 4) & 7;
  next.role = ((payload >> 7) & 1) + 1;
  next.weapon = (payload >> 8) & 3;
  next.channel = (payload >> 10) & 15;
  next.sequence = (payload >> 14) & 15;
  if (next.player < 1 || next.player > kPlayers ||
      (next.weapon ? next.channel != 0 : next.channel < 1 || next.channel > 13))
    return false;
  shot = next;
  return true;
}
inline bool decodeHit(uint32_t value, Shot& shot, uint8_t& target) {
  target = value >> 30;
  return (target == 1 || target == 2) && decodeShot((value & 0x3fffffffu) | (2u << 30), shot) &&
         shot.weapon != 0;
}
inline bool encodeTeamConfig41(uint8_t team, uint8_t hue, bool friendly, bool confirmed,
                               uint32_t& word) {
  if (team > 7) return false;
  word = hue | (uint32_t(team) << 8) | (uint32_t(friendly) << 16) | (uint32_t(confirmed) << 17);
  return true;
}
inline bool decodeTeamConfig41(uint32_t word, uint8_t& team, uint8_t& hue, bool& friendly,
                               bool& confirmed) {
  if (word & ~uint32_t(0x307ff)) return false;
  hue = word;
  team = (word >> 8) & 7;
  friendly = word & (1u << 16);
  confirmed = word & (1u << 17);
  return true;
}
inline uint32_t encodeHit(uint32_t value, uint8_t target, uint8_t) {
  Shot shot;
  if ((target != 1 && target != 2) || !decodeShot(value, shot) || !shot.weapon) return 0;
  return (value & 0x3fffffffu) | (uint32_t(target) << 30);
}

// Complete target state is resent with heartbeats; lost one-off commands heal.
inline uint32_t targetState(uint8_t hue, bool teamChosen, bool alive, bool playing, bool lights,
                            uint8_t team = 0) {
  return hue | (uint32_t(teamChosen) << 8) | (uint32_t(alive) << 9) | (uint32_t(playing) << 10) |
         (uint32_t(lights) << 11) | (uint32_t(team & 7) << 12);
}

struct Outgoing {
  Mac to;
  Packet packet;
};
struct Outbox {
  Outgoing items[24];
  uint8_t count = 0;
  uint32_t dropped = 0;
  void send(const Mac& to, uint8_t id, uint32_t value) {
    if (!to.valid()) return;
    if (count == 24) {
      ++dropped;
      return;
    }
    items[count++] = {to, Packet(id, value)};
  }
};
}  // namespace lasergame
