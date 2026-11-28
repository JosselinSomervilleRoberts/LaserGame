#include <assert.h>
#include <stdio.h>
#include <vector>
#include "connection.h"
#include "fleet.h"
#include "hits.h"
#include "game_validation.h"
#include "scoring.h"
#include "commands.h"

using namespace lasergame;
static int checks = 0;
#define CHECK(value) do { ++checks; assert(value); } while (false)

static Mac targetMac(uint8_t id) {
  const uint8_t bytes[] = {0x32,0x32,0x32,0x32,0x50,id};
  return Mac(bytes);
}

struct Arena {
  GunConnection gun;
  TargetConnection front, back;
  uint32_t now = 100;
  Arena() {
    front.position = 1; front.sibling = targetMac(2); front.baseHue = 64;
    back.position = 2; back.sibling = targetMac(1); back.baseHue = 64;
    gun.state = targetState(64, true, true, true, true);
  }
  void deliver(Outbox& out, const Mac& from, uint8_t dropId = 0) {
    // Clear before delivering: replies can enqueue into the original sender.
    std::vector<Outgoing> messages(out.items, out.items + out.count);
    out.count = 0;
    for (const auto& message : messages) {
      if (message.packet.idMessage == dropId) continue;
      if (message.to == gunMac(1)) gun.receive(from, message.packet, now);
      else if (message.to == targetMac(1)) front.receive(from, message.packet, now);
      else if (message.to == targetMac(2)) back.receive(from, message.packet, now);
    }
  }
  void step(uint8_t dropId = 0) {
    gun.tick(now); front.tick(now); back.tick(now);
    for (int i = 0; i < 4; ++i) {
      deliver(front.out, targetMac(1), dropId);
      deliver(back.out, targetMac(2), dropId);
      deliver(gun.out, gunMac(1), dropId);
    }
    now += 100;
  }
  void run(int count, uint8_t dropId = 0) { for (int i = 0; i < count; ++i) step(dropId); }
  void pair() { front.beginPair(gunMac(1), now); run(30); CHECK(gun.ready()); }
};

static void protocolTests() {
  Packet decoded, original(Hit, 0x12345678);
  CHECK(decodePacket(reinterpret_cast<uint8_t*>(&original), 8, decoded));
  CHECK(decoded.idMessage == Hit && decoded.value == original.value);
  for (int size = 0; size <= 16; ++size)
    if (size != 8) CHECK(!decodePacket(reinterpret_cast<uint8_t*>(&original), size, decoded));
  CHECK(!decodePacket(nullptr, 8, decoded));
  CHECK(!Mac().valid());
  CHECK(isGun(gunMac(9)) && !isGun(gunMac(10)));
  CHECK(isTarget(targetMac(1)) && !isTarget(targetMac(0)));
  CHECK(elapsed(30, UINT32_MAX - 20, 50));
  CHECK(!elapsed(30, UINT32_MAX - 20, 52));
  Shot shot;
  uint8_t target;
  for (uint8_t player = 1; player <= 9; ++player)
    for (uint8_t weapon = 0; weapon <= 3; ++weapon)
      for (uint8_t role = 1; role <= 2; ++role)
        for (uint8_t team = 0; team < 8; ++team) {
          const uint32_t value = encodeShot(player, weapon, role, team);
          CHECK(decodeShot(value, shot));
          CHECK(shot.player == player && shot.weapon == weapon && shot.role == role && shot.team == team);
          CHECK(!decodeShot(value ^ 1, shot));
          CHECK(decodeHit((value & ~uint32_t(0xfff)) | 1, shot, target) == (weapon > 0));
        }
  CHECK(!decodeShot(UINT64_MAX, shot));
  CHECK(!decodeShot(encodeShot(0,1,1,0), shot));
  CHECK(!decodeShot(encodeShot(10,1,1,0), shot));
  CHECK(!decodeShot(encodeShot(1,4,1,0), shot));
  CHECK(!decodeShot(encodeShot(1,1,0,0), shot));
  CHECK(!decodeShot(encodeShot(1,1,1,8), shot));
  CHECK(!decodeHit(0x11100103, shot, target));
  Outbox out;
  for (int i = 0; i < 30; ++i) out.send(gunMac(1), Ping, i);
  CHECK(out.count == 24 && out.dropped == 6);
}

static void connectionTests() {
  Arena arena;
  arena.front.beginPair(gunMac(1), arena.now);
  arena.run(30, Accept); // Lost application accepts must not report ready.
  CHECK(!arena.gun.ready());
  CHECK(!arena.front.online && !arena.back.online);
  arena.run(40);
  CHECK(arena.gun.ready());
  CHECK(arena.front.online && arena.back.online);
  CHECK(arena.front.state == arena.gun.state && arena.back.state == arena.gun.state);

  arena.gun.state = targetState(128, true, false, false, false);
  arena.run(10, State);
  CHECK(arena.front.state != arena.gun.state);
  arena.run(10);
  CHECK(arena.front.state == arena.gun.state && arena.back.state == arena.gun.state);

  arena.run(45, Pong);
  CHECK(!arena.gun.ready());
  arena.run(40);
  CHECK(arena.gun.ready()); // Both peers down, not just one.

  GunConnection restarted;
  restarted.restore(0, arena.gun.peers[0].mac);
  restarted.restore(1, arena.gun.peers[1].mac);
  arena.gun = restarted;
  arena.run(40);
  CHECK(arena.gun.ready()); // Gun reboot while targets remain online.

  TargetConnection restartedTarget;
  restartedTarget.position = 1;
  restartedTarget.sibling = targetMac(2);
  restartedTarget.baseHue = 64;
  restartedTarget.restore(gunMac(1));
  arena.front = restartedTarget;
  arena.run(40);
  CHECK(arena.gun.ready() && arena.front.online); // Target reboot.

  const uint32_t lastSeen = arena.front.lastSeen;
  arena.front.receive(gunMac(2), Packet(Ping, 123), arena.now);
  arena.front.receive(gunMac(2), Packet(State, 0), arena.now);
  arena.front.receive(gunMac(2), Packet(Unpair, 0), arena.now);
  CHECK(arena.front.lastSeen == lastSeen && arena.front.paired);
  CHECK(arena.front.state == arena.gun.state);

  arena.gun.tick(arena.now + 300);
  const uint32_t challenge = arena.gun.peers[0].challenge;
  const uint32_t gunSeen = arena.gun.peers[0].lastSeen;
  arena.gun.receive(targetMac(1), Packet(Pong, challenge ^ 17), arena.now + 350);
  arena.gun.receive(targetMac(3), Packet(Pong, challenge), arena.now + 350);
  CHECK(arena.gun.peers[0].lastSeen == gunSeen);
  arena.gun.receive(targetMac(1), Packet(Pong, challenge), arena.now + 4000);
  CHECK(arena.gun.peers[0].lastSeen == gunSeen); // Expired echo cannot revive link.

  arena.gun.unpair();
  CHECK(!arena.gun.ready() && !arena.gun.peers[0].mac.valid());
  arena.deliver(arena.gun.out, gunMac(1));
  CHECK(!arena.front.paired && !arena.back.paired);
  Arena lostUnpair;
  lostUnpair.pair();
  lostUnpair.gun.unpair();
  lostUnpair.gun.out.count = 0; // Explicit unpair message lost.
  lostUnpair.run(70);
  CHECK(!lostUnpair.front.paired && !lostUnpair.back.paired);
}

static void pairingTests() {
  Arena arena;
  arena.front.beginPair(gunMac(1), arena.now);
  arena.run(130, InviteBack); // Rear powered off through the pairing window.
  CHECK(arena.gun.peers[0].paired && !arena.gun.peers[1].paired);
  arena.run(40);
  CHECK(arena.gun.ready()); // Late rear target must heal half-pairing.

  Arena second;
  second.front.beginPair(gunMac(1), second.now);
  second.run(30, InviteBack);
  GunConnection restarted;
  restarted.restore(0, targetMac(1));
  second.gun = restarted;
  second.run(60);
  CHECK(second.gun.ready()); // Reboot a half-paired gun before rear joins.

  Arena wrong;
  wrong.gun.receive(targetMac(3), Packet(JoinBack, 64 | (1 << 8)), 100);
  CHECK(!wrong.gun.peers[1].mac.valid());
  wrong.front.beginPair(gunMac(1), wrong.now);
  wrong.run(20, InviteBack);
  wrong.gun.receive(targetMac(3), Packet(JoinBack, 64 | (1 << 8)), wrong.now);
  CHECK(!wrong.gun.peers[1].mac.valid());
  wrong.gun.receive(targetMac(2), Packet(JoinBack, 96 | (1 << 8)), wrong.now);
  CHECK(!wrong.gun.peers[1].mac.valid());
  wrong.back.receive(targetMac(3), Packet(InviteBack, 1), wrong.now);
  CHECK(!wrong.back.pending);

  Arena expired;
  expired.front.beginPair(gunMac(1), expired.now);
  expired.run(150, Accept);
  CHECK(!expired.front.paired && !expired.front.pending && !expired.front.gun.valid());
  CHECK(!expired.gun.peers[0].mac.valid());

  Arena wrap;
  wrap.now = UINT32_MAX - 1000;
  wrap.pair();
  wrap.run(60);
  CHECK(wrap.gun.ready());
}

int main() {
  protocolTests();
  connectionTests();
  pairingTests();
  CHECK(validControl(gunMac(1), gunMac(1), Packet(Game, 1)));
  CHECK(validControl(hostMac(), gunMac(1), Packet(Game, 2)));
  CHECK(!validControl(gunMac(2), gunMac(1), Packet(Game, 1)));
  CHECK(!validControl(targetMac(1), gunMac(1), Packet(Game, 1)));
  CHECK(!validControl(hostMac(), gunMac(1), Packet(Game, 3)));
  CHECK(validControl(hostMac(), gunMac(1), Packet(RespawnTime, 255)));
  CHECK(!validControl(hostMac(), gunMac(1), Packet(RespawnTime, 256)));
  CHECK(!validControl(hostMac(), gunMac(1), Packet(LightsRule, 2)));
  CHECK(!validControl(hostMac(), gunMac(1), Packet(Doom, 31)));
  CHECK(validKill(gunMac(9), 9 | (2 << 5)));
  CHECK(!validKill(gunMac(8), 9 | (2 << 5)));
  CHECK(!validKill(gunMac(9), 9));
  CHECK(!validKill(gunMac(9), 0xffff0000 | 9 | (2 << 5)));
  const uint8_t expected[] = {2,2,2,3,0,3,2,0,3,3,2};
  uint8_t entered[16] = {2,2,2,3,0,3,2,0,3,3,2};
  for (size_t length = 0; length <= 16; ++length)
    CHECK(matchesCode(expected, sizeof(expected), entered, length) == (length == sizeof(expected)));
  entered[0] = 3;
  CHECK(!matchesCode(expected, sizeof(expected), entered, sizeof(expected)));
  HitDelivery delivery;
  HitReceiver receiver;
  Outbox hits;
  delivery.begin(encodeShot(2, 1, 1, 0), 1, 100);
  delivery.tick(gunMac(1), hits, 100);
  CHECK(hits.count == 1 && delivery.attempts == 1);
  const uint32_t hit = hits.items[0].packet.value;
  CHECK(receiver.first(0, hit, 100));
  CHECK(!receiver.first(0, hit, 180));
  delivery.acknowledge(hit ^ 16);
  CHECK(delivery.pending);
  delivery.tick(gunMac(1), hits, 180);
  CHECK(hits.count == 2 && delivery.attempts == 2);
  delivery.acknowledge(hit);
  CHECK(!delivery.pending);
  delivery.begin(encodeShot(2, 1, 1, 0), 1, 300);
  CHECK(receiver.first(0, delivery.value, 300));
  CHECK(!receiver.first(0, hit, 380)); // Reordered old event.
  delivery.tick(gunMac(1), hits, 800);
  CHECK(!delivery.pending); // Bounded retries, no stuck pending hits.
  delivery.sequence = 254;
  delivery.begin(encodeShot(2, 1, 1, 0), 1, UINT32_MAX - 20);
  delivery.tick(gunMac(1), hits, 30);
  CHECK(delivery.attempts == 1);
  CHECK(receiver.first(1, delivery.value, UINT32_MAX - 20));
  delivery.begin(encodeShot(2, 1, 1, 0), 1, 100);
  CHECK(receiver.first(1, delivery.value, 100)); // Sequence rollover.
  Fleet fleet;
  fleet.receive(gunMac(1), Packet(Telemetry, 0x300 | 64), 100);
  CHECK(fleet.canControl(gunMac(1), 200, true));
  CHECK(!fleet.canControl(gunMac(1), 4100, false));
  fleet.receive(gunMac(1), Packet(Telemetry, 0x100 | 64), 4200);
  CHECK(fleet.canControl(gunMac(1), 4300, false));
  CHECK(!fleet.canControl(gunMac(1), 4300, true));
  fleet.receive(targetMac(2), Packet(Telemetry, 64 | 0x700 | (1 << 16)), 4300);
  CHECK(fleet.find(targetMac(2)) != nullptr);
  CHECK(!fleet.canControl(targetMac(2), 4300, false));
  fleet.receive(gunMac(2), Packet(Telemetry, UINT32_MAX), 4300);
  CHECK(fleet.find(gunMac(2)) == nullptr);
  fleet.receive(targetMac(3), Packet(Telemetry, UINT32_MAX), 4300);
  CHECK(fleet.find(targetMac(3)) == nullptr);
  fleet.receive(gatewayMac(), Packet(Telemetry, 0), 4300);
  CHECK(fleet.find(gatewayMac()) == nullptr);
  uint8_t parsed;
  CHECK(parsePlayer("1", parsed) && parsed == 1);
  CHECK(parsePlayer("9", parsed) && parsed == 9);
  for (const auto* text : {"", "0", "10", "01", "-1", "1x", " 1"}) CHECK(!parsePlayer(text, parsed));
  printf("%d checks passed (packet validation, IR, pairing, packet loss, reboot, rollover)\n", checks);
}
