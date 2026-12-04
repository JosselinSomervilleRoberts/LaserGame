#pragma once
#include "hardware_metadata.h"
#include "protocol.h"
#include "firmware_identity.h"
#include "radio_reports.h"
#include <assert.h>

namespace lasergame {
struct GunData {
  int32_t score=0;
  uint32_t scoreAt=0,statsAt=0,remaining=0,clockAt=0,clockAdminRevision=0,rules=0,rulesAt=0;
  uint32_t actionRemaining=0,actionAt=0,namesRevision=0,teamsRevision=0,rulesRevision=0,defaultsRevision=0;
  uint32_t adminRevision=0,globalRevision=0,shots=0,shotRevision=0,shotsAt=0;
  uint16_t kills=0,deaths=0,rulesMatch=0;
  uint8_t cheats=0,health=0,capacity=0,actionFlags=0,clockEpoch=0;
  bool hasClock:1,hasRules:1,friendlyFire:1,disabled:1,adminPaused:1,globalPaused:1,
       shotsKnown:1,hasAction:1,hasScore:1,hasStats:1,hasRuleMode:1,livesMode:1,creditPending:1;
  constexpr GunData():hasClock(false),hasRules(false),friendlyFire(true),disabled(false),adminPaused(false),
    globalPaused(false),shotsKnown(false),hasAction(false),hasScore(false),hasStats(false),hasRuleMode(false),livesMode(false),creditPending(false){}
};
struct Device {
  // All 48 boards need these observations. Only the fifteen guns own GunData.
  // Explicit encoders preserve wire layouts; no heap is allocated for entries.
  uint32_t status=0,lastSeen=0,statusAt=0,uptime=0;
  uint32_t capabilitiesAt=0,lastFlashToken=0;
  uint32_t onlineSince=0,mainGeneration=0;
  MetadataReceiver metadata;
  GunData* gunData=nullptr;
  uint16_t match=0,heap=0,gap=0,firmware=0,rx=0,drops=0;
  uint16_t diagnosticsAt=0,resourcesAt=0,uptimeAt=0;
  Mac mac;
  uint8_t capabilities=0,protocol=0,mainPlayer=0;
  uint8_t powerRevision[3]={};
  bool seen:1,hasStatus:1,hasDiagnostics:1,hasResources:1,hasUptime:1,
       diagnosticsValid:1,resourcesValid:1,uptimeValid:1;
  Device():seen(false),hasStatus(false),hasDiagnostics(false),hasResources(false),hasUptime(false),
    diagnosticsValid(false),resourcesValid(false),uptimeValid(false){}
  bool lowPower()const{return capabilities&64;}
  bool lowPowerKnown()const{return capabilities&128;}
  void setLowPower(bool on,bool known=true){capabilities=(capabilities&63)|(on?64:0)|(known?128:0);}
  uint32_t powerTicket()const{return uint32_t(powerRevision[0])|(uint32_t(powerRevision[1])<<8)|(uint32_t(powerRevision[2])<<16);}
  void setPowerTicket(uint32_t ticket){for(uint8_t i=0;i<3;++i)powerRevision[i]=uint8_t(ticket>>(i*8));}
  bool observePower(uint32_t value){
    const uint32_t ticket=value>>8;const bool on=value&1;
    // An unconfirmed Main request is intent, not a physical power receipt.
    // Only a verified equal-ticket receipt can contradict this report.
    if(uint8_t(value)>1||(on&&!ticket)||ticket<powerTicket()||
       (ticket==powerTicket()&&ticket&&lowPowerKnown()&&(on!=lowPower())))return false;
    setPowerTicket(ticket);setLowPower(on);return true;
  }
  bool testMode()const{return capabilities&32;}
  void setTestMode(bool on){capabilities=uint8_t((capabilities&~32u)|(on?32:0));}
  GunData& gun(){assert(gunData);return *gunData;}
  const GunData& gun()const{static constexpr GunData empty;return gunData?*gunData:empty;}
  bool readyForMain(uint8_t main,uint32_t generation,uint32_t now)const{
    return online(now)&&elapsed(now,onlineSince,2000)&&
      (!mainGeneration||(mainPlayer==main&&mainGeneration==generation));
  }
  bool online(uint32_t now)const{return seen&&!elapsed(now,lastSeen,lowPower()?10000:4000);}
  bool statusFresh(uint32_t now)const{return hasStatus&&!elapsed(now,statusAt,lowPower()?10000:4000);}
  void expireMeasurements(uint32_t now){
    // Expire before presence refresh: a long offline gap must not alias the
    // compact clock. Known values/uptime ordering survive measurement expiry.
    if(!seen||elapsed(now,lastSeen,12000)){diagnosticsValid=resourcesValid=uptimeValid=false;return;}
    if(diagnosticsValid&&uint16_t(uint16_t(now)-diagnosticsAt)>=12000)diagnosticsValid=false;
    if(resourcesValid&&uint16_t(uint16_t(now)-resourcesAt)>=12000)resourcesValid=false;
    if(uptimeValid&&uint16_t(uint16_t(now)-uptimeAt)>=12000)uptimeValid=false;
  }
  bool scoreKnown()const{return match&&gun().hasScore&&gun().hasStats;}
  bool scoreFresh(uint32_t now)const{return scoreKnown()&&statusFresh(now)&&
    !elapsed(now,gun().scoreAt,4000)&&!elapsed(now,gun().statsAt,4000);}
};
enum class MeasurementKind { Diagnostics, Resources, Uptime };
// Console-local report scopes, separate from the fixed 40-device registry.
struct ReportState {
  uint32_t kitBoot[kPlayers]={},retiredKitBoot[kPlayers]={};
  uint32_t kitToken[kPlayers]={},kitSequence[kPlayers]={},kitScopeSequence[kPlayers]={};
  uint8_t kitTargets[kPlayers][2]={};
  uint32_t healthBoot[48]={},retiredHealthBoot[48]={};
};
class Fleet {
 public:
  static constexpr uint8_t kCapacity = 48;
  Device devices[kCapacity];
  GunData guns[kPlayers];
  GunBuildIdentity builds[kPlayers];
  GunBuildIdentity targetBuild;  // One selected target probe, not a 254-entry cache.
  uint8_t buildTargetId = 0;
  uint32_t dropped = 0;
  uint64_t testKnownMask=0;
  uint32_t statsRevision[kPlayers]={};
  Fleet()=default;
  Fleet(const Fleet& other){*this=other;}
  Fleet(Fleet&& other):Fleet(static_cast<const Fleet&>(other)){}
  Fleet& operator=(Fleet&& other){return *this=static_cast<const Fleet&>(other);}
  Fleet& operator=(const Fleet& other){
    if(this==&other)return *this;
    for(uint8_t slot=0;slot<kCapacity;++slot)devices[slot]=other.devices[slot];
    for(uint8_t slot=0;slot<kPlayers;++slot){guns[slot]=other.guns[slot];builds[slot]=other.builds[slot];statsRevision[slot]=other.statsRevision[slot];}
    targetBuild=other.targetBuild;buildTargetId=other.buildTargetId;dropped=other.dropped;testKnownMask=other.testKnownMask;
    for(auto& device:devices)device.gunData=isGun(device.mac)?&guns[device.mac.bytes[5]-1]:nullptr;
    return *this;
  }
  uint32_t reportBoot(const ReportState& state,const Mac& from)const{
    if(isGun(from))return state.kitBoot[from.bytes[5]-1];
    const auto* entry=find(from);return entry?state.healthBoot[entry-devices]:0;
  }
  bool measurementFresh(const ReportState& state,const Device& device,MeasurementKind kind,uint32_t now)const{
    const uint16_t at=kind==MeasurementKind::Diagnostics?device.diagnosticsAt:
      kind==MeasurementKind::Resources?device.resourcesAt:device.uptimeAt;
    const bool valid=kind==MeasurementKind::Diagnostics?device.diagnosticsValid:
      kind==MeasurementKind::Resources?device.resourcesValid:device.uptimeValid;
    return valid&&device.statusFresh(now)&&!elapsed(now,device.lastSeen,12000)&&
      uint16_t(uint16_t(now)-at)<(state.healthBoot[&device-devices]?12000:4000);
  }
  bool capabilitiesFresh(const ReportState& state,const Device& device,uint32_t now)const{
    return device.statusFresh(now)&&(reportBoot(state,device.mac)||!elapsed(now,device.capabilitiesAt,4000));
  }
  bool rulesFresh(const ReportState& state,const Device& device,uint32_t now)const{
    return device.gun().hasRules&&device.gun().rulesMatch==device.match&&device.statusFresh(now)&&
      (reportBoot(state,device.mac)||!elapsed(now,device.gun().rulesAt,4000));
  }
  bool receiveKitScope(const Mac& from,const RadioReport& report,ReportState& state){
    if(!isGun(from)||report.packet.idMessage!=kKitScope||!validReport(report))return false;
    const uint8_t index=from.bytes[5]-1;const uint32_t boot=report.packet.term,token=report.packet.value,sequence=profileRead32(report.extra);
    const uint8_t front=report.packet.session(),back=report.packet.session()>>8;
    const bool newBoot=boot!=state.kitBoot[index];
    if(boot==state.retiredKitBoot[index])return false;
    if(boot==state.kitBoot[index]){
      const bool same=token==state.kitToken[index]&&front==state.kitTargets[index][0]&&back==state.kitTargets[index][1];
      if(!newerReport(sequence,state.kitScopeSequence[index]))return same; // Duplicate ACK only; no freshness/order reset.
    }else{
      state.retiredKitBoot[index]=state.kitBoot[index];state.kitBoot[index]=boot;
      builds[index]=GunBuildIdentity();
      auto* previous=find(from);if(previous){previous->gun().hasScore=previous->gun().hasStats=previous->gun().hasClock=previous->gun().hasRules=false;
        previous->capabilities=0;previous->mainPlayer=0;previous->mainGeneration=0;previous->firmware=0;previous->setPowerTicket(0);
        testKnownMask&=~(uint64_t(1)<<uint8_t(previous-devices));
        previous->gun().namesRevision=previous->gun().teamsRevision=previous->gun().rulesRevision=previous->gun().defaultsRevision=0;}
    }
    if(newBoot||!state.kitSequence[index]||newerReport(sequence,state.kitSequence[index]))state.kitSequence[index]=sequence;
    state.kitScopeSequence[index]=sequence;state.kitToken[index]=token;
    state.kitTargets[index][0]=front;state.kitTargets[index][1]=back;
    return true;
  }
  bool targetMetadataSource(const Mac& from,const RadioReport& report,uint32_t now,
                              const ReportState& state,Mac& source,Packet& inner)const{
    if(!isGun(from)||report.packet.idMessage!=kTargetMetadata||!validReport(report))return false;
    const uint8_t index=from.bytes[5]-1,target=report.packet.session();
    if(report.packet.term!=state.kitBoot[index]||report.packet.value!=state.kitToken[index])return false;
    const auto* owner=find(from);if(!owner||!owner->statusFresh(now))return false;
    bool linked=false;for(uint8_t slot=0;slot<2;++slot)
      if(state.kitTargets[index][slot]==target&&(owner->status&(uint32_t(256)<<slot)))linked=true;
    if(!linked)return false;
    source=from;source.bytes[4]=0x50;source.bytes[5]=target;
    const auto* device=find(source);if(!device||!device->statusFresh(now)||uint8_t(device->status>>16)!=index+1)return false;
    memcpy(&inner,report.extra,12);return true;
  }
  bool receiveKit(const Mac& from,const RadioReport& report,uint32_t now,ReportState& state){
    auto& kitTargets=state.kitTargets;
    if(!isGun(from)||report.packet.idMessage!=kKitReport||!validReport(report))return false;
    const uint8_t player=from.bytes[5],index=player-1;const uint32_t kit=kitData(report),sequence=kitSequence(report),status=kitStatus(report);
    const uint8_t ids[2]={kitTargets[index][0],kitTargets[index][1]};
    if(kitBoot(report)!=state.kitBoot[index]||kitToken(report)!=state.kitToken[index]||
       ((status&256)&&!ids[0])||((status&512)&&!ids[1])||
       !newerReport(sequence,state.kitSequence[index]))return false;
    state.kitSequence[index]=sequence;
    receive(from,Packet(Telemetry,status).inSession(report.packet.session()),now,true);
    Packet details(GunDetails,kitDetails(report));details.inSession(report.packet.session());details.term=kitAction(report);
    receive(from,details,now);
    for(uint8_t slot=0;slot<2;++slot){
      kitTargets[player-1][slot]=ids[slot];
      if(!ids[slot]||!(status&(uint32_t(256)<<slot)))continue;
      Mac target=from;target.bytes[4]=0x50;target.bytes[5]=ids[slot];
      const auto* previous=find(target);
      const uint32_t age=((kit>>(24+slot*4))&15)*250;
      if(previous&&(previous->testMode()||(previous->lowPowerKnown()&&previous->lowPower())))continue;
      // A sleeping owner can retain links for eight seconds, but the packed
      // age saturates at three. Unknown standby must not turn that ambiguous
      // old reply into fresh target presence.
      if(previous&&previous->lowPower()&&!previous->lowPowerKnown()&&age>=kTimeoutMs)continue;
      if(previous&&previous->statusFresh(now)&&uint8_t(previous->status>>16)!=player){
        const auto* owner=find(gunMac(uint8_t(previous->status>>16)));
        if(owner&&owner->statusFresh(now)&&(owner->status&(previous->status&512?512:256)))continue;
      }
      const uint32_t status=((kit>>16)&15)*16|256|(uint32_t(slot)<<9)|1024|2048|(uint32_t(player)<<16)|
        (previous?(previous->status&0xff008000u):0);
      receive(target,Packet(Telemetry,status).inSession(report.packet.session()),now);
      auto* device=find(target);if(device){
        device->lastSeen=device->statusAt=now-age;}
    }
    return true;
  }
  bool receiveHealth(const Mac& from,const RadioReport& report,uint32_t now,ReportState& state){
    auto& kitBoot=state.kitBoot;auto& kitTargets=state.kitTargets;auto& healthBoot=state.healthBoot;
    if(report.packet.idMessage!=kHealthReport||!validReport(report)||(!isGun(from)&&!isTarget(from)))return false;
    Mac source=from;
    if(report.packet.session()){
      if(!isGun(from))return false;
      const uint8_t player=from.bytes[5],target=report.packet.session();const auto* owner=find(from);
      if(!owner||!owner->statusFresh(now))return false;
      bool linked=false;for(uint8_t slot=0;slot<2;++slot)
        if(kitTargets[player-1][slot]==target&&(owner->status&(uint32_t(256)<<slot)))linked=true;
      if(!linked||profileRead32(report.extra+8)!=kitBoot[player-1])return false;
      source.bytes[4]=0x50;source.bytes[5]=target;
    }
    auto* entry=find(source);if(!entry||!entry->statusFresh(now))return false;
    if(report.packet.session()&&uint8_t(entry->status>>16)!=from.bytes[5])return false;
    auto& boot=healthBoot[entry-devices];const uint32_t incomingBoot=profileRead32(report.extra+4);
    auto& retired=state.retiredHealthBoot[entry-devices];const uint32_t uptime=profileRead32(report.extra);
    if(isGun(source)&&kitBoot[source.bytes[5]-1]&&incomingBoot!=kitBoot[source.bytes[5]-1])return false;
    if(incomingBoot==retired)return false;
    // Compare source uptime on the original millis scale so a delayed pre-wrap
    // sample cannot replace a post-wrap sample. Duplicate samples do not age anew.
    if(boot==incomingBoot&&entry->hasUptime&&!newerReport(uptime*1000,entry->uptime*1000))return false;
    if(boot&&boot!=incomingBoot){retired=boot;entry->hasUptime=false;
      // A gun's new kit scope already invalidated its previous boot metadata.
      // The first later health sample must not erase freshly ACKed firmware or
      // a verified build again. Targets/legacy guns still learn boots here.
      if(!isGun(source)||!kitBoot[source.bytes[5]-1]){
        entry->capabilities=0;entry->mainPlayer=0;entry->mainGeneration=0;entry->firmware=0;entry->setPowerTicket(0);
        testKnownMask&=~(uint64_t(1)<<uint8_t(entry-devices));
        if(isGun(source))builds[source.bytes[5]-1]=GunBuildIdentity();else if(source.bytes[5]==buildTargetId)targetBuild=GunBuildIdentity();}}
    boot=incomingBoot;entry->expireMeasurements(now);
    // Measurements are not presence proof and never keep a dead board online.
    entry->rx=uint16_t(report.packet.value);entry->drops=report.packet.value>>16;
    entry->heap=uint16_t(report.packet.term);entry->gap=report.packet.term>>16;
    if(entry->hasUptime&&uptime<entry->uptime){
      if(isGun(source))builds[source.bytes[5]-1]=GunBuildIdentity();
      else if(source.bytes[5]==buildTargetId)targetBuild=GunBuildIdentity();
    }
    entry->uptime=uptime;entry->hasDiagnostics=entry->hasResources=entry->hasUptime=true;
    entry->diagnosticsValid=entry->resourcesValid=entry->uptimeValid=true;
    entry->diagnosticsAt=entry->resourcesAt=entry->uptimeAt=uint16_t(now);return true;
  }
  bool receiveStats(const Mac& from,const RadioReport& report,uint32_t now){
    if(!isGun(from)||report.packet.idMessage!=kStatsReport||!validReport(report))return false;
    auto* d=find(from);if(!d||!d->hasStatus||d->match!=report.packet.session())return false;
    const uint32_t revision=profileRead32(report.extra+8),shots=profileRead32(report.extra),tag=profileRead32(report.extra+4);
    auto& previous=statsRevision[from.bytes[5]-1];
    if(revision<previous||(!d->gun().hasStats&&previous&&revision==previous))return false;
    if(d->gun().hasScore&&d->gun().hasStats&&revision==previous&&
      (d->gun().score!=int32_t(report.packet.value)||d->gun().kills!=uint16_t(report.packet.term)||
       d->gun().deaths!=uint16_t(report.packet.term>>16)||d->gun().shots!=shots||d->gun().shotRevision!=(tag&0xffffff)||d->gun().shotsKnown!=bool(tag&0x1000000)))return false;
    // A settled proof at the same event revision is durable; an older pending
    // duplicate cannot undo it. A new event revision can become pending again.
    d->gun().creditPending=revision==previous&&d->gun().hasStats?
      d->gun().creditPending&&bool(tag&0x2000000):bool(tag&0x2000000);
    previous=revision;d->gun().score=int32_t(report.packet.value);d->gun().kills=report.packet.term;d->gun().deaths=report.packet.term>>16;
    d->gun().shots=shots;d->gun().shotRevision=tag&0xffffff;d->gun().shotsKnown=tag&0x1000000;
    d->gun().hasScore=d->gun().hasStats=true;d->gun().scoreAt=d->gun().statsAt=d->gun().shotsAt=now;return true;
  }
  Device* find(const Mac& mac) {
    for (auto& device : devices)
      if (device.seen && device.mac == mac) return &device;
    return nullptr;
  }
  bool creditPending49(uint16_t match,uint16_t participants)const{
    for(const auto& d:devices)if(isGun(d.mac)&&d.match==match&&
       (participants&(uint16_t(1)<<(d.mac.bytes[5]-1)))&&d.gun().hasStats&&d.gun().creditPending)return true;
    return false;
  }
  const Device* find(const Mac& mac) const {
    for (const auto& device : devices)
      if (device.seen && device.mac == mac) return &device;
    return nullptr;
  }
  void receive(const Mac& from, const Packet& packet, uint32_t now,bool currentGunStatus=false) {
    if(packet.idMessage==ScorePoints||packet.idMessage==ScoreStats||packet.idMessage==ShotsReport)return;
    if(packet.idMessage==BuildIdentity) {
      if((!isGun(from)&&!(isTarget(from)&&from.bytes[5]==buildTargetId))||packet.reserved[0]!=kProtocolVersion||!packet.session())return;
      const auto* entry=find(from);
      const uint64_t fingerprint=uint64_t(packet.value)|(uint64_t(packet.term)<<32);
      auto& build=isGun(from)?builds[from.bytes[5]-1]:targetBuild;
      if(!entry||!entry->statusFresh(now)||!build.pending||packet.session()!=build.nonce||
          elapsed(now,build.probeAt,3000)||entry->firmware!=build.firmware||!fingerprint)return;
      build.fingerprint=fingerprint;build.at=now;build.pending=false;
      return; // Build metadata cannot keep an otherwise dead device online.
    }
    const bool details = packet.idMessage == GunDetails || packet.idMessage == NamesRevision ||
                         packet.idMessage == TeamsRevision || packet.idMessage == RuleRevision ||
                         packet.idMessage == DefaultsRevision ||
                         packet.idMessage == FactoryBegin || packet.idMessage == FactoryEnd ||
                         packet.idMessage == ShotsReport || packet.idMessage == StateReport;
    if ((!isGun(from) && !isTarget(from)) || packet.idMessage < Telemetry ||
        (packet.idMessage > Firmware && packet.idMessage != RulesStatus && !details) ||
        packet.idMessage == KillCredit)
      return;
    if (packet.idMessage == Telemetry) {
      if (isGun(from)) {
        const auto* known=find(from);currentGunStatus=currentGunStatus||(known&&known->firmware>=408);
        if ((currentGunStatus?((packet.value>>17)&127):((packet.value>>16)&255))>99)return;
      } else {
        const uint8_t idleHue=uint8_t(packet.value>>24);
        if((uint8_t(packet.value)%16)||((packet.value>>16)&255)>kPlayers||
           ((packet.value&(1u<<15))?idleHue%16:idleHue!=0)||
           ((packet.value&(1u<<14))&&!(packet.value&(1u<<13))))return;
      }
    } else if (packet.reserved[0] != kProtocolVersion)
      return;
    Device* entry = find(from);
    if(entry){
      if(packet.idMessage==Capabilities&&packet.term&&entry->mainGeneration&&
         (packet.term<entry->mainGeneration||(packet.term==entry->mainGeneration&&packet.session()<entry->mainPlayer)))return;
      if(isGun(from)&&((packet.idMessage==NamesRevision&&packet.value<entry->gun().namesRevision)||
         (packet.idMessage==TeamsRevision&&packet.value<entry->gun().teamsRevision)||
         (packet.idMessage==RuleRevision&&packet.value<entry->gun().rulesRevision)||
         (packet.idMessage==DefaultsRevision&&packet.value<entry->gun().defaultsRevision)))return;
    }
    if (!entry)
      for (auto& candidate : devices)
        if (!candidate.seen) {
          entry = &candidate;
          break;
        }
    if (!entry) {
      ++dropped;
      return;
    }
    entry->expireMeasurements(now);
    if (!entry->online(now)) entry->onlineSince = now;
    entry->mac = from;
    entry->gunData=isGun(from)?&guns[from.bytes[5]-1]:nullptr;
    entry->lastSeen = now;
    entry->seen = true;
    switch (packet.idMessage) {
      case Telemetry:
        if (entry->match != packet.session()) {
          if(isGun(from)){
            statsRevision[from.bytes[5]-1]=0;
            entry->gun().hasScore = entry->gun().hasStats = entry->gun().hasClock = entry->gun().hasAction = false;
            entry->gun().shotsKnown = false;
            entry->gun().shotRevision = entry->gun().adminRevision = entry->gun().globalRevision = 0;
          }
        }
        entry->match = packet.session();
        entry->protocol = packet.reserved[0];
        // Normalize older discovery/OTA reports to the current status layout.
        // Live kits already pass currentGunStatus; no legacy gameplay decoder.
        entry->status = isGun(from)&&!currentGunStatus?
          (packet.value&0xff00ffffu)|(((packet.value>>16)&127)<<17):packet.value;
        entry->statusAt = now;
        entry->hasStatus = true;
        if(isTarget(from)&&(packet.value&(1u<<12))&&!entry->lowPowerKnown()&&!entry->powerTicket())entry->setLowPower(true,false);
        break;
      case Diagnostics:
        entry->rx = packet.value & 65535;
        entry->drops = packet.value >> 16;
        entry->hasDiagnostics = entry->diagnosticsValid = true;
        entry->diagnosticsAt = uint16_t(now);
        break;
      case Resources:
        entry->heap = packet.value & 65535;
        entry->gap = packet.value >> 16;
        entry->hasResources = entry->resourcesValid = true;
        entry->resourcesAt = uint16_t(now);
        break;
      case Uptime:
        if(entry->hasUptime&&packet.value<entry->uptime){if(isGun(from))builds[from.bytes[5]-1]=GunBuildIdentity();else if(from.bytes[5]==buildTargetId)targetBuild=GunBuildIdentity();}
        entry->uptime = packet.value;
        entry->hasUptime = entry->uptimeValid = true;
        entry->uptimeAt = uint16_t(now);
        break;
      case Capabilities:
        if (packet.value <= 31) {
          entry->capabilities = (entry->capabilities&224)|uint8_t(packet.value);
          entry->capabilitiesAt = now;
        }
        if (packet.session() >= 1 && packet.session() <= kPlayers && packet.term) {
          entry->mainPlayer = packet.session();
          entry->mainGeneration = packet.term;
        }
        break;
      case Firmware:
        if (packet.value <= 65535) {
          if(entry->firmware!=packet.value){if(isGun(from))builds[from.bytes[5]-1]=GunBuildIdentity();else if(from.bytes[5]==buildTargetId)targetBuild=GunBuildIdentity();}
          entry->firmware = packet.value;
        }
        break;
      case GunDetails:
        if (!isGun(from) || !entry->hasStatus || packet.session() != entry->match ||
            ((packet.value >> 24) & ~7u) ||
            (entry->firmware >= 402 ? uint8_t(packet.value) != 0 : uint8_t(packet.value) > 9) ||
            uint8_t(packet.value >> 8) < 1 || uint8_t(packet.value >> 8) > 99 ||
            (uint8_t(packet.value >> 16) & ~uint8_t(entry->firmware >= 402 ? 0xfe : 0x1e)) ||
            packet.term > 600000)
          break;
        entry->gun().health = packet.value & 255;
        entry->gun().capacity = (packet.value >> 8) & 255;
        entry->gun().actionFlags = (packet.value >> 16) & 255;
        entry->gun().cheats = packet.value >> 24;
        entry->gun().disabled = entry->gun().actionFlags & 32;
        entry->gun().adminPaused = entry->gun().actionFlags & 64;
        entry->gun().actionRemaining = packet.term;
        entry->gun().hasAction = true;
        entry->gun().actionAt = now;
        break;
      case NamesRevision:
        if (isGun(from) && packet.value) entry->gun().namesRevision = packet.value;
        break;
      case TeamsRevision:
        if (isGun(from) && packet.value) entry->gun().teamsRevision = packet.value;
        break;
      case RuleRevision:
        if (isGun(from) && packet.value) entry->gun().rulesRevision = packet.value;
        break;
      case DefaultsRevision:
        if (isGun(from) && packet.value) entry->gun().defaultsRevision = packet.value;
        break;
      case FactoryBegin:
      case FactoryEnd:
        entry->metadata.receive(from, packet, now);
        break;
      case StateReport: {
        if (!isGun(from) || !entry->hasStatus || packet.session() != entry->match) break;
        const uint32_t local = packet.value >> 8, global = packet.term >> 8;
        if (!local || !global || !(packet.value&128)||!(packet.term&128)||(packet.value & ~0xffffff83u) || (packet.term & ~0xffffff81u))
          break;
        if (local >= entry->gun().adminRevision) {
          entry->gun().adminRevision = local;
          entry->gun().disabled = packet.value & 1;
          entry->gun().adminPaused = packet.value & 2;
        }
        if (global >= entry->gun().globalRevision) {
          entry->gun().globalRevision = global;
          entry->gun().globalPaused = packet.term & 1;
        }
        break;
      }
      case RulesStatus:
        if (isGun(from) && !(packet.term & ~uint32_t(0xff07))) {
          entry->gun().rules = packet.value;
          entry->gun().hasRules = true;
          entry->gun().friendlyFire = bool(packet.term & 1);
          entry->gun().hasRuleMode = packet.term & 4;
          entry->gun().livesMode = packet.term & 2;
          entry->gun().rulesMatch = packet.session();
          entry->gun().rulesAt = now;
        }
        break;
      case RoundClock:
        if (isGun(from) && packet.session() == entry->match && packet.value <= 255UL * 60000) {
          if (entry->firmware >= 402) {
            const uint32_t revision = packet.term >> 8;
            const uint8_t epoch = packet.term;
            if (!revision || !epoch || revision < entry->gun().globalRevision ||
                (entry->gun().hasClock && revision == entry->gun().clockAdminRevision &&
                 epoch < entry->gun().clockEpoch))
              break;
            entry->gun().clockAdminRevision = revision;
          }
          entry->gun().remaining = packet.value;
          entry->gun().clockAt = now;
          entry->gun().hasClock = true;
          entry->gun().clockEpoch =
              entry->firmware >= 401 && uint8_t(packet.term) ? uint8_t(packet.term) : 0;
        }
        break;
      default:
        break;
    }
  }
  bool canControl(const Mac& mac, uint32_t now, bool start) {
    Device* device = find(mac);
    return isGun(mac) && device && device->online(now) && device->statusFresh(now) &&
           device->protocol == kProtocolVersion && (!start || ((device->status & 0x300) == 0x300));
  }
  uint16_t runningMatch(uint32_t now) const {
    for (const auto& device : devices)
      if (isGun(device.mac) && device.statusFresh(now) && (device.status & (1 << 10)) &&
          device.match)
        return device.match;
    return 0;
  }
  bool anyPlaying(uint32_t now) const {
    for (const auto& device : devices)
      if (isGun(device.mac) && device.statusFresh(now) && (device.status & (1 << 10))) return true;
    return false;
  }
};
inline bool parsePlayer(const char* text, uint8_t& player) {
  if (!text || text[0] < '1' || text[0] > '9' || text[1] != '\0') return false;
  player = text[0] - '0';
  return true;
}
}  // namespace lasergame
