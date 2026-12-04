#pragma once
#include <target_color_preview.h>

namespace lasergame {
inline uint8_t nearestLedTeam(const ArenaSettings& arena,uint32_t color,uint8_t preferred){
  color&=0xffffff;
  const uint8_t start=preferred<kTeams?preferred:0;
  // Exact custom colours take precedence; equal colours retain the saved team.
  for(uint8_t n=0;n<kTeams;++n){const uint8_t id=uint8_t((start+n)%kTeams);
    if(arena.team(id)->color()==color)return id;
  }
  if(!color)return start;
  uint8_t source[3]={uint8_t(color>>16),uint8_t(color>>8),uint8_t(color)},maximum=0;
  for(uint8_t channel:source)if(channel>maximum)maximum=channel;
  uint8_t best=start,bestMaximum=0;uint32_t distance=UINT32_MAX;
  // Idle LEDs are deliberately dim. Compare chroma rather than mistake a dim
  // secondary colour (for example yellow) for a brighter primary/orange.
  for(uint8_t n=0;n<kTeams;++n){const uint8_t id=uint8_t((start+n)%kTeams);
    const auto* team=arena.team(id);uint8_t targetMaximum=0;uint32_t value=0;
    for(uint8_t channel:team->rgb)if(channel>targetMaximum)targetMaximum=channel;
    if(!targetMaximum)continue;
    for(uint8_t channel=0;channel<3;++channel){
      const int32_t delta=int32_t(uint32_t(source[channel])*255/maximum)-int32_t(uint32_t(team->rgb[channel])*255/targetMaximum);
      value+=uint32_t(delta*delta);
    }
    // Older catalogues may include the same hue at a muted level (OLIVE vs
    // YELLOW). With no exact match, prefer the full-strength LED choice.
    if(value<distance||(value==distance&&targetMaximum>bestMaximum)){
      distance=value;best=id;bestMaximum=targetMaximum;
    }
  }
  return best;
}
// Two temporary display requests, not a configuration/control transaction.
// Three bounded copies per change; only an open menu renews a Set every second.
class GunTeamPreview {
 public:
  bool running()const{return operation==ColorPreviewQuery||operation==ColorPreviewSet;}
  bool querying()const{return operation==ColorPreviewQuery;}
  bool matches(const Mac (&targets)[2],uint32_t pair,uint32_t nonce)const{
    return token==pair&&boot==nonce&&entries[0].target==targets[0]&&entries[1].target==targets[1];
  }
  void begin(const Mac (&targets)[2],uint32_t pair,uint32_t nonce,uint32_t now){
    token=pair;boot=nonce;currentKnown=false;
    for(uint8_t i=0;i<2;++i)entries[i].target=targets[i];
    request(ColorPreviewQuery,0,now);
  }
  bool takeCurrent(uint32_t& value){if(!currentKnown)return false;value=currentColor;currentKnown=false;return true;}
  bool queryExpired(uint32_t now)const{return querying()&&elapsed(now,requestedAt,750);}
  void set(uint32_t color,uint32_t now){
    if(operation!=ColorPreviewSet||rgb!=color||elapsed(now,requestedAt,1000))request(ColorPreviewSet,color,now);
  }
  void close(uint32_t now){if(running())request(ColorPreviewClear,0,now);}
  bool acknowledge(const Mac& from,const RadioReport& reply){
    if(!operation||reply.packet.idMessage!=kColorPreviewReply||!validReport(reply)||
       reply.packet.session()!=sequence||reply.packet.term!=token||profileRead32(reply.extra)!=boot||
       colorPreviewOperation(reply)!=operation)return false;
    for(auto& entry:entries)if(entry.target==from&&entry.attempts){
      if(operation!=ColorPreviewQuery&&(reply.packet.value&0xffffff)!=rgb)return false;
      entry.acked=true;
      if(operation==ColorPreviewQuery&&!currentKnown){currentColor=reply.packet.value&0xffffff;currentKnown=true;}
      return true;
    }
    return false;
  }
  bool next(uint32_t now,Mac& destination,RadioReport& out){
    if(!operation||!token||!boot)return false;
    if(operation==ColorPreviewClear&&elapsed(now,requestedAt,1000)){operation=0;return false;}
    if(!elapsed(now,lastSend,25))return false;
    for(uint8_t n=0;n<2;++n){const uint8_t i=uint8_t((cursor+n)%2);auto& entry=entries[i];
      if(!isTarget(entry.target)||entry.acked||entry.attempts>=3||!elapsed(now,entry.last,150))continue;
      ++entry.attempts;entry.last=lastSend=now;cursor=uint8_t(1-i);destination=entry.target;
      out=colorPreviewReport(kColorPreview,operation,sequence,token,rgb,boot);return true;
    }
    return false;
  }
 private:
  struct Entry{Mac target;uint32_t last=0;uint8_t attempts=0;bool acked=false;} entries[2];
  uint32_t token=0,boot=0,rgb=0,requestedAt=0,lastSend=0,currentColor=0;
  uint16_t sequence=0;uint8_t operation=0,cursor=0;bool currentKnown=false;
  void request(uint8_t kind,uint32_t color,uint32_t now){
    operation=kind;rgb=color&0xffffff;requestedAt=now;lastSend=now-25;currentKnown=false;
    if(!++sequence)++sequence;
    for(auto& entry:entries){entry.last=now-150;entry.attempts=0;entry.acked=false;}
  }
};
static_assert(sizeof(GunTeamPreview)<=64,"Team previews must stay bounded to two targets");
}
