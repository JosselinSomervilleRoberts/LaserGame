#pragma once
#include "protocol.h"
#include <limits.h>

namespace lasergame {
// Plain data so the gun can persist it with the health update, not heartbeats.
struct Scores {
  uint16_t match = 0, deaths = 0, enemyDeaths = 0;
  uint16_t givenEnemy[kPlayers] = {}, givenFriendly[kPlayers] = {};
  uint16_t receivedEnemy[kPlayers] = {}, receivedFriendly[kPlayers] = {};
  void reset(uint16_t id) { *this = Scores(); match = id; }
  bool valid() const {
    if (!match || enemyDeaths > deaths) return false;
    uint32_t given = 0;
    for (int i = 0; i < kPlayers; ++i) given += uint32_t(givenEnemy[i]) + givenFriendly[i];
    return given <= deaths;
  }
  void died(uint8_t shooter, bool friendly) {
    if (!match || deaths == UINT16_MAX) return;
    ++deaths;
    if (!friendly) ++enemyDeaths;
    if (shooter >= 1 && shooter <= kPlayers) {
      auto& count = friendly ? givenFriendly[shooter - 1] : givenEnemy[shooter - 1];
      if (count != UINT16_MAX) ++count;
    }
  }
  uint32_t credit(uint8_t shooter) const {
    if (shooter < 1 || shooter > kPlayers) return 0;
    return givenEnemy[shooter - 1] | (uint32_t(givenFriendly[shooter - 1]) << 16);
  }
  bool receive(uint8_t victim, const Packet& packet) {
    if (packet.idMessage != KillCredit || packet.reserved[0] != kProtocolVersion ||
        !match || packet.session() != match || victim < 1 || victim > kPlayers) return false;
    const uint16_t enemy = packet.value & 65535, friendly = packet.value >> 16;
    auto& previousEnemy = receivedEnemy[victim - 1];
    auto& previousFriendly = receivedFriendly[victim - 1];
    // Cumulative reports heal loss and ignore duplicates / old snapshots.
    if (enemy < previousEnemy || friendly < previousFriendly ||
        (enemy == previousEnemy && friendly == previousFriendly)) return false;
    previousEnemy = enemy; previousFriendly = friendly;
    return true;
  }
  uint16_t kills() const {
    uint32_t total = 0;
    for (int i = 0; i < kPlayers; ++i) total += uint32_t(receivedEnemy[i]) + receivedFriendly[i];
    return total > UINT16_MAX ? UINT16_MAX : total;
  }
  int32_t points() const {
    int32_t total = -50 * int32_t(enemyDeaths);
    for (int i = 0; i < kPlayers; ++i)
      total += 100 * int32_t(receivedEnemy[i]) - 50 * int32_t(receivedFriendly[i]);
    return total;
  }
};
static_assert(sizeof(Scores) == 78, "EEPROM score layout changed");
} // namespace lasergame
