#pragma once
#include "radio_reports.h"
#include "score_ledger.h"
#include "game_descriptor42.h"
namespace lasergame {
struct ReportRetry47 {
  uint32_t started=0,last=0;uint8_t attempts=0;bool failed=false;
  void begin(uint32_t now){started=now;last=now-150;attempts=0;failed=false;}
  bool due(uint32_t now){
    if(failed){if(!elapsed(now,started,5000))return false;begin(now);}
    if(elapsed(now,started,3000)){failed=true;started=now;return false;}
    if(attempts>=8||!elapsed(now,last,150))return false;
    ++attempts;last=now;return true;
  }
};
class ColorDelivery47 {
 public:
  uint8_t takeFailures(){const auto value=failures;failures=0;return value;}
  void disconnect(uint8_t slot){if(slot<2){entries[slot].known=false;failures&=~uint8_t(1<<slot);}}
  bool next(uint8_t slot,const Mac& target,uint32_t color,uint32_t token,uint32_t boot,
            uint32_t now,RadioReport47& out){
    if(slot>=2||!isTarget(target)||!token||!boot||(color>>24))return false;
    auto& e=entries[slot];
    if(!e.known||e.target!=target||e.color!=color||e.token!=token||e.boot!=boot){
      e.target=target;e.color=color;e.token=token;e.boot=boot;e.known=true;e.acked=false;
      e.sequence=nextSequence();e.retry.begin(now);
    }
    if(e.acked)return false;
    const bool wasFailed=e.retry.failed;
    if(!e.retry.due(now)){if(!wasFailed&&e.retry.failed)failures|=1<<slot;return false;}
    if(wasFailed)e.sequence=nextSequence();
    out=colorReport47(kColorReport47,e.sequence,token,color,boot);return true;
  }
  bool acknowledge(const Mac& from,const RadioReport47& ack){
    if(ack.packet.idMessage!=kColorAck47||!validReport47(ack))return false;
    for(auto& e:entries)if(e.known&&e.target==from&&e.sequence==ack.packet.session()&&
      e.token==ack.packet.term&&e.color==ack.packet.value&&e.boot==profileRead32(ack.extra)){
      e.acked=true;failures&=~uint8_t(1<<(&e-entries));return true;
    }
    return false;
  }
 private:
  struct Entry{Mac target;uint32_t color=0,token=0,boot=0;uint16_t sequence=0;bool known=false,acked=false;ReportRetry47 retry;};
  Entry entries[2];uint16_t sequence=0;uint8_t failures=0;
  uint16_t nextSequence(){if(!++sequence)++sequence;return sequence;}
};
class ColorReceipt47 {
 public:
  void scope(const Mac& source,uint32_t token,bool connected){
    ready=connected;
    if(!connected||source!=owner||token!=pair){owner=source;pair=token;boot=retired=0;sequence=0;}
  }
  bool accept(const Mac& from,const RadioReport47& request,RadioReport47& ack){
    if(!ready||request.packet.idMessage!=kColorReport47||!validReport47(request)||from!=owner||request.packet.term!=pair)return false;
    const uint32_t incoming=profileRead32(request.extra);const uint16_t serial=request.packet.session();
    if(incoming!=boot){if(incoming==retired)return false;retired=boot;boot=incoming;sequence=serial;}
    else {const uint16_t delta=serial-sequence;if(delta>=32768||(!delta&&color!=request.packet.value))return false;sequence=serial;}
    color=request.packet.value;ack=request;ack.packet.idMessage=kColorAck47;return true;
  }
  uint32_t value()const{return color;}
 private:
  Mac owner;uint32_t pair=0,boot=0,retired=0,color=0;uint16_t sequence=0;bool ready=false;
};
class CreditDelivery47 {
 public:
  uint16_t takeFailures(){const auto value=failures;failures=0;return value;}
  void reset(){for(auto& e:entries)e=Entry();round=failures=warned=0;activeSeen=false;activeAt=0;}
  bool maySend(bool playing,uint16_t match,uint32_t now){
    if(round!=match){reset();round=match;}
    if(playing&&match){activeSeen=true;activeAt=now;return true;}
    // Drain final earned credits briefly, not every stale match forever in the lobby.
    return match&&activeSeen&&!elapsed(now,activeAt,12000); // Two bounded bursts, including the cooldown.
  }
  bool pending(const ScoreLedger& ledger,uint8_t self)const{
    // ACK receipts are RAM-only. A reboot or closed send window is not proof
    // that another gun persisted our last earned-credit revision.
    for(uint8_t id=1;id<=kPlayers;++id)if(id!=self){const auto revision=ledger.given(id).revision;
      if(revision&&(round!=ledger.match()||entries[id-1].acked!=revision))return true;
    }
    return false;
  }
  void disconnect(uint8_t shooter){if(shooter>=1&&shooter<=kPlayers){entries[shooter-1]=Entry();failures&=~(uint16_t(1)<<(shooter-1));warned&=~(uint16_t(1)<<(shooter-1));}}
  bool next(uint16_t match,uint8_t shooter,uint32_t counts,int32_t points,uint16_t revision,
            uint32_t now,RadioReport47& out){
    if(!match||shooter<1||shooter>kPlayers||!revision)return false;
    if(round!=match){reset();round=match;}
    auto& e=entries[shooter-1];if(e.revision!=revision){e.revision=revision;e.acked=0;e.retry.begin(now);warned&=~(uint16_t(1)<<(shooter-1));}
    if(e.acked==revision)return false;
    const bool failed=e.retry.failed;
    if(!e.retry.due(now)){const uint16_t bit=uint16_t(1)<<(shooter-1);if(!failed&&e.retry.failed&&!(warned&bit)){failures|=bit;warned|=bit;}return false;}
    out=creditReport47(match,shooter,counts,points,revision);return true;
  }
  bool acknowledge(const Mac& from,const Packet& ack,uint8_t self,const RadioReport47& current){
    const uint32_t tag=profileRead32(current.extra);const uint8_t shooter=tag>>16;const uint16_t revision=tag;
    if(!validReport47(current)||ack.idMessage!=kCreditAck47||ack.reserved[0]!=kProtocolVersion||
       from!=gunMac(shooter)||uint8_t(ack.value)!=self||uint8_t(ack.value>>8)!=shooter||
       uint16_t(ack.value>>16)!=revision||ack.session()!=current.packet.session()||ack.term!=reportCrc47(current))return false;
    if(round!=ack.session()){reset();round=ack.session();}
    auto& e=entries[shooter-1];e.revision=e.acked=revision;failures&=~(uint16_t(1)<<(shooter-1));return true;
  }
 private:
  struct Entry{uint16_t revision=0,acked=0;ReportRetry47 retry;};Entry entries[kPlayers];
  uint32_t activeAt=0;uint16_t round=0,failures=0,warned=0;bool activeSeen=false;
};
inline bool creditScope49(const GameDescriptor42& descriptor,uint8_t sender,uint8_t receiver,
                          uint16_t match,uint16_t peerMatch,bool fresh){
  return fresh&&validPlayer48(sender)&&validPlayer48(receiver)&&sender!=receiver&&
    descriptor.valid()&&descriptor.allTeams&&descriptor.match==match&&peerMatch==match&&
    (descriptor.participants&(uint16_t(1)<<(sender-1)))&&(descriptor.participants&(uint16_t(1)<<(receiver-1)));
}
enum class CreditResult47:uint8_t{Invalid,Duplicate,Changed};
inline CreditResult47 applyCredit47(const Mac& from,uint8_t self,const RadioReport47& report,
                                    Scores& scores,ScoreLedger& ledger){
  const uint8_t victim=from.bytes[5];const uint32_t tag=profileRead32(report.extra);
  if(report.packet.idMessage!=kCreditReport47||!isGun(from)||victim==self||!validReport47(report)||
     uint8_t(tag>>16)!=self||report.packet.session()!=scores.match||ledger.match()!=scores.match)return CreditResult47::Invalid;
  const uint16_t revision=tag,enemy=report.packet.value,friendly=report.packet.value>>16;
  const uint16_t previous=ledger.receivedRevision(victim);
  if(revision<previous||enemy<scores.receivedEnemy[victim-1]||friendly<scores.receivedFriendly[victim-1]||
     (revision==previous&&int32_t(report.packet.term)!=ledger.receivedPoints(victim)))return CreditResult47::Invalid;
  Packet earned(EarnedCredit,report.packet.term);earned.inSession(scores.match);earned.term=revision|(uint32_t(self)<<16);
  if(revision>previous&&!ledger.receive(victim,self,earned))return CreditResult47::Invalid;
  Packet kills(KillCredit,report.packet.value);kills.inSession(scores.match);
  const bool changed=scores.receive(victim,kills)||revision>previous;
  return changed?CreditResult47::Changed:CreditResult47::Duplicate;
}

// Reports are observations, not controls. Retry missing observations in small
// bursts, then cool down; an ACK ends retries without requiring another change.
template<uint8_t Count> class MetadataDelivery47 {
 public:
  uint32_t observerBoot(uint8_t player)const{return player>=1&&player<=kPlayers?peerBoots[player-1]:0;}
  static_assert(Count&&Count<=32,"Metadata report mask exceeded");
  void invalidate(uint8_t slot){if(slot<Count){messages[slot]=0;states[slot]=0;attempts[slot]=0;}}
  void scope(uint16_t mask,uint32_t now){
    mask&=kPeerMask;
    const uint16_t added=mask&~peers;peers=mask;
    for(uint8_t slot=0;slot<Count;++slot){
      const uint16_t waiting=states[slot]&mask;
      states[slot]=waiting;
      if(added&&messages[slot]){states[slot]|=added;attempts[slot]=0;times[slot]=now-kRetryMs47;}
    }
  }
  void reconnect(uint8_t player,uint32_t now,uint32_t boot=0){
    if(player<1||player>kPlayers)return;
    if(boot)peerBoots[player-1]=boot;
    for(uint8_t slot=0;slot<Count;++slot)if(messages[slot]){
      states[slot]|=uint16_t(1)<<(player-1);attempts[slot]=0;times[slot]=now-kRetryMs47;
    }
  }
  bool next(uint8_t slot,const RadioReport47& report,uint32_t now){
    if(slot>=Count)return false;
    const uint32_t crc=reportCrc47(report);
    if(!messages[slot]||crcs[slot]!=crc){messages[slot]=report.packet.idMessage;crcs[slot]=crc;states[slot]=peers;attempts[slot]=0;times[slot]=now-kRetryMs47;}
    const uint16_t waiting=states[slot];uint8_t sent=attempts[slot];
    if(sent&&!waiting)return false;
    if(sent>=kBurst47){if(!elapsed(now,times[slot],kCooldownMs47))return false;sent=0;}
    else if(!elapsed(now,times[slot],kRetryMs47))return false;
    times[slot]=now;attempts[slot]=sent+1;return true;
  }
  bool acknowledge(const Mac& from,const RadioReport47& report,uint32_t boot){
    const auto& ack=report.packet;
    if(!isGun(from)||!validReport47(report)||ack.idMessage!=kMetadataAck47||ack.term!=boot||!boot)return false;
    const uint8_t player=from.bytes[5]-1;const uint16_t bit=uint16_t(1)<<player;
    const uint32_t observerBoot=profileRead32(report.extra);
    if(!(peers&bit)||(peerBoots[player]&&observerBoot!=peerBoots[player]))return false;
    for(uint8_t slot=0;slot<Count;++slot)if(messages[slot]==ack.session()&&crcs[slot]==ack.value&&attempts[slot]){
      // An eligible observer can supply its first nonce if its Kit report was
      // lost. A later fresh Kit reconnect replaces it and re-arms delivery.
      if(!peerBoots[player])peerBoots[player]=observerBoot;
      states[slot]&=~bit;return true;
    }
    return false;
  }
 private:
  static constexpr uint16_t kPeerMask=(uint16_t(1)<<kPlayers)-1;
  static constexpr uint32_t kRetryMs47=250,kCooldownMs47=5000;
  static constexpr uint8_t kBurst47=8;
  // Separate arrays avoid per-entry padding; attempts stay separate so the
  // complete fifteen-player mask cannot overflow or corrupt the retry count.
  uint32_t crcs[Count]={},times[Count]={},peerBoots[kPlayers]={};
  uint16_t states[Count]={},peers=0;uint8_t messages[Count]={},attempts[Count]={};
};
inline RadioReport47 metadataAck47(const RadioReport47& report,uint32_t boot,uint32_t observerBoot){
  RadioReport47 ack;ack.packet=Packet(kMetadataAck47,reportCrc47(report));ack.packet.inSession(report.packet.idMessage);ack.packet.term=boot;
  profileWrite32(ack.extra,observerBoot);return ack;
}

// Read-only discovery retries cannot gate gameplay or hold a command slot.
// Share one paced burst/cooldown across missing gun scopes/Main replies.
class ReportDiscovery47 {
 public:
  void need(uint8_t player,uint32_t now){
    if(player<1||player>kPlayers)return;
    if(!pending)retry.begin(now);
    pending|=uint16_t(1)<<(player-1);
  }
  void received(uint8_t player){if(player>=1&&player<=kPlayers)pending&=~(uint16_t(1)<<(player-1));}
  void clear(){pending=0;}
  bool next(uint32_t now,uint8_t& player){
    if(!pending||!retry.due(now))return false;
    for(uint8_t count=0;count<kPlayers;++count){cursor=(cursor+1)%kPlayers;
      if(pending&(uint16_t(1)<<cursor)){player=cursor+1;return true;}}
    return false;
  }
 private:
  ReportRetry47 retry;uint16_t pending=0;uint8_t cursor=0;
};
}
