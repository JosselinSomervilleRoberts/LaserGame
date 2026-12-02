#include <cassert>
#include <cstdio>
#include "IRsend_test.h"
#include "ir_receiver.h"
#include "ir_sender.h"
#include "ir_NEC.h"
using namespace lasergame;

static IRsendTest sender(12);
static IRrecv receiver(2);
static bool decode(Shot& shot, uint32_t& canonical) {
  sender.makeDecodeResult();
  assert(receiver.decode(&sender.capture));  // Real default decoder: short NEC is UNKNOWN.
  return decodeIrCapture44(receiver, sender.capture, shot, canonical);
}
int main() {
  receiver.setTolerance(35);
  uint32_t shortest = UINT32_MAX, longest = 0;
  for (uint8_t mode = 0; mode < 2; ++mode)
    for (uint8_t player = 1; player <= kPlayers; ++player)
      for (uint8_t field = mode ? 1 : 0; field <= (mode ? 13 : kTeams-1); ++field) {
        const uint16_t frame = encodeIr14(mode, player, field);
        sender.reset(); sendIr14(sender, frame);
        uint32_t active = 0, period = 0;
        for (uint16_t i = 0; i <= sender.last; ++i) {
          assert(sender.freq[i] == 38000 && sender.duty[i] == 33);
          period += sender.output[i];
          if (i < sender.last) active += sender.output[i];
        }
        assert(period == kIrCommandUs44 && sender.output[sender.last] >= kNecMinGap);
        if (active < shortest) shortest = active;
        if (active > longest) longest = active;
        Shot shot; uint32_t canonical;
        assert(decode(shot, canonical));
        assert(shot.player == player && shot.weapon == (mode ? 0 : 1));
        assert((mode ? shot.channel : shot.team) == field);
        decode_results reference = sender.capture;
        assert(receiver.decodeNEC(&reference, kStartOffset, 14, false));
        assert(reference.value == frame && reference.bits == 14 && !reference.repeat);
        // A hardware capture ends on the idle timeout, without a stored gap.
        --sender.capture.rawlen;
        assert(decodeIrCapture44(receiver, sender.capture, shot, canonical));
        // Modest pulse distortion, not a claimed physical range model.
        for (unsigned percent : {75u, 90u, 110u, 125u}) {
          sender.reset(); sendIr14(sender, frame);
          for (uint16_t i = 0; i < sender.last; ++i) sender.output[i] = sender.output[i] * percent / 100;
          assert(decode(shot, canonical));
        }
        // Each captured bit flips to the other valid NEC space: timing accepts,
        // but the application CRC must reject it (including all five CRC bits).
        for (unsigned bit = 0; bit < 14; ++bit) {
          sender.reset(); sender.sendNEC(frame ^ (1u << bit), kIrBits44, 0);
          assert(!decode(shot, canonical));
          const bool recovered = decodeIrCapture44(receiver, sender.capture, shot, canonical, true);
          assert(recovered == !mode);  // Repair only shots, never pairing.
          if (recovered) assert(shot.player == player && shot.team == field);
        }
      }
  Shot shot; uint32_t canonical;
  const uint32_t old = encodeShot(2, 1, 2, 7, 0, 4);
  sender.reset(); sender.sendNEC(old, 32, 0);
  assert(!decode(shot, canonical)); // 4.7 deliberately accepts only IR14.
  sender.reset(); sender.sendNEC(1234866, 32, 0);
  assert(!decode(shot, canonical));
  sender.reset(); sender.sendNEC(encodeIr14(false, 2, 7), 14, 1);
  sender.makeDecodeResult(32);  // Only the trailing NEC repeat header/footer.
  assert(receiver.decode(&sender.capture));
  assert(!decodeIrCapture44(receiver, sender.capture, shot, canonical));
  for (uint16_t bits : {13u, 15u}) {
    sender.reset(); sender.sendNEC(encodeIr14(false, 2, 7), bits, 0);
    assert(!decode(shot, canonical));
  }
  sender.reset(); sender.sendNEC(encodeIr14(false, 2, 7), 14, 0);
  sender.output[0] = 4000;  // Invalid leader, not a data-bit substitution.
  assert(!decode(shot, canonical));
  sender.reset(); sender.sendNEC(encodeIr14(false, 2, 7), 14, 0);
  sender.makeDecodeResult(); sender.capture.overflow = true;
  assert(!decodeIrCapture44(receiver, sender.capture, shot, canonical));
  decode_results empty{};
  assert(!decodeIrCapture44(receiver, empty, shot, canonical));
  printf("Pinned IRremoteESP8266: 435 frames, jitter, corruptions, migration and repeats passed; data frame %u..%u us, command %u us\n",
         shortest, longest, kIrCommandUs44);
}
