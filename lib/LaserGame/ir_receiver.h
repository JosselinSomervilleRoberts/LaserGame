#pragma once
#include <IRrecv.h>
#include <ir_NEC.h>
#include "ir14.h"

namespace lasergame {
// These readers operate only on one immutable fresh capture. Modes 1/2 estimate
// bounded demodulator mark excess; mode 2 may erase two ambiguous spaces, never
// stack erasure recovery with hard-bit repair. Pairing uses only standard timing.
inline bool readIrFrame49(IRrecv& receiver,const decode_results& capture,uint16_t& value,
                          uint16_t& erasures,uint8_t mode=0){
  if (capture.overflow || capture.repeat || !capture.rawbuf) return false;
  const uint16_t required = kStartOffset + 2 + kIrBits44 * 2 + 1;
  if (capture.rawlen < required || capture.rawlen > required+1 || mode>3) return false;
  uint16_t offset = kStartOffset;
  const uint8_t tolerance=receiver.getTolerance();
  if (!receiver.matchMark(capture.rawbuf[offset++], kNecHdrMark,tolerance,0) ||
      !receiver.matchSpace(capture.rawbuf[offset++], kNecHdrSpace,tolerance,0)) return false;
  int32_t excess=0;
  if(mode==1||mode==2){
    uint16_t marks[kIrBits44+1];
    for(uint8_t i=0;i<=kIrBits44;++i){const uint32_t duration=uint32_t(capture.rawbuf[offset+i*2])*kRawTick;
      if(duration<250||duration>1000)return false;
      marks[i]=uint16_t(duration);}
    for(uint8_t i=1;i<=kIrBits44;++i){const uint16_t mark=marks[i];uint8_t j=i;
      while(j&&marks[j-1]>mark){marks[j]=marks[j-1];--j;}marks[j]=mark;}
    excess=int32_t(marks[kIrBits44/2])-kNecBitMark;
    if(excess < -160||excess>160)return false;
  }
  const uint32_t mark=kNecBitMark+excess,zero=kNecZeroSpace-excess,one=kNecOneSpace-excess;
  value=erasures=0;uint8_t uncertain=0;
  for (uint8_t bit = 0; bit < kIrBits44; ++bit) {
    if (!receiver.matchMark(capture.rawbuf[offset++], mark,tolerance,0)) return false;
    const uint16_t space = capture.rawbuf[offset++];
    const bool isOne=receiver.matchSpace(space,one,tolerance,0),isZero=receiver.matchSpace(space,zero,tolerance,0);
    if(isOne&&isZero)return false;
    if(!isOne&&!isZero){const uint32_t duration=uint32_t(space)*kRawTick;
      if(mode!=2||++uncertain>2||duration<zero*(100-tolerance)/100||duration>one*(100+tolerance)/100)return false;
      erasures|=uint16_t(1)<<(kIrBits44-1-bit);
    }
    value=(value<<1)|isOne;
  }
  if (!receiver.matchMark(capture.rawbuf[offset++], mark,tolerance,0)) return false;
  // The capture timeout may omit the final gap. If present, require a clean
  // NEC minimum gap (and not another data space).
  const uint32_t minimumGap = 15000u * (100u - receiver.getTolerance()) / 100u;
  if (offset < capture.rawlen && uint32_t(capture.rawbuf[offset]) * kRawTick < minimumGap)
    return false;
  return true;
}
inline bool decodeShotErasures49(uint16_t value,uint16_t erasures,Shot& shot,bool repair){
  if(value>=(1u<<kIrBits44)||erasures>=(1u<<kIrBits44))return false;
  if(!erasures){Shot candidate;if(!decodeIr14(value,candidate,repair)||!candidate.weapon)return false;shot=candidate;return true;}
  uint8_t positions[2],count=0;
  for(uint8_t bit=0;bit<kIrBits44;++bit)if(erasures&(uint16_t(1)<<bit)){if(count==2)return false;positions[count++]=bit;}
  bool found=false;uint16_t chosen=0;Shot result;
  for(uint8_t choice=0;choice<(1u<<count);++choice){uint16_t candidate=value&~erasures;
    for(uint8_t i=0;i<count;++i)if(choice&(1u<<i))candidate|=uint16_t(1)<<positions[i];
    Shot decoded;if(!decodeIr14Strict(candidate,decoded)||!decoded.weapon)continue;
    if(found&&chosen!=candidate)return false;
    found=true;chosen=candidate;result=decoded;
  }
  if(found)shot=result;
  return found;
}
inline bool decodeIrCapture44(IRrecv& receiver,const decode_results& capture,
                              Shot& shot,uint32_t& canonical,bool repair=false,uint8_t mode=0){
  if(mode>3)return false;
  uint16_t value=0,erasures=0;Shot candidate;
  bool valid=readIrFrame49(receiver,capture,value,erasures)&&decodeIr14(value,candidate,repair);
  if(!valid&&(mode==1||mode==2))valid=readIrFrame49(receiver,capture,value,erasures,mode)&&decodeShotErasures49(value,erasures,candidate,repair);
  if(!valid)return false;
  shot=candidate;
  canonical = encodeShot(shot.player, shot.weapon, shot.role, shot.team, shot.channel, 0);
  return canonical != 0;
}
inline bool unsafeIrShape49(IRrecv& receiver,const decode_results& capture,uint16_t& frame,uint8_t mode=0){
  uint16_t erasures=0;
  return readIrFrame49(receiver,capture,frame,erasures,mode)&&frame&&!(frame&0x2000)&&!(erasures&0x2000);
}
class UnsafeIrConfirm49 {
 public:
  void reset(){known=false;}
  bool accept(uint16_t frame,uint8_t owner,uint32_t token,uint16_t match,uint32_t now,bool confirm){
    if(!frame||!validPlayer48(owner)||!token||!match){reset();return false;}
    if(!confirm){reset();return true;}
    const uint32_t age=now-at;
    if(known&&word==frame&&player==owner&&pair==token&&round==match&&age>=40&&age<=200){reset();return true;}
    known=true;word=frame;player=owner;pair=token;round=match;at=now;return false;
  }
 private:
  uint32_t at=0,pair=0;uint16_t word=0,round=0;uint8_t player=0;bool known=false;
};
static_assert(sizeof(UnsafeIrConfirm49)==16,"IR confirmation must remain bounded to 16 target bytes");
}  // namespace lasergame
