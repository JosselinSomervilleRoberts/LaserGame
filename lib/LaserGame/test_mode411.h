#pragma once
#include "control_wire.h"
#include "main_role.h"
namespace lasergame {
constexpr uint8_t kTestState411=163,kTestHit411=164,kTestHitAck411=165,
                  kTestStateAck411=168,kTestStateReport411=169;
constexpr uint16_t kTestScope411=0x5411,kTestUnattributed411=0x8000;
constexpr uint8_t kTestWake411=64;
constexpr size_t kTestRecordBytes411=20,kGunTestOffset411=1116,kTargetTestOffset411=96;
constexpr uint32_t kTestDarkMs411=2000,kTestTransactionMs411=6000;
inline bool testFlagsValid411(uint8_t flags){
  if(flags&~uint8_t(127))return false;
  if(!(flags&1))return !flags;
  const uint8_t decoder=(flags>>1)&3;
  return (!(flags&16)||(flags&32))&&(decoder!=3||((flags&16)&&(flags&32)));
}
template<class Rules>inline uint8_t testFlags411(const Rules& rules,bool on){
  return on?uint8_t(1|(rules.irDecoder()<<1)|(rules.irCorrection()?8:0)|
                         (rules.unsafeIr()?16:0)|(rules.livesMode()?32:0)):0;
}
inline bool testStateShape411(const Packet& packet,bool command=true){
  const bool scope=command?packet.session()==kTestScope411:
    (packet.session()&0xfff0)==0x5410&&validPlayer48(uint8_t(packet.session()&15));
  return packet.reserved[0]==kProtocolVersion&&packet.idMessage==(command?kTestState411:kTestStateReport411)&&
    scope&&packet.term&&testFlagsValid411(uint8_t(packet.value))&&
    (!command||(packet.value>>8));
}
struct TestModeState411 {
  uint32_t generation=0,ticket=0;uint8_t main=0,flags=0;bool valid=true;
  bool on()const{return valid&&(flags&1);}
  uint8_t decoder()const{return (flags>>1)&3;}
  bool repair()const{return flags&8;}
  bool unsafe()const{return flags&16;}
  uint32_t value()const{return (ticket<<8)|flags;}
  bool decode20(const uint8_t* bytes){
    bool zero=true,erased=true;for(size_t i=0;i<kTestRecordBytes411;++i){zero=zero&&!bytes[i];erased=erased&&bytes[i]==255;}
    if(zero||erased){*this=TestModeState411();return true;}
    if(memcmp(bytes,"TM11",4)||bytes[14]||bytes[15]||controlRead32(bytes+16)!=controlCrc41(bytes,16)){
      valid=false;flags=0;return false;
    }
    generation=controlRead32(bytes+4);ticket=controlRead32(bytes+8);main=bytes[12];flags=bytes[13];
    valid=generation&&ticket&&ticket<=0xffffff&&validPlayer48(main)&&testFlagsValid411(flags);return valid;
  }
  void encode20(uint8_t* bytes)const{
    memcpy(bytes,"TM11",4);controlWrite32(bytes+4,generation);controlWrite32(bytes+8,ticket);
    bytes[12]=main;bytes[13]=flags;bytes[14]=bytes[15]=0;controlWrite32(bytes+16,controlCrc41(bytes,16));
  }
  AckCode41 check(uint8_t sender,const Packet& packet,bool& duplicate)const{
    duplicate=false;if(!valid)return AckStorage41;if(!validPlayer48(sender)||!testStateShape411(packet))return AckInvalid41;
    const uint32_t incoming=packet.value>>8;
    if(generation>packet.term||(generation==packet.term&&(main>sender||(main==sender&&ticket>incoming))))return AckConflict41;
    if(generation==packet.term&&main==sender&&ticket==incoming){if(flags!=uint8_t(packet.value))return AckConflict41;duplicate=true;}
    return AckOk41;
  }
  Packet packet(uint8_t id=kTestState411)const{Packet p(id,value());p.term=generation;p.inSession(kTestScope411);return p;}
};
inline AckCode41 stageTestOff411(uint8_t* receipt20,uint8_t main,uint32_t generation,uint32_t ticket){
  TestModeState411 previous;bool duplicate=false;if(!previous.decode20(receipt20))return AckStorage41;
  Packet p(kTestState411,ticket<<8);p.term=generation;p.inSession(kTestScope411);
  const auto code=previous.check(main,p,duplicate);if(code!=AckOk41)return code;
  if(!duplicate){previous.main=main;previous.generation=generation;previous.ticket=ticket;previous.flags=0;previous.encode20(receipt20);}
  return AckOk41;
}
inline Packet testStateAck411(const Packet& command,AckCode41 code){
  Packet p(kTestStateAck411,command.value);p.term=command.term;p.inSession(uint16_t(code));return p;
}
// Cached On is intentionally dormant after boot. Only fresh current-Main
// state activates it; no ordinary timeout writes or clears the stored intent.
struct TestModeRuntime411 {
  TestModeState411 state;bool accepted=false;uint8_t ackCopies=0;
  bool enabled()const{return accepted&&state.on();}
  bool reportReady()const{return state.valid&&(!state.on()||accepted);}
  void load(const uint8_t* receipt20){state.decode20(receipt20);accepted=false;ackCopies=0;}
  void apply(const TestModeState411& next){
    if(state.value()!=next.value()||state.main!=next.main||state.generation!=next.generation||(!accepted&&next.on()))ackCopies=0;
    state=next;accepted=next.valid&&next.on();
  }
  void stop(){accepted=false;}
  bool acknowledgeAllowed(){if(ackCopies>=3)return false;++ackCopies;return true;}
};
inline Packet testStateReport411(const TestModeRuntime411& mode,const MainRole& role){
  Packet p(kTestStateReport411,mode.state.value());
  const uint8_t owner=mode.state.ticket?mode.state.main:role.id;
  p.term=mode.state.ticket?mode.state.generation:role.generation;p.inSession(uint16_t(0x5410|owner));return p;
}
// A selected Main transaction owns one immutable value and bounded pending
// mask. Main-claim/state pairs are paced25ms and repair every2.4 seconds.
struct TestModeController411 {
  TestModeRuntime411 mode;uint64_t pending=0;uint32_t started=0,at=0;uint8_t cursor=0,error=0;
  void begin(const TestModeState411& next,uint64_t selected,uint32_t now){mode.apply(next);pending=selected;started=now;at=now-25;cursor=error=0;}
  template<class Send>void tick(uint32_t now,Send send){
    if(!pending||elapsed(now,started,kTestTransactionMs411)||!elapsed(now,at,25))return;
    at=now;const uint8_t phase=cursor++%96,slot=phase/2;
    if(pending&(uint64_t(1)<<slot)){
      Packet p=mode.state.packet();if(!(phase&1)){p=Packet(MainClaim,mode.state.main);p.term=mode.state.generation;}
      send(slot,p);
    }
  }
  bool acknowledge(uint8_t slot,const Packet& packet,uint32_t now){
    if(slot>=48||!(pending&(uint64_t(1)<<slot))||elapsed(now,started,kTestTransactionMs411)||
       packet.reserved[0]!=kProtocolVersion||packet.term!=mode.state.generation||packet.value!=mode.state.value())return false;
    const bool report=packet.idMessage==kTestStateReport411&&testStateShape411(packet,false)&&(packet.session()&15)==mode.state.main;
    if(!report&&(packet.idMessage!=kTestStateAck411||packet.session()>AckUpgrade41))return false;
    pending&=~(uint64_t(1)<<slot);if(!report&&packet.session()&&!error)error=uint8_t(packet.session());return true;
  }
  bool done(uint32_t now)const{return !pending||elapsed(now,started,kTestTransactionMs411);}
  AckCode41 result(uint32_t now)const{return error?AckCode41(error):pending&&elapsed(now,started,kTestTransactionMs411)?AckTimeout41:AckOk41;}
};
inline bool testHitShape411(const Packet& p,bool acknowledgment=false){
  const uint16_t session=p.session();const uint8_t shooter=session&15,owner=(session>>4)&15;
  return p.reserved[0]==kProtocolVersion&&p.idMessage==(acknowledgment?kTestHitAck411:kTestHit411)&&
    p.term&&(p.value>>8)&&!(session&~uint16_t(0x80ff))&&validPlayer48(owner)&&
    ((session&kTestUnattributed411)?!shooter:validPlayer48(shooter));
}
// Test delivery never reuses a normal hit/credit frame or its score dedup.
class TestHitDelivery411 {
 public:
  bool pending=false;uint8_t sequence=0,attempts=0;uint32_t started=0,at=0;Packet hit;
  void clear(){pending=false;attempts=0;}
  bool begin(uint8_t shooter,const TestModeState411& state,uint32_t now){
    if(pending||!state.on()||!state.ticket||(shooter&&!validPlayer48(shooter)))return false;
    hit=Packet(kTestHit411,(state.ticket<<8)|++sequence);hit.term=state.generation;
    hit.inSession((uint16_t(state.main)<<4)|(shooter?shooter:kTestUnattributed411));pending=true;attempts=0;started=now;at=now-80;return true;
  }
  bool next(uint32_t now,Packet& packet){
    if(!pending)return false;if(elapsed(now,started,600)){clear();return false;}
    if(attempts>=4||!elapsed(now,at,80))return false;at=now;++attempts;packet=hit;return true;
  }
  bool acknowledge(const Mac& from,const Packet& p,const MainRole& role){
    if(!pending||!testHitShape411(p,true)||p.value!=hit.value||p.term!=hit.term||p.session()!=hit.session())return false;
    if((hit.session()&kTestUnattributed411)&&uint8_t((hit.session()>>4)&15)!=role.id)return false;
    if(from!=((hit.session()&kTestUnattributed411)?gunMac(role.id):gunMac(uint8_t(hit.session()&15))))return false;
    clear();return true;
  }
};
inline Packet testHitAck411(const Packet& hit){Packet p=hit;p.idMessage=kTestHitAck411;return p;}
// Four short-lived receive keys bound duplicate sound suppression, not scores.
class TestShotConfirmation411 {
 public:
  void clear(){shotKnown=false;for(auto& entry:seen)entry.at=0;cursor=0;}
  void shot(uint32_t now){shotAt=now;shotKnown=true;}
  bool accept(const Mac& from,const Packet& p,uint8_t self,const TestModeState411& state,uint32_t now,bool& duplicate){
    duplicate=false;
    if(!isTarget(from)||!testHitShape411(p)||!state.on()||p.term!=state.generation||
       (p.value>>8)!=state.ticket||(p.session()&kTestUnattributed411)||
       (p.session()&15)!=self||((p.session()>>4)&15)!=state.main||!shotKnown||elapsed(now,shotAt,600))return false;
    const uint32_t key=(uint32_t(from.bytes[5])<<24)|(p.value&0xffffff);
    for(const auto& entry:seen)if(entry.at&&entry.key==key&&!elapsed(now,entry.at,2000)){duplicate=true;return true;}
    auto& entry=seen[cursor++%4];entry.key=key;entry.at=now?now:1;return true;
  }
 private:
  struct Entry{uint32_t key=0,at=0;}seen[4];uint32_t shotAt=0;uint8_t cursor=0;bool shotKnown=false;
};
static_assert(kGunTestOffset411+kTestRecordBytes411<=1152&&kTargetTestOffset411+kTestRecordBytes411<=232,"Test receipt fits existing configuration");
static_assert(sizeof(TestModeState411)<=12,"Test state RAM grew");
} // namespace lasergame
