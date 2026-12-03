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
  bool dropFrontPrepareEcho=false,dropBackFinalize=false,dropBackFinalEcho=false;
  Arena() {
    front.position = 1; front.sibling = targetMac(2); front.baseHue = 64;
    back.position = 2; back.sibling = targetMac(1); back.baseHue = 64;
    gun.state = targetState(64, true, true, false, true);
  }
  void deliver(Outbox& out, const Mac& from, uint8_t dropId = 0) {
    // Clear before delivering: replies can enqueue into the original sender.
    std::vector<Outgoing> messages(out.items, out.items + out.count);
    out.count = 0;
    for (auto message : messages) {
      if(dropId==State&&message.packet.idMessage==Ping&&(message.packet.term&kPingStateMarker)){message.packet.term=0;message.packet.inSession(0);}
      if (message.packet.idMessage == dropId) continue;
      if (message.packet.idMessage==PairCommit &&
          ((dropFrontPrepareEcho && from==targetMac(1) && message.packet.value==2) ||
           (dropBackFinalize && from==gunMac(1) && message.to==targetMac(2) && message.packet.value==5))) continue;
      if(message.packet.idMessage==PairCommit&&dropBackFinalEcho&&from==targetMac(2)&&message.packet.value==6)continue;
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
  void beginPair() { gun.requestPairing(now); front.beginPair(gunMac(1),now); }
  void pair() { beginPair(); run(30); CHECK(gun.ready()); }
};

static void protocolTests() {
  // Old maintenance entry/replies must not affect a live kit or enqueue replies.
  Arena kit;kit.pair();
  for(uint8_t id:{uint8_t(80),uint8_t(81)})for(uint32_t token:{1u,123u,0xffffffu}){
    Packet retired(id,token);retired.term=7;
    const uint32_t state=kit.front.state,prepared=kit.front.preparedToken,commit=kit.gun.commitToken;
    const Mac owner=kit.front.gun,sibling=kit.front.sibling;
    const uint8_t gunOut=kit.gun.out.count,frontOut=kit.front.out.count;
    kit.front.receive(gunMac(1),retired,kit.now);
    kit.gun.receive(targetMac(1),retired,kit.now);
    CHECK(kit.front.state==state&&kit.front.preparedToken==prepared&&kit.front.gun==owner&&kit.front.sibling==sibling);
    CHECK(kit.gun.commitToken==commit&&kit.gun.ready());
    CHECK(kit.front.out.count==frontOut&&kit.gun.out.count==gunOut);
  }
  Packet decoded, original(Hit, 0x12345678);
  CHECK(decodePacket(reinterpret_cast<uint8_t*>(&original), sizeof(Packet), decoded));
  CHECK(decoded.idMessage == Hit && decoded.value == original.value);
  for (int size = 0; size <= 16; ++size)
    if (size != sizeof(Packet)) CHECK(!decodePacket(reinterpret_cast<uint8_t*>(&original), size, decoded));
  CHECK(!decodePacket(nullptr, sizeof(Packet), decoded));
  // The report decoder accepts frames longer than Packet. A claimed length
  // must always fit the supplied buffer, even when testing rejection.
  uint8_t reportBytes[24] = {};
  memcpy(reportBytes, &original, sizeof(original));
  RadioReport report;
  CHECK(decodeReport(reportBytes, sizeof(Packet), report));
  CHECK(report.packet.idMessage == Hit && report.packet.value == original.value);
  for (size_t length = 0; length <= sizeof(reportBytes); ++length)
    if (length != sizeof(Packet)) CHECK(!decodeReport(reportBytes, length, report));
  CHECK(!decodeReport(nullptr, sizeof(Packet), report));
  CHECK(!Mac().valid());
  CHECK(isGun(gunMac(15)) && !isGun(gunMac(0)) && !isGun(gunMac(16)));
  CHECK(isTarget(targetMac(1)) && !isTarget(targetMac(0)));
  CHECK(elapsed(30, UINT32_MAX - 20, 50));
  CHECK(!elapsed(30, UINT32_MAX - 20, 52));
  Shot shot;
  uint8_t target;
  for (uint8_t player = 1; player <= kPlayers; ++player)
    for (uint8_t weapon = 0; weapon <= 1; ++weapon)
      for (uint8_t role = 1; role <= 2; ++role)
        for (uint8_t team = 0; team < kTeams; ++team) {
          const uint32_t value = encodeShot(player, weapon, role, team);
          CHECK(decodeShot(value, shot));
          CHECK(shot.player == player && shot.weapon == weapon && shot.role == role && shot.team == team);
          CHECK(!decodeShot(value ^ 1, shot));
          CHECK(decodeHit(encodeHit(value,1,0), shot, target) == (weapon > 0));
        }
  CHECK(!decodeShot(UINT64_MAX, shot));
  CHECK(!decodeShot(encodeShot(0,1,1,0), shot));
  CHECK(!decodeShot(encodeShot(16,1,1,0), shot));
  CHECK(!decodeShot(encodeShot(1,4,1,0), shot));
  CHECK(!decodeShot(encodeShot(1,1,0,0), shot));
  CHECK(!decodeShot(encodeShot(1,1,1,16), shot));
  CHECK(!decodeHit(0x11100103, shot, target));
  Outbox out;
  for (int i = 0; i < 30; ++i) out.send(gunMac(1), Ping, i);
  CHECK(out.count == Outbox::kCapacity && out.dropped == 30-Outbox::kCapacity);
}

static void connectionTests() {
  Arena arena;
  arena.beginPair();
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
  arena.beginPair();
  arena.run(130, InviteBack); // Rear powered off through the pairing window.
  CHECK(!arena.gun.peers[0].mac.valid() && !arena.gun.peers[1].mac.valid());
  CHECK(arena.gun.pairRevision==0);
  arena.beginPair(); arena.run(40);
  CHECK(arena.gun.ready()); // A complete new attempt succeeds without a half-cache.

  Arena second;
  second.beginPair();
  second.run(30, InviteBack);
  GunConnection restarted;
  restarted.restore(0, targetMac(1));
  restarted.restore(1,targetMac(2)); second.gun = restarted;
  second.run(60);
  CHECK(second.gun.ready()); // Reboot a half-paired gun before rear joins.

  Arena wrong;
  wrong.gun.receive(targetMac(3), Packet(JoinBack, 64 | (1 << 8)), 100);
  CHECK(!wrong.gun.peers[1].mac.valid());
  wrong.beginPair();
  wrong.run(20, InviteBack);
  wrong.gun.receive(targetMac(3), Packet(JoinBack, 64 | (1 << 8)), wrong.now);
  CHECK(wrong.gun.peers[1].mac == targetMac(2) && !wrong.gun.peers[1].paired);
  wrong.gun.receive(targetMac(2), Packet(JoinBack, 96 | (1 << 8)), wrong.now);
  CHECK(wrong.gun.peers[1].mac == targetMac(2) && !wrong.gun.peers[1].paired);
  wrong.back.receive(targetMac(3), Packet(InviteBack, 1), wrong.now);
  CHECK(!wrong.back.pending);

  Arena expired;
  expired.beginPair();
  expired.run(150, Accept);
  CHECK(!expired.front.paired && !expired.front.pending && !expired.front.gun.valid());
  CHECK(!expired.gun.peers[0].mac.valid());

  Arena wrap;
  wrap.now = UINT32_MAX - 1000;
  wrap.pair();
  wrap.run(60);
  CHECK(wrap.gun.ready());
}

static void explicitPairingTests() {
  for (bool rearShot : {false,true}) {
    Arena arena;
    arena.gun.state = targetState(64,true,true,false,true);
    arena.gun.restore(0,targetMac(5)); arena.gun.restore(1,targetMac(6));
    arena.front.restore(gunMac(9)); arena.back.restore(gunMac(9));
    arena.now=5100;
    arena.gun.requestPairing(arena.now);
    if (rearShot) arena.back.pairFromIr(gunMac(1),arena.now);
    else arena.front.pairFromIr(gunMac(1),arena.now);
    arena.run(40);
    CHECK(arena.gun.ready()); CHECK(arena.gun.peers[0].mac==targetMac(1)); CHECK(arena.gun.peers[1].mac==targetMac(2));
    CHECK(arena.front.gun==gunMac(1)); CHECK(arena.back.gun==gunMac(1));
    CHECK(arena.gun.pairRevision==1);
  }
  Arena failed;
  failed.gun.state=targetState(64,true,true,false,true);
  failed.gun.restore(0,targetMac(5)); failed.gun.restore(1,targetMac(6));
  failed.front.restore(gunMac(9)); failed.back.restore(gunMac(9));
  failed.now=5100;
  failed.gun.requestPairing(failed.now); failed.front.pairFromIr(gunMac(1),failed.now);
  failed.run(150,Accept);
  CHECK(failed.gun.peers[0].mac==targetMac(5)); CHECK(failed.gun.peers[1].mac==targetMac(6));
  CHECK(failed.front.gun==gunMac(9)); CHECK(failed.front.paired); CHECK(!failed.front.pending);
  Arena unsolicited;
  unsolicited.gun.restore(0,targetMac(5)); unsolicited.gun.restore(1,targetMac(6));
  unsolicited.gun.receive(targetMac(1),Packet(JoinFront,64|(2<<8)),100);
  CHECK(unsolicited.gun.peers[0].mac==targetMac(5));
  unsolicited.front.restore(gunMac(9)); unsolicited.front.state=targetState(64,true,true,true,true);
  unsolicited.front.pairFromIr(gunMac(1),100);
  CHECK(unsolicited.front.gun==gunMac(9)); CHECK(!unsolicited.front.pending);
}

static void pairingTransactionTests() {
  Arena failed;
  failed.gun.restore(0,targetMac(5));failed.gun.restore(1,targetMac(6));failed.gun.restoreCommitToken(77);
  failed.front.restore(gunMac(9));failed.back.restore(gunMac(9));failed.now=5100;
  failed.dropFrontPrepareEcho=true;
  failed.gun.requestPairing(failed.now);failed.front.pairFromIr(gunMac(1),failed.now);
  failed.run(50);
  CHECK(!failed.gun.ready()&&!failed.gun.cacheCommitted&&failed.gun.pairRevision==0);
  CHECK(failed.gun.previousPair[0]==targetMac(5)&&failed.gun.previousPair[1]==targetMac(6));
  CHECK(failed.front.pending&&failed.back.pending);
  CHECK(failed.front.preparedToken&&failed.front.preparedToken==failed.back.preparedToken);
  auto stale=Packet(PairCommit,2);stale.term=failed.gun.commitToken^1;
  failed.gun.receive(targetMac(1),stale,failed.now);CHECK(!failed.gun.peers[0].prepared);
  failed.run(80);
  CHECK(failed.gun.peers[0].mac==targetMac(5)&&failed.gun.peers[1].mac==targetMac(6));
  CHECK(failed.gun.commitToken==77&&failed.gun.pairRevision==0);
  CHECK(failed.front.gun==gunMac(9)&&failed.back.gun==gunMac(9));

  Arena interrupted;
  interrupted.front.restore(gunMac(9));interrupted.back.restore(gunMac(9));interrupted.now=5100;
  interrupted.dropBackFinalize=true;
  interrupted.gun.requestPairing(interrupted.now);interrupted.front.pairFromIr(gunMac(1),interrupted.now);
  interrupted.run(130);
  CHECK(interrupted.gun.cacheCommitted&&interrupted.gun.pairRevision==1&&!interrupted.gun.ready());
  CHECK(interrupted.front.paired&&!interrupted.front.pending&&interrupted.back.pending);
  CHECK(interrupted.back.transactionPhase==2);
  uint8_t savedFront[24],savedBack[24],savedGun[6];
  interrupted.front.encodePairRecord(savedFront);interrupted.back.encodePairRecord(savedBack);
  encodeGunCommit(interrupted.gun.commitToken,savedGun);
  TargetPairRecord decoded;CHECK(decodeTargetPair(savedFront,decoded)&&decoded.phase==3);
  CHECK(decodeTargetPair(savedBack,decoded)&&decoded.phase==2&&decoded.previousGun==9);
  for(uint8_t i=0;i<24;++i) {savedBack[i]^=1;CHECK(!decodeTargetPair(savedBack,decoded));savedBack[i]^=1;}
  uint32_t token=0;CHECK(decodeGunCommit(savedGun,token)&&token==interrupted.gun.commitToken);
  for(uint8_t i=0;i<6;++i) {savedGun[i]^=1;CHECK(!decodeGunCommit(savedGun,token));savedGun[i]^=1;}
  TargetConnection front,back;
  front.position=1;front.sibling=targetMac(2);front.baseHue=64;
  back.position=2;back.sibling=targetMac(1);back.baseHue=64;
  CHECK(front.restorePairRecord(savedFront,interrupted.now));CHECK(back.restorePairRecord(savedBack,interrupted.now));
  GunConnection restored;restored.restore(0,targetMac(1));restored.restore(1,targetMac(2));
  CHECK(decodeGunCommit(savedGun,token));restored.restoreCommitToken(token);
  interrupted.front=front;interrupted.back=back;interrupted.gun=restored;
  interrupted.dropBackFinalize=false;interrupted.run(50);
  CHECK(interrupted.gun.ready());
  CHECK(interrupted.front.paired&&interrupted.back.paired&&!interrupted.front.pending&&!interrupted.back.pending);
  CHECK(interrupted.front.gun==gunMac(1)&&interrupted.back.gun==gunMac(1));
  CHECK(interrupted.gun.pairRevision==0); // Recovery is not another association change.
  uint8_t unchanged[24],afterHeartbeat[24];interrupted.back.encodePairRecord(unchanged);
  interrupted.run(20);interrupted.back.encodePairRecord(afterHeartbeat);
  CHECK(!memcmp(unchanged,afterHeartbeat,24)); // No timestamp/heartbeat flash writes.

  // A new deliberate attempt must roll both targets back to the same last
  // kit owner, even if one had finalized before the preceding target reboot.
  TargetConnection partialFront,partialBack;
  partialFront.position=1;partialFront.sibling=targetMac(2);partialFront.baseHue=64;
  partialBack.position=2;partialBack.sibling=targetMac(1);partialBack.baseHue=64;
  CHECK(partialFront.restorePairRecord(savedFront,100));CHECK(partialBack.restorePairRecord(savedBack,100));
  partialFront.pairFromIr(gunMac(2),5100);
  partialFront.receive(gunMac(2),Packet(Accept,1),5100);
  {Packet p(Ping,42);p.term=partialFront.state|kPingStateMarker;partialFront.receive(gunMac(2),p,5100);}partialFront.tick(5100);
  for(uint8_t i=0;i<partialFront.out.count;++i)if(partialFront.out.items[i].to==targetMac(2))
    partialBack.receive(targetMac(1),partialFront.out.items[i].packet,5100);
  CHECK(partialFront.pending&&partialBack.pending);
  CHECK(partialFront.previousGun==gunMac(1)&&partialBack.previousGun==gunMac(1));
  partialFront.cancelPair();partialBack.cancelPair();
  CHECK(partialFront.gun==gunMac(1)&&partialBack.gun==gunMac(1));

  Arena lostFinalEcho;lostFinalEcho.dropBackFinalEcho=true;lostFinalEcho.beginPair();lostFinalEcho.run(40);
  CHECK(lostFinalEcho.gun.cacheCommitted&&!lostFinalEcho.gun.ready());
  CHECK(lostFinalEcho.front.paired&&lostFinalEcho.back.paired);
  lostFinalEcho.dropBackFinalEcho=false;lostFinalEcho.run(10);CHECK(lostFinalEcho.gun.ready());

  Arena forgotten;forgotten.beginPair();forgotten.run(20,InviteBack);
  forgotten.gun.unpair();forgotten.gun.out.count=0;forgotten.run(60);
  CHECK(!forgotten.gun.peers[0].mac.valid()&&!forgotten.front.pending);
  GunConnection unsolicited;unsolicited.receive(targetMac(1),Packet(JoinFront,64|(2<<8)),100);
  CHECK(!unsolicited.peers[0].mac.valid()&&unsolicited.out.count==1&&unsolicited.out.items[0].packet.value==2);
}

int main() {
  protocolTests();
  connectionTests();
  pairingTests();
  explicitPairingTests();
  pairingTransactionTests();
  CHECK(validControl(gunMac(1), gunMac(1), Packet(Game, (1u<<8)|129)));
  CHECK(validControl(hostMac(), hostMac(), Packet(Game, (2u<<8)|130)));
  CHECK(!validControl(gunMac(2), gunMac(1), Packet(Game, 1)));
  CHECK(!validControl(targetMac(1), gunMac(1), Packet(Game, 1)));
  CHECK(!validControl(hostMac(), gunMac(1), Packet(Game, 3)));
  for(uint8_t retired:{uint8_t(40),uint8_t(41),uint8_t(42),uint8_t(43),uint8_t(46),uint8_t(60)}){
    CHECK(!isControl(retired));
    for(uint32_t value:{0u,1u,31u,255u,256u,UINT32_MAX})
      CHECK(!validControl(hostMac(),hostMac(),Packet(retired,value)));
  }
  CHECK(validControl(hostMac(),hostMac(),Packet(LightsRule,(1u<<8)|128)));
  CHECK(validControl(hostMac(),hostMac(),Packet(LightsRule,(1u<<8)|129)));
  CHECK(!validControl(hostMac(), gunMac(1), Packet(LightsRule, 2)));
  CHECK(!validControl(hostMac(), gunMac(1), Packet(Doom, 31)));
  for(uint8_t flags=0;flags<16;++flags){
    const Packet playerState(PlayerState,(1u<<8)|128|flags);
    CHECK(isControl(PlayerState));
    CHECK(validControl(hostMac(),hostMac(),playerState)==((flags&12)!=12));
    CHECK(!validControl(gunMac(2),hostMac(),playerState));
    CHECK(!validControl(targetMac(1),hostMac(),playerState));
  }
  CHECK(!validControl(hostMac(),hostMac(),Packet(PlayerState,0)));
  CHECK(!validControl(hostMac(),hostMac(),Packet(PlayerState,(1u<<8)|16)));
  for(uint8_t flags=0;flags<8;++flags)
    CHECK(validControl(hostMac(),hostMac(),Packet(GlobalState,(2u<<8)|128|flags))==(flags<=3));
  CHECK(!validControl(hostMac(),hostMac(),Packet(GlobalState,1)));
  CHECK(validControl(hostMac(),hostMac(),Packet(CheatsConfig,(1u<<8)|135)));
  CHECK(!validControl(hostMac(),hostMac(),Packet(CheatsConfig,8)));
  CHECK(validControl(hostMac(),hostMac(),Packet(DisconnectKit,(1u<<8)|129)));
  CHECK(!validControl(hostMac(),hostMac(),Packet(DisconnectKit,2)));
  CHECK(!validControl(hostMac(),hostMac(),Packet(255,1)));
  CHECK(teamAssignmentScope(true,5,5));CHECK(!teamAssignmentScope(true,5,0));CHECK(!teamAssignmentScope(true,5,4));
  CHECK(!teamAssignmentScope(true,0,0));CHECK(teamAssignmentScope(false,5,0));CHECK(!teamAssignmentScope(false,5,5));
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
  delivery.begin(encodeShot(2, 1, 1, 0,0,1), 1, 300);
  CHECK(receiver.first(0, delivery.value, 300));
  CHECK(!receiver.first(0, hit, 380)); // Reordered old event.
  delivery.tick(gunMac(1), hits, 800);
  CHECK(!delivery.pending); // Bounded retries, no stuck pending hits.
  delivery.sequence = 254;
  delivery.begin(encodeShot(2, 1, 1, 0,0,14), 2, UINT32_MAX - 20);
  delivery.tick(gunMac(1), hits, 30);
  CHECK(delivery.attempts == 1);
  CHECK(receiver.first(1, delivery.value, UINT32_MAX - 20));
  delivery.begin(encodeShot(2, 1, 1, 0,0,15), 2, 100);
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
