#include <cassert>
#include <cstring>

#include "command_forward.h"
#include "control_wire.h"
#include "game_descriptor42.h"
#include "game_validation.h"
#include "runtime_state42.h"
#include "settings_wire.h"
#include "team_setup43.h"
using namespace lasergame;
int main() {
  assert(verifiedSelfJob43(true, true, 42, 42, 9, 10, true));
  assert(verifiedSelfJob43(true, true, 42, 42, 9, 9, false));
  assert(!verifiedSelfJob43(false, true, 42, 42, 9, 10, true) &&
         !verifiedSelfJob43(true, false, 42, 42, 9, 10, true));
  assert(!verifiedSelfJob43(true, true, 42, 43, 9, 10, true) &&
         !verifiedSelfJob43(true, true, 42, 42, 9, 11, true) &&
         !verifiedSelfJob43(true, true, 42, 42, 9, 10, false));
  ArenaSettings profile;
  assert(!strcmp(profile.team(0)->name, "PINK") && profile.team(0)->color() == 0xef60a6);
  assert(kFirmwareCode == kGunFirmwareCode && kMinimumGunFirmware == 412 && kMinimumTargetFirmware == 412 && kProtocolVersion == 5 && sizeof(Packet) == 12);
  uint8_t eeprom[768];
  memset(eeprom, 0xa9, sizeof(eeprom));
  assert(profile.setPlayerName(9, "CUSTOM") && profile.encodePersistent(eeprom, 768));
  assert(!memcmp(eeprom + 256, "AP43", 4));
  for (size_t i = 0; i < 256; ++i) assert(eeprom[i] == 0xa9);
  TeamRecord solo = *profile.team(0);
  memset(solo.name, 0, 8);
  strcpy(solo.name, "SOLO");
  solo.rgb[0] = solo.rgb[1] = solo.rgb[2] = 255;
  assert(profile.setTeam(0, solo) && profile.encodePersistent(eeprom, 768));
  memcpy(eeprom + 256, "AP42", 4);
  const uint32_t oldRevision = profile.teamsRevision();
  ArenaSettings migrated;
  assert(migrated.migrateLegacy42(eeprom, 768) && migrated.team(0)->color() == 0xef60a6 &&
         migrated.teamsRevision() == oldRevision + 1 && !strcmp(migrated.playerName(9), "CUSTOM"));
  solo.rgb[0] = 0x8d;
  solo.rgb[1] = 0x8d;
  solo.rgb[2] = 0x94;
  assert(profile.setTeam(0, solo) && profile.encodePersistent(eeprom, 768));
  memcpy(eeprom + 256, "AP42", 4);
  assert(migrated.migrateLegacy42(eeprom, 768) && migrated.team(0)->color() == 0xef60a6);
  solo.rgb[0] = 0x11;
  solo.rgb[1] = 0x22;
  solo.rgb[2] = 0x33;
  assert(profile.setTeam(0, solo) && profile.encodePersistent(eeprom, 768));
  memcpy(eeprom + 256, "AP42", 4);
  assert(migrated.migrateLegacy42(eeprom, 768) && migrated.team(0)->color() == 0x112233);
  const uint32_t shot = encodeShot(1, 1, 1, 0, 0, 2);
  Shot decoded;
  assert(decodeShot(shot, decoded));
  uint32_t payload = shot >> 12;
  payload = (payload & ~(3u << 18)) | (1u << 18);
  const uint32_t legacy = (payload << 12) | (uint32_t(shotCrc8(payload)) << 4) | 10;
  assert(!decodeShot(legacy, decoded));
  uint8_t side;
  assert(decodeHit(encodeHit(shot, 1, 0), decoded, side) && side == 1);
  assert(!decodeHit((legacy & 0x3fffffffu) | (1u << 30), decoded, side));
  GameDescriptor42 descriptor;
  descriptor.id = (1ull << 56) | (9ull << 24) | 1;
  descriptor.match = 42;
  descriptor.participants = 3;
  descriptor.allTeams = true;
  assert(descriptor.encode(eeprom, 768) && !memcmp(eeprom + 680, "GM43", 4));
  Packet packet;
  assert(descriptorPacket42(descriptor, 2, 9, packet) && (packet.value & (1u << 25)));
  GameDescriptor42 restored;
  assert(restored.decode(eeprom, 768) && restored.allTeams);
  memcpy(eeprom + 680, "GM42", 4);
  eeprom[697] &= 1;
  profileWrite32(eeprom + 700, profileCrc41(eeprom + 680, 20));
  assert(restored.decode(eeprom, 768) && !restored.allTeams);
  SetupJournal43 journal;
  uint32_t ticket;
  assert(journal.reserve(40, ticket) && ticket == 41);
  assert(journal.encode(eeprom, 768));
  SetupJournal43 loaded;
  assert(loaded.decode(eeprom, 768) && loaded.issued == 41);
  assert(loaded.reserve(1, ticket) && ticket == 42);
  eeprom[764] ^= 1;
  assert(!loaded.decode(eeprom, 768));
  journal.issued = kTicketMax43;
  assert(!journal.reserve(1, ticket));
  uint8_t desired[kPlayers+2];
  memset(desired, 255, sizeof(desired));
  uint16_t mask = 0;
  uint8_t team = 0;
  for (uint8_t id = 1; id <= kPlayers; ++id)
    if (id != 6) {
      mask |= 1u << (id - 1);
      desired[id + 1] = team++;
    }
  profileWrite16(desired, mask);
  uint16_t checked;
  assert(validFfa43(desired, sizeof(desired), checked) && checked == mask);
  uint8_t bad[sizeof(desired)];
  memcpy(bad, desired, sizeof(desired));
  bad[3] = bad[2];
  assert(!validFfa43(bad, sizeof(bad), checked));
  memcpy(bad, desired, sizeof(desired));
  bad[7] = 0;
  assert(!validFfa43(bad, sizeof(bad), checked));
  uint8_t bytes[148];
  const size_t size =
      encodeControl48(bytes, 148, 0xf1234567, FreeForAll43, 0, 7, desired, sizeof(desired), 1, 9);
  ControlView41 control;
  assert(size == 42 && decodeControl48(bytes, size, control) && control.expectedMain == 1 &&
         control.expectedMainTerm == 9 && control.payload == bytes + 21);
  assert(!decodeControl42(bytes, size, control));
  assert(!encodeControl48(bytes, 148, 1, FreeForAll43, 0, 7, desired, sizeof(desired), 0, 9));
  bytes[16] = 2;
  controlWrite32(bytes + size - 4, controlCrc41(bytes, size - 4));
  CommandSender41 sender;
  assert(sender.begin(bytes, size, 1, 9, 0));
  CommandReceiver41 receiver;
  receiver.authority(1, 9);
  bool received = false;
  for (uint32_t now = 0; now < 1000; now += 20)
    if (sender.next(now, packet))
      received = receiver.receive(gunMac(2), packet, 9, now) || received;
  assert(!received);
  TeamSetup43 job;
  assert(job.begin(1, 9, 7, 0xf1234567, mask, desired + 2, 42, 0));
  uint32_t now = 0;
  Mac target;
  while (job.state.busy) {
    assert(job.next(now, 1, 9, 7, target, packet));
    const uint8_t assigned = desired[target.bytes[5] + 1];
    Packet ack(TeamAck43, (42u << 8) | 128 | assigned);
    ack.term = 9;
    assert(!job.acknowledge(gunMac(6), ack, now));
    assert(job.acknowledge(target, ack, now));
    assert(!job.acknowledge(target, ack, now));
    now += 20;
  }
  assert(job.state.known && !job.state.failed && !job.state.mask &&
         job.state.requestId == 0xf1234567);
  const RadioReport47 report = job.state.report48(9);
  SetupState43 state;
  assert(state.decode48(report, 1) && state.requestId == 0xf1234567 && !state.busy && !state.failed);
  assert(job.begin(1, 9, 7, 1, mask, desired + 2, 43, 0));
  assert(job.next(0, 1, 9, 7, target, packet));
  assert(!job.next(20, 2, 10, 7, target, packet) && job.state.failed &&
         job.state.errorCode == SetupChanged43 && job.state.mask == mask);
  assert(job.begin(1, 9, 7, 2, mask, desired + 2, 44, 0));
  assert(job.next(0, 1, 9, 7, target, packet));
  assert(job.next(500, 1, 9, 7, target, packet));
  assert(job.next(1000, 1, 9, 7, target, packet));
  assert(!job.next(1500, 1, 9, 7, target, packet));
  assert(!job.next(2000, 1, 9, 7, target, packet) && job.state.failed &&
         job.state.errorCode == SetupTimeout43);
  assert(job.begin(1, 9, 7, 3, mask, desired + 2, 45, 0));
  assert(job.next(0, 1, 9, 7, target, packet));
  Packet ack(TeamAck43, (45u << 8) | 128 | desired[target.bytes[5] + 1]);
  ack.term = 9;
  assert(job.acknowledge(target, ack, 1));
  const uint16_t pending = job.state.mask;
  assert(pending != mask);
  assert(job.next(20, 1, 9, 7, target, packet));
  ack.value = (45u << 8) | 128 | desired[target.bytes[5] + 1] | (3u << 4);
  assert(job.acknowledge(target, ack, 21) && job.state.failed &&
         job.state.errorCode == SetupStorage43 && job.state.mask == pending);
  RuntimeState42 runtime;
  GameRules rules;
  runtime.localRevision = 100;
  runtime.begin(42, rules, 0, 101);
  assert(runtime.localRevision == 101 && runtime.globalRevision == 101);
  assert(!runtime.playerState((102u << 8) | 1, rules, 1));
  assert(runtime.playerState((102u << 8) | 129, rules, 1) && runtime.disabled);
  runtime.begin(43, rules, 2, 103);
  assert(runtime.localRevision == 103);
  assert(!validControl(gunMac(1), gunMac(1), Packet(TeamConfig, 0)));
  assert(validControl(gunMac(1), gunMac(1), Packet(TeamAssign43, (103u << 8) | 128)));
  assert(!validGamePacket(Packet(Game, 1).inSession(42), 42));
  assert(validGamePacket(Packet(Game, (104u << 8) | 129).inSession(44), 42));
  assert(monitorSize43(40, 20, 127, 127, 32, 32) == 4998);
}
