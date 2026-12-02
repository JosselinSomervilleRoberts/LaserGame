#include <cassert>
#include <cstring>
#include <vector>

#include "fleet.h"
#include "game_descriptor42.h"
#include "hardware_metadata42.h"
#include "hits.h"
#include "runtime_state42.h"
#include "score_ledger.h"
using namespace lasergame;
Mac target42(uint8_t id) {
  Mac value = gunMac(id);
  value.bytes[4] = 0x50;
  return value;
}
int main() {
  GameRules score, lives = GameRules::preset(GameMode42::Lives);
  assert(score.irCorrection()&&lives.irCorrection()&&!score.unsafeIr()&&!lives.unsafeIr());
  for(uint8_t mode=0;mode<=3;++mode){
    GameRules selected=mode==3?lives:score;selected.reservedByte=mode;if(mode==3)selected.flags|=128;
    uint8_t bytes[32];encodeRules41(bytes,selected);GameRules decoded;
    assert(bytes[15]==mode&&decodeRules41(bytes,32,decoded)&&decoded.irDecoder()==mode);
    assert(!memcmp(&selected,&decoded,sizeof(GameRules)));
  }
  GameRules invalidDecoder=score;invalidDecoder.reservedByte=3;assert(!invalidDecoder.valid());
  invalidDecoder=lives;invalidDecoder.reservedByte=3;assert(!invalidDecoder.valid());
  invalidDecoder.flags|=128;assert(invalidDecoder.valid());invalidDecoder.reservedByte=4;assert(!invalidDecoder.valid());
  GameRules savedStrict=score;savedStrict.flags&=~uint8_t(64);
  uint8_t strictBytes[32];encodeRules41(strictBytes,savedStrict);GameRules strictRoundTrip;
  assert(decodeRules41(strictBytes,sizeof(strictBytes),strictRoundTrip)&&!strictRoundTrip.irCorrection());
  assert(score.valid() && score.minutes == 20 && score.lives == 255 && lives.valid() &&
         lives.minutes == 0 && lives.lives == 5);
  assert(!score.holdToFire());
  assert(!score.disableShootingSound() && !score.disableKillConfirmationSound());
  GameRules muted;
  muted.flags |= RuleDisableShootingSound42 | RuleDisableKillConfirmationSound42;
  uint8_t mutedBytes[32];
  encodeRules41(mutedBytes, muted);
  GameRules decodedMute;
  assert((mutedBytes[13] & 48) == 48 && decodeRules41(mutedBytes, 32, decodedMute) &&
         decodedMute.disableShootingSound() && decodedMute.disableKillConfirmationSound());
  RuntimeState42 noReload;
  noReload.begin(10, score, 0);
  noReload.ammo = 7;
  GameRules unlimitedRules = score;
  unlimitedRules.flags |= RuleUnlimitedAmmo42;
  noReload.reload(unlimitedRules, 100);
  assert(noReload.ammo == 7 && noReload.action == ActionKind42::None && !noReload.timer.active);
  noReload.cheats = 2;
  noReload.reload(score, 100);
  assert(noReload.ammo == 7 && noReload.action == ActionKind42::None && !noReload.timer.active);
  GameRules held;
  held.flags |= RuleHoldToFire42;
  assert(held.valid() && held.holdToFire());
  uint8_t heldBytes[32];
  encodeRules41(heldBytes, held);
  GameRules decodedHeld;
  assert((heldBytes[13] & 8) && decodeRules41(heldBytes, 32, decodedHeld) &&
         decodedHeld.holdToFire());
  held.flags |= 128;
  assert(!held.valid());
  held.flags &= ~128;
  TriggerGate42 gate;
  RuntimeState42 heldState;
  heldState.begin(11, held, 0);
  assert(!gate.poll(true, true, true));  // A held trigger at boot must be released first.
  assert(!gate.poll(false, true, true));
  for (uint32_t now = 0; now <= 2000; now += 4)
    if (gate.poll(true, true, true) && heldState.canFire(held, now))
      assert(heldState.shotCompleted(held, now));
  assert(heldState.shots == 17 && heldState.ammo == 23);
  gate.block();
  assert(!gate.poll(true, true, true));
  assert(!gate.poll(false, true, true));
  assert(gate.poll(true, true, true));
  assert(!gate.poll(true, false, true));
  assert(!gate.poll(true, true, true));  // Pause/disable/menu/link-loss latch.
  assert(!gate.poll(false, true, false));
  assert(gate.poll(true, true, false));
  assert(!gate.poll(true, true, false));
  held.fireIntervalMs = 5000;
  heldState.begin(12, held, 0);
  heldState.cheats = 4;
  TriggerGate42 rapidGate;
  rapidGate.poll(false, true, true);
  for (uint32_t now = 0; now <= 2000; now += 4)
    if (rapidGate.poll(true, true, true) && heldState.canFire(held, now))
      heldState.shotCompleted(held, now);
  assert(heldState.shots == 26);  // Held rapid fire respects the 80-ms IR14 floor.
  heldState.begin(13, held, 0);
  heldState.ammo = 0;
  TriggerGate42 emptyGate;
  emptyGate.poll(false, true, false);
  for (uint32_t now = 0; now <= 2000; now += 4)
    if (emptyGate.poll(true, true, false) && heldState.canFire(held, now))
      heldState.shotCompleted(held, now);
  assert(heldState.shots == 0 && heldState.ammo == 0);
  RuntimeState42 state;
  state.begin(5, lives, 1000);
  assert(state.budget == 4 && state.ammo == 40 && state.shots == 0);
  assert(state.canFire(lives, 1000) && state.shotCompleted(lives, 1000) && state.ammo == 39 &&
         state.shots == 1);
  assert(!state.canFire(lives, 1119) && state.canFire(lives, 1120));
  state.cheats = 4;
  lives.fireIntervalMs = 5000;
  assert(!state.canFire(lives, 1079) && state.canFire(lives, 1080));
  lives.fireIntervalMs = 79;
  assert(!state.canFire(lives, 2000));
  lives.fireIntervalMs = 120;
  state.kill(lives, 1200);
  assert(!state.alive && state.budget == 4 && !state.ammo && !state.canFire(lives, 9200));
  assert(!state.tick(lives, 9199) && state.tick(lives, 9200) && state.alive && state.budget == 3 &&
         state.ammo == 40);
  for (int i = 0; i < 3; ++i) {
    state.kill(lives, 10000 + i * 9000);
    assert(state.tick(lives, 18000 + i * 9000));
  }
  assert(state.budget == 0 && state.alive);
  state.kill(lives, 40000);
  assert(!state.tick(lives, 100000) && !state.alive);
  assert(state.playerState((2u << 8) | 136, lives, 100001) && state.alive &&
         state.budget == 0);  // Explicit exhausted revive grants one active life.
  assert(!state.playerState((2u << 8) | 132, lives, 100002) &&
         state.alive);  // Same revision cannot re-kill.
  state.begin(6, score, 0);
  for (int i = 0; i < 300; ++i) {
    state.kill(score, i * 9000);
    assert(state.tick(score, i * 9000 + 8000) && state.budget == 255);
  }
  state.begin(7, score, 0);
  GameRules inherited=score;inherited.lives=10;
  state.begin(8,inherited,0);assert(state.budget==255);
  for(int death=0;death<20;++death){state.kill(inherited,death*9000);assert(state.budget==255);state.tick(inherited,death*9000+8000);assert(state.alive&&state.budget==255);}
  state.alive=false;state.budget=0;state.action=ActionKind42::None;state.timer.cancel();
  assert(state.normalizeScoreBudget(inherited,200000)&&state.budget==255&&!state.alive);
  assert(!state.tick(inherited,207999));assert(state.tick(inherited,208000)&&state.alive);
  state.begin(7, score, 0);
  state.reload(score, 100);
  assert(state.timer.left(500) == 1600);
  assert(state.playerState((3u << 8) | 130, score, 500));
  assert(state.timer.left(9999) == 1600 && state.clock.left(9999) == 1190001 &&
         !state.canFire(score, 9999));
  assert(state.playerState((4u << 8)|128, score, 10000));
  assert(!state.tick(score, 11599) && state.tick(score, 11600));
  const uint32_t clockBefore = state.clock.left(12000);
  assert(state.globalState((2u << 8) | 129, 12000));
  assert(state.clock.left(60000) == clockBefore && !state.canFire(score, 60000));
  Packet old = state.clock.report(7, 60000, 1);
  assert(!state.clock.resync(7, old, 60001, true, 2));
  uint8_t eeprom[768];
  memset(eeprom, 0xa9, sizeof(eeprom));
  assert(state.encode(eeprom, 768, 60000));
  RuntimeState42 reboot;
  reboot.started = true;
  reboot.match = 7;
  reboot.alive = true;
  reboot.clock.epoch = 1;
  assert(reboot.decode(eeprom, 768, score, 100000) && reboot.globalPaused &&
         reboot.clock.left(200000) == clockBefore && !reboot.shotsKnown);
  assert(reboot.globalState((3u << 8)|128, 200000) && reboot.clock.left(201000) == clockBefore - 1000);
  state.stop();
  assert(state.encode(eeprom, 768, 60000));
  RuntimeState42 stopped;
  stopped.match = 7;
  assert(stopped.decode(eeprom, 768, score, 100000) && stopped.shotsKnown);
  eeprom[676] ^= 1;
  assert(!stopped.decode(eeprom, 768, score, 100000));
  RuntimeState42 unlimited;
  score.flags |= 4;
  unlimited.begin(9, score, 0);
  unlimited.ammo = 0;
  assert(unlimited.canFire(score, 0) && unlimited.shotCompleted(score, 0) && unlimited.ammo == 0 &&
         unlimited.shots == 1);
  unlimited.shots = UINT32_MAX;
  assert(unlimited.shotCompleted(score, 120) && !unlimited.shotsKnown &&
         unlimited.shots == UINT32_MAX);
  // Compare all legal CRC-encoded NEC words against the pinned actual tick/gap model.
  uint32_t maximum = 0;
  for (uint8_t player = 1; player <= kPlayers; ++player)
    for (uint8_t team = 0; team < kTeams; ++team)
      for (uint8_t role = 1; role <= 2; ++role)
        for (uint8_t weapon = 0; weapon <= 1; ++weapon)
          for (uint8_t seq = 0; seq < 16; ++seq)
            for (uint8_t channel = weapon ? 0 : 1; channel <= (weapon ? 0 : 13); ++channel) {
              const uint32_t word = encodeShot(player, weapon, role, team, channel, seq);
              Shot decoded;
              assert(decodeShot(word, decoded));
              uint32_t actual = 16u * 560 + 8u * 560 + 560;
              for (uint8_t bit = 0; bit < 32; ++bit)
                actual += 560 + (((word >> bit) & 1) ? 3u * 560 : 560);
              assert(actual == necFrameUs42(word));
              actual += 22400;
              if (actual < 193u * 560) actual = 193u * 560;
              assert(actual == necCommandUs42(word));
              if (actual > maximum) maximum = actual;
            }
  assert(maximum <= 108080 && 120000 - maximum >= 11920);
  // AP41 migration preserves identity/audio/name/team/earned fields and maps prices, never HP.
  ArenaSettings profile;
  uint8_t wire[248];
  profile.encode(wire);
  memset(eeprom, 0xa9, 768);
  memcpy(eeprom + 256, "AP41", 4);
  memcpy(eeprom + 260, wire, 168);
  uint8_t legacy[32] = {};
  profileWrite32(legacy, 8000);
  profileWrite32(legacy + 4, 2000);
  profileWrite16(legacy + 8, 80);
  legacy[10] = 40;
  legacy[11] = 9;
  legacy[12] = 3;
  legacy[13] = 2;
  legacy[14] = 20;
  legacy[15] = 3;
  profileWrite16(legacy + 20, 123);
  profileWrite16(legacy + 22, 456);
  memcpy(eeprom + 428, legacy, 32);
  for (uint8_t i = 0; i < 3; ++i) profileWrite32(eeprom + 460 + i * 4, 1);
  profileWrite32(eeprom + 472, profileCrc41(eeprom + 260, 212));
  uint8_t before[768];
  memcpy(before, eeprom, 768);
  assert(profile.migrateLegacy41(eeprom, 768) && profile.rules().fireIntervalMs == 120 &&
         profile.rules().killFront == 123 && profile.rules().killBack == 456 &&
         profile.defaults().killBack == 456);
  assert(profile.encodePersistent(eeprom, 768));
  for (size_t i = 0; i < 256; ++i) assert(before[i] == eeprom[i]);
  for (size_t i = 480; i < 704; ++i) assert(before[i] == eeprom[i]);
  // Stable IDs are persisted per origin, no same-ID terminal reopening or foreign sender
  // acceptance.
  memset(eeprom + 740, 255, 8);
  uint64_t id;
  assert(nextGameId42(eeprom, 768, 5, 7, id));
  GameDescriptor42 descriptor;
  descriptor.id = id;
  descriptor.match = 9;
  descriptor.participants = 3;
  assert(descriptor.valid() && descriptor.encode(eeprom, 768));
  GameDescriptor42 copied;
  assert(copied.decode(eeprom, 768) && copied.same(descriptor));
  DescriptorReceiver42 receiver;
  GameDescriptor42 candidate;
  for (uint8_t part = 0; part < 4; ++part) {
    Packet packet;
    assert(descriptorPacket42(descriptor, part, 7, packet));
    assert(!receiver.receive(gunMac(2), packet, 1, 7, part * 60, {}, candidate));
  }
  for (uint8_t part = 0; part < 4; ++part) {
    Packet packet;
    descriptorPacket42(descriptor, part, 7, packet);
    assert(receiver.receive(gunMac(1), packet, 1, 7, part * 60, {}, candidate) == (part == 3));
  }
  copied.ended = true;
  for (uint8_t part = 0; part < 4; ++part) {
    Packet packet;
    descriptorPacket42(descriptor, part, 7, packet);
    assert(!receiver.receive(gunMac(1), packet, 1, 7, 300 + part * 60, copied, candidate));
  }
  const uint64_t first = id;
  assert(nextGameId42(eeprom, 768, 5, 7, id) && id != first);
  eeprom[744] ^= 1;
  assert(!nextGameId42(eeprom, 768, 5, 7, id));
  HardwareMetadata42 metadata;
  const uint8_t factory[] = {0x84, 0xcc, 0xa8, 1, 2, 3};
  metadata.factory = Mac(factory);
  metadata.sibling = 18;
  metadata.position = 1;
  metadata.known = true;
  Packet begin, end;
  assert(metadata.packet(0, begin) && metadata.packet(1, end));
  MetadataReceiver42 hw;
  assert(!hw.receive(target42(17), begin, 0) && !hw.receive(target42(19), end, 1) &&
         hw.receive(target42(17), end, 2));
  Fleet fleet;
  fleet.receive(target42(17), begin, 0);
  fleet.receive(target42(17), end, 1);
  assert(fleet.find(target42(17))->metadata.value.known);
  assert(fleet.find(target42(17))->metadata.value.sibling == 18);
  assert(!fleet.find(target42(17))->online(5000));
  assert(fleet.find(target42(17))->metadata.value.known);
  ScoreLedger ledger;
  ledger.reset(9);
  assert(ledger.award(2, 1, false, false, score) && ledger.given(2).points == 100);
  assert(ledger.death(2, score) && ledger.points() == -50);
}
