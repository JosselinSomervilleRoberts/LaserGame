#include <cassert>
#include <cstdio>
#include "ir14.h"
#include "score_ledger.h"
using namespace lasergame;

static unsigned weight(uint16_t value) {
  unsigned count = 0;
  for (; value; value &= value - 1) ++count;
  return count;
}
static uint16_t code(uint16_t payload) { return (payload << 5) | irCrc5(payload); }
int main() {
  assert(code(0x010) == 0x0219);  // Shot: player 1, team 0.
  assert(code(0x097) == 0x12e4);  // Shot: player 9, team 7.
  assert(code(0x111) == 0x2221);  // Pair: player 1, channel 1.
  assert(code(0x19d) == 0x33a0);  // Pair: player 9, channel 13.
  // All codewords, not just the currently allowed equipment/team values.
  for (uint16_t payload = 0; payload < 512; ++payload) {
    const uint16_t frame = code(payload);
    for (unsigned a = 0; a < 14; ++a) {
      const uint16_t one = uint16_t(1u << a);
      assert(irCrc5((frame ^ one) >> 5) != ((frame ^ one) & 31));
      for (unsigned b = a + 1; b < 14; ++b) {
        const uint16_t two = one | (1u << b);
        assert(irCrc5((frame ^ two) >> 5) != ((frame ^ two) & 31));
        for (unsigned c = b + 1; c < 14; ++c) {
          const uint16_t three = two | (1u << c);
          assert(irCrc5((frame ^ three) >> 5) != ((frame ^ three) & 31));
        }
      }
    }
    // Every burst with first/last error <= five bit positions apart.
    for (unsigned start = 0; start < 14; ++start)
      for (unsigned span = 1; span <= 5 && start + span <= 14; ++span)
        for (unsigned bits = 1; bits < (1u << span); ++bits) {
          const uint16_t corrupt = frame ^ uint16_t(bits << start);
          assert(irCrc5(corrupt >> 5) != (corrupt & 31));
        }
  }
  // Compare every degree-five polynomial with nonzero constant term. None has
  // HD>4 for nine data bits. Four tie; 0x15 is one of the optimal choices.
  for (unsigned poly = 1; poly < 32; poly += 2) {
    unsigned minimum = 14;
    for (uint16_t payload = 1; payload < 512; ++payload) {
      uint8_t crc = 0;
      for (int bit = 8; bit >= 0; --bit) {
        const bool feedback = ((crc >> 4) ^ (payload >> bit)) & 1;
        crc = (crc << 1) & 31;
        if (feedback) crc ^= poly;
      }
      const unsigned distance = weight((payload << 5) | crc);
      if (distance < minimum) minimum = distance;
    }
    assert(minimum <= 4);
    if (poly == 0x15) assert(minimum == 4);
  }
  unsigned accepted = 0;
  for (uint16_t frame = 0; frame < 16384; ++frame) {
    Shot shot;
    if (!decodeIr14(frame, shot)) continue;
    ++accepted;
    assert(shot.role == 1 && shot.sequence == 0);
    assert(encodeIr14(!shot.weapon, shot.player, shot.weapon ? shot.team : shot.channel) == frame);
    Shot radioShot;
    const uint32_t canonical = encodeShot(shot.player, shot.weapon, shot.role, shot.team, shot.channel);
    assert(decodeShot(canonical, radioShot));
    if (shot.weapon) {
      for (uint8_t side = 1; side <= 2; ++side) {
        uint8_t decodedSide;
        assert(decodeHit(encodeHit(canonical, side, 0), radioShot, decodedSide));
        assert(decodedSide == side && radioShot.player == shot.player && radioShot.team == shot.team);
      }
    }
  }
  assert(accepted == kPlayers * (kTeams + 13));
  for(uint8_t player=1;player<=kPlayers;++player)for(uint8_t team=0;team<kTeams;++team){
    const uint16_t frame=encodeIr14(false,player,team);for(uint8_t bit=0;bit<14;++bit){Shot recovered;
      assert(decodeIr14(frame^(1u<<bit),recovered,true)&&recovered.player==player&&recovered.team==team);
      for(uint8_t second=bit+1;second<14;++second)assert(!decodeIr14(frame^(1u<<bit)^(1u<<second),recovered,true));
    }
  }
  for(uint8_t player=1;player<=kPlayers;++player)for(uint8_t channel=1;channel<=13;++channel)
    for(uint8_t bit=0;bit<14;++bit){Shot pair;assert(!decodeIr14(encodeIr14(true,player,channel)^(1u<<bit),pair,true));}
  Shot sentinel; sentinel.player = 99;
  assert(!decodeIr14(UINT64_MAX, sentinel) && sentinel.player == 99);
  for (uint8_t player = 0; player <= 16; ++player)
    for (uint8_t field = 0; field <= 16; ++field) {
      assert(validIr14(encodeIr14(false, player, field)) == (validPlayer48(player) && field < kTeams));
      assert(validIr14(encodeIr14(true, player, field)) == (validPlayer48(player) && field >= 1 && field <= 13));
    }
  // Sequence-free IR cannot distinguish a delayed cross-target delivery from
  // another same-shooter hit during this bounded window, even after admin revive.
  ShotDedup guard;
  const uint32_t nearWrap = UINT32_MAX - 100;
  assert(guard.first(2, 0, nearWrap));
  assert(!guard.first(2, 0, 20));
  assert(guard.first(3, 0, 20));
  assert(!guard.first(2, 0, 498));
  assert(guard.first(2, 0, 499));
  puts("IR14: 512 codewords, HD4, bursts <=5, 435 valid messages and radio normalization passed");
}
