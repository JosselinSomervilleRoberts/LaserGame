#pragma once
#include "game_profile.h"
namespace lasergame {
constexpr uint8_t kStatsReport=145,kCreditReport=146,kCreditAck=147,
                  kColorReport=148,kColorAck=149,kHealthReport=151,
                  kMetadataAck=152,kTargetMetadata=153,kMetadataRequest=154,kKitScope=155,kSetupReport=156,
                  kHomeOta=170,kColorPreview=171,kColorPreviewReply=172;
enum ColorPreviewOperation:uint8_t{ColorPreviewSet=1,ColorPreviewClear=2,ColorPreviewQuery=3};
constexpr size_t kRadioExtraBytes=12,kRadioMaxBytes=24;
inline int8_t metadataSlot(uint8_t id);
inline bool ownMetadata(uint8_t id){const int8_t slot=metadataSlot(id);return slot>=0&&slot<12;}
struct RadioReport {
  Packet packet;uint8_t extra[kRadioExtraBytes]={};
  size_t size()const{if(ownMetadata(packet.idMessage)&&extra[0]+uint32_t(extra[1])+extra[2]+extra[3])return packet.idMessage==RulesStatus?20:16;
    return packet.idMessage==kStatsReport||packet.idMessage==kKitReport||packet.idMessage==kHealthReport||packet.idMessage==kTargetMetadata||packet.idMessage==kHomeOta?24:
    packet.idMessage==kCreditReport||packet.idMessage==kColorReport||packet.idMessage==kColorAck||packet.idMessage==kColorPreview||packet.idMessage==kColorPreviewReply||packet.idMessage==kMetadataAck||packet.idMessage==kKitScope||packet.idMessage==kSetupReport?16:12;}
  void bytes(uint8_t (&out)[24])const{memcpy(out,&packet,12);memcpy(out+12,extra,12);}
};
inline bool extendedReport(uint8_t id){return ownMetadata(id)||id==kStatsReport||id==kCreditReport||id==kColorReport||id==kColorAck||id==kColorPreview||id==kColorPreviewReply||id==kKitReport||id==kHealthReport||id==kTargetMetadata||id==kMetadataAck||id==kKitScope||id==kSetupReport||id==kHomeOta;}
// 160 payload bits: status24, details17, action13, hue4, reply ages6,
// sequence32, token32 and boot32. Only monitor countdown/ages are rounded up;
// gameplay timers, signed scores and clocks retain their independent formats.
inline uint32_t kitBits(const RadioReport& report,uint8_t offset,uint8_t count){
  uint32_t value=0;
  for(uint8_t bit=0;bit<count;++bit){const uint8_t at=offset+bit,byte=at/8;
    const uint8_t data=byte<8?reinterpret_cast<const uint8_t*>(&report.packet)[4+byte]:report.extra[byte-8];
    value|=uint32_t((data>>(at%8))&1)<<bit;}
  return value;
}
inline void kitBits(RadioReport& report,uint8_t offset,uint8_t count,uint32_t value){
  for(uint8_t bit=0;bit<count;++bit){const uint8_t at=offset+bit,byte=at/8;
    auto& data=byte<8?reinterpret_cast<uint8_t*>(&report.packet)[4+byte]:report.extra[byte-8];
    data=(data&~uint8_t(1<<(at%8)))|uint8_t(((value>>bit)&1)<<(at%8));}
}
inline uint32_t kitStatus(const RadioReport& report){
  const uint32_t value=kitBits(report,0,24),team=value&15;
  return teamHue(team)|(((value>>4)&31)<<8)|(team<<13)|(((value>>9)&127)<<17)|((value>>16)<<24);
}
inline uint32_t kitDetails(const RadioReport& report){
  const uint32_t value=kitBits(report,24,17);return ((value&127)<<8)|(((value>>7)&127)<<17)|((value>>14)<<24);
}
inline uint32_t kitAction(const RadioReport& report){return kitBits(report,41,13)*100;}
inline uint32_t kitData(const RadioReport& report){
  return (kitBits(report,54,4)<<16)|(kitBits(report,58,3)*2<<24)|(kitBits(report,61,3)*2<<28);
}
inline uint32_t kitSequence(const RadioReport& report){return kitBits(report,64,32);}
inline uint32_t kitToken(const RadioReport& report){return kitBits(report,96,32);}
inline uint32_t kitBoot(const RadioReport& report){return kitBits(report,128,32);}
inline bool newerReport(uint32_t sequence,uint32_t previous){return sequence!=previous&&uint32_t(sequence-previous)<0x80000000u;}
inline int8_t metadataSlot(uint8_t id){
  switch(id){case Capabilities:return 0;case Firmware:return 1;case RulesStatus:return 2;
    case FlashResult:return 3;case MainClaim:return 4;case NamesRevision:return 5;case TeamsRevision:return 6;
    case RuleRevision:return 7;case StateReport:return 8;case FactoryBegin:return 9;
    case FactoryEnd:return 10;case DefaultsRevision:return 11;case kKitScope:return 12;default:return -1;}
}
inline int8_t targetMetadataSlot(uint8_t id){
  switch(id){case Capabilities:return 0;case Firmware:return 1;case FlashResult:return 2;
    case FactoryBegin:return 3;case FactoryEnd:return 4;default:return -1;}
}
inline bool validReport(const RadioReport& report){
  const auto& p=report.packet;if(p.reserved[0]!=kProtocolVersion)return false;
  if(p.idMessage==kHomeOta){const uint8_t a=report.extra[0],b=report.extra[1];const uint32_t size=profileRead32(report.extra+4);
    return p.value&&p.value<=0xffffff&&p.term&&p.session()&&
      (a==10||(a==172&&b>=16&&b<=31)||(a==192&&b==168&&report.extra[2]!=4))&&
      size>=4096&&size<=900000&&profileRead16(report.extra+8)>=413&&profileRead16(report.extra+10)==kRelayStoppedAssertion;}
  if(ownMetadata(p.idMessage)){
    if(p.idMessage==RulesStatus&&(p.term&~0xff07u))return false;
    return !profileRead32(report.extra)||p.idMessage!=RulesStatus||profileRead32(report.extra+4);
  }
  if(p.idMessage==kSetupReport)return (p.value&0x80000000u)&&!(p.value&0x7ff00000u)&&p.term&&p.session()==uint16_t(profileRead32(report.extra));
  if(p.idMessage==kKitScope){const uint8_t front=p.session(),back=p.session()>>8;
    return front!=255&&back!=255&&(!front||!back||front!=back)&&p.term&&profileRead32(report.extra);}
  if(p.idMessage==kMetadataAck)return p.session()&&p.session()<=255&&p.term&&profileRead32(report.extra);
  if(p.idMessage==kTargetMetadata){Packet inner;memcpy(&inner,report.extra,12);
    return p.session()>=1&&p.session()<=254&&p.value&&p.term&&inner.reserved[0]==kProtocolVersion&&
      (inner.idMessage==Capabilities||inner.idMessage==Firmware||inner.idMessage==FlashResult||
       inner.idMessage==FactoryBegin||inner.idMessage==FactoryEnd);}
  if(p.idMessage==kKitReport){
    const uint32_t kit=kitData(report),details=kitDetails(report),status=kitStatus(report);
    return uint8_t(kit>>24)%16<=12&&uint8_t(kit>>28)<=12&&
      ((status>>17)&127)<=99&&uint8_t(details>>8)>=1&&uint8_t(details>>8)<=99&&
      kitAction(report)<=600000&&kitSequence(report)&&kitBoot(report)&&(!(status&0x300)||kitToken(report));
  }
  if(p.idMessage==kHealthReport)return profileRead32(report.extra)<=UINT32_MAX/1000&&profileRead32(report.extra+4)&&
    (p.session()==0||(p.session()>=1&&p.session()<=254))&&
    (p.session()?bool(profileRead32(report.extra+8)):!profileRead32(report.extra+8));
  if(p.idMessage==kStatsReport)return !(profileRead32(report.extra+4)&~0x3ffffffu)&&
    (profileRead32(report.extra+4)&0xffffff)&&profileRead32(report.extra+8);
  if(p.idMessage==kCreditReport){const uint32_t tag=profileRead32(report.extra);
    return p.session()&&(tag&65535)&&validPlayer(uint8_t(tag>>16))&&!(tag>>24);}
  if(p.idMessage==kColorReport||p.idMessage==kColorAck)
    return p.session()&&p.term&&!(p.value>>24)&&profileRead32(report.extra);
  if(p.idMessage==kColorPreview||p.idMessage==kColorPreviewReply){
    const uint8_t operation=p.value>>24;
    return p.session()&&p.term&&profileRead32(report.extra)&&operation>=ColorPreviewSet&&operation<=ColorPreviewQuery&&
      (p.idMessage==kColorPreviewReply||operation==ColorPreviewSet||!(p.value&0xffffff));
  }
  return !extendedReport(p.idMessage);
}
inline bool decodeReport(const uint8_t* bytes,size_t length,RadioReport& report){
  if(!bytes||length<12||length>24)return false;
  RadioReport candidate;memcpy(&candidate.packet,bytes,12);
  if(length>12)memcpy(candidate.extra,bytes+12,length-12);
  if(candidate.size()!=length||candidate.packet.reserved[0]!=kProtocolVersion)return false;
  if(!validReport(candidate))return false;report=candidate;return true;
}
inline uint32_t reportCrc(const RadioReport& report){uint8_t bytes[24];report.bytes(bytes);return profileCrc(bytes,report.size());}
inline RadioReport statsReport(uint16_t match,int32_t points,uint16_t kills,uint16_t deaths,
                                  uint32_t shots,uint32_t shotRevision,bool known,uint32_t revision,bool creditPending=false){
  RadioReport report;report.packet=Packet(kStatsReport,uint32_t(points)).inSession(match);
  report.packet.term=kills|(uint32_t(deaths)<<16);profileWrite32(report.extra,shots);
  profileWrite32(report.extra+4,shotRevision|(known?0x1000000u:0)|(creditPending?0x2000000u:0));profileWrite32(report.extra+8,revision);return report;
}
inline RadioReport creditReport(uint16_t match,uint8_t shooter,uint32_t counts,int32_t points,uint16_t revision){
  RadioReport report;report.packet=Packet(kCreditReport,counts).inSession(match);report.packet.term=uint32_t(points);
  profileWrite32(report.extra,revision|(uint32_t(shooter)<<16));return report;
}
inline Packet creditAck(uint8_t victim,const RadioReport& report){
  const uint32_t tag=profileRead32(report.extra);Packet ack(kCreditAck,victim|(uint32_t(uint8_t(tag>>16))<<8)|((tag&65535)<<16));
  ack.inSession(report.packet.session());ack.term=reportCrc(report);return ack;
}
inline RadioReport colorReport(uint8_t id,uint16_t sequence,uint32_t token,uint32_t color,uint32_t boot){
  RadioReport report;report.packet=Packet(id,color).inSession(sequence);report.packet.term=token;profileWrite32(report.extra,boot);return report;
}
inline RadioReport kitReport(uint16_t match,uint32_t status,uint32_t details,uint32_t action,
                                uint8_t front,uint8_t back,uint8_t baseHue,uint32_t token,uint32_t boot,
                                uint8_t frontAge=0,uint8_t backAge=0,uint32_t sequence=1){
  RadioReport report;report.packet=Packet(kKitReport,0).inSession(match);
  if((details&~0x07fe7f00u)||action>600000||baseHue%16||front==255||back==255||
     (front&&front==back)||frontAge>12||backAge>12||(!(front)&&(status&256))||(!(back)&&(status&512))||
     uint8_t(status)!=teamHue(gunStatusTeam(status))){report.packet.reserved[0]=0;return report;}
  kitBits(report,0,24,gunStatusTeam(status)|(((status>>8)&31)<<4)|(((status>>17)&127)<<9)|((status>>24)<<16));
  kitBits(report,24,17,((details>>8)&127)|(((details>>17)&127)<<7)|(((details>>24)&7)<<14));
  kitBits(report,41,13,(action+99)/100);kitBits(report,54,4,baseHue/16);
  kitBits(report,58,3,(frontAge+1)/2);kitBits(report,61,3,(backAge+1)/2);
  kitBits(report,64,32,sequence);kitBits(report,96,32,token);kitBits(report,128,32,boot);return report;
}
inline RadioReport kitScope(uint32_t token,uint32_t boot,uint32_t sequence,uint8_t front=0,uint8_t back=0){
  RadioReport report;report.packet=Packet(kKitScope,token);report.packet.term=boot;
  report.packet.inSession(front|(uint16_t(back)<<8));
  profileWrite32(report.extra,sequence);return report;
}
inline RadioReport healthReport(uint32_t diagnostics,uint32_t resources,uint32_t uptime,uint32_t boot,uint8_t target=0){
  RadioReport report;report.packet=Packet(kHealthReport,diagnostics).inSession(target);report.packet.term=resources;
  profileWrite32(report.extra,uptime);profileWrite32(report.extra+4,boot);return report;
}
}
