#pragma once
#include "main_role.h"
namespace lasergame {
constexpr uint8_t kMainProbe=159;
constexpr uint16_t kMainProbeScope=0x4e10,kMainLeaseTag=0x4c10;
constexpr uint8_t kMainMature=1,kMainFrozen=2,kMainExplicit=4;
inline bool mainLeaseTag(uint16_t session){return (session&~uint16_t(7))==kMainLeaseTag;}
// Sleeping followers remain controllable, but cannot become a new Main on loss.
// Apply only to election/probe ticks, not to incoming authority validation.
inline bool mainElectionBlocked(bool frozen,bool standby,uint8_t self,const MainRole& role){return frozen||(standby&&role.id!=self);}
inline bool validMainProbe(const Mac& from,const Packet& packet){
  return isGun(from)&&packet.reserved[0]==kProtocolVersion&&packet.idMessage==kMainProbe&&
    packet.session()==kMainProbeScope&&packet.term&&packet.value&&packet.value<UINT32_MAX;
}
class MainArenaFence {
 public:
  bool active()const{return match!=0;}
  void playing(uint16_t session,uint64_t knownId=0){
    if(!session)return;
    if(!match){match=session;id=knownId;}
    else if(match==session&&!id&&knownId)id=knownId;
  }
  void descriptor(uint64_t gameId,uint16_t session,bool ended){
    if(!gameId||!session)return;
    if(!ended){if(!match||match==session){match=session;id=gameId;}return;}
    // Only a newly accepted current-Main terminal descriptor resolves the
    // observed round. Lost/not-playing reports and expired clocks never do.
    if(match==session&&(!id||id==gameId)){match=0;id=0;}
  }
 private:
  uint64_t id=0;uint16_t match=0;
};
static_assert(sizeof(MainArenaFence)<=16,"Arena fence RAM grew");

// Actual Main application reports, not SDK delivery, renew this lease. A
// returning cached Main listens first; its persisted counter is not a lease.
class MainLease {
 public:
  enum Change:uint8_t {None,Follow,Renew,Activate};
  void begin(MainRole& role,uint32_t now){
    started=seen=holdAt=probeAt=now;term=0;maximum=role.generation;
    owner=flags=copies=0;role.explicitClaim=false;
  }
  bool selfReady(uint8_t self,const MainRole& role)const{
    return (flags&Active)&&owner==self&&role.id==self&&term==role.generation&&!role.dirty;
  }
  uint8_t incumbent(uint32_t now)const{return fresh(now)?owner:0;}
  bool fresh(uint32_t now)const{return (flags&Seen)&&uint32_t(now-seen)<10000;}
  bool held(uint32_t now)const{return (flags&Hold)&&uint32_t(now-holdAt)<180000;}
  uint16_t session(uint8_t self,const MainRole& role,uint32_t now,bool frozen)const{
    if(!selfReady(self,role))return 0;
    return kMainLeaseTag|((flags&Explicit)||uint32_t(now-started)>=2000?kMainMature:0)|
      (frozen?kMainFrozen:0)|((flags&Explicit)&&uint32_t(now-started)<2000?kMainExplicit:0);
  }
  void committed(uint8_t self,const MainRole& role,uint32_t now,bool forced=false){
    maximum=maximum<role.generation?role.generation:maximum;
    if(role.id==self){
      if(!(flags&Active)||owner!=self||forced)started=now;
      owner=self;term=role.generation;seen=now;flags=Active|Seen|(forced?Explicit:0);copies=0;
    }else{owner=role.id;term=role.generation;flags&=~uint8_t(Active|Probe|Explicit);}
  }
  void kit(uint8_t sender,uint32_t now){if((flags&Seen)&&sender==owner)seen=now;}
  Change tick(uint8_t self,MainRole& role,uint32_t now,bool frozen){
    if(!validPlayer(self))return None;
    if(role.explicitClaim){if(role.dirty||frozen)return None;role.explicitClaim=false;committed(self,role,now,true);return Activate;}
    if((flags&Active)&&owner==self&&role.id==self&&!role.dirty)term=role.generation;
    if(selfReady(self,role)){seen=now;
      if(!frozen&&maximum>role.generation&&maximum<UINT32_MAX){role.accept(self,maximum+1);return Renew;}
      return None;
    }
    if(role.id==self&&!role.dirty&&!fresh(now)&&(!owner||owner==self)&&uint32_t(now-started)>=10000&&frozen){committed(self,role,now);return Activate;} // Resume the same pinned Main after reboot, never elect another.
    if(frozen||fresh(now)||(held(now)&&owner&&owner!=self)||role.dirty)return None;
    const uint32_t absent=(flags&Seen)?seen:started;
    if(uint32_t(now-absent)<10000+(role.id==self?0:uint32_t(self-1)*125))return None;
    if(role.id==self&&maximum==role.generation){committed(self,role,now);return Activate;}
    if(maximum==UINT32_MAX)return None;
    role.accept(self,maximum+1);return Renew;
  }
  Change claim(const Mac& from,const Packet& packet,uint8_t self,MainRole& role,uint32_t now,bool frozen){
    if(!isGun(from)||packet.reserved[0]!=kProtocolVersion||packet.idMessage!=MainClaim||
       !validPlayer(uint8_t(packet.value))||packet.value>kPlayers||!packet.term)return None;
    const uint8_t selected=packet.value;const bool tagged=mainLeaseTag(packet.session());
    if(packet.term<UINT32_MAX&&packet.term>maximum)maximum=packet.term;
    if(from!=gunMac(selected)){
      // A current-scope follower may relay an update hold, but never proves
      // Main alive or selects a new owner. Rebooted peers can retain OTA scope.
      if(!fresh(now)&&tagged&&(packet.session()&kMainFrozen)&&selected==role.id&&packet.term==role.generation){flags|=Hold;holdAt=now;}
      if(!frozen&&(flags&Seen)&&from==gunMac(owner)&&selected!=owner&&packet.term>=term){flags&=~uint8_t(Seen|Hold);owner=0;started=now;}
      return None;
    }
    if(selected==role.id&&packet.term==role.generation){
      if(!selfReady(self,role)){owner=selected;term=packet.term;seen=now;flags|=Seen;}
      if(tagged&&(packet.session()&kMainFrozen)){flags|=Hold;holdAt=now;}else flags&=~uint8_t(Hold);
      return None;
    }
    if(packet.term==UINT32_MAX)return None;
    if(frozen){
      // A late-joining cached Main must not reactivate over a proven active
      // incumbent. Record its hold without changing the pinned role/epoch.
      if(!selfReady(self,role)&&!fresh(now)&&tagged&&(packet.session()&kMainFrozen)){
        owner=selected;term=packet.term;seen=now;holdAt=now;flags=Seen|Hold|Probe;copies=0;probeAt=now-250;
      }
      return None;
    }
    if((selected==role.id||((flags&Seen)&&selected==owner))&&packet.term>role.generation){
      role.accept(selected,packet.term);owner=selected;term=packet.term;seen=now;flags=Seen;copies=0;return Follow;
    }
    const bool forced=tagged&&(packet.session()&kMainExplicit)&&role.generation<UINT32_MAX&&packet.term==role.generation+1;
    if(!forced&&held(now)&&selected!=role.id)return None;
    const bool ours=selfReady(self,role),mature=ours&&((flags&Explicit)||uint32_t(now-started)>=2000);
    const bool rivalMature=tagged&&(packet.session()&kMainMature);
    if(!forced&&fresh(now)){
      // Ordinary kit traffic can keep a former Main's follower lease fresh.
      // In the lobby a mature, self-originated newer claim supersedes it;
      // active/OTA fences and held leases were checked above. Same/lower
      // generations and untagged/immature claims still cannot displace it.
      if(!ours&&!(rivalMature&&packet.term>role.generation))return None;
      if(mature&&!rivalMature){if(packet.term>=role.generation){role.accept(self,packet.term+1);return Renew;}return None;}
      if(mature&&rivalMature&&(packet.term<role.generation||(packet.term==role.generation&&selected<=self)))return None;
      if(!mature&&!rivalMature&&tagged&&(packet.term<role.generation||(packet.term==role.generation&&selected<=self)))return None;
    }
    if(role.accept(selected,packet.term)){
      owner=selected;term=packet.term;seen=now;flags=Seen;copies=0;
      if(tagged&&(packet.session()&kMainFrozen)){flags|=Hold;holdAt=now;}
      return Follow;
    }
    // A genuine lower-counter incumbent is preferable to starting a second
    // Main. Ask it to renew beyond our saved counter; do not roll counters back.
    if(!forced){owner=selected;term=packet.term;seen=now;flags=Seen|Probe;copies=0;probeAt=now-250;
      if(tagged&&(packet.session()&kMainFrozen)){flags|=Hold;holdAt=now;}}
    return None;
  }
  Change probe(const Mac& from,const Packet& packet,uint8_t self,MainRole& role,uint32_t now,bool frozen){
    if(!validMainProbe(from,packet)||from==gunMac(self))return None;
    if(packet.value>maximum)maximum=packet.value;
    if(!frozen&&selfReady(self,role)&&packet.value>=role.generation){role.accept(self,packet.value+1);return Renew;}
    (void)now;return None;
  }
  bool nextProbe(uint32_t now,uint32_t boot,bool frozen,Mac& destination,Packet& packet){
    if(frozen||!(flags&Probe)||!owner||!boot||!maximum||maximum==UINT32_MAX)return false;
    if(copies>=3){if(uint32_t(now-probeAt)<5000)return false;copies=0;}
    if(uint32_t(now-probeAt)<250)return false;
    probeAt=now;++copies;destination=gunMac(owner);
    packet=Packet(kMainProbe,maximum);packet.inSession(kMainProbeScope);packet.term=boot;return true;
  }
 private:
  enum:uint8_t {Active=1,Seen=2,Hold=4,Probe=8,Explicit=16};
  uint32_t started=0,seen=0,term=0,maximum=0,holdAt=0,probeAt=0;
  uint8_t owner=0,flags=0,copies=0;
};
static_assert(sizeof(MainLease)<=28,"Main lease exceeded its RAM budget");
} // namespace lasergame
