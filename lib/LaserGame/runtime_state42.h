#pragma once
#include "game_profile.h"
#include "settings_wire.h"

namespace lasergame {
constexpr uint32_t kRevisionMax42 = 0xffffff;
enum class ActionKind42 : uint8_t { None = 0, Reload = 1, Respawn = 2 };
class TriggerGate42 {
 public:
  void block() { armed = false; }
  bool poll(bool down, bool eligible, bool repeat) {
    const bool edge = down && !previous;
    previous = down;
    if (!eligible) {
      armed = false;
      return false;
    }
    if (!down) {
      armed = true;
      return false;
    }
    return armed && (edge || repeat);
  }

 private:
  bool armed = false, previous = false;
};
class ActionTimer42 {
 public:
  bool active = false, paused = false;
  uint32_t remaining = 0, at = 0;
  uint32_t left(uint32_t now) const {
    return !active                       ? 0
           : paused                      ? remaining
           : elapsed(now, at, remaining) ? 0
                                         : remaining - uint32_t(now - at);
  }
  void start(uint32_t delay, uint32_t now) {
    remaining = delay;
    at = now;
    active = true;
  }
  void pause(bool value, uint32_t now) {
    if (paused == value) return;
    if (active && value) remaining = left(now);
    paused = value;
    at = now;
  }
  void cancel() {
    active = false;
    remaining = 0;
  }
};
struct RuntimeState42 {
  uint16_t match = 0;
  bool started = false, alive = true, disabled = false, adminPaused = false, globalPaused = false;
  uint8_t budget = 0, ammo = 0, cheats = 0;
  uint32_t localRevision = 1, globalRevision = 1;
  uint32_t shots = 0, shotRevision = 1, lastShot = 0;
  bool shotsKnown = true;
  ActionKind42 action = ActionKind42::None;
  ActionTimer42 timer;
  EpochClock clock;
  bool blocked() const { return disabled || adminPaused || globalPaused; }
  bool unlimited(const GameRules& rules) const { return rules.unlimitedAmmo() || (cheats & 2); }
  bool canFire(const GameRules& rules, uint32_t now) const {
    return rules.valid() && started && alive && !blocked() && !clock.expired(now) &&
           (ammo || unlimited(rules)) &&
           elapsed(now, lastShot, (cheats & 4) ? kFireFloorMs42 : rules.fireIntervalMs);
  }
  bool shotCompleted(const GameRules& rules, uint32_t startAt) {
    if (!unlimited(rules)) {
      if (!ammo) return false;
      --ammo;
    }
    lastShot = startAt;
    if (shots == UINT32_MAX || shotRevision == kRevisionMax42)
      shotsKnown = false;
    else {
      ++shots;
      ++shotRevision;
    }
    if (action == ActionKind42::Reload) {
      timer.cancel();
      action = ActionKind42::None;
    }
    return true;
  }
  void begin(uint16_t id, const GameRules& rules, uint32_t now, uint32_t baseline = 1) {
    match = id;
    started = true;
    alive = true;
    disabled = adminPaused = globalPaused = false;
    if (baseline > localRevision) localRevision = baseline;
    globalRevision = baseline;
    budget = rules.livesMode() ? rules.lives - 1 : 255;
    ammo = rules.ammoMax;
    shots = 0;
    shotRevision = 1;
    shotsKnown = true;
    action = ActionKind42::None;
    timer.cancel();
    lastShot = now - ((cheats & 4) ? kFireFloorMs42 : rules.fireIntervalMs);
    clock.start(uint32_t(rules.minutes) * 60000, now);
    clock.pause(globalPaused, now);
    timer.pause(blocked(), now);
  }
  void stop() {
    started = false;
    action = ActionKind42::None;
    timer.cancel();
  }
  void kill(const GameRules& rules, uint32_t now) {
    if (!started || !alive) return;
    if(!rules.livesMode())budget=255;
    alive = false;
    ammo = 0;
    action = budget ? ActionKind42::Respawn : ActionKind42::None;
    timer.cancel();
    if (budget) timer.start(rules.respawnMs, now);
    timer.pause(blocked(), now);
  }
  void revive(const GameRules& rules, uint32_t now) {
    if (!started || alive) return;
    if(!rules.livesMode())budget=255;
    else if(budget)--budget;
    alive = true;
    ammo = rules.ammoMax;
    action = ActionKind42::None;
    timer.cancel();
    lastShot = now;
  }
  void reload(const GameRules& rules, uint32_t now) {
    if (!started || !alive || blocked() || unlimited(rules) || action == ActionKind42::Reload)
      return;
    action = ActionKind42::Reload;
    timer.start(rules.reloadMs, now);
    timer.pause(false, now);
  }
  bool normalizeScoreBudget(const GameRules& rules,uint32_t now) {
    if(!started||rules.livesMode())return false;
    bool changed=budget!=255;budget=255;
    if(!alive&&action==ActionKind42::None&&!timer.active){
      action=ActionKind42::Respawn;timer.start(rules.respawnMs,now);timer.pause(blocked(),now);changed=true;
    }
    return changed;
  }
  bool tick(const GameRules& rules, uint32_t now) {
    const bool repaired=normalizeScoreBudget(rules,now);
    if (blocked() || !started || !timer.active || timer.left(now)) return repaired;
    if (action == ActionKind42::Respawn)
      revive(rules, now);
    else if (action == ActionKind42::Reload) {
      ammo = rules.ammoMax;
      timer.cancel();
      action = ActionKind42::None;
    }
    return true;
  }
  bool playerState(uint32_t word, const GameRules& rules, uint32_t now) {
    const uint32_t revision = word >> 8;
    const uint8_t flags = uint8_t(word) & 127;
    if (!(word & 128)) return false;
    if (!revision || revision <= localRevision || (flags & ~uint8_t(15)) || ((flags & 12) == 12))
      return false;
    localRevision = revision;
    disabled = flags & 1;
    adminPaused = flags & 2;
    timer.pause(blocked(), now);
    if (flags & 4) kill(rules, now);
    if (flags & 8) revive(rules, now);
    return true;
  }
  bool globalState(uint32_t word, uint32_t now) {
    const uint32_t revision = word >> 8;
    const uint8_t flags = uint8_t(word) & 127;
    if (!(word & 128)) return false;
    if (!revision || revision <= globalRevision || (flags & ~uint8_t(3))) return false;
    globalRevision = revision;
    globalPaused = flags & 1;
    if (flags & 2) cheats = 0;
    clock.pause(globalPaused, now);
    timer.pause(blocked(), now);
    return true;
  }
  bool encode(uint8_t* eeprom, size_t size, uint32_t now) const {
    if (!eeprom || size < 680 || !localRevision || localRevision > kRevisionMax42 ||
        !globalRevision || globalRevision > kRevisionMax42 || !shotRevision ||
        shotRevision > kRevisionMax42)
      return false;
    uint8_t b[40] = {};
    memcpy(b, "ST43", 4);
    profileWrite16(b + 4, match);
    b[6] =
        (disabled ? 1 : 0) | (adminPaused ? 2 : 0) | (globalPaused ? 4 : 0) | (clock.known ? 8 : 0);
    b[7] = 1;
    profileWrite32(b + 8, localRevision);
    profileWrite32(b + 12, globalRevision);
    profileWrite32(b + 16, shots);
    profileWrite32(b + 20, shotRevision);
    profileWrite32(b + 24, clock.left(now));
    profileWrite32(b + 28, timer.left(now));
    b[32] = uint8_t(action);
    b[33] = shotsKnown;
    profileWrite32(b + 36, profileCrc41(b, 36));
    memcpy(eeprom + 640, b, 40);
    return true;
  }
  bool decode(const uint8_t* eeprom, size_t size, const GameRules& rules, uint32_t now) {
    if (!eeprom || size < 680) return false;
    const uint8_t* b = eeprom + 640;
    if ((memcmp(b, "ST43", 4) && memcmp(b, "ST42", 4)) || b[7] != 1 || (b[6] & ~uint8_t(15)) ||
        b[32] > 2 || b[33] > 1 || b[34] || b[35] || profileRead32(b + 36) != profileCrc41(b, 36))
      return false;
    const uint32_t local = profileRead32(b + 8), global = profileRead32(b + 12),
                   revision = profileRead32(b + 20);
    if (!local || local > kRevisionMax42 || !global || global > kRevisionMax42 || !revision ||
        revision > kRevisionMax42)
      return false;
    if (profileRead16(b + 4) != match || profileRead32(b + 24) > 255u * 60000 ||
        profileRead32(b + 28) > 600000)
      return false;
    localRevision = local;
    globalRevision = global;
    shots = profileRead32(b + 16);
    shotRevision = revision;
    disabled = b[6] & 1;
    adminPaused = b[6] & 2;
    globalPaused = b[6] & 4;
    shotsKnown = !started && b[33];
    action = started ? ActionKind42(b[32]) : ActionKind42::None;
    timer.active = action != ActionKind42::None;
    timer.remaining = profileRead32(b + 28);
    timer.at = now;
    timer.paused = blocked();
    if (globalPaused && (b[6] & 8)) {
      clock.known = true;
      clock.timed = rules.minutes != 0;
      clock.remaining = profileRead32(b + 24);
      clock.at = now;
      clock.paused = true;
    }
    return true;
  }
};
inline uint32_t necFrameUs42(uint32_t word) {
  uint32_t ones = 0;
  for (uint8_t i = 0; i < 32; ++i) ones += (word >> i) & 1;
  return 49840 + 1120 * ones;
}
inline uint32_t necCommandUs42(uint32_t word) {
  const uint32_t total = necFrameUs42(word) + 22400;
  return total < 108080 ? 108080 : total;
}
}  // namespace lasergame
