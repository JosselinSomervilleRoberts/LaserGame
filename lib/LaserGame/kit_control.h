#pragma once
#include "control_wire.h"
#include "main_role.h"
#include "game_descriptor.h"
namespace lasergame {
constexpr uint8_t kKitReset=157,kKitResetAck=158;
constexpr uint16_t kKitResetScope=0x4b49;
constexpr size_t kTargetResetOffset=56,kTargetResetBytes=20;
constexpr size_t kGunResetOffset=1076;
constexpr uint8_t kLowPowerCommand=160,kLowPowerAck=161,kLowPowerReport=162;
constexpr uint16_t kLowPowerScope=0x5010;
constexpr size_t kTargetPowerOffset=76,kGunPowerOffset=1096,kPowerRecordBytes=20;
inline bool lowPowerShape(const Packet& packet,bool command=true){
  return packet.reserved[0]==kProtocolVersion&&packet.idMessage==(command?kLowPowerCommand:kLowPowerReport)&&
    (command?packet.session()==kLowPowerScope:(packet.session()&0xfff0u)==kLowPowerScope)&&
    packet.term&&uint8_t(packet.value)<=1&&(!command||(packet.value>>8));
}
struct LowPowerState {
  uint32_t generation=0,ticket=0;uint8_t main=0;bool on=false,valid=true;
  uint32_t value()const{return (ticket<<8)|uint32_t(on);}
  bool decode(const uint8_t* bytes){
    bool zero=true,erased=true;for(size_t i=0;i<kPowerRecordBytes;++i){zero=zero&&!bytes[i];erased=erased&&bytes[i]==255;}
    if(zero||erased){*this=LowPowerState();return true;}
    if(memcmp(bytes,"LP10",4)||bytes[13]>1||bytes[14]||bytes[15]||controlRead32(bytes+16)!=controlCrc(bytes,16)){
      valid=false;on=true;return false;
    }
    generation=controlRead32(bytes+4);ticket=controlRead32(bytes+8);main=bytes[12];on=bytes[13];
    valid=generation&&ticket&&ticket<=0xffffff&&validPlayer(main);if(!valid)on=true;return valid;
  }
  void encode(uint8_t* bytes)const{
    memcpy(bytes,"LP10",4);controlWrite32(bytes+4,generation);controlWrite32(bytes+8,ticket);
    bytes[12]=main;bytes[13]=on;bytes[14]=bytes[15]=0;controlWrite32(bytes+16,controlCrc(bytes,16));
  }
  AckCode check(uint8_t sender,const Packet& packet,bool& duplicate)const{
    duplicate=false;if(!valid)return AckStorage;if(!validPlayer(sender)||!lowPowerShape(packet))return AckInvalid;
    const uint32_t incoming=packet.value>>8;
    if(generation>packet.term||(generation==packet.term&&(main>sender||(main==sender&&ticket>incoming))))return AckConflict;
    if(generation==packet.term&&main==sender&&ticket==incoming){if(on!=bool(packet.value&1))return AckConflict;duplicate=true;}
    return AckOk;
  }
};
inline Packet lowPowerAck(const Packet& packet,AckCode code){
  Packet ack(kLowPowerAck,packet.value);ack.term=packet.term;ack.inSession(uint16_t(code));return ack;
}
// Stage power restoration in the caller's single guarded checkpoint. Reset
// and test-mode entry must not acknowledge wake before that checkpoint exists.
inline AckCode stagePowerOff(uint8_t* bytes,uint8_t main,uint32_t generation,uint32_t ticket){
  if(!bytes||!validPlayer(main)||!generation||!ticket||ticket>0xffffff)return AckInvalid;
  LowPowerState state;bool duplicate=false;
  Packet packet(kLowPowerCommand,ticket<<8);packet.term=generation;packet.inSession(kLowPowerScope);
  const auto code=state.decode(bytes)?state.check(main,packet,duplicate):AckStorage;
  if(code!=AckOk)return code;
  state.main=main;state.generation=generation;state.ticket=ticket;state.on=false;state.encode(bytes);
  return AckOk;
}
static_assert(kTargetPowerOffset+kPowerRecordBytes<=232&&kGunPowerOffset+kPowerRecordBytes<=1152,"Low power preserves identity/role/legacy bytes");
inline bool kitResetShape(const Packet& packet){
  return packet.reserved[0]==kProtocolVersion&&packet.idMessage==kKitReset&&
    packet.session()==kKitResetScope&&packet.term&&(packet.value>>8)&&uint8_t(packet.value)%16==0;
}
inline Mac kitControlMac(uint8_t kind,uint8_t id){
  Mac result=gunMac(id);if(kind==2)result.bytes[4]=0x50;return result;
}
inline Packet kitResetAck(const Packet& packet,AckCode code){
  Packet ack(kKitResetAck,packet.value);ack.term=packet.term;ack.inSession(uint16_t(code));return ack;
}
inline uint32_t mainHandoffProof(const GameDescriptor& descriptor,const ArenaSettings& arena){
  struct Bytes{uint8_t descriptor[12],profile[kProfileBytes];}bytes={};
  static_assert(sizeof(Bytes)==12+kProfileBytes,"Handoff proof has no padding");
  const bool known=descriptor.valid();if(known)descriptor.bytes(bytes.descriptor);arena.encode48(bytes.profile);
  return (profileCrc(reinterpret_cast<const uint8_t*>(&bytes),sizeof(bytes))&0x7fffffffu)|(known?0x80000000u:0);
}
inline bool mainHandoffProofMatches(uint32_t proof,const GameDescriptor& current,const ArenaSettings& arena){
  if(current.valid()&&!current.ended)return false;
  if(proof&0x80000000u)return current.valid()&&proof==mainHandoffProof(current,arena);
  return proof==mainHandoffProof(GameDescriptor(),arena); // No old-Main descriptor: retain the candidate's own terminal history.
}
struct TargetResetFence {
  uint32_t generation=0,ticket=0;uint8_t main=0,hue=0;
  bool decode(const uint8_t* bytes){
    bool zero=true,erased=true;for(size_t i=0;i<kTargetResetBytes;++i){zero=zero&&!bytes[i];erased=erased&&bytes[i]==255;}
    if(zero||erased){*this=TargetResetFence();return true;}
    if(memcmp(bytes,"KR49",4)||bytes[14]||bytes[15]||controlRead32(bytes+16)!=controlCrc(bytes,16))return false;
    generation=controlRead32(bytes+4);ticket=controlRead32(bytes+8);main=bytes[12];hue=bytes[13];
    return generation&&ticket&&ticket<=0xffffff&&validPlayer(main)&&hue%16==0;
  }
  void encode(uint8_t* bytes)const{
    memcpy(bytes,"KR49",4);controlWrite32(bytes+4,generation);controlWrite32(bytes+8,ticket);
    bytes[12]=main;bytes[13]=hue;bytes[14]=bytes[15]=0;controlWrite32(bytes+16,controlCrc(bytes,16));
  }
  AckCode check(uint8_t sender,const Packet& packet,bool& duplicate)const{
    duplicate=false;if(!validPlayer(sender)||!kitResetShape(packet))return AckInvalid;
    const uint32_t incoming=packet.value>>8;
    if(generation>packet.term||(generation==packet.term&&(main>sender||(main==sender&&ticket>incoming))))return AckConflict;
    if(generation==packet.term&&main==sender&&ticket==incoming){
      if(hue!=uint8_t(packet.value))return AckConflict;duplicate=true;
    }
    return AckOk;
  }
};
constexpr uint8_t kTargetColourCommand=166,kTargetColourAck=167;
constexpr uint16_t kTargetColourScope=0x4311;
constexpr size_t kTargetColourOffset=116,kTargetColourBytes=20;
inline bool targetColourShape(const Packet& packet){
  return packet.reserved[0]==kProtocolVersion&&packet.idMessage==kTargetColourCommand&&
    packet.session()==kTargetColourScope&&packet.term&&(packet.value>>8)&&uint8_t(packet.value)%16==0;
}
struct TargetColourState:TargetResetFence {
  bool decode(const uint8_t* bytes){
    bool zero=true,erased=true;for(size_t i=0;i<kTargetColourBytes;++i){zero=zero&&!bytes[i];erased=erased&&bytes[i]==255;}
    if(zero||erased){*this=TargetColourState();return true;}
    if(memcmp(bytes,"CL11",4)||bytes[14]||bytes[15]||controlRead32(bytes+16)!=controlCrc(bytes,16))return false;
    generation=controlRead32(bytes+4);ticket=controlRead32(bytes+8);main=bytes[12];hue=bytes[13];
    return generation&&ticket&&ticket<=0xffffff&&validPlayer(main)&&hue%16==0;
  }
  void encode(uint8_t* bytes)const{
    memcpy(bytes,"CL11",4);controlWrite32(bytes+4,generation);controlWrite32(bytes+8,ticket);
    bytes[12]=main;bytes[13]=hue;bytes[14]=bytes[15]=0;controlWrite32(bytes+16,controlCrc(bytes,16));
  }
  AckCode check(uint8_t sender,const Packet& packet,bool& duplicate)const{
    duplicate=false;if(!targetColourShape(packet))return AckInvalid;
    Packet reset=packet;reset.idMessage=kKitReset;reset.inSession(kKitResetScope);
    return TargetResetFence::check(sender,reset,duplicate);
  }
};
inline Packet targetColourAck(const Packet& packet,AckCode code){
  Packet ack(kTargetColourAck,packet.value);ack.term=packet.term;ack.inSession(uint16_t(code));return ack;
}
static_assert(kTargetColourOffset+kTargetColourBytes<=232,"Target idle colour preserves identity and Main bytes");
static_assert(kTargetResetOffset+kTargetResetBytes<=232,"Keep target identity and Main bytes intact");
static_assert(kGunResetOffset+kTargetResetBytes<=1152,"Keep gun reset receipt within the existing journal");
} // namespace lasergame
