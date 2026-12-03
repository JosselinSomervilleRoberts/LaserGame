#pragma once
#include "control_wire.h"
#include "main_role.h"
#include "game_descriptor42.h"
namespace lasergame {
constexpr uint8_t kKitReset49=157,kKitResetAck49=158;
constexpr uint16_t kKitResetScope49=0x4b49;
constexpr size_t kTargetResetOffset49=56,kTargetResetBytes49=20;
constexpr size_t kGunResetOffset49=1076;
constexpr uint8_t kLowPowerCommand410=160,kLowPowerAck410=161,kLowPowerReport410=162;
constexpr uint16_t kLowPowerScope410=0x5010;
constexpr size_t kTargetPowerOffset410=76,kGunPowerOffset410=1096,kPowerRecordBytes410=20;
inline bool lowPowerShape410(const Packet& packet,bool command=true){
  return packet.reserved[0]==kProtocolVersion&&packet.idMessage==(command?kLowPowerCommand410:kLowPowerReport410)&&
    (command?packet.session()==kLowPowerScope410:(packet.session()&0xfff0u)==kLowPowerScope410)&&
    packet.term&&uint8_t(packet.value)<=1&&(!command||(packet.value>>8));
}
struct LowPowerState410 {
  uint32_t generation=0,ticket=0;uint8_t main=0;bool on=false,valid=true;
  uint32_t value()const{return (ticket<<8)|uint32_t(on);}
  bool decode(const uint8_t* bytes){
    bool zero=true,erased=true;for(size_t i=0;i<kPowerRecordBytes410;++i){zero=zero&&!bytes[i];erased=erased&&bytes[i]==255;}
    if(zero||erased){*this=LowPowerState410();return true;}
    if(memcmp(bytes,"LP10",4)||bytes[13]>1||bytes[14]||bytes[15]||controlRead32(bytes+16)!=controlCrc41(bytes,16)){
      valid=false;on=true;return false;
    }
    generation=controlRead32(bytes+4);ticket=controlRead32(bytes+8);main=bytes[12];on=bytes[13];
    valid=generation&&ticket&&ticket<=0xffffff&&validPlayer48(main);if(!valid)on=true;return valid;
  }
  void encode(uint8_t* bytes)const{
    memcpy(bytes,"LP10",4);controlWrite32(bytes+4,generation);controlWrite32(bytes+8,ticket);
    bytes[12]=main;bytes[13]=on;bytes[14]=bytes[15]=0;controlWrite32(bytes+16,controlCrc41(bytes,16));
  }
  AckCode41 check(uint8_t sender,const Packet& packet,bool& duplicate)const{
    duplicate=false;if(!valid)return AckStorage41;if(!validPlayer48(sender)||!lowPowerShape410(packet))return AckInvalid41;
    const uint32_t incoming=packet.value>>8;
    if(generation>packet.term||(generation==packet.term&&(main>sender||(main==sender&&ticket>incoming))))return AckConflict41;
    if(generation==packet.term&&main==sender&&ticket==incoming){if(on!=bool(packet.value&1))return AckConflict41;duplicate=true;}
    return AckOk41;
  }
};
inline Packet lowPowerAck410(const Packet& packet,AckCode41 code){
  Packet ack(kLowPowerAck410,packet.value);ack.term=packet.term;ack.inSession(uint16_t(code));return ack;
}
// Stage power restoration in the caller's single guarded checkpoint. Reset
// and test-mode entry must not acknowledge wake before that checkpoint exists.
inline AckCode41 stagePowerOff411(uint8_t* bytes,uint8_t main,uint32_t generation,uint32_t ticket){
  if(!bytes||!validPlayer48(main)||!generation||!ticket||ticket>0xffffff)return AckInvalid41;
  LowPowerState410 state;bool duplicate=false;
  Packet packet(kLowPowerCommand410,ticket<<8);packet.term=generation;packet.inSession(kLowPowerScope410);
  const auto code=state.decode(bytes)?state.check(main,packet,duplicate):AckStorage41;
  if(code!=AckOk41)return code;
  state.main=main;state.generation=generation;state.ticket=ticket;state.on=false;state.encode(bytes);
  return AckOk41;
}
static_assert(kTargetPowerOffset410+kPowerRecordBytes410<=232&&kGunPowerOffset410+kPowerRecordBytes410<=1152,"Low power preserves identity/role/legacy bytes");
inline bool kitResetShape49(const Packet& packet){
  return packet.reserved[0]==kProtocolVersion&&packet.idMessage==kKitReset49&&
    packet.session()==kKitResetScope49&&packet.term&&(packet.value>>8)&&uint8_t(packet.value)%16==0;
}
inline Mac kitControlMac49(uint8_t kind,uint8_t id){
  Mac result=gunMac(id);if(kind==2)result.bytes[4]=0x50;return result;
}
inline Packet kitResetAck49(const Packet& packet,AckCode41 code){
  Packet ack(kKitResetAck49,packet.value);ack.term=packet.term;ack.inSession(uint16_t(code));return ack;
}
inline uint32_t mainHandoffProof49(const GameDescriptor42& descriptor,const ArenaSettings& arena){
  struct Bytes{uint8_t descriptor[12],profile[kProfileBytes48];}bytes={};
  static_assert(sizeof(Bytes)==12+kProfileBytes48,"Handoff proof has no padding");
  const bool known=descriptor.valid();if(known)descriptor.bytes(bytes.descriptor);arena.encode48(bytes.profile);
  return (profileCrc41(reinterpret_cast<const uint8_t*>(&bytes),sizeof(bytes))&0x7fffffffu)|(known?0x80000000u:0);
}
inline bool mainHandoffProofMatches49(uint32_t proof,const GameDescriptor42& current,const ArenaSettings& arena){
  if(current.valid()&&!current.ended)return false;
  if(proof&0x80000000u)return current.valid()&&proof==mainHandoffProof49(current,arena);
  return proof==mainHandoffProof49(GameDescriptor42(),arena); // No old-Main descriptor: retain the candidate's own terminal history.
}
struct TargetResetFence49 {
  uint32_t generation=0,ticket=0;uint8_t main=0,hue=0;
  bool decode(const uint8_t* bytes){
    bool zero=true,erased=true;for(size_t i=0;i<kTargetResetBytes49;++i){zero=zero&&!bytes[i];erased=erased&&bytes[i]==255;}
    if(zero||erased){*this=TargetResetFence49();return true;}
    if(memcmp(bytes,"KR49",4)||bytes[14]||bytes[15]||controlRead32(bytes+16)!=controlCrc41(bytes,16))return false;
    generation=controlRead32(bytes+4);ticket=controlRead32(bytes+8);main=bytes[12];hue=bytes[13];
    return generation&&ticket&&ticket<=0xffffff&&validPlayer48(main)&&hue%16==0;
  }
  void encode(uint8_t* bytes)const{
    memcpy(bytes,"KR49",4);controlWrite32(bytes+4,generation);controlWrite32(bytes+8,ticket);
    bytes[12]=main;bytes[13]=hue;bytes[14]=bytes[15]=0;controlWrite32(bytes+16,controlCrc41(bytes,16));
  }
  AckCode41 check(uint8_t sender,const Packet& packet,bool& duplicate)const{
    duplicate=false;if(!validPlayer48(sender)||!kitResetShape49(packet))return AckInvalid41;
    const uint32_t incoming=packet.value>>8;
    if(generation>packet.term||(generation==packet.term&&(main>sender||(main==sender&&ticket>incoming))))return AckConflict41;
    if(generation==packet.term&&main==sender&&ticket==incoming){
      if(hue!=uint8_t(packet.value))return AckConflict41;duplicate=true;
    }
    return AckOk41;
  }
};
constexpr uint8_t kTargetColourCommand411=166,kTargetColourAck411=167;
constexpr uint16_t kTargetColourScope411=0x4311;
constexpr size_t kTargetColourOffset411=116,kTargetColourBytes411=20;
inline bool targetColourShape411(const Packet& packet){
  return packet.reserved[0]==kProtocolVersion&&packet.idMessage==kTargetColourCommand411&&
    packet.session()==kTargetColourScope411&&packet.term&&(packet.value>>8)&&uint8_t(packet.value)%16==0;
}
struct TargetColourState411:TargetResetFence49 {
  bool decode(const uint8_t* bytes){
    bool zero=true,erased=true;for(size_t i=0;i<kTargetColourBytes411;++i){zero=zero&&!bytes[i];erased=erased&&bytes[i]==255;}
    if(zero||erased){*this=TargetColourState411();return true;}
    if(memcmp(bytes,"CL11",4)||bytes[14]||bytes[15]||controlRead32(bytes+16)!=controlCrc41(bytes,16))return false;
    generation=controlRead32(bytes+4);ticket=controlRead32(bytes+8);main=bytes[12];hue=bytes[13];
    return generation&&ticket&&ticket<=0xffffff&&validPlayer48(main)&&hue%16==0;
  }
  void encode(uint8_t* bytes)const{
    memcpy(bytes,"CL11",4);controlWrite32(bytes+4,generation);controlWrite32(bytes+8,ticket);
    bytes[12]=main;bytes[13]=hue;bytes[14]=bytes[15]=0;controlWrite32(bytes+16,controlCrc41(bytes,16));
  }
  AckCode41 check(uint8_t sender,const Packet& packet,bool& duplicate)const{
    duplicate=false;if(!targetColourShape411(packet))return AckInvalid41;
    Packet reset=packet;reset.idMessage=kKitReset49;reset.inSession(kKitResetScope49);
    return TargetResetFence49::check(sender,reset,duplicate);
  }
};
inline Packet targetColourAck411(const Packet& packet,AckCode41 code){
  Packet ack(kTargetColourAck411,packet.value);ack.term=packet.term;ack.inSession(uint16_t(code));return ack;
}
static_assert(kTargetColourOffset411+kTargetColourBytes411<=232,"Target idle colour preserves identity and Main bytes");
static_assert(kTargetResetOffset49+kTargetResetBytes49<=232,"Keep target identity and Main bytes intact");
static_assert(kGunResetOffset49+kTargetResetBytes49<=1152,"Keep gun reset receipt within the existing journal");
} // namespace lasergame
