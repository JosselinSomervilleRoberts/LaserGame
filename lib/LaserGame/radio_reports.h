#pragma once
#include "game_profile.h"
namespace lasergame {
constexpr uint8_t kStatsReport47=145,kCreditReport47=146,kCreditAck47=147,
                  kColorReport47=148,kColorAck47=149,kHealthReport47=151,
                  kMetadataAck47=152,kTargetMetadata47=153,kMetadataRequest47=154,kKitScope47=155,kSetupReport48=156,
                  kHomeOta=170;
constexpr size_t kRadioExtraBytes47=12,kRadioMaxBytes47=24;
inline int8_t metadataSlot47(uint8_t id);
inline bool ownMetadata47(uint8_t id){const int8_t slot=metadataSlot47(id);return slot>=0&&slot<12;}
struct RadioReport47 {
  Packet packet;uint8_t extra[kRadioExtraBytes47]={};
  size_t size()const{if(ownMetadata47(packet.idMessage)&&extra[0]+uint32_t(extra[1])+extra[2]+extra[3])return packet.idMessage==RulesStatus?20:16;
    return packet.idMessage==kStatsReport47||packet.idMessage==kKitReport47||packet.idMessage==kHealthReport47||packet.idMessage==kTargetMetadata47||packet.idMessage==kHomeOta?24:
    packet.idMessage==kCreditReport47||packet.idMessage==kColorReport47||packet.idMessage==kColorAck47||packet.idMessage==kMetadataAck47||packet.idMessage==kKitScope47||packet.idMessage==kSetupReport48?16:12;}
  void bytes(uint8_t (&out)[24])const{memcpy(out,&packet,12);memcpy(out+12,extra,12);}
};
inline bool extendedReport47(uint8_t id){return ownMetadata47(id)||id==kStatsReport47||id==kCreditReport47||id==kColorReport47||id==kColorAck47||id==kKitReport47||id==kHealthReport47||id==kTargetMetadata47||id==kMetadataAck47||id==kKitScope47||id==kSetupReport48||id==kHomeOta;}
// 160 payload bits: status24, details17, action13, hue4, reply ages6,
// sequence32, token32 and boot32. Only monitor countdown/ages are rounded up;
// gameplay timers, signed scores and clocks retain their independent formats.
inline uint32_t kitBits47(const RadioReport47& report,uint8_t offset,uint8_t count){
  uint32_t value=0;
  for(uint8_t bit=0;bit<count;++bit){const uint8_t at=offset+bit,byte=at/8;
    const uint8_t data=byte<8?reinterpret_cast<const uint8_t*>(&report.packet)[4+byte]:report.extra[byte-8];
    value|=uint32_t((data>>(at%8))&1)<<bit;}
  return value;
}
inline void kitBits47(RadioReport47& report,uint8_t offset,uint8_t count,uint32_t value){
  for(uint8_t bit=0;bit<count;++bit){const uint8_t at=offset+bit,byte=at/8;
    auto& data=byte<8?reinterpret_cast<uint8_t*>(&report.packet)[4+byte]:report.extra[byte-8];
    data=(data&~uint8_t(1<<(at%8)))|uint8_t(((value>>bit)&1)<<(at%8));}
}
inline uint32_t kitStatus47(const RadioReport47& report){
  const uint32_t value=kitBits47(report,0,24),team=value&15;
  return teamHue48(team)|(((value>>4)&31)<<8)|(team<<13)|(((value>>9)&127)<<17)|((value>>16)<<24);
}
inline uint32_t kitDetails47(const RadioReport47& report){
  const uint32_t value=kitBits47(report,24,17);return ((value&127)<<8)|(((value>>7)&127)<<17)|((value>>14)<<24);
}
inline uint32_t kitAction47(const RadioReport47& report){return kitBits47(report,41,13)*100;}
inline uint32_t kitData47(const RadioReport47& report){
  return (kitBits47(report,54,4)<<16)|(kitBits47(report,58,3)*2<<24)|(kitBits47(report,61,3)*2<<28);
}
inline uint32_t kitSequence47(const RadioReport47& report){return kitBits47(report,64,32);}
inline uint32_t kitToken47(const RadioReport47& report){return kitBits47(report,96,32);}
inline uint32_t kitBoot47(const RadioReport47& report){return kitBits47(report,128,32);}
inline bool newerReport47(uint32_t sequence,uint32_t previous){return sequence!=previous&&uint32_t(sequence-previous)<0x80000000u;}
inline int8_t metadataSlot47(uint8_t id){
  switch(id){case Capabilities:return 0;case Firmware:return 1;case RulesStatus:return 2;
    case FlashResult:return 3;case MainClaim:return 4;case NamesRevision:return 5;case TeamsRevision:return 6;
    case RuleRevision:return 7;case StateReport42:return 8;case FactoryBegin42:return 9;
    case FactoryEnd42:return 10;case DefaultsRevision42:return 11;case kKitScope47:return 12;default:return -1;}
}
inline int8_t targetMetadataSlot47(uint8_t id){
  switch(id){case Capabilities:return 0;case Firmware:return 1;case FlashResult:return 2;
    case FactoryBegin42:return 3;case FactoryEnd42:return 4;default:return -1;}
}
inline bool validReport47(const RadioReport47& report){
  const auto& p=report.packet;if(p.reserved[0]!=kProtocolVersion)return false;
  if(p.idMessage==kHomeOta){const uint8_t a=report.extra[0],b=report.extra[1];const uint32_t size=profileRead32(report.extra+4);
    return p.value&&p.value<=0xffffff&&p.term&&p.session()&&
      (a==10||(a==172&&b>=16&&b<=31)||(a==192&&b==168&&report.extra[2]!=4))&&
      size>=4096&&size<=900000&&profileRead16(report.extra+8)>=413&&profileRead16(report.extra+10)==kRelayStoppedAssertion;}
  if(ownMetadata47(p.idMessage)){
    if(p.idMessage==RulesStatus&&(p.term&~0xff07u))return false;
    return !profileRead32(report.extra)||p.idMessage!=RulesStatus||profileRead32(report.extra+4);
  }
  if(p.idMessage==kSetupReport48)return (p.value&0x80000000u)&&!(p.value&0x7ff00000u)&&p.term&&p.session()==uint16_t(profileRead32(report.extra));
  if(p.idMessage==kKitScope47){const uint8_t front=p.session(),back=p.session()>>8;
    return front!=255&&back!=255&&(!front||!back||front!=back)&&p.term&&profileRead32(report.extra);}
  if(p.idMessage==kMetadataAck47)return p.session()&&p.session()<=255&&p.term&&profileRead32(report.extra);
  if(p.idMessage==kTargetMetadata47){Packet inner;memcpy(&inner,report.extra,12);
    return p.session()>=1&&p.session()<=254&&p.value&&p.term&&inner.reserved[0]==kProtocolVersion&&
      (inner.idMessage==Capabilities||inner.idMessage==Firmware||inner.idMessage==FlashResult||
       inner.idMessage==FactoryBegin42||inner.idMessage==FactoryEnd42);}
  if(p.idMessage==kKitReport47){
    const uint32_t kit=kitData47(report),details=kitDetails47(report),status=kitStatus47(report);
    return uint8_t(kit>>24)%16<=12&&uint8_t(kit>>28)<=12&&
      ((status>>17)&127)<=99&&uint8_t(details>>8)>=1&&uint8_t(details>>8)<=99&&
      kitAction47(report)<=600000&&kitSequence47(report)&&kitBoot47(report)&&(!(status&0x300)||kitToken47(report));
  }
  if(p.idMessage==kHealthReport47)return profileRead32(report.extra)<=UINT32_MAX/1000&&profileRead32(report.extra+4)&&
    (p.session()==0||(p.session()>=1&&p.session()<=254))&&
    (p.session()?bool(profileRead32(report.extra+8)):!profileRead32(report.extra+8));
  if(p.idMessage==kStatsReport47)return !(profileRead32(report.extra+4)&~0x3ffffffu)&&
    (profileRead32(report.extra+4)&0xffffff)&&profileRead32(report.extra+8);
  if(p.idMessage==kCreditReport47){const uint32_t tag=profileRead32(report.extra);
    return p.session()&&(tag&65535)&&validPlayer48(uint8_t(tag>>16))&&!(tag>>24);}
  if(p.idMessage==kColorReport47||p.idMessage==kColorAck47)
    return p.session()&&p.term&&!(p.value>>24)&&profileRead32(report.extra);
  return !extendedReport47(p.idMessage);
}
inline bool decodeReport47(const uint8_t* bytes,size_t length,RadioReport47& report){
  if(!bytes||length<12||length>24)return false;
  RadioReport47 candidate;memcpy(&candidate.packet,bytes,12);
  if(length>12)memcpy(candidate.extra,bytes+12,length-12);
  if(candidate.size()!=length||candidate.packet.reserved[0]!=kProtocolVersion)return false;
  if(!validReport47(candidate))return false;report=candidate;return true;
}
inline uint32_t reportCrc47(const RadioReport47& report){uint8_t bytes[24];report.bytes(bytes);return profileCrc41(bytes,report.size());}
inline RadioReport47 statsReport47(uint16_t match,int32_t points,uint16_t kills,uint16_t deaths,
                                  uint32_t shots,uint32_t shotRevision,bool known,uint32_t revision,bool creditPending=false){
  RadioReport47 report;report.packet=Packet(kStatsReport47,uint32_t(points)).inSession(match);
  report.packet.term=kills|(uint32_t(deaths)<<16);profileWrite32(report.extra,shots);
  profileWrite32(report.extra+4,shotRevision|(known?0x1000000u:0)|(creditPending?0x2000000u:0));profileWrite32(report.extra+8,revision);return report;
}
inline RadioReport47 creditReport47(uint16_t match,uint8_t shooter,uint32_t counts,int32_t points,uint16_t revision){
  RadioReport47 report;report.packet=Packet(kCreditReport47,counts).inSession(match);report.packet.term=uint32_t(points);
  profileWrite32(report.extra,revision|(uint32_t(shooter)<<16));return report;
}
inline Packet creditAck47(uint8_t victim,const RadioReport47& report){
  const uint32_t tag=profileRead32(report.extra);Packet ack(kCreditAck47,victim|(uint32_t(uint8_t(tag>>16))<<8)|((tag&65535)<<16));
  ack.inSession(report.packet.session());ack.term=reportCrc47(report);return ack;
}
inline RadioReport47 colorReport47(uint8_t id,uint16_t sequence,uint32_t token,uint32_t color,uint32_t boot){
  RadioReport47 report;report.packet=Packet(id,color).inSession(sequence);report.packet.term=token;profileWrite32(report.extra,boot);return report;
}
inline RadioReport47 kitReport47(uint16_t match,uint32_t status,uint32_t details,uint32_t action,
                                uint8_t front,uint8_t back,uint8_t baseHue,uint32_t token,uint32_t boot,
                                uint8_t frontAge=0,uint8_t backAge=0,uint32_t sequence=1){
  RadioReport47 report;report.packet=Packet(kKitReport47,0).inSession(match);
  if((details&~0x07fe7f00u)||action>600000||baseHue%16||front==255||back==255||
     (front&&front==back)||frontAge>12||backAge>12||(!(front)&&(status&256))||(!(back)&&(status&512))||
     uint8_t(status)!=teamHue48(gunStatusTeam48(status))){report.packet.reserved[0]=0;return report;}
  kitBits47(report,0,24,gunStatusTeam48(status)|(((status>>8)&31)<<4)|(((status>>17)&127)<<9)|((status>>24)<<16));
  kitBits47(report,24,17,((details>>8)&127)|(((details>>17)&127)<<7)|(((details>>24)&7)<<14));
  kitBits47(report,41,13,(action+99)/100);kitBits47(report,54,4,baseHue/16);
  kitBits47(report,58,3,(frontAge+1)/2);kitBits47(report,61,3,(backAge+1)/2);
  kitBits47(report,64,32,sequence);kitBits47(report,96,32,token);kitBits47(report,128,32,boot);return report;
}
inline RadioReport47 kitScope47(uint32_t token,uint32_t boot,uint32_t sequence,uint8_t front=0,uint8_t back=0){
  RadioReport47 report;report.packet=Packet(kKitScope47,token);report.packet.term=boot;
  report.packet.inSession(front|(uint16_t(back)<<8));
  profileWrite32(report.extra,sequence);return report;
}
inline RadioReport47 healthReport47(uint32_t diagnostics,uint32_t resources,uint32_t uptime,uint32_t boot,uint8_t target=0){
  RadioReport47 report;report.packet=Packet(kHealthReport47,diagnostics).inSession(target);report.packet.term=resources;
  profileWrite32(report.extra,uptime);profileWrite32(report.extra+4,boot);return report;
}
}
