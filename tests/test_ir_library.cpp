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
        for(uint8_t profile=0;profile<=3;++profile){
          assert(decodeIrCapture44(receiver,sender.capture,shot,canonical,true,profile));
          assert(shot.player==player&&shot.weapon==(mode?0:1)&&(mode?shot.channel:shot.team)==field);
          uint16_t raw=0;assert(unsafeIrShape49(receiver,sender.capture,raw,profile)==!mode);
          assert(raw==frame);
        }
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
        // Every pair of confident substitutions must reject in every profile,
        // even with repair on. Timing adaptation is not a second CRC guess.
        for(uint8_t a=0;a<14;++a)for(uint8_t b=a+1;b<14;++b){
          sender.reset();sendIr14(sender,frame^(1u<<a)^(1u<<b));sender.makeDecodeResult();
          for(uint8_t profile=0;profile<=3;++profile)
            assert(!decodeIrCapture44(receiver,sender.capture,shot,canonical,true,profile));
        }
        // Erasures retain the pulse count and need one unique valid shot word.
        // Exhaust all two-space erasures, including the mode and CRC bits.
        for(uint8_t a=0;a<14;++a)for(uint8_t b=a+1;b<14;++b){
          sender.reset();sendIr14(sender,frame);sender.makeDecodeResult();
          sender.capture.rawbuf[4+2*a]=sender.capture.rawbuf[4+2*b]=500;
          assert(decodeIrCapture44(receiver,sender.capture,shot,canonical,true,2)==!mode);
          if(!mode)assert(shot.player==player&&shot.team==field);
          // A third hard error cannot be combined with erasure repair.
          const uint8_t c=(b+1)%14==a?(b+2)%14:(b+1)%14;
          assert(c!=a&&c!=b);
          sender.capture.rawbuf[4+2*c]=((frame>>(13-c))&1)?280:840;
          assert(!decodeIrCapture44(receiver,sender.capture,shot,canonical,true,2));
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
  for(uint8_t profile=0;profile<=3;++profile){
    sender.reset();sendIr14(sender,encodeIr14(false,15,15));sender.makeDecodeResult();
    assert(decodeIrCapture44(receiver,sender.capture,shot,canonical,true,profile)&&shot.player==15&&shot.team==15);
    uint16_t frame=0;assert(unsafeIrShape49(receiver,sender.capture,frame,profile));
    sender.capture.rawlen=2;assert(!unsafeIrShape49(receiver,sender.capture,frame,profile));
  }
  sender.reset();sendIr14(sender,encodeIr14(false,15,15));sender.makeDecodeResult();
  const uint16_t word=encodeIr14(false,15,15);
  for(uint8_t bit=0;bit<14;++bit){
    sender.reset();sendIr14(sender,word);sender.makeDecodeResult();sender.capture.rawbuf[4+bit*2]=500; // 1000-us ambiguous space.
    assert(!decodeIrCapture44(receiver,sender.capture,shot,canonical,false,0));
    assert(decodeIrCapture44(receiver,sender.capture,shot,canonical,false,2)&&shot.player==15&&shot.team==15);
  }
  sender.reset();sendIr14(sender,word);sender.makeDecodeResult();sender.capture.rawbuf[6]=sender.capture.rawbuf[8]=500;
  assert(decodeIrCapture44(receiver,sender.capture,shot,canonical,true,2));sender.capture.rawbuf[10]=500;
  assert(!decodeIrCapture44(receiver,sender.capture,shot,canonical,true,2));
  sender.reset();sendIr14(sender,encodeIr14(true,15,13));sender.makeDecodeResult();sender.capture.rawbuf[6]=500;
  assert(!decodeIrCapture44(receiver,sender.capture,shot,canonical,true,2));uint16_t raw=0;assert(!unsafeIrShape49(receiver,sender.capture,raw,2));
  sender.reset();sendIr14(sender,word);sender.makeDecodeResult();
  for(uint8_t i=0;i<=14;++i)sender.capture.rawbuf[3+i*2]=220; // 440-us marks; demodulator bias -120 us.
  for(uint8_t bit=0;bit<14;++bit)sender.capture.rawbuf[4+bit*2]=((word>>(13-bit))&1)?900:390;
  assert(!decodeIrCapture44(receiver,sender.capture,shot,canonical,false,0));
  assert(decodeIrCapture44(receiver,sender.capture,shot,canonical,false,1)&&shot.player==15&&shot.team==15);
  for(int bias:{-162,-160,0,160,162}){
    sender.reset();sendIr14(sender,word);sender.makeDecodeResult();
    for(uint8_t i=0;i<=14;++i)sender.capture.rawbuf[3+i*2]=(560+bias)/2;
    for(uint8_t bit=0;bit<14;++bit)sender.capture.rawbuf[4+bit*2]=(((word>>(13-bit))&1)?1680-bias:560-bias)/2;
    uint16_t frame=0,erasures=0;
    assert(readIrFrame49(receiver,sender.capture,frame,erasures,1)==(bias>=-160&&bias<=160));
    if(bias>=-160&&bias<=160)assert(frame==word&&!erasures);
  }
  // Reject damaged envelope/length/repeat/overflow and arbitrary pulse noise
  // without searching later headers or revisiting an old capture.
  uint32_t random=0x1a49;
  for(unsigned sample=0;sample<2000;++sample){
    sender.reset();sendIr14(sender,word);sender.makeDecodeResult();
    for(uint16_t i=1;i<sender.capture.rawlen;++i){random=random*1664525u+1013904223u;sender.capture.rawbuf[i]=uint16_t((random>>16)%1200);}
    for(uint8_t profile=0;profile<=3;++profile){uint16_t frame=0;
      assert(!decodeIrCapture44(receiver,sender.capture,shot,canonical,true,profile));
      assert(!unsafeIrShape49(receiver,sender.capture,frame,profile));}
  }
  for(uint8_t profile=0;profile<=3;++profile)for(uint8_t fault=0;fault<7;++fault){
    sender.reset();sendIr14(sender,word);sender.makeDecodeResult();
    if(fault==0)sender.capture.overflow=true;
    if(fault==1)sender.capture.repeat=true;
    if(fault==2)sender.capture.rawbuf=nullptr;
    if(fault==3)sender.capture.rawlen=31;
    if(fault==4)sender.capture.rawlen=34;
    if(fault==5)sender.capture.rawbuf[31]=10;
    if(fault==6)sender.capture.rawbuf[32]=100;
    uint16_t frame=0;assert(!decodeIrCapture44(receiver,sender.capture,shot,canonical,true,profile));
    assert(!unsafeIrShape49(receiver,sender.capture,frame,profile));
  }
  UnsafeIrConfirm49 confirmation;assert(!confirmation.accept(word,1,7,42,UINT32_MAX-100,true));
  assert(confirmation.accept(word,1,7,42,19,true));assert(!confirmation.accept(word,1,7,42,300,true));
  assert(!confirmation.accept(word,1,8,42,420,true));assert(!confirmation.accept(word,1,8,43,540,true));
  assert(confirmation.accept(word,1,8,43,660,true));confirmation.reset();assert(!confirmation.accept(word,1,8,43,780,true));
  for(uint32_t age:{39u,40u,200u,201u,65536u}){
    confirmation.reset();assert(!confirmation.accept(word,1,7,42,100,true));
    assert(confirmation.accept(word,1,7,42,100+age,true)==(age>=40&&age<=200));
  }
  for(uint8_t scope=0;scope<4;++scope){
    confirmation.reset();assert(!confirmation.accept(word,1,7,42,100,true));
    assert(!confirmation.accept(scope==0?word^1:word,scope==1?2:1,scope==2?8:7,scope==3?43:42,220,true));
  }
  confirmation.reset();assert(!confirmation.accept(word,1,7,42,100,true));
  assert(!confirmation.accept(word,0,7,42,150,true));assert(!confirmation.accept(word,1,7,42,220,true));
  assert(confirmation.accept(word,1,7,42,340,false)); // Single shaped unsafe never waits for confirmation.
  printf("Pinned IRremoteESP8266: 435 frames/all profiles, all two-bit/erasure pairs, noise, scope, jitter and repeats passed; data frame %u..%u us, command %u us\n",
         shortest, longest, kIrCommandUs44);
}
