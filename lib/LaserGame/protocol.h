#pragma once
#include <stdint.h>
#include <stddef.h>
#include <string.h>
#include "settings.h"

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
    static const uint8_t erased[6] = {255,255,255,255,255,255};
    return !(bytes[0] & 1) && memcmp(bytes, zero, 6) && memcmp(bytes, erased, 6);
  }
};

inline Mac gunMac(uint8_t player) {
  const uint8_t bytes[] = {0x32,0x32,0x32,0x32,0x32,player};
  return Mac(bytes);
}
inline Mac gatewayMac() {
  const uint8_t bytes[] = {0x32,0x32,0x32,0x32,0x40,1};
  return Mac(bytes);
}
inline Mac hostMac() { return gunMac(LASERGAME_HOST_PLAYER); }
inline bool isGun(const Mac& mac) {
  return mac.bytes[5] >= 1 && mac.bytes[5] <= kPlayers && mac == gunMac(mac.bytes[5]);
}
inline bool isTarget(const Mac& mac) {
  return mac.bytes[0] == 0x32 && mac.bytes[1] == 0x32 &&
         mac.bytes[2] == 0x32 && mac.bytes[3] == 0x32 &&
         mac.bytes[4] == 0x50 && mac.bytes[5] != 0 && mac.bytes[5] != 255;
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
  Packet& inSession(uint16_t id) { reserved[1] = id & 255; reserved[2] = id >> 8; return *this; }
};
static_assert(sizeof(Packet) == 12, "Radio packet layout changed");
static_assert(offsetof(Packet, value) == 4, "Radio value offset changed");

enum Message : uint8_t {
  JoinFront = 1, Accept = 2, InviteBack = 3, Reconnect = 4,
  Ping = 5, Pong = 6, Probe = 7, ProbeReply = 8, Team = 9, Hit = 10,
  Die = 11, Revive = 12, JoinBack = 15, State = 16, PairCommit = 17, HitAck = 18,
  Game = 30, GameState = 31, Kill = 35, Respawns = 40, Deaths = 41,
  RespawnTime = 42, Duration = 43, LightsRule = 44, Lights = 45, BaseReturn = 46,
  Unpair = 50, Doom = 60, Telemetry = 70, ScorePoints = 71, ScoreStats = 72,
  KillCredit = 73, Diagnostics = 74, Resources = 75, Uptime = 76, Capabilities = 77,
  RoundClock = 78, Firmware = 79, EnterMaintenance = 80, MaintenanceReply = 81,
  MainClaim = 82, RulesStatus = 83, TeamConfig = 84, ForwardControl = 85, RelayUpdate = 86, FlashResult = 87
};

inline bool decodePacket(const uint8_t* data, size_t length, Packet& packet) {
  if (!data || length != sizeof(Packet)) return false;
  memcpy(&packet, data, sizeof(Packet));
  return true;
}

struct Shot {
  uint8_t player = 0, weapon = 0, role = 0, team = 0, channel = 0;
};
inline uint32_t encodeShot(uint8_t player, uint8_t weapon, uint8_t role, uint8_t team) {
  return (uint32_t(player) << 24) | (uint32_t(weapon) << 20) |
         (uint32_t(role) << 16) | (uint32_t(team) << 12) | 0x866;
}
inline bool decodeShot(uint64_t value, Shot& shot) {
  if (value > UINT32_MAX || (value & 0xfff) != 0x866) return false;
  shot.channel = (value >> 28) & 15;
  shot.player = (value >> 24) & 15;
  shot.weapon = (value >> 20) & 15;
  shot.role = (value >> 16) & 15;
  shot.team = (value >> 12) & 15;
  return shot.player >= 1 && shot.player <= kPlayers && shot.weapon <= 3 &&
         shot.role >= 1 && shot.role <= 2 && shot.team <= 7 &&
         (shot.channel == 0 || (shot.weapon == 0 && shot.channel <= 13));
}
inline bool decodeHit(uint32_t value, Shot& shot, uint8_t& target) {
  target = value & 15;
  return (target == 1 || target == 2) &&
         decodeShot((value & ~uint32_t(0xfff)) | 0x866, shot) && shot.weapon != 0;
}
inline uint32_t encodeHit(uint32_t shot, uint8_t target, uint8_t sequence) {
  return (shot & ~uint32_t(0xfff)) | (uint32_t(sequence) << 4) | target;
}

// Complete target state is resent with heartbeats; lost one-off commands heal.
inline uint32_t targetState(uint8_t hue, bool teamChosen, bool alive, bool playing, bool lights, uint8_t team = 0) {
  return hue | (uint32_t(teamChosen) << 8) | (uint32_t(alive) << 9) |
         (uint32_t(playing) << 10) | (uint32_t(lights) << 11) | (uint32_t(team & 7) << 12);
}

struct Outgoing { Mac to; Packet packet; };
struct Outbox {
  Outgoing items[24];
  uint8_t count = 0;
  uint32_t dropped = 0;
  void send(const Mac& to, uint8_t id, uint32_t value) {
    if (!to.valid()) return;
    if (count == 24) { ++dropped; return; }
    items[count++] = {to, Packet(id, value)};
  }
};
} // namespace lasergame
