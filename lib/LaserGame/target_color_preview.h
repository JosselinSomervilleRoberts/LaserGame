#pragma once
#include "radio_reports.h"
namespace lasergame {
constexpr uint32_t kColorPreviewLifetimeMs=3000;
inline uint8_t colorPreviewOperation(const RadioReport& report){return report.packet.value>>24;}
inline RadioReport colorPreviewReport(uint8_t id,uint8_t operation,uint16_t sequence,
                                      uint32_t token,uint32_t color,uint32_t boot){
  return colorReport(id,sequence,token,(color&0xffffff)|(uint32_t(operation)<<24),boot);
}
// A menu draft is a RAM-only display override. Ordering survives an ordinary
// disconnect; a late Set cannot undo a newer Clear or refresh its expired TTL.
class TargetColorPreview {
 public:
  void scope(const Mac& source,uint32_t token,uint32_t nonce,bool connected,bool lobby){
    if(source!=owner||token!=pair||nonce!=boot){owner=source;pair=token;boot=nonce;sequence=0;lastValue=0;shown=false;}
    ready=connected&&isGun(source)&&token&&nonce;
    canPreview=ready&&lobby;if(!canPreview)shown=false;
  }
  bool accept(const Mac& from,const RadioReport& request,uint32_t applied,uint32_t now,RadioReport& reply){
    if(!ready||from!=owner||request.packet.idMessage!=kColorPreview||!validReport(request)||
       request.packet.term!=pair||profileRead32(request.extra)!=boot)return false;
    const uint8_t operation=colorPreviewOperation(request);const uint16_t serial=request.packet.session();
    if(operation==ColorPreviewSet&&!canPreview)return false;
    const uint16_t delta=serial-sequence;
    if(sequence&&(delta>=32768||(!delta&&lastValue!=request.packet.value)))return false;
    if(!sequence||delta){
      sequence=serial;lastValue=request.packet.value;
      if(operation==ColorPreviewSet){color=request.packet.value&0xffffff;started=now;shown=true;}
      else if(operation==ColorPreviewClear)shown=false;
    }
    reply=request;reply.packet.idMessage=kColorPreviewReply;
    if(operation==ColorPreviewQuery)reply.packet.value=(uint32_t(operation)<<24)|(applied&0xffffff);
    return true;
  }
  bool active(uint32_t now){if(shown&&elapsed(now,started,kColorPreviewLifetimeMs))shown=false;return shown&&canPreview;}
  uint32_t value()const{return color;}
  void clear(){shown=false;}
 private:
  Mac owner;uint32_t pair=0,boot=0,color=0,started=0,lastValue=0;
  uint16_t sequence=0;bool ready=false,canPreview=false,shown=false;
};
}
