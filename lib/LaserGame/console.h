#pragma once
#include <ESPAsyncWebServer.h>
#include "installed_image.h"
#include <StreamString.h>
#include <lwip/etharp.h>

#include <new>
#include <memory>
#include <utility>

#include "access_point.h"
#include "command_forward.h"
#include "commands.h"
#include "control_wire.h"
#include "deferred_response.h"
#include "device_config.h"
#include "fleet.h"
#include "game_profile.h"
#include "game_descriptor42.h"
#include "game_validation.h"
#include "http_access.h"
#include "image_cache.h"
#include "home_ota.h"
#include "main_lease410.h"
#include "local_api.h"
#include "main_role.h"
#include "kit_control49.h"
#include "test_mode411.h"
#include "monitor_wire.h"
#include "radio.h"
#include "relay_receiver.h"
#include "settings_wire.h"
#include "start_job.h"
#include "snapshot_response.h"
#include "retained_response.h"
#include "update_mode.h"

namespace lasergame {
struct RadioEvent {
  Mac from;
  uint32_t at = 0, value = 0;
  uint8_t id = 0;
  uint16_t match = 0;
  uint32_t term = 0;
};
struct ApiResult {
  uint16_t status;
  String body;
};
struct CommandResult41 {
  uint16_t status;
  AckCode41 code;
  uint32_t revision;
};
class RelayImageResponse : public RetainedResponse {
 public:
  using FailureCallback=void(*)(void*,uint32_t);
  using CurrentCallback=bool(*)(void*,uint32_t);
  void bindJob(void* owner,uint32_t token,FailureCallback failed,CurrentCallback current){
    context=owner;job=token;onFailure=failed;isCurrent=current;
  }
  RelayImageResponse(File image, uint32_t bytes, uint32_t& sent) : file(image), progress(sent) {
    _code = 200;
    _contentType = "application/octet-stream";
    _contentLength = bytes;
    _sendContentLength = true;
    _chunked = false;
  }
  RelayImageResponse(uint32_t bytes,uint32_t& sent):progress(sent),fromFlash(true) {
    _code=200;_contentType="application/octet-stream";_contentLength=bytes;
    _sendContentLength=true;_chunked=false;
  }
  bool _sourceValid() const override { return (!isCurrent||isCurrent(context,job))&&!failed&&_contentLength>=4096&&_contentLength<=900000&&(fromFlash||bool(file)||offset==_contentLength); }
  void responseFailed() override {file.close();if(onFailure)onFailure(context,job);}
  size_t _fillBuffer(uint8_t* buffer, size_t capacity) override {
    size_t count;
    if(fromFlash) {
      count=min(min(capacity,size_t(1024)),_contentLength-offset);
      if(count&&(!buffer||!ESP.flashRead(offset,buffer,count))){failed=true;return 0;}
      offset+=count;
    }else{
      count=file.read(buffer,min(min(capacity,size_t(1024)),_contentLength-offset));
      offset+=count;
      // The retained/TCP buffers own these bytes now. Do not retain LittleFS's
      // file/cache allocation while waiting for the final write or TCP ACK.
      if(offset==_contentLength)file.close();
    }
    return count;
  }
  void bodyAccepted(size_t count) override {if(!isCurrent||isCurrent(context,job))progress+=count;}

 private:
  File file;
  uint32_t& progress;
  uint32_t offset=0;bool fromFlash=false,failed=false;
  void* context=nullptr;uint32_t job=0;FailureCallback onFailure=nullptr;CurrentCallback isCurrent=nullptr;
};
class Console {
 public:
  ArenaSettings arena;
  GameDescriptor42 descriptor42;
  StartJob44 startJob44;
  uint16_t startRejected44 = 0;
  bool (*descriptorAction42)(bool start, uint16_t match, uint16_t participantMask) = nullptr;
  bool (*reserveTicket43)(uint32_t minimum,uint32_t& ticket)=nullptr;
  SetupState43 setup43;uint8_t setupMain43=0;uint32_t setupGeneration43=0;
  bool policyMigrated43=false;
  LowPowerState410 power410;
  TestModeController411 test411;
  AckCode41 (*testApply411)(const Packet&) = nullptr;
  uint32_t testBroadcastAt411=0,testScopeGeneration411=0;
  uint8_t testScopeMain411=0;bool testExit411=false;
  void syncTestScope411(){
    if(testScopeMain411==role.id&&testScopeGeneration411==role.generation)return;
    testScopeMain411=role.id;testScopeGeneration411=role.generation;fleet.testKnownMask411=0;
    for(auto& device:fleet.devices)device.setTestMode(false);
    test411.pending=0;test411.mode.stop();testBroadcastAt411=0;
  }
  bool testExitNeeded411(uint32_t now)const{
    if(!test411.mode.state.valid||test411.mode.state.on())return true;
    for(uint8_t slot=0;slot<Fleet::kCapacity;++slot){const auto& device=fleet.devices[slot];
      if(device.online(now)&&device.firmware>=411&&
         (!(fleet.testKnownMask411&(uint64_t(1)<<slot))||device.testMode()))return true;
    }
    return false;
  }
  CommandResult41 beginTestTransition411(uint8_t flags,uint32_t now){
    syncTestScope411();
    if(selfId!=role.id||!mainOwnershipReady410)return {409,AckNotMain41,0};
    if(!testFlagsValid411(flags)||!testApply411||!test411.mode.state.valid)return {500,AckStorage41,0};
    const bool on=flags&1;
    if(on&&((mainChangeBlocked410&&mainChangeBlocked410())||fleet.anyPlaying(now)||
       (descriptor42.valid()&&!descriptor42.ended)||startJob44.active()||setupBusy43()))return {409,AckBusy41,0};
    uint64_t selected=0;uint32_t minimum=test411.mode.state.ticket;
    for(uint8_t slot=0;slot<Fleet::kCapacity;++slot){const auto& device=fleet.devices[slot];if(!device.online(now))continue;
      if(on&&(device.firmware<411||!device.statusFresh(now)||!fleet.capabilitiesFresh47(reporting47,device,now)))return {409,AckUpgrade41,0};
      if(device.firmware<411)continue;
      selected|=uint64_t(1)<<slot;
      if(device.powerTicket411()>minimum)minimum=device.powerTicket411();
      if(isGun(device.mac)&&device.gun().adminRevision>minimum)minimum=device.gun().adminRevision;
    }
    uint32_t ticket=0;if(!reserveTicket43||!reserveTicket43(minimum,ticket)||!ticket||ticket>0xffffff)return {500,AckStorage41,0};
    TestModeState411 next;next.main=role.id;next.generation=role.generation;next.ticket=ticket;next.flags=flags;
    const auto code=testApply411(next.packet());if(code!=AckOk41)return {uint16_t(code==AckStorage41?500:409),code,0};
    // A new global intent invalidates old mode proof, not board presence.
    fleet.testKnownMask411=0;test411.begin(next,selected,now);testBroadcastAt411=now-3000;
    const auto* self=fleet.find(host);if(self){const uint8_t slot=uint8_t(self-fleet.devices);
      test411.pending&=~(uint64_t(1)<<slot);fleet.devices[slot].setTestMode(on);fleet.testKnownMask411|=uint64_t(1)<<slot;}
    return {200,AckOk41,ticket};
  }
  void serviceTestMode411(uint32_t now){
    syncTestScope411();
    if(selfId!=role.id||!mainOwnershipReady410||!radioForCommands41||!radioForCommands41->ready||
       cache.busy()||relayBusy()||!test411.mode.state.valid)return;
    auto& state=test411.mode.state;
    // Rebind inherited intent once after an idle election. A real round always
    // wins over stale cached testing; neither operation is replayed on a timer.
    const bool game=(descriptor42.valid()&&!descriptor42.ended)||fleet.anyPlaying(now)||startJob44.active();
    if(!commandPending41()&&(state.main!=role.id||state.generation!=role.generation||!state.ticket)){
      const uint8_t flags=state.on()&&!game?testFlags411(arena.rules(),true):0;
      const auto result=beginTestTransition411(flags,now);if(result.status!=200)return;
    }else if(!commandPending41()&&state.on()&&game){
      const auto result=beginTestTransition411(0,now);if(result.status!=200)return;
    }else if(!commandPending41()&&state.on()&&uint8_t(state.flags&~kTestWake411)!=testFlags411(arena.rules(),true)){
      const auto result=beginTestTransition411(testFlags411(arena.rules(),true),now);if(result.status!=200)return;
    }else if(state.on()&&!test411.mode.accepted&&state.main==role.id&&state.generation==role.generation&&!game){
      if(testApply411(state.packet())!=AckOk41)return;
    }
    if(state.main!=role.id||state.generation!=role.generation||!state.ticket)return;
    if(test411.pending&&!test411.done(now)){
      test411.tick(now,[this](uint8_t slot,Packet packet){radioForCommands41->send(fleet.devices[slot].mac,packet);});return;
    }
    if(!elapsed(now,testBroadcastAt411,3000))return;
    bool needed=state.on();for(uint8_t slot=0;slot<Fleet::kCapacity&&!needed;++slot){const auto& d=fleet.devices[slot];
      needed=d.online(now)&&d.firmware>=411&&(!(fleet.testKnownMask411&(uint64_t(1)<<slot))||d.testMode());}
    if(needed){testBroadcastAt411=now;radioForCommands41->broadcast(state.packet());}
  }
  uint64_t powerPending410=0;
  uint32_t powerExpected410=0;
  uint32_t powerScopeGeneration411=0;uint8_t powerScopeMain411=0;
  void syncPowerScope411(){
    if(powerScopeMain411==role.id&&powerScopeGeneration411==role.generation)return;
    powerScopeMain411=role.id;powerScopeGeneration411=role.generation;powerPending410=0;
    for(auto& device:fleet.devices){device.setPowerTicket411(0);device.setLowPower(device.lowPower(),false);}
  }
  bool pendingSelfJobCommit43=false;uint32_t pendingSelfToken43=0,pendingSelfGeneration43=0;
  SetupState43 currentSetup43(uint32_t now)const{
    if(setupMain43!=role.id||setupGeneration43!=role.generation||(selfId!=role.id&&elapsed(now,setup43.at,4000)))return SetupState43();return setup43;
  }
  bool setupBusy43()const{const auto state=currentSetup43(millis());return state.known&&state.busy;}
  uint32_t globalRevision42=1;
  bool globalKnown42=false,globalPaused42=false;
  String homeSsid42()const{const String name=WiFi.status()==WL_CONNECTED?WiFi.SSID():String();uint8_t length=0;return name.length()<=32&&monitorErrorLength(name.c_str(),length)?name:String();}
  String arenaSsid42()const{const auto mode=WiFi.getMode();const String name=mode==WIFI_AP||mode==WIFI_AP_STA?WiFi.softAPSSID():String();uint8_t length=0;return name.length()<=32&&monitorErrorLength(name.c_str(),length)?name:String();}
  CommandResult41 (*commandHandler41)(const ControlView41&) = nullptr;
  void (*commandError41)(AckCode41) = nullptr;
  void serviceCommand41(uint32_t now) {
    commandReceiver41.authority(role.id, role.generation);
    commandReceiver41.tick(now);
    if (commandOwner41 && !commandResponse41 && !commandExecuting41 &&
        elapsed(now, commandStarted41, 3000))
      cancelCommand41();
    if (!commandPending41()) return;
    if(selfId==role.id&&!mainOwnershipReady410){finishCommand41({409,AckUnavailable41,0},now);return;}
    if(elapsed(now,commandStarted41,commandDeadline41)){finishCommand41({504,AckTimeout41,0},now);return;}
    if (commandMain41 != role.id || commandTerm41 != role.generation) {
      if(commandHandoff49()&&role.id==commandBytes41[9]&&role.generation==commandTerm41+1)return; // Wait for the selected gun's own proof, not a forwarded claim.
      finishCommand41({409, AckNotMain41, 0}, now);
      return;
    }
    if (!radioForCommands41 || !radioForCommands41->ready) {
      finishCommand41({503, AckUnavailable41, 0}, now);
      return;
    }
    if (cache.busy() || relayBusy() || pendingHttpWrite || httpWriteRunning || pendingBlobRequest) {
      finishCommand41({409, AckBusy41, 0}, now);
      return;
    }
    if (commandIssued41) {
      if(testExit411||commandTest411()){
        serviceTestMode411(now);
        if(!test411.done(now))return;
        const auto code=test411.result(now);
        // Old/direct callers must not receive their original mutation after
        // a compound wait exceeded its normal budget. Modern UI exits testing
        // first, then submits a fresh Start/reset/power request.
        if(testExit411&&code==AckOk41){testExit411=false;finishCommand41({409,AckBusy41,test411.mode.state.ticket},now);return;}
        finishCommand41({uint16_t(code==AckOk41?200:code==AckStorage41?500:504),code,test411.mode.state.ticket},now);return;
      }
      if(commandPower410()&&selfId==commandMain41){
        if(!powerPending410){finishCommand41({200,AckOk41,resetValue49>>8},now);return;}
        if(elapsed(now,resetAt49,25)){
            const uint8_t index=resetCopies49++%Fleet::kCapacity;resetAt49=now;
            if(powerPending410&(uint64_t(1)<<index)){
            Packet packet(kLowPowerCommand410,resetValue49);packet.term=commandTerm41;packet.inSession(kLowPowerScope410);
            radioForCommands41->send(fleet.devices[index].mac,packet);}
        }
        return;
      }
      if(handoffDescriptor49){
        if(!descriptor42.valid()||!descriptor42.ended||mainHandoffProof49(descriptor42,arena)!=resetValue49){finishCommand41({409,AckConflict41,0},now);return;}
        const uint32_t interval=resetCopies49%4?25:250;
        if(resetCopies49<16&&elapsed(now,resetAt49,interval)){
          Packet packet;if(descriptorPacket42(descriptor42,resetCopies49%4,commandTerm41,packet))radioForCommands41->send(gunMac(commandDestination41),packet);
          resetAt49=now;++resetCopies49;
        }
        return;
      }
      if((commandReset49()||commandColour411())&&selfId==commandMain41){
        if(resetCopies49<8&&elapsed(now,resetAt49,250)){
          const bool colour=commandColour411();
          Packet packet(colour?kTargetColourCommand411:kKitReset49,resetValue49);packet.term=commandTerm41;packet.inSession(colour?kTargetColourScope411:kKitResetScope49);
          radioForCommands41->send(colour?kitControlMac49(2,commandBytes41[21]):kitControlMac49(commandBytes41[21],commandBytes41[22]),packet);
          resetAt49=now;++resetCopies49;
        }
        return;
      }
      Packet packet;
      if (commandSender41.next(now, packet))
        radioForCommands41->send(gunMac(commandDestination41), packet);
      return;
    }
    if (!commandResponse41 && !commandLocal41 && !commandForwarded41) return;
    ControlView41 command;
    if (!decodeControl48(commandBytes41, commandSize41, command)) {
      finishCommand41({400, AckInvalid41, 0}, now);
      return;
    }
    if(command.expectedMain!=role.id||command.expectedMainTerm!=role.generation){finishCommand41({409,AckNotMain41,0},now);return;}
    commandRequest41 = command.request;
    if (selfId != commandMain41) {
      commandDestination41 = commandMain41;
      if (!commandSender41.begin(commandBytes41, commandSize41, commandDestination41, commandTerm41,
                                 now, 6000)) {
        finishCommand41({400, AckInvalid41, 0}, now);
        return;
      }
      commandIssued41 = true;
      return;
    }
    if(command.operation==TestMode411){
      if(command.expectedRevision){finishCommand41({409,AckConflict41,0},now);return;}
      const uint8_t flags=command.payload[0]?uint8_t(testFlags411(arena.rules(),true)|kTestWake411):0;
      const auto result=beginTestTransition411(flags,now);if(result.status!=200){finishCommand41(result,now);return;}
      commandIssued41=true;commandStarted41=now;commandDeadline41=kTestTransactionMs411;return;
    }
    const bool globalPower=command.operation==LowPower410&&command.size==1;
    const bool startAction=command.operation==MatchAction41&&command.payload[0]==1;
    const bool exclusive=command.operation==ResetDevice49||command.operation==SelectMain49||startAction||globalPower;
    bool needsExit=globalPower?test411.mode.state.on():testExitNeeded411(now);
    if(globalPower&&!needsExit)for(uint8_t slot=0;slot<Fleet::kCapacity;++slot){const auto& d=fleet.devices[slot];
      if(d.statusFresh(now)&&(fleet.testKnownMask411&(uint64_t(1)<<slot))&&d.testMode()){needsExit=true;break;}}
    if(exclusive&&needsExit){
      const auto result=beginTestTransition411(0,now);if(result.status!=200){finishCommand41(result,now);return;}
      testExit411=true;commandIssued41=true;commandStarted41=now;commandDeadline41=kTestTransactionMs411+100;return;
    }
    if(command.operation==LowPower410){
      if(command.expectedRevision||fleet.anyPlaying(now)||(descriptor42.valid()&&!descriptor42.ended)||startJob44.active()||setupBusy43()){
        finishCommand41({409,AckBusy41,0},now);return;
      }
      const uint8_t requester=commandForwarded41?commandRequester41:selfId;const uint32_t crc=controlRead32(commandBytes41+commandSize41-4);
      const auto* previous=commandHistory41.find(requester,command.request,now);
      if(previous){finishCommand41(previous->crc==crc?CommandResult41{previous->status,AckCode41(previous->code),previous->revision}:CommandResult41{409,AckConflict41,0},now);return;}
      syncPowerScope411();uint64_t selected=0;uint32_t minimum=0;
      const bool targeted=command.size==3,enabled=command.payload[command.size-1];
      const uint8_t kind=targeted?command.payload[0]:0,id=targeted?command.payload[1]:0;
      const Mac primary=targeted?kitControlMac49(kind,id):Mac();
      const auto* requested=targeted?fleet.find(primary):nullptr;
      if(targeted&&(!requested||!requested->statusFresh(now))){finishCommand41({409,AckUnavailable41,0},now);return;}
      for(uint8_t index=0;index<Fleet::kCapacity;++index){const auto& device=fleet.devices[index];if(!device.online(now))continue;
        bool included=!targeted||device.mac==primary;
        if(targeted&&kind==1&&isTarget(device.mac)&&requested){
          const auto& ids=reporting47.kitTargets47[id-1];
          const bool front=ids[0]==device.mac.bytes[5]&&(requested->status&256),back=ids[1]==device.mac.bytes[5]&&(requested->status&512);
          included=(front||back)&&device.firmware>=410&&device.statusFresh(now)&&fleet.capabilitiesFresh47(reporting47,device,now)&&
            device.readyForMain(role.id,role.generation,now)&&((device.status>>16)&255)==id&&(device.status&256)&&(device.status&2048);
        }
        if(!included)continue;
        if(device.firmware<(kind==3?412:410)){if(!targeted||(kind==1&&isTarget(device.mac)))continue;finishCommand41({409,AckUpgrade41,0},now);return;}
        if(!device.statusFresh(now)||!fleet.capabilitiesFresh47(reporting47,device,now)){finishCommand41({409,AckUpgrade41,0},now);return;}
        if(!device.readyForMain(role.id,role.generation,now)){finishCommand41({409,AckBusy41,0},now);return;}
        selected|=uint64_t(1)<<index;minimum=max(minimum,device.powerTicket411());if(isGun(device.mac)&&device.gun().adminRevision>minimum)minimum=device.gun().adminRevision;
      }
      uint32_t ticket=0;if(!selected||!reserveTicket43||!reserveTicket43(minimum,ticket)||!ticket||ticket>0xffffff){finishCommand41({500,AckStorage41,0},now);return;}
      auto* self=fleet.find(host);const uint64_t selfBit=self?uint64_t(1)<<uint8_t(self-fleet.devices):0;
      if(selected&selfBit){
        ControlView41 applied=command;applied.expectedRevision=ticket;commandExecuting41=true;
        const auto result=commandHandler41?commandHandler41(applied):CommandResult41{503,AckUnavailable41,0};commandExecuting41=false;
        if(result.status!=200){finishCommand41(result,now);return;}
      }
      resetValue49=(ticket<<8)|uint32_t(enabled);powerExpected410=resetValue49;
      for(uint8_t index=0;index<Fleet::kCapacity;++index)if(selected&(uint64_t(1)<<index)){
        fleet.devices[index].setPowerTicket411(ticket);fleet.devices[index].setLowPower(enabled,false);
      }
      if(selected&selfBit)self->observePower411(resetValue49);
      powerPending410=selected&~selfBit;resetAt49=now-25;resetCopies49=0;
      if(!powerPending410){finishCommand41({200,AckOk41,ticket},now);return;}
      commandIssued41=true;commandStarted41=now;commandDeadline41=6000;return;
    }
    if(command.operation==TargetSetup411){
      if(command.expectedRevision||fleet.anyPlaying(now)||(descriptor42.valid()&&!descriptor42.ended)||startJob44.active()||setupBusy43()){
        finishCommand41({409,AckBusy41,0},now);return;
      }
      const uint32_t crc=controlRead32(commandBytes41+commandSize41-4);const uint8_t requester=commandForwarded41?commandRequester41:selfId;
      const auto* previous=commandHistory41.find(requester,command.request,now);
      if(previous){finishCommand41(previous->crc==crc?CommandResult41{previous->status,AckCode41(previous->code),previous->revision}:CommandResult41{409,AckConflict41,0},now);return;}
      const auto* device=fleet.find(kitControlMac49(2,command.payload[0]));
      if(!device||!device->statusFresh(now)){finishCommand41({409,AckUnavailable41,0},now);return;}
      if(device->firmware<411||!(device->capabilities&16)||!fleet.capabilitiesFresh47(reporting47,*device,now)){finishCommand41({409,AckUpgrade41,0},now);return;}
      uint32_t ticket=0;if(!reserveTicket43||!reserveTicket43(device->powerTicket411(),ticket)||!ticket||ticket>0xffffff){finishCommand41({500,AckStorage41,0},now);return;}
      resetValue49=(ticket<<8)|command.payload[1];resetAt49=now-250;resetCopies49=0;
      commandIssued41=true;commandDeadline41=3000;return;
    }
    if(command.operation==ResetDevice49){
      if(command.expectedRevision||fleet.anyPlaying(now)||(descriptor42.valid()&&!descriptor42.ended)||startJob44.active()||setupBusy43()){
        finishCommand41({409,AckBusy41,0},now);return;
      }
      const uint32_t crc=controlRead32(commandBytes41+commandSize41-4);const uint8_t requester=commandForwarded41?commandRequester41:selfId;
      const auto* previous=commandHistory41.find(requester,command.request,now);
      if(previous){finishCommand41(previous->crc==crc?CommandResult41{previous->status,AckCode41(previous->code),previous->revision}:CommandResult41{409,AckConflict41,0},now);return;}
      const Mac recipient=kitControlMac49(command.payload[0],command.payload[1]);const auto* device=fleet.find(recipient);
      if(!device||!device->statusFresh(now)){finishCommand41({409,AckUnavailable41,0},now);return;}
      if(device->firmware<411||!(device->capabilities&16)||!fleet.capabilitiesFresh47(reporting47,*device,now)){finishCommand41({409,AckUpgrade41,0},now);return;}
      if(command.payload[0]==1&&(!device->gun().hasAction||!device->gun().adminRevision||elapsed(now,device->gun().actionAt,4000))){finishCommand41({409,AckUnavailable41,0},now);return;}
      syncPowerScope411();uint32_t ticket=0;const uint32_t minimum=max(command.payload[0]==1?device->gun().adminRevision:0,device->powerTicket411());
      if(!reserveTicket43||!reserveTicket43(minimum,ticket)||!ticket||ticket>0xffffff){finishCommand41({500,AckStorage41,0},now);return;}
      if(recipient==gunMac(selfId)){
        ControlView41 applied=command;applied.expectedRevision=ticket;commandExecuting41=true;
        const auto result=commandHandler41?commandHandler41(applied):CommandResult41{503,AckUnavailable41,0};commandExecuting41=false;
        if(result.status==200){auto* self=fleet.find(host);if(self){self->setPowerTicket411(ticket);self->setLowPower(false,false);self->observePower411(ticket<<8);}}
        finishCommand41(result,now);return;
      }
      auto* resetDevice=fleet.find(recipient);resetDevice->setPowerTicket411(ticket);resetDevice->setLowPower(false,false);
      resetValue49=(ticket<<8)|command.payload[2];resetAt49=now-250;resetCopies49=0;
      commandIssued41=true;commandDeadline41=3000;return;
    }
    if (remoteSound41(command)) {
      const auto* target = fleet.find(gunMac(command.target));
      if (!target || !target->online(now)) {
        finishCommand41({503, AckUnavailable41, 0}, now);
        return;
      }
      if (target->firmware < (command.operation == SelectMain49 ? 409 : command.operation == EditVolume44 ? 404 : 403)) {
        finishCommand41({409, AckUpgrade41, 0}, now);
        return;
      }
      if(command.operation==SelectMain49&&(!(target->capabilities&16)||!fleet.capabilitiesFresh47(reporting47,*target,now))){finishCommand41({409,AckUpgrade41,0},now);return;}
      if(command.operation==SelectMain49&&(!profileReady41||target->gun().namesRevision!=arena.namesRevision()||target->gun().teamsRevision!=arena.teamsRevision()||target->gun().rulesRevision!=arena.rulesRevision()||target->gun().defaultsRevision!=arena.defaultsRevision())){finishCommand41({409,AckConflict41,0},now);return;}
      if(command.operation==SelectMain49&&((mainChangeBlocked410&&mainChangeBlocked410())||command.expectedRevision||fleet.anyPlaying(now)||(descriptor42.valid()&&!descriptor42.ended)||startJob44.active()||setupBusy43())){finishCommand41({409,AckBusy41,0},now);return;}
      commandDestination41 = command.target;
      commandDownstream41 = true;
      commandDeadline41 = 3000;
      if(command.operation==SelectMain49&&descriptor42.valid()){
        resetValue49=mainHandoffProof49(descriptor42,arena);
        resetCopies49=0;resetAt49=now-250;handoffDescriptor49=true;commandIssued41=true;return;
      }
      if(command.operation==SelectMain49){
        controlWrite32(commandBytes41+12,mainHandoffProof49(descriptor42,arena));
        controlWrite32(commandBytes41+commandSize41-4,controlCrc41(commandBytes41,commandSize41-4));
      }
      commandStarted41 = now;
      if (!commandSender41.begin(commandBytes41, commandSize41, commandDestination41, commandTerm41,
                                 now)) {
        finishCommand41({400, AckInvalid41, 0}, now);
        return;
      }
      commandIssued41 = true;
      return;
    }
    finishCommand41(executeCommand41(selfId, commandBytes41, commandSize41, now), now);
  }
  void commandRadio41(Radio& radio) { radioForCommands41 = &radio; }
  bool beginLocalCommand41(const uint8_t* bytes, size_t size, uint32_t now) {
    ControlView41 command;
    if (commandPending41() || commandExecuting41 || localCommandReady41 || !localEnabled ||
        !radioForCommands41 || !radioForCommands41->ready || cache.busy() ||
        relayBusy() || pendingHttpWrite || httpWriteRunning ||
        size>sizeof(commandBytes41)||!decodeControl48(bytes, size, command) ||command.expectedMain!=role.id||command.expectedMainTerm!=role.generation|| (!(command.operation==AssignTeam41&&command.target==selfId)&&command.operation!=ResetDevice49&&command.operation!=SelectMain49&&command.operation!=LowPower410&&command.operation!=TargetSetup411&&!remoteSound41(command)))
      return false;
    memcpy(commandBytes41, bytes, size);
    commandSize41 = commandUsed41 = size;
    commandBodyValid41 = true;
    commandRequest41 = command.request;
    commandCrc41 = controlRead32(bytes + size - 4);
    commandMain41 = role.id;
    commandTerm41 = role.generation;
    commandStarted41 = now;
    commandDeadline41 = 6000;
    commandLocal41 = true;
    commandIssued41 = false;
    return true;
  }
  bool takeLocalCommand41(CommandResult41& result, uint32_t& request) {
    if (!localCommandReady41) return false;
    result = localCommandResult41;
    request = localCommandRequest41;
    localCommandReady41 = false;
    return true;
  }
  void observeCommand41(const Received& event, uint32_t now) {
    commandReceiver41.authority(role.id, role.generation);
    if(commandPending41()&&elapsed(now,commandStarted41,commandDeadline41)){finishCommand41({504,AckTimeout41,0},now);return;}
    if (commandPending41() && (commandMain41 != role.id || commandTerm41 != role.generation)) {
      if(commandHandoff49()&&role.id==commandBytes41[9]&&role.generation==commandTerm41+1){
        if(event.from==gunMac(commandBytes41[9])&&event.packet.reserved[0]==kProtocolVersion&&event.packet.idMessage==MainClaim&&
           event.packet.value==commandBytes41[9]&&event.packet.term==commandTerm41+1)finishCommand41({200,AckOk41,role.generation},now);
        else if(commandSender41.acknowledge(event.from,event.packet,commandDestination41,commandTerm41,now))
          finishCommand41({commandSender41.responseStatus(),AckCode41(commandSender41.responseCode()),commandSender41.responseRevision()},now);
        return;
      }
      finishCommand41({409, AckNotMain41, 0}, now);
      return;
    }
    if(handoffDescriptor49&&commandPending41()&&commandIssued41&&event.from==gunMac(commandDestination41)&&
       event.packet.reserved[0]==kProtocolVersion&&event.packet.idMessage==DescriptorAck42&&event.packet.term==commandTerm41&&
       event.packet.value==uint32_t(descriptor42.id)&&event.packet.session()==descriptor42.match){
      if(mainHandoffProof49(descriptor42,arena)!=resetValue49){finishCommand41({409,AckConflict41,0},now);return;}
      handoffDescriptor49=false;controlWrite32(commandBytes41+12,resetValue49);
      controlWrite32(commandBytes41+commandSize41-4,controlCrc41(commandBytes41,commandSize41-4));
      if(!commandSender41.begin(commandBytes41,commandSize41,commandDestination41,commandTerm41,now,3000))finishCommand41({400,AckInvalid41,0},now);
      return;
    }
    if(commandReset49()&&selfId==commandMain41&&commandIssued41&&event.from==kitControlMac49(commandBytes41[21],commandBytes41[22])&&
       event.packet.reserved[0]==kProtocolVersion&&event.packet.idMessage==kKitResetAck49&&event.packet.term==commandTerm41&&
       event.packet.value==resetValue49&&event.packet.session()<=AckUpgrade41){
      const auto code=AckCode41(event.packet.session());
      if(code==AckOk41){auto* device=fleet.find(event.from);if(device){device->observePower411((resetValue49>>8)<<8);powerPending410&=~(uint64_t(1)<<uint8_t(device-fleet.devices));}}
      finishCommand41({uint16_t(code==AckOk41?200:code==AckStorage41?500:409),code,resetValue49>>8},now);return;
    }
    if(commandColour411()&&selfId==commandMain41&&commandIssued41&&event.from==kitControlMac49(2,commandBytes41[21])&&
       event.packet.reserved[0]==kProtocolVersion&&event.packet.idMessage==kTargetColourAck411&&event.packet.term==commandTerm41&&
       event.packet.value==resetValue49&&event.packet.session()<=AckUpgrade41){
      const auto code=AckCode41(event.packet.session());
      if(code==AckOk41){auto* device=fleet.find(event.from);if(device)device->status=(device->status&0x00ffffffu)|(uint32_t(uint8_t(resetValue49))<<24)|(1u<<15);}
      finishCommand41({uint16_t(code==AckOk41?200:code==AckStorage41?500:409),code,resetValue49>>8},now);return;
    }
    if(commandPower410()&&selfId==commandMain41&&commandIssued41&&event.packet.reserved[0]==kProtocolVersion&&
       event.packet.idMessage==kLowPowerAck410&&event.packet.term==commandTerm41&&event.packet.value==resetValue49&&event.packet.session()<=AckUpgrade41){
      const auto* device=fleet.find(event.from);if(!device)return;const uint8_t index=device-fleet.devices;
      if(!(powerPending410&(uint64_t(1)<<index)))return;const auto code=AckCode41(event.packet.session());
      if(code!=AckOk41){finishCommand41({uint16_t(code==AckStorage41?500:409),code,resetValue49>>8},now);return;}
      if(!fleet.devices[index].observePower411(resetValue49)){finishCommand41({409,AckConflict41,resetValue49>>8},now);return;}
      powerPending410&=~(uint64_t(1)<<index);
      if(!powerPending410)finishCommand41({200,AckOk41,resetValue49>>8},now);return;
    }
    if (commandPending41() && commandIssued41 &&
        commandSender41.acknowledge(event.from, event.packet, commandDestination41, commandTerm41,
                                    now)) {
      finishCommand41({commandSender41.responseStatus(), AckCode41(commandSender41.responseCode()),
                       commandSender41.responseRevision()},
                      now);
      return;
    }
    if (!radioForCommands41 || !radioForCommands41->ready) return;
    if (selfId != role.id && event.from != gunMac(role.id)) return;
    if (!commandReceiver41.receive(event.from, event.packet, role.generation, now)) return;
    ControlView41 command;
    if (!decodeControl48(commandReceiver41.data(), commandReceiver41.size(), command)) {
      commandReceiver41.cancel();
      return;
    }
    if(command.expectedMain!=role.id||command.expectedMainTerm!=role.generation){commandReceiver41.cancel();return;}
    const Mac source = event.from;
    const uint32_t request = command.request,
                   crc = controlRead32(commandReceiver41.data() + commandReceiver41.size() - 4);
    if (cache.busy() || relayBusy() || pendingHttpWrite || httpWriteRunning || pendingBlobRequest ||
        commandExecuting41) {
      sendCommandResult41(source, request, {409, AckBusy41, 0}, role.generation);
      commandReceiver41.cancel();
      return;
    }
    if (selfId != role.id) {
      if ((command.operation != TestSound41 && command.operation != EditSoundMap41 && command.operation != EditVolume44 && command.operation != SelectMain49) ||
          command.target != selfId) {
        sendCommandResult41(source, request, {409, AckNotMain41, 0}, role.generation);
        commandReceiver41.cancel();
        return;
      }
      const CommandResult41 result = executeCommand41(source.bytes[5], commandReceiver41.data(),
                                                      commandReceiver41.size(), now);
      sendCommandResult41(source, request, result, command.expectedMainTerm);
      commandReceiver41.cancel();
      return;
    }
    if (commandPending41()) {
      if (!(commandForwarded41 && commandRequester41 == source.bytes[5] &&
            commandRequest41 == request && commandCrc41 == crc))
        sendCommandResult41(source, request, {409, AckBusy41, 0}, role.generation);
      commandReceiver41.cancel();
      return;
    }
    const auto* previous = commandHistory41.find(source.bytes[5], request, now);
    if (previous) {
      sendCommandResult41(
          source, request,
          previous->crc == crc
              ? CommandResult41{previous->status, AckCode41(previous->code), previous->revision}
              : CommandResult41{409, AckConflict41, 0},
          role.generation);
      commandReceiver41.cancel();
      return;
    }
    if (remoteSound41(command)||command.operation==ResetDevice49||command.operation==LowPower410||command.operation==TargetSetup411||command.operation==TestMode411) {
      commandSize41 = commandUsed41 = commandReceiver41.size();
      memcpy(commandBytes41, commandReceiver41.data(), commandSize41);
      commandRequest41 = request;
      commandCrc41 = crc;
      commandRequester41 = source.bytes[5];
      commandMain41 = role.id;
      commandTerm41 = role.generation;
      commandStarted41 = now;
      commandDeadline41 = 6000;
      commandForwarded41 = true;
      commandIssued41 = false;
      commandReceiver41.cancel();
      return;
    }
    const CommandResult41 result =
        executeCommand41(source.bytes[5], commandReceiver41.data(), commandReceiver41.size(), now);
    sendCommandResult41(source, request, result, role.generation);
    commandReceiver41.cancel();
  }
  MainRole role;
  ImageCache cache;
  HomeOtaJobs homeJobs;
  HomeOtaJob* homeSelfRequested=nullptr;
  bool homeJournalValid=true;
  uint8_t selfId = 0;
  uint32_t relayToken = 0, relayAt = 0;
  DispatchReadFence49 dispatchReadFence49;
  Mac relayDevice;
  uint8_t relayState = 0;
  uint32_t relayTransferred = 0, relayBytes = 0;
  uint32_t relayPullAt=0;
  int32_t relayFailureCode = 0;
  bool relaySelf = false;
  bool relayFromRunningImage=false;
  uint16_t buildNonce=0;uint32_t buildScope=0;
  const char* relayError = "";
  char relayErrorStorage43[96]={};
  void setRelayError43(const __FlashStringHelper* message){strncpy_P(relayErrorStorage43,reinterpret_cast<PGM_P>(message),sizeof(relayErrorStorage43)-1);relayErrorStorage43[sizeof(relayErrorStorage43)-1]=0;relayError=relayErrorStorage43;}
  Fleet fleet;
  ReportState47 reporting47;
  CommandQueue commands;
  bool enabled = false;
  uint16_t currentMatch = 0;
  uint16_t lastMatch = 0;
  uint32_t lastStart = 0;
  bool localEnabled = false;
  bool networkBusy = false;
  bool mainReady = false;
  bool mainOwnershipReady410 = true;
  bool (*mainChangeBlocked410)() = nullptr;
  bool profileReady41 = false;
  bool readyToStart41(uint8_t id, uint32_t now) const {
    if (!profileReady41 || !powerStartReady410(id,now)||!testStartReady411(id,now)) return false;
    const auto* main = fleet.find(gunMac(role.id));
    if (!main || !main->online(now) || main->firmware < kMinimumGunFirmware) return false;
    const auto* gun = fleet.find(gunMac(id));
    if(gun&&gun->firmware>=409&&(!gun->gun().hasRules||!gun->gun().hasRuleMode||gun->gun().livesMode!=arena.rules().livesMode()))return false;
    if (!gun || !gun->statusFresh(now) || gun->firmware < kMinimumGunFirmware || !gun->gun().adminRevision || !gun->gun().globalRevision || gun->gun().disabled || (gun->status & 0x300) != 0x300 ||
        !gun->gun().hasAction || elapsed(now, gun->gun().actionAt, 4000) ||
        !(gun->gun().actionFlags & ActionTeamConfirmed41) ||
        gun->gun().namesRevision != arena.namesRevision() ||
        gun->gun().teamsRevision != arena.teamsRevision() || gun->gun().rulesRevision != arena.rulesRevision() || gun->gun().defaultsRevision != arena.defaultsRevision())
      return false;
    bool front = false, back = false;
    for (const auto& target : fleet.devices)
      if (isTarget(target.mac) && target.statusFresh(now) && target.firmware >= kMinimumTargetFirmware &&
          ((target.status >> 16) & 255) == id && (target.status & (1 << 8)) &&
          (target.status & (1 << 11))) {
        if (target.status & (1 << 9))
          back = true;
        else
          front = true;
      }
    return front && back;
  }
  uint32_t httpRequests = 0, httpReplies = 0;
  void serviceHttpWrites() {
    if (!pendingHttpWrite) return;
    auto* response = pendingHttpWrite;
    auto* blobRequest = pendingBlobRequest;
    httpWriteRunning = true;
    // Dispatch owns a stable stack copy across flash yields. Release the pending
    // heap snapshot before admission; keep the full networking reserve intact.
    // Other writes retain their request-owned snapshot until the operation ends.
    const FormFields* fields = pendingHttpFields.get();
    FormFields servicedFields;
    if(pendingHttpRoute==2||pendingHttpRoute==6){
      if(fields)servicedFields=*fields;
      pendingHttpFields.reset();fields=servicedFields.count?&servicedFields:nullptr;
    }
    const ApiResult result =
        pendingHttpRoute != 3 && !fields ? apiError(503,F("Write fields unavailable"))
        : pendingHttpRoute == 0   ? imageAction(*fields)
        : pendingHttpRoute == 1 ? chunkAction(*fields)
        : pendingHttpRoute == 2
            ? dispatchAction(fields->get("kind"), fields->get("id"),
                             fields->get("recovery") &&
                                 !strcmp(fields->get("recovery"), "1"),fields->get("md5"),fields->get("size"))
        : pendingHttpRoute == 4 ? reconcileAction(*fields)
        : pendingHttpRoute == 5 ? cancelRelayAction(fields->get("token"))
        : pendingHttpRoute == 6 ? homeAction(*fields)
            : blobAction();
    if (pendingHttpWrite == response) response->complete(result.status, result.body);
    // A disconnect may have deleted the request while flash or TCP yielded.
    if (pendingHttpWrite == response) pendingHttpWrite = nullptr;
    if (pendingBlobRequest == blobRequest) pendingBlobRequest = nullptr;
    pendingHttpFields.reset();
    httpWriteRunning = false;
  }
  void beginLocal(const Mac& self) {
    if(!buildNonce){buildNonce=uint16_t(os_random());if(!buildNonce)buildNonce=1;}
    selfId = self.bytes[5];
    host = self;
    localEnabled = isGun(self) && passwordConfigured();
  }
  ApiResult localRequest(const LocalRequest& request) {
    if (!localEnabled) return apiError(503, F("USB API disabled on this gun"));
    if (strcmp(request.password, LASERGAME_PASSWORD))
      return apiError(401, F("Incorrect API password"));
    if (!strcmp(request.method, "GET") && !strcmp(request.path, "/api/relay") && !*request.body)
      return {200, relaySnapshot()};
    if(!strcmp(request.method,"GET")&&!strncmp(request.path,"/api/home?t=",12)&&!*request.body){
      uint32_t token=0;if(!requestId(request.path+12,token))return apiError(400,F("Invalid home job"));
      return {200,homeSnapshot(token)};
    }
    if(!strcmp(request.method,"GET")&&!strncmp(request.path,"/api/builds",11)&&!*request.body){
      uint32_t nonce=0,target=0;
      if(request.path[11]){FormFields fields;
        if(request.path[11]!='?'||!parseForm(request.path+12,fields)||!requestId(fields.get("nonce"),nonce)||nonce>65535||
          (fields.get("target")&&(!requestId(fields.get("target"),target)||target>254)))return apiError(400,F("Invalid build request"));
        if(!beginBuildProbe(uint16_t(nonce),millis(),uint8_t(target)))return apiError(409,F("Build probe unavailable"));}
      if(cache.busy()||relayBusy())return apiError(503,F("Build report busy"));
      const size_t size=buildsCapacity();if(ESP.getFreeHeap()<size*2+6032)return apiError(503,F("Host memory low"));
      StreamString output;if(!output.reserve(size*2+32))return apiError(503,F("Host memory low"));
      output.print(F("{\"buildsWire\":\""));HexMonitorPrint41 hex(output);
      if(!writeBuilds(hex,uint16_t(nonce),millis())||!hex.good||output.print(F("\"}"))!=2)return apiError(503,F("Build report unavailable"));
      return {200,std::move(static_cast<String&>(output))};
    }
    if(!strcmp(request.method,"GET")&&!strcmp(request.path,"/api/result")&&!*request.body){
      if(largeReadBusy())return apiError(503,F("Host response busy; use /api/relay"));
      if(!cache.mounted||resultPending42)return apiError(503,resultError42);
      File file=LittleFS.open("/lg-result.bin","r");if(!validResult42(file))return apiError(404,F("No valid completed result captured"));
      const size_t size=file.size();if(ESP.getFreeHeap()<size*2+6032)return apiError(503,F("Result memory unavailable"));
      StreamString output;if(!output.reserve(size*2+32))return apiError(503,F("Result memory unavailable"));output.print("{\"monitor\":\"");HexMonitorPrint41 hex(output);uint8_t bytes[512];size_t left=size;
      while(left){const size_t count=min(left,sizeof(bytes));if(file.read(bytes,count)!=count||hex.write(bytes,count)!=count)return apiError(503,F("Result read failed"));left-=count;}
      if(!hex.good||output.print("\"}")!=2)return apiError(503,F("Result read failed"));return {200,std::move(static_cast<String&>(output))};
    }
    if (!strcmp(request.method, "GET") && !strcmp(request.path, "/api/monitor") && !*request.body) {
      if(largeReadBusy())return apiError(503,F("Host response busy; use /api/relay"));
      if (cache.busy())
        return {503,
                "{\"error\":{\"code\":\"CACHE_RECEIVING\",\"message\":\"Image cache busy; use "
                "/api/relay\"}}"};
      if (relayToken && relayState >= 1 && relayState <= 3 && !relaySelf)
        return {503,
                "{\"error\":{\"code\":\"RECEIVER_UPDATING\",\"message\":\"Firmware stream in "
                "progress; use /api/relay\"}}"};
      const size_t capacity = monitorCapacity();
      if (!capacity || ESP.getFreeHeap() < capacity * 2 + 32 + 6000)
        return apiError(503, F("Host memory low"));
      StreamString output;
      if (!output.reserve(capacity * 2 + 32)) return apiError(503, F("Host memory low"));
      output.print("{\"monitor\":\"");
      HexMonitorPrint41 hex(output);
      if (!writeMonitor(hex) || !hex.good) return apiError(503, F("Monitor write failed"));
      if (output.print("\"}") != 2) return apiError(503, F("Monitor write failed"));
      return {200, std::move(static_cast<String&>(output))};
    }
    uint8_t page = 0;
    if (!strcmp(request.method, "GET") && snapshotPage(request.path, page) && !*request.body) {
      if(largeReadBusy())return apiError(503,F("Host response busy; use /api/relay"));
      const uint32_t capacity = snapshotCapacity(page);
      if (cache.busy()) return apiError(503, F("Image cache busy; use /api/relay"));
      if (ESP.getFreeHeap() < capacity + 6000) return apiError(503, F("Host memory low"));
      if (relayToken && relayState >= 1 && relayState <= 3 && !relaySelf)
        return apiError(503, F("Firmware stream in progress; use /api/relay"));
      StreamString output;
      if (!output.reserve(capacity)) return apiError(503, F("Host memory low"));
      writeSnapshot(output, page);
      return {200, output};
    }
    if (strcmp(request.method, "POST")) return apiError(404, F("Not found"));
    if (!strcmp(request.path, "/api/command")) {
      const size_t length = strlen(request.body);
      uint8_t bytes[kCommandBufferBytes48];
      if (length < 40 || length % 2 || length > sizeof(bytes) * 2)
        return apiError(400, F("Invalid packed command"));
      for (size_t i = 0; i < length; i += 2) {
        const int a = hexDigit(request.body[i]), b = hexDigit(request.body[i + 1]);
        if (a < 0 || b < 0) return apiError(400, F("Invalid packed command"));
        bytes[i / 2] = uint8_t(a * 16 + b);
      }
      ControlView41 command;
      if (!decodeControl48(bytes, length / 2, command))
        return apiError(400, F("Invalid packed command"));
      if (selfId != role.id) return apiError(409, F("Select this USB gun as Main first"));
      if (cache.busy() || relayBusy()) return apiError(409, F("Firmware operation in progress"));
      const auto result = executeCommand41(selfId, bytes, length / 2, millis());
      return {result.status, String("{\"request\":") + String(command.request) + ",\"status\":" +
                                 String(result.status) + ",\"code\":" + String(result.code) +
                                 ",\"revision\":" + String(result.revision) + "}"};
    }
    FormFields fields;
    if (!parseForm(request.body, fields)) return apiError(400, F("Invalid request"));
    if(!strcmp(request.path,"/api/relay"))return cancelRelayAction(fields.get("token"));
    if(!strcmp(request.path,"/api/home"))return homeAction(fields);
    if ((pendingBlobRequest || pendingHttpWrite || httpWriteRunning) &&
        (!strcmp(request.path, "/api/image") || !strcmp(request.path, "/api/chunk") ||
         !strcmp(request.path, "/api/dispatch")))
      return apiError(503, F("A cache write is pending"));
    if (!strcmp(request.path, "/api/control")||!strcmp(request.path,"/api/match"))return apiError(409,F("Use scoped LGC4 controls"));
    if (!strcmp(request.path, "/api/maintenance"))
      return maintenanceAction(fields.get("kind"), fields.get("id"));
    if (!strcmp(request.path, "/api/session")) {
      if ((mainChangeBlocked410&&mainChangeBlocked410()) || relayBusy() || cache.busy() || fleet.anyPlaying(millis()) || (descriptor42.valid()&&!descriptor42.ended))
        return apiError(409, F("Finish the update before changing main"));
      if (networkBusy) return apiError(409, F("Main/channel discovery in progress"));
      if (strcmp(fields.get("action") ? fields.get("action") : "", "main"))
        return apiError(400, F("Invalid session action"));
      if (!role.claim(selfId)) return apiError(409, F("Main generation exhausted"));
      return {202, "{\"queued\":true}"};
    }
    if (!strcmp(request.path, "/api/config"))
      return configAction(fields.get("player"), fields.get("rule"), fields.get("value"));
    if (!strcmp(request.path, "/api/image")) return imageAction(fields);
    if (!strcmp(request.path, "/api/reconcile")) return reconcileAction(fields);
    if (!strcmp(request.path, "/api/chunk")) return chunkAction(fields);
    if (!strcmp(request.path, "/api/dispatch"))
      return dispatchAction(fields.get("kind"), fields.get("id"),
                            fields.get("recovery") && !strcmp(fields.get("recovery"), "1"),fields.get("md5"),fields.get("size"));
    return apiError(404, F("Not found"));
  }
  void end() {
    releaseResult42();
    server.end();
    enabled = false;
    localEnabled = false;
  }
  bool resume(const Mac& self) {
    enabled = localEnabled = false;
    if (!routesRegistered || !isGun(self) || !passwordConfigured() ||
        WiFi.getMode() != WIFI_AP_STA || !WiFi.softAPDhcpServer().isRunning() ||
        WiFi.softAPIP() != IPAddress(192, 168, 4, 1))
      return false;
    beginLocal(self);
    server.begin();
    enabled = true;
    return true;
  }
  bool begin(const Mac& self) {
    if (!isGun(self) || !passwordConfigured()) return false;
    const String ssid = "LaserGame-" + String(self.bytes[5]);
    if (WiFi.getMode() != WIFI_AP_STA || !WiFi.softAPDhcpServer().isRunning() ||
        WiFi.softAPIP() != IPAddress(192, 168, 4, 1)) {
      Serial.println("API error: AP/DHCP service not ready");
      return false;
    }
    host = self;
    server.on("/", HTTP_GET, [this](AsyncWebServerRequest* request) {
      if (!authorize(request)) return;
      request->send(
          200, "application/json",
          "{\"apiVersion\":1,\"protocol\":5,\"authMode\":\"wifi\",\"devices\":\"/api/devices\"}");
    });
    server.on("/api/devices", HTTP_GET,
              [this](AsyncWebServerRequest* request) { httpSnapshot(request, 0); });
    server.on("/api/monitor", HTTP_GET,
              [this](AsyncWebServerRequest* request) { httpMonitor(request); });
    server.on("/api/result",HTTP_GET,[this](AsyncWebServerRequest* request){httpResult42(request);});
    server.on("/api/relay", HTTP_GET, [this](AsyncWebServerRequest* request) {
      httpRelay(request,request->hasParam("scope")&&request->getParam("scope")->value()=="1");
    });
    server.on("/api/relay",HTTP_POST,[this](AsyncWebServerRequest* request){httpImage(request,5);});
    server.on("/api/home",HTTP_POST,[this](AsyncWebServerRequest* request){httpImage(request,6);});
    server.on("/api/home",HTTP_GET,[this](AsyncWebServerRequest* request){
      if(!privateAuthorize(request))return;
      uint32_t token=0;
      if(!request->hasParam("t")||!requestId(request->getParam("t")->value().c_str(),token)){request->send(400,"text/plain",F("Invalid home job"));return;}
      const String body=homeSnapshot(token);auto* response=new(std::nothrow) SnapshotResponse(body.length());
      if(!response||!response->valid()||response->write(reinterpret_cast<const uint8_t*>(body.c_str()),body.length())!=body.length()||!response->complete()){
        delete response;request->send(503,"text/plain",F("Home status memory unavailable"));return;
      }
      request->send(response);
    });
    server.on("/api/builds",HTTP_GET,[this](AsyncWebServerRequest* request){httpBuilds(request);});
    for (uint8_t page = 1; page < 6; ++page)
      server.on(("/api/devices/" + String(page)).c_str(), HTTP_GET,
                [this, page](AsyncWebServerRequest* request) { httpSnapshot(request, page); });
    server.on("/api/control", HTTP_POST,
              [this](AsyncWebServerRequest* request) { httpControl(request, 0); });
    server.on("/api/match", HTTP_POST,
              [this](AsyncWebServerRequest* request) { httpControl(request, 1); });
    server.on("/api/maintenance", HTTP_POST,
              [this](AsyncWebServerRequest* request) { httpControl(request, 2); });
    server.on("/api/config", HTTP_POST,
              [this](AsyncWebServerRequest* request) { httpControl(request, 3); });
    server.on(
        "/api/command", HTTP_POST,
        [this](AsyncWebServerRequest* request) { httpCommand41(request); }, nullptr,
        [this](AsyncWebServerRequest* request, uint8_t* data, size_t length, size_t index,
               size_t total) { commandBody41(request, data, length, index, total); });
    server.on("/api/image", HTTP_POST,
              [this](AsyncWebServerRequest* request) { httpImage(request, 0); });
    server.on("/api/chunk", HTTP_POST,
              [this](AsyncWebServerRequest* request) { httpImage(request, 1); });
    server.on(
        "/api/blob", HTTP_POST, [this](AsyncWebServerRequest* request) { httpBlob(request); },
        nullptr,
        [this](AsyncWebServerRequest* request, uint8_t* data, size_t length, size_t index,
               size_t total) { httpBlobBody(request, data, length, index, total); });
    server.on("/api/dispatch", HTTP_POST,
              [this](AsyncWebServerRequest* request) { httpImage(request, 2); });
    server.on("/api/reconcile",HTTP_POST,[this](AsyncWebServerRequest* request){httpImage(request,4);});
    server.on("/api/firmware", HTTP_GET, [this](AsyncWebServerRequest* request) {
      if (!privateAuthorize(request)) return;
      const String kind = request->hasParam("kind") ? request->getParam("kind")->value() : "";
      const String id = request->hasParam("id") ? request->getParam("id")->value() : "";
      const String token = request->hasParam("token") ? request->getParam("token")->value() : "";
      ImageMeta meta;
      if (!relayToken || relayState != 1 || token != String(relayToken) ||
          id != String(relayDevice.bytes[5]) || kind != (isGun(relayDevice) ? "gun" : "target") ||
          !(relayFromRunningImage?runningImageMeta(meta):cache.metadata(kind.c_str(), meta))) {
        request->send(409, "text/plain", F("No matching update job"));
        return;
      }
      relayState = 2;
      relayPullAt=millis();const uint32_t job=relayToken;
      auto* response = relayFromRunningImage
          ? new(std::nothrow) RelayImageResponse(meta.bytes,relayTransferred)
          : new(std::nothrow) RelayImageResponse(cache.open(kind.c_str()), meta.bytes, relayTransferred);
      if(!response){failRelayStream(job);request->send(503,"text/plain",F("Image response memory unavailable"));return;}
      response->bindJob(this,job,[](void* owner,uint32_t token){static_cast<Console*>(owner)->failRelayStream(token);},
                       [](void* owner,uint32_t token){return static_cast<Console*>(owner)->relayStreamCurrent(token);});
      request->onDisconnect([this,job](){failRelayStream(job);});
      response->addHeader("x-MD5", meta.md5);
      response->addHeader("x-LaserGame-Token", String(relayToken));
      request->send(response);
    });
    cache.begin();
    loadHomeJournal();
    if (cache.mounted) {
      File journal = LittleFS.open("/lg-job.bin", "r");
      uint32_t record[3] = {};
      if (journal &&
          journal.read(reinterpret_cast<uint8_t*>(record), sizeof(record)) == sizeof(record) &&
          record[0] && record[0] <= 0xffffff) {
        relayToken = record[0];
        relayDevice = gunMac(record[2] & 255);
        if (record[2] & 256) relayDevice.bytes[4] = 0x50;
        relayState =
            verifiedSelfJob43(relayDevice==host,role.id==selfId,relayToken,lastFlashResult(),record[1],role.generation,policyMigrated43)
                ? 5
                : 4;
        setRelayError43(relayState==4?F("Main restarted during a previous update; inspect the receiver before retrying"):F(""));
        if(relayState==5&&role.generation!=record[1]){pendingSelfJobCommit43=true;pendingSelfToken43=relayToken;pendingSelfGeneration43=role.generation;}
      }
    }
    server.onNotFound([this](AsyncWebServerRequest* request) {
      if (authorize(request)) request->send(404, "text/plain", F("Not found"));
    });
    server.begin();
    enabled = true;
    routesRegistered = true;
    Serial.printf("Game API: %s / http://192.168.4.1 (Wi-Fi access)\n", ssid.c_str());
    return true;
  }
  void observe(const Received& event, uint32_t now) {
    if(event.packet.idMessage==FlashFailure){auto* job=homeJobs.find(event.packet.value);
      if(job&&job->device==event.from)homeJobs.fail(*job);}
    if(event.packet.idMessage==kTestStateAck411||event.packet.idMessage==kTestStateReport411){
      syncTestScope411();auto* device=fleet.find(event.from);
      if(!device||!device->statusFresh(now)||device->firmware<411||event.packet.term!=role.generation)return;
      const uint8_t slot=uint8_t(device-fleet.devices);bool accepted=false;
      if(event.packet.idMessage==kTestStateAck411){
        accepted=test411.mode.state.main==role.id&&test411.acknowledge(slot,event.packet,now)&&event.packet.session()==AckOk41;
      }else if(testStateShape411(event.packet,false)&&(event.packet.session()&15)==role.id){
        const auto& expected=test411.mode.state;
        accepted=expected.on()?event.packet.value==expected.value():!(event.packet.value&255)&&(event.packet.value>>8)>=expected.ticket;
        if(accepted){test411.acknowledge(slot,event.packet,now);test411.pending&=~(uint64_t(1)<<slot);}
      }
      if(accepted){device->setTestMode(bool(event.packet.value&1));fleet.testKnownMask411|=uint64_t(1)<<slot;}
      return; // Mode proof never creates or refreshes presence.
    }
    if(event.packet.idMessage==kTestHit411){
      const auto* device=fleet.find(event.from);const auto& mode=test411.mode;
      if(selfId==role.id&&mode.enabled()&&mode.state.main==role.id&&mode.state.generation==role.generation&&
         device&&isTarget(event.from)&&device->statusFresh(now)&&testHitShape411(event.packet)&&
         event.packet.term==role.generation&&(event.packet.value>>8)==mode.state.ticket&&
         ((event.packet.session()>>4)&15)==role.id&&(event.packet.session()&kTestUnattributed411)&&radioForCommands41)
        radioForCommands41->send(event.from,testHitAck411(event.packet));
      return;
    }
    if(event.packet.idMessage==kLowPowerReport410){
      if(!lowPowerShape410(event.packet,false)||event.packet.term!=role.generation)return;
      auto* device=fleet.find(event.from);if(!device||!device->statusFresh(now)||device->firmware<410)return;
      syncPowerScope411();const uint8_t owner=event.packet.session()&15;
      if(!owner){
        if(!device->lowPowerKnown()&&!device->powerTicket411()&&(event.packet.value&1))device->setLowPower(true,false);
        return; // Legacy reports cannot prove a new receipt or undo a newer Off ACK.
      }
      if(device->firmware<411||owner!=role.id||(!(event.packet.value>>8)&&event.packet.value))return;
      if(!device->observePower411(event.packet.value))return;
      if(selfId==role.id&&event.packet.value==powerExpected410)powerPending410&=~(uint64_t(1)<<uint8_t(device-fleet.devices));
      return; // Power receipt is never presence proof.
    }
    if(event.packet.idMessage==kTargetMetadata47){
      RadioReport47 report;report.packet=event.packet;memcpy(report.extra,event.extra,sizeof(report.extra));
      Mac source;Packet inner;if(!fleet.targetMetadataSource47(event.from,report,now,reporting47,source,inner))return;
      auto* device=fleet.find(source);const uint32_t seen=device->lastSeen;
      observe(Received(source,inner),now);device->lastSeen=seen;
      return;
    }
    if(event.packet.idMessage==kKitScope47){
      RadioReport47 report;report.packet=event.packet;memcpy(report.extra,event.extra,sizeof(report.extra));
      fleet.receiveKitScope47(event.from,report,reporting47);return;
    }
    if(selfId==role.id&&startJob44.main==role.id&&startJob44.generation==role.generation)
      startJob44.acknowledge(event.from,event.packet,now);
    if(event.packet.idMessage==BuildIdentity&&(selfId!=role.id||
      (isGun(event.from)?fleet.builds[event.from.bytes[5]-1].mainTerm!=role.generation:
       !isTarget(event.from)||event.from.bytes[5]!=fleet.buildTargetId||fleet.targetBuild.mainTerm!=role.generation)))return;
    if(event.packet.idMessage==kSetupReport48&&role.controls(event.from,event.packet)){
      RadioReport47 report;report.packet=event.packet;memcpy(report.extra,event.extra,sizeof(report.extra));
      if(setup43.decode48(report,now)){setupMain43=role.id;setupGeneration43=role.generation;}
    }
    if(event.packet.idMessage==kStatsReport47||event.packet.idMessage==kKitReport47||event.packet.idMessage==kHealthReport47){
      RadioReport47 report;report.packet=event.packet;memcpy(report.extra,event.extra,sizeof(report.extra));
      if(event.packet.idMessage==kStatsReport47)fleet.receiveStats47(event.from,report,now);
      else if(event.packet.idMessage==kKitReport47)fleet.receiveKit47(event.from,report,now,reporting47);
      else fleet.receiveHealth47(event.from,report,now,reporting47);
    }
    else fleet.receive(event.from, event.packet, now);
    if(event.packet.idMessage==BuildIdentity){
      const auto& b=isGun(event.from)?fleet.builds[event.from.bytes[5]-1]:fleet.targetBuild;
      if(!b.pending&&b.fingerprint&&b.nonce==event.packet.session()&&b.at==now&&b.mainTerm==role.generation)
        commands.cancel(event.from,BuildProbe,b.nonce,role.generation);
    }
    const auto* administration=fleet.find(event.from);
    if(event.packet.idMessage==StateReport42&&administration&&event.from==gunMac(role.id)&&administration->gun().globalRevision){globalKnown42=true;globalRevision42=administration->gun().globalRevision;globalPaused42=administration->gun().globalPaused;}
    if (event.packet.idMessage == FlashFailure && event.packet.reserved[0] == kProtocolVersion &&
        event.from == relayDevice && relayToken && event.packet.value == relayToken &&
        relayState >= 1 && relayState <= 2) {
      relayState = 4;
      relayFailureCode = int32_t(event.packet.term);
      setRelayError43(relayFailureCode==-210?F("Target reserved for game; reconnect its owner"):F("Receiver transfer failed; previous firmware resumed"));
    }
    if (event.packet.idMessage == FlashResult && event.packet.reserved[0] == kProtocolVersion &&
        event.packet.value && event.packet.value <= 0xffffff) {
      auto* device = fleet.find(event.from);
      if (device) device->lastFlashToken = event.packet.value;
      if (relayState == 2 && event.packet.value == relayToken && event.from == relayDevice)
        relayState = 3;
    }
    if (event.packet.idMessage == MaintenanceReply && event.from == updateDevice &&
        event.packet.reserved[0] == kProtocolVersion && (event.packet.value >> 8) == updateToken)
      updateStatus = event.packet.value & 255;
    const auto* reported = fleet.find(event.from);
    if ((event.packet.idMessage == Telemetry||event.packet.idMessage==kKitReport47) && reported && isGun(event.from) &&
        reported->protocol == kProtocolVersion && reported->match && (reported->status & (1 << 10)))
      lastMatch = reported->match;
    if (!enabled || event.packet.idMessage == kStatsReport47 || event.packet.idMessage == kKitReport47 || event.packet.idMessage == kHealthReport47 || event.packet.idMessage == Ping || event.packet.idMessage == Pong ||
        event.packet.idMessage == MainClaim || event.packet.idMessage == RulesStatus ||
        (event.packet.idMessage >= Telemetry && event.packet.idMessage <= Firmware &&
         event.packet.idMessage != KillCredit))
      return;
    if (event.packet.idMessage == KillCredit || event.packet.idMessage == FlashResult ||
        event.packet.idMessage == PairCommit) {
      for (int i = 0; i < eventCount; ++i) {
        const auto& previous = events[(eventHead + 20 - 1 - i) % 20];
        if (previous.from == event.from && previous.id == event.packet.idMessage &&
            previous.value == event.packet.value && previous.match == event.packet.session() &&
            (event.packet.idMessage != PairCommit || previous.term == event.packet.term))
          return;
      }
    }
    events[eventHead] = {
        event.from,       now, event.packet.value, event.packet.idMessage, event.packet.session(),
        event.packet.term};
    eventHead = (eventHead + 1) % 20;
    if (eventCount < 20) ++eventCount;
  }
  bool next(uint32_t now, Outgoing& outgoing) {
    if(startJob44.active())now=millis(); // A job may have been created after the caller's loop timestamp.
    bool ready=true;
    if(startJob44.phase==StartPhase44::Preparing)for(uint8_t id=1;id<=kPlayers;++id)
      if((startJob44.participants&(uint16_t(1)<<(id-1)))&&!readyToStart41(id,now))ready=false;
    startJob44.tick(role.id, role.generation, descriptor42, now,ready);
    if(startJob44.phase==StartPhase44::Starting)for(uint8_t id=1;id<=kPlayers;++id){
      const auto* device=fleet.find(gunMac(id));
      if(device&&device->statusFresh(now)&&device->match==startJob44.match&&
         uint32_t(device->statusAt-startJob44.at)<10000&&
         (device->status&(1u<<10)))startJob44.observeStarted(id,device->match,device->gun().globalRevision,now);
    }
    if(startJob44.next(descriptor42,now,outgoing))return true;
    commands.cancelStale(role.id, role.generation);
    if (!commands.next(now, outgoing)) return false;

    if (selfId != role.id && isControl(outgoing.packet.idMessage)) {
      outgoing.packet.value = (uint32_t(outgoing.to.bytes[5]) << 28) |
                              (uint32_t(outgoing.packet.idMessage) << 20) | outgoing.packet.value;
      outgoing.packet.idMessage = ForwardControl;
      outgoing.to = gunMac(role.id);
    }
    return true;
  }
  bool queueCommand(uint8_t player, Packet packet, uint32_t now) {
    if(player<1||player>kPlayers)return false;
    if(packet.idMessage==Game&&(packet.value&255)==0x81){
      if(startJob44.active()&&startJob44.match==packet.session()&&
         (startJob44.participants&(uint16_t(1)<<(player-1))))return true;
      return false; // Start delivery belongs to the descriptor barrier, never the three-send queue.
    }
    packet.term = role.generation;
    return commands.add(player, packet, now, role.id);
  }
  bool queueDevice(const Mac& device, Packet packet, uint32_t now) {
    packet.term = role.generation;
    return commands.addDevice(device, packet, now, role.id);
  }
  void forwarded(const Received& event, uint32_t now) {
    (void)event;(void)now; // Legacy packed forwarding has no caller-authority fields.
  }
  uint16_t matchForStart(uint32_t now) {
    if (selfId != role.id) return 0;
    const uint16_t running = fleet.runningMatch(now);
    if (running)
      currentMatch = running;
    else if (!currentMatch || elapsed(now, lastStart, 10000)) {
      uint16_t next=0;
      bool used=true;
      for(uint8_t attempt=0;attempt<8;++attempt) {
        next = uint16_t(os_random());
        used = !next || next == currentMatch;
        for (const auto& device : fleet.devices)
          used = used || (device.seen && device.match == next);
        if(!used)break;
      }
      if(used)return 0; // A broken entropy source must not lock serviced networking.
      currentMatch = next;
    }
    lastStart = now;
    lastMatch = currentMatch;
    return currentMatch;
  }
  void serviceRelay(uint32_t now) {
    serviceHomeJobs(now);
    serviceTestMode411(now);
    serviceBuildProbes(now);
    serviceVerifiedSelfJob43();
    serviceResult42(now);
    if(relayToken&&!relaySelf&&relayState==2&&relayBytes&&!relayTransferred&&elapsed(now,relayPullAt,15000))
      failRelayStream(relayToken);
    if(relayToken&&relayState==1&&elapsed(now,relayAt,12000)){
      commands.cancel(relayDevice,RelayUpdate,relayToken,role.generation);relayState=4;
      setRelayError43(F("Receiver did not pull; check owner/game reservation and WiFi"));
    }
    if (relayToken && relayState >= 1 && relayState <= 3 && elapsed(now, relayAt, 180000)) {
      relayState = 4;
      setRelayError43(F("No verified firmware recovery; remaining devices were not updated"));
    }
    if (relayToken && relayState == 3) {
      const auto* device = fleet.find(relayDevice);
      if (device && device->online(now) && device->firmware >= 400) relayState = 5;
    }
  }
  void serviceVerifiedSelfJob43(){
    if(!pendingSelfJobCommit43)return;pendingSelfJobCommit43=false;
    if(!cache.mounted||relayState!=5||relayDevice!=host||role.id!=selfId||role.generation!=pendingSelfGeneration43||relayToken!=pendingSelfToken43||lastFlashResult()!=relayToken)return;
    const uint32_t record[3]={relayToken,role.generation,selfId};File staged=LittleFS.open("/lg-job.tmp","w");
    if(!staged||staged.write(reinterpret_cast<const uint8_t*>(record),sizeof(record))!=sizeof(record)){setRelayError43(F("Verified recovery; job checkpoint write failed"));return;}staged.close();
    uint32_t checked[3]={};File verify=LittleFS.open("/lg-job.tmp","r");
    if(!verify||verify.read(reinterpret_cast<uint8_t*>(checked),sizeof(checked))!=sizeof(checked)||memcmp(record,checked,sizeof(record))){setRelayError43(F("Verified recovery; job checkpoint verification failed"));return;}verify.close();
    if(!LittleFS.rename("/lg-job.tmp","/lg-job.bin"))setRelayError43(F("Verified recovery; job checkpoint commit failed"));
  }
  void metrics(const Radio& radio, uint32_t gap) {
    rx = radio.received;
    queued = radio.queued;
    delivered = radio.delivered;
    sendErrors = radio.sendErrors;
    deliveryErrors = radio.deliveryErrors;
    invalid = radio.malformed;
    overflow = radio.overflow;
    serviceGap = gap;
  }
  // Called immediately after a terminal descriptor commits, before hot edits.
  RoundResult49 roundOutcome49(uint8_t player,uint32_t now)const{
    if(resultDescriptor42.id!=descriptor42.id)return RoundResult49::Unknown;
    return roundResult49(fleet,resultDescriptor42,player,now,resultTeams42,resultTeamsKnown42);
  }
  ~Console(){releaseResult42();}
  void captureResult42(uint32_t now) {
    if(!descriptor42.valid()||!descriptor42.allTeams||!descriptor42.ended||resultDescriptor42.id==descriptor42.id)return;
    releaseResult42();resultDescriptor42=descriptor42;resultAt42=now;
    resultTeamsKnown42=0;memset(resultTeams42,0,sizeof(resultTeams42));
    for(uint8_t id=1;id<=kPlayers;++id)if(descriptor42.participants&(uint16_t(1)<<(id-1))){
      const auto* d=fleet.find(gunMac(id));
      const auto& pending=commands.items[id-1].packet;
      // A sent hot-team edit may have persisted without its state report. Stop
      // must not freeze the old observed affiliation as a proven end team.
      const bool unsettled=d&&pending.idMessage==TeamAssign43&&pending.session()==descriptor42.match&&
        (d->gun().adminRevision<(pending.value>>8)||gunStatusTeam48(d->status)!=(pending.value&15));
      if(d&&!unsettled&&d->statusFresh(now)&&d->match==descriptor42.match&&d->gun().hasAction&&(d->gun().actionFlags&ActionTeamConfirmed41)){resultTeams42[id-1]=gunStatusTeam48(d->status);resultTeamsKnown42|=uint16_t(1)<<(id-1);}
    }
    if(ESP.getFreeHeap()<sizeof(ArenaSettings)+6512){setResultError43(F("Result memory unavailable"));return;}
    resultArena42=new(std::nothrow) ArenaSettings(arena);
    if(!resultArena42){setResultError43(F("Result memory unavailable"));return;}
    resultPending42=true;setResultError43(F("Result settling"));
  }
  void serviceResult42(uint32_t now) {
    if(descriptor42.valid()&&descriptor42.allTeams&&!descriptor42.ended)resultObservedId42=descriptor42.id;
    if(descriptor42.valid()&&descriptor42.ended&&resultObservedId42==descriptor42.id)captureResult42(now);
    if(!resultPending42)return;
    if(elapsed(now,resultAt42,30000)){setResultError43(F("Result capture timed out"));releaseResult42();return;}
    if(!elapsed(now,resultAt42,resultDescriptor42.mode?2000:14000))return;
    if(cache.busy()||relayBusy()||pendingHttpWrite||httpWriteRunning||pendingBlobRequest||SnapshotResponse::largeBusy())return;
    if(!resultSize42){
      if(!cache.mounted){setResultError43(F("Result storage is unavailable"));releaseResult42();return;}
      const size_t capacity=monitorCapacity();
      if(!capacity||capacity>kMonitorMaxBytes48||ESP.getFreeHeap()<capacity+8000){setResultError43(F("Result memory unavailable"));releaseResult42();return;}
      FSInfo info{};if(!LittleFS.info(info)||info.usedBytes>info.totalBytes||info.totalBytes-info.usedBytes<capacity+4096){setResultError43(F("Result storage is full"));releaseResult42();return;}
      auto* body=new(std::nothrow) uint8_t[capacity];if(!body){setResultError43(F("Result memory unavailable"));releaseResult42();return;}
      ResultPrint42 output(body,capacity);
      if(!writeMonitor(output,resultArena42,&resultDescriptor42,resultTeams42,resultTeamsKnown42)||output.used!=capacity){delete[] body;setResultError43(F("Result serialization failed"));releaseResult42();return;}
      delete resultArena42;resultBuffer42=body;resultSize42=capacity;resultOffset42=0;resultFile42=LittleFS.open("/lg-result.tmp","w");
      if(!resultFile42){setResultError43(F("Cannot stage result"));releaseResult42();return;}
    }
    const size_t count=min(size_t(512),resultSize42-resultOffset42);
    if(count&&resultFile42.write(resultBuffer42+resultOffset42,count)!=count){setResultError43(F("Result write failed"));releaseResult42();return;}
    resultOffset42+=count;if(resultOffset42!=resultSize42)return;
    resultFile42.close();File verify=LittleFS.open("/lg-result.tmp","r");
    if(!validResult42(verify)){setResultError43(F("Result verification failed"));releaseResult42();return;}
    verify.close();if(!LittleFS.rename("/lg-result.tmp","/lg-result.bin")){setResultError43(F("Result commit failed"));releaseResult42();return;}
    setResultError43(F(""));releaseResult42();
  }
  ApiResult requestMatch(const char* action,uint16_t selected=0) { return matchAction(action,selected); }
  ApiResult requestPlayer(uint8_t player, const char* action) {
    return controlAction(String(player).c_str(), action);
  }

 private:
  bool relayStreamCurrent(uint32_t token)const{return token&&token==relayToken&&relayState==2;}
  void failRelayStream(uint32_t token){
    // A stale TCP callback cannot fail a replacement job. Full-body enqueue is
    // not reboot proof, but keep that job available for its verified receipt.
    if(!relayStreamCurrent(token)||!relayBytes||relayTransferred>=relayBytes)return;
    commands.cancel(relayDevice,RelayUpdate,relayToken,role.generation);
    relayState=4;relayFailureCode=-201;
    setRelayError43(F("Image connection failed before completion; receiver recovery unverified"));
  }
  class ResultPrint42:public Print {
   public:
    ResultPrint42(uint8_t* data,size_t capacity):bytes(data),limit(capacity){}
    size_t used=0;
    size_t write(uint8_t byte)override{return write(&byte,1);}
    size_t write(const uint8_t* data,size_t size)override{if(size>limit-used||(!data&&size))return 0;memcpy(bytes+used,data,size);used+=size;return size;}
   private:uint8_t* bytes;size_t limit;
  };
  // The single pointer owns a frozen profile while size==0, then the encoded
  // result body while size>0. Neither cold buffer occupies permanent DRAM.
  union{ArenaSettings* resultArena42=nullptr;uint8_t* resultBuffer42;};
  GameDescriptor42 resultDescriptor42;
  uint8_t resultTeams42[kPlayers]={};
  uint16_t resultTeamsKnown42=0;
  uint32_t resultAt42=0;
  uint64_t resultObservedId42=0;
  size_t resultSize42=0,resultOffset42=0;
  bool resultPending42=false;
  const char* resultError42="No completed result captured";
  char resultErrorStorage43[80]={};
  File resultFile42;
  void releaseResult42(){resultFile42.close();if(resultSize42)delete[] resultBuffer42;else delete resultArena42;resultArena42=nullptr;resultSize42=resultOffset42=0;resultPending42=false;}
  void setResultError43(const __FlashStringHelper* message){strncpy_P(resultErrorStorage43,reinterpret_cast<PGM_P>(message),sizeof(resultErrorStorage43)-1);resultErrorStorage43[sizeof(resultErrorStorage43)-1]=0;resultError42=resultErrorStorage43;}
  static bool validResult42(File& file){
    const size_t size=file?file.size():0;if(size<416||size>kMonitorMaxBytes48||!file.seek(0))return false;
    uint8_t h[168]={};if(file.read(h,164)!=164||memcmp(h,"LGM",3)||(h[3]!=3&&h[3]!=4&&h[3]!=5))return false;
    const bool current=h[3]==5,modern=h[3]>=4;const size_t header=modern?168:164;
    const size_t profile=current?kProfileBytes48:kProfileBytes42;
    const uint16_t mask=current?0x7fff:0x1ff;
    if(modern&&file.read(h+164,4)!=4)return false;
    if(size>(current?kMonitorMaxBytes48:modern?kMonitorMaxBytes43:kMonitorMaxBytes42)||
       profileRead16(h+4)!=size||h[6]>(current?48:40)||h[7]>20||h[124]>127||h[125]>127||h[149]>32||h[150]>32||
       profileRead16(h+126)!=profile||h[143]!=3||h[142]>1||h[148]!=(current?4:modern?3:2)||
       (!modern&&(h[151]||profileRead16(h+162))))return false;
    if(modern){SetupState43 state;state.known=h[151]&4;state.busy=h[151]&8;state.failed=h[151]&16;state.errorCode=h[151]>>5;state.mask=profileRead16(h+162);state.requestId=profileRead32(h+164);if((state.mask&~mask)||!state.valid())return false;}
    if(size!=header+size_t(h[6])*96+size_t(h[7])*21+h[124]+h[125]+h[149]+h[150]+profile+4)return false;
    GameDescriptor42 descriptor;descriptor.id=uint64_t(profileRead32(h+152))|(uint64_t(profileRead32(h+156))<<32);descriptor.match=profileRead16(h+20);descriptor.participants=profileRead16(h+160);descriptor.mode=h[142];descriptor.ended=true;descriptor.allTeams=modern&&bool(h[151]&2);
    if((descriptor.participants&~mask)||(!current&&uint8_t(descriptor.id>>56)>9)||!descriptor.valid())return false;
    uint8_t trailer[4];if(!file.seek(size-4)||file.read(trailer,4)!=4||!file.seek(0))return false;
    uint32_t crc=UINT32_MAX;uint8_t bytes[512];size_t left=size-4;while(left){const size_t count=min(left,sizeof(bytes));if(file.read(bytes,count)!=count)return false;for(size_t i=0;i<count;++i){crc^=bytes[i];for(uint8_t bit=0;bit<8;++bit)crc=(crc>>1)^((crc&1)?0xedb88320u:0);}left-=count;}
    if((~crc)!=profileRead32(trailer)||!file.seek(size-profile-4))return false;
    uint8_t bytesProfile[kProfileBytes48];ArenaSettings settings;if(file.read(bytesProfile,profile)!=profile||!settings.decode(bytesProfile,profile))return false;
    return file.seek(0);
  }
  bool largeReadBusy()const {
    // Flash/cache handlers yield while serviced in the loop. Do not admit a
    // fleet-sized read between dispatch's memory check and its journal commit.
    return pendingHttpWrite||httpWriteRunning||pendingBlobRequest||resultSize42||SnapshotResponse::largeBusy()||dispatchReadFence49.active(millis());
  }
  void httpResult42(AsyncWebServerRequest* request){
    if(largeReadBusy()){request->send(503,"text/plain",F("Host response busy; use /api/relay"));return;}
    if(!authorize(request))return;if(!cache.mounted||resultPending42){request->send(503,"text/plain",resultError42);return;}
    File file=LittleFS.open("/lg-result.bin","r");if(!validResult42(file)){request->send(404,"text/plain",F("No valid completed result captured"));return;}
    const size_t size=file.size();if(ESP.getFreeHeap()<size+6512){request->send(503,"text/plain",F("Result memory unavailable"));return;}
    auto* response=new(std::nothrow) SnapshotResponse(size,kMonitorMime);if(!response||!response->valid()){delete response;request->send(503,"text/plain",F("Result memory unavailable"));return;}
    uint8_t bytes[512];size_t left=size;while(left){const size_t count=min(left,sizeof(bytes));if(file.read(bytes,count)!=count||response->write(bytes,count)!=count){delete response;request->send(503,"text/plain",F("Result read failed"));return;}left-=count;}
    if(!response->complete()){delete response;request->send(503,"text/plain",F("Result read failed"));return;}response->addHeader("Cache-Control","no-store");response->addHeader("Connection","close");request->send(response);
  }
  class HexMonitorPrint41 : public Print {
   public:
    explicit HexMonitorPrint41(Print& target) : output(target) {}
    bool good = true;
    size_t write(uint8_t byte) override { return write(&byte, 1); }
    size_t write(const uint8_t* bytes, size_t size) override {
      if (!good || (size && !bytes)) {
        good = false;
        return 0;
      }
      const char* digits = "0123456789abcdef";
      char hex[64];
      size_t done = 0;
      while (done < size) {
        const size_t count = min(size - done, size_t(32));
        for (size_t i = 0; i < count; ++i) {
          hex[i * 2] = digits[bytes[done + i] >> 4];
          hex[i * 2 + 1] = digits[bytes[done + i] & 15];
        }
        if (output.write(reinterpret_cast<const uint8_t*>(hex), count * 2) != count * 2) {
          good = false;
          return done;
        }
        done += count;
      }
      return size;
    }

   private:
    Print& output;
  };
  class CommandAckContent41 : public AsyncAbstractResponse {
   public:
    // LGA1 contains zero bytes. String-based HTTP responses truncate at NUL;
    // this request-owned buffer is retained unchanged through the final TCP ACK.
    CommandAckContent41() {
      _contentType = kAckMime41;
      _contentLength = 20;
      _sendContentLength = true;
      _chunked = false;
    }
    bool valid() const { return _contentType.length() == strlen(kAckMime41); }
    void prepare(uint32_t request, const CommandResult41& result) {
      _code = result.status;
      encodeAck48(bytes, request, result.status, result.code, result.revision);
      sealed = true;
    }
    bool _sourceValid() const override { return sealed; }
    size_t _fillBuffer(uint8_t* output, size_t capacity) override {
      if (!sealed || !output) return 0;
      const size_t count = min(capacity, size_t(20 - cursor));
      if (count) memcpy(output, bytes + cursor, count);
      cursor += count;
      return count;
    }

   private:
    uint8_t bytes[20] = {};
    size_t cursor = 0;
    bool sealed = false;
  };
  class CommandResponse41 : public AsyncWebServerResponse {
   public:
    bool valid() const { return content.valid(); }
    void complete(uint32_t request, const CommandResult41& result) {
      if (ready) return;
      content.prepare(request, result);
      ready = true;
      if (owner) _respond(owner);
    }
    bool _sourceValid() const override { return true; }
    bool _started() const override { return started; }
    bool _finished() const override { return started && content._finished(); }
    bool _failed() const override { return started && content._failed(); }
    void _respond(AsyncWebServerRequest* request) override {
      owner = request;
      if (ready && !started) {
        started = true;
        content._respond(request);
      }
    }
    size_t _ack(AsyncWebServerRequest* request, size_t size, uint32_t at) override {
      if (!started) {
        _respond(request);
        return 0;
      }
      return content._ack(request, size, at);
    }

   private:
    CommandAckContent41 content;
    AsyncWebServerRequest* owner = nullptr;
    bool ready = false, started = false;
  };
  Radio* radioForCommands41 = nullptr;
  CommandResponse41* commandResponse41 = nullptr;
  AsyncWebServerRequest* commandOwner41 = nullptr;
  uint8_t commandBytes41[kCommandBufferBytes48] = {};
  size_t commandSize41 = 0, commandUsed41 = 0;
  uint32_t commandRequest41 = 0, commandStarted41 = 0, commandTerm41 = 0, commandCrc41 = 0,
           commandDeadline41 = 6000;
  uint8_t commandMain41 = 0, commandDestination41 = 0, commandRequester41 = 0;
  uint32_t resetValue49=0,resetAt49=0;uint8_t resetCopies49=0;
  bool handoffDescriptor49=false;
  bool commandReset49()const{return commandPending41()&&commandSize41>=28&&commandBytes41[8]==ResetDevice49;}
  bool commandPower410()const{return commandPending41()&&(commandSize41==26||commandSize41==28)&&commandBytes41[8]==LowPower410;}
  bool commandColour411()const{return commandPending41()&&commandSize41==27&&commandBytes41[8]==TargetSetup411;}
  bool commandTest411()const{return commandPending41()&&commandSize41==26&&commandBytes41[8]==TestMode411;}
  bool testStartReady411(uint8_t player,uint32_t now)const{
    if(!validPlayer48(player)||!test411.mode.state.valid||test411.mode.state.on())return false;
    const auto* gun=fleet.find(gunMac(player));if(!gun||!gun->statusFresh(now))return false;
    const uint8_t g=uint8_t(gun-fleet.devices);if(!(fleet.testKnownMask411&(uint64_t(1)<<g))||gun->testMode())return false;
    for(uint8_t side=0;side<2;++side){const uint8_t id=reporting47.kitTargets47[player-1][side];if(!id||id==255)return false;
      const auto* target=fleet.find(kitControlMac49(2,id));if(!target||!target->statusFresh(now))return false;
      const uint8_t slot=uint8_t(target-fleet.devices);if(!(fleet.testKnownMask411&(uint64_t(1)<<slot))||target->testMode())return false;}
    return true;
  }
  bool powerStartReady410(uint8_t player,uint32_t now)const{
    if(power410.on||!validPlayer48(player))return false;
    const auto* gun=fleet.find(gunMac(player));if(!gun||!gun->statusFresh(now)||!gun->lowPowerKnown()||gun->lowPower())return false;
    if(powerPending410&(uint64_t(1)<<uint8_t(gun-fleet.devices)))return false;
    for(uint8_t slot=0;slot<2;++slot){const uint8_t id=reporting47.kitTargets47[player-1][slot];if(!id||id==255)return false;
      const Mac target=kitControlMac49(2,id);const auto* device=fleet.find(target);
      if(!device||!device->statusFresh(now)||!device->lowPowerKnown()||device->lowPower()||(powerPending410&(uint64_t(1)<<uint8_t(device-fleet.devices))))return false;
    }
    return true;
  }
  bool commandHandoff49()const{return commandPending41()&&commandIssued41&&!handoffDescriptor49&&commandSize41==25&&commandBytes41[8]==SelectMain49&&commandTerm41!=UINT32_MAX;}
  bool commandIssued41 = false, commandBodyValid41 = false, commandDownstream41 = false,
       commandForwarded41 = false, commandLocal41 = false, commandExecuting41 = false;
  bool localCommandReady41 = false;
  uint32_t localCommandRequest41 = 0;
  CommandResult41 localCommandResult41{503, AckUnavailable41, 0};
  CommandSender41 commandSender41;
  CommandReceiver41 commandReceiver41;
  CommandHistory41 commandHistory41;
  bool commandPending41() const {
    return commandOwner41 || commandResponse41 || commandForwarded41 || commandLocal41;
  }
  bool remoteSound41(const ControlView41& command) const {
    return (command.operation == TestSound41 || command.operation == EditSoundMap41 || command.operation == EditVolume44 || command.operation == SelectMain49) &&
           command.target != selfId;
  }
  void cancelCommand41() {
    commandSender41.cancel();
    commandReceiver41.cancel();
    commandOwner41 = nullptr;
    commandResponse41 = nullptr;
    commandSize41 = commandUsed41 = 0;
    commandRequest41 = commandCrc41 = 0;
    handoffDescriptor49=false;
    testExit411=false;
    commandIssued41 = commandBodyValid41 = commandDownstream41 = commandForwarded41 =
        commandLocal41 = false;
  }
  CommandResult41 executeCommand41(uint8_t source, const uint8_t* bytes, size_t size,
                                   uint32_t now) {
    ControlView41 command;
    if (source < 1 || source > kPlayers || !decodeControl48(bytes, size, command))
      return {400, AckInvalid41, 0};
    if(selfId==role.id&&!mainOwnershipReady410)return {409,AckUnavailable41,0};
    if(command.expectedMain!=role.id||command.expectedMainTerm!=role.generation)return {409,AckNotMain41,0};
    // Compare the validated payload's checksum. CRC(frame including its CRC)
    // has a constant residue and cannot distinguish same-ID conflicting drafts.
    const uint32_t crc = controlRead32(bytes + size - 4);
    const auto* previous = commandHistory41.find(source, command.request, now);
    if (previous) {
      if (previous->crc != crc) return {409, AckConflict41, 0};
      return {previous->status, AckCode41(previous->code), previous->revision};
    }
    if (remoteSound41(command)) return {409, AckUnavailable41, 0};
    if (commandExecuting41) return {409, AckBusy41, 0};
    // Persistence can yield to TCP callbacks. Keep admission closed while the
    // handler borrows commandBytes41 so another body cannot overwrite its draft.
    commandExecuting41 = true;
    const CommandResult41 result =
        commandHandler41 ? commandHandler41(command) : CommandResult41{503, AckUnavailable41, 0};
    commandExecuting41 = false;
    commandHistory41.remember(source, command.request, crc, result.status, result.code,
                              result.revision, now);
    return result;
  }
  void sendCommandResult41(const Mac& peer, uint32_t request, const CommandResult41& result,
                           uint32_t generation) {
    if (!request || !isGun(peer) || !radioForCommands41 || !radioForCommands41->ready) return;
    Packet revision(kForwardRevision41, result.revision);
    revision.term = request;
    revision.inSession(0);
    radioForCommands41->send(peer, revision);
    Packet ack(kForwardAck41, request);
    ack.term = generation;
    ack.inSession(result.status | (uint16_t(result.code) << 9));
    radioForCommands41->send(peer, ack);
  }
  void finishCommand41(const CommandResult41& result, uint32_t now) {
    auto* response = commandResponse41;
    const uint32_t request = commandRequest41, crc = commandCrc41, generation = commandTerm41;
    const uint8_t requester = commandForwarded41?commandRequester41:selfId, main = commandMain41;
    const bool forwarded = commandForwarded41, local = commandLocal41;
    const bool handedOff=commandHandoff49()&&role.id==commandBytes41[9]&&role.generation==generation+1&&result.status==200;
    if ((forwarded||commandReset49()||commandPower410()||commandColour411()||commandTest411()) && request&&(!(commandReset49()||commandPower410()||commandColour411()||commandTest411())||!commandHistory41.find(requester,request,now)))
      commandHistory41.remember(requester, request, crc, result.status, result.code,
                                result.revision, now);
    cancelCommand41();
    if (local) {
      localCommandResult41 = result;
      localCommandRequest41 = request;
      localCommandReady41 = true;
    }
    if (response)
      response->complete(request, result);
    else if (forwarded && ((role.id == main && role.generation == generation && selfId == main)||handedOff))
      sendCommandResult41(gunMac(requester), request, result, generation);
    if (result.status >= 400 && commandError41) commandError41(result.code);
  }
  bool commandAccess41(AsyncWebServerRequest* request) const {
    if (!request || !request->client()) return false;
    const IPAddress peer = request->client()->remoteIP();
    if (arenaClient(peer[0], peer[1], peer[2], peer[3])) return true;
    return WiFi.status() == WL_CONNECTED &&
           (uint32_t(peer) & uint32_t(WiFi.subnetMask())) ==
               (uint32_t(WiFi.localIP()) & uint32_t(WiFi.subnetMask()));
  }
  void commandBody41(AsyncWebServerRequest* request, const uint8_t* bytes, size_t size,
                     size_t index, size_t total) {
    if (!index) {
      boundApiClient(request->client());
      const uint32_t now = millis();
      if (commandOwner41 && !commandResponse41 && !commandExecuting41 &&
          elapsed(now, commandStarted41, 3000))
        cancelCommand41();
      if (commandPending41() || commandExecuting41 || !enabled || !commandAccess41(request) ||
          cache.busy() || relayBusy() || pendingHttpWrite || httpWriteRunning ||
          pendingBlobRequest || total < 20 || total > sizeof(commandBytes41) ||
          total != request->contentLength() || !request->hasHeader("X-LaserGame-Control") ||
          request->getHeader("X-LaserGame-Control")->value() != "1" ||
          !request->hasHeader("Content-Type") ||
          request->getHeader("Content-Type")->value() != kControlMime41)
        return;
      commandOwner41 = request;
      commandSize41 = total;
      commandUsed41 = 0;
      commandBodyValid41 = true;
      commandStarted41 = now;
      commandDeadline41 = 6000;
      commandMain41 = role.id;
      commandTerm41 = role.generation;
      commandRequest41 = 0;
      commandIssued41 = false;
      request->onDisconnect([this, request]() {
        if (commandOwner41 == request) cancelCommand41();
      });
    }
    if (commandOwner41 != request || !commandBodyValid41) return;
    if (!bytes || total != commandSize41 || index != commandUsed41 ||
        size > commandSize41 - commandUsed41 || commandMain41 != role.id ||
        commandTerm41 != role.generation) {
      commandBodyValid41 = false;
      return;
    }
    memcpy(commandBytes41 + index, bytes, size);
    commandUsed41 += size;
  }
  void httpCommand41(AsyncWebServerRequest* request) {
    if (!authorize(request)) {
      if (commandOwner41 == request) cancelCommand41();
      return;
    }
    if (!request->hasHeader("X-LaserGame-Control") ||
        request->getHeader("X-LaserGame-Control")->value() != "1") {
      request->send(403, "text/plain", F("Missing control header"));
      if (commandOwner41 == request) cancelCommand41();
      return;
    }
    ControlView41 command;
    if (commandOwner41 != request) {
      request->send(503, "text/plain", F("Command slot unavailable"));
      return;
    }
    if (!commandBodyValid41 || commandUsed41 != commandSize41 ||
        elapsed(millis(), commandStarted41, 3000) || commandMain41 != role.id ||
        commandTerm41 != role.generation ||
        !decodeControl48(commandBytes41, commandSize41, command)) {
      cancelCommand41();
      request->send(400, "text/plain", F("Invalid or expired packed command"));
      return;
    }
    auto* response = new (std::nothrow) CommandResponse41();
    if (!response || !response->valid()) {
      delete response;
      cancelCommand41();
      request->send(503, "text/plain", F("No command response memory"));
      return;
    }
    commandRequest41 = command.request;
    commandCrc41 = controlRead32(commandBytes41 + commandSize41 - 4);
    commandIssued41 = false;
    commandResponse41 = response;
    request->send(response);
  }
  AsyncWebServer server{80};
  bool routesRegistered = false;
  DeferredApiResponse* pendingHttpWrite = nullptr;
  std::unique_ptr<FormFields> pendingHttpFields;
  uint8_t pendingHttpRoute = 0;
  bool httpWriteRunning = false;
  AsyncWebServerRequest* pendingBlobRequest = nullptr;
  uint8_t* pendingBlobBytes=nullptr; // ImageCache owns it only during cache copying.
  uint32_t pendingBlobOffset = 0;
  size_t pendingBlobSize = 0, pendingBlobUsed = 0;
  bool pendingBlobValid = false;
  Mac host;
  RadioEvent events[20];
  uint8_t eventHead = 0, eventCount = 0;
  uint32_t rx = 0, queued = 0, delivered = 0, sendErrors = 0, deliveryErrors = 0;
  uint32_t invalid = 0, overflow = 0, serviceGap = 0;
  Mac updateDevice;
  uint32_t updateToken = 0, updateAt = 0;
  uint8_t updateStatus = 0;
  bool updateShared = false;
  bool updateTransition() const {
    return updateToken && (updateStatus == 0 || updateStatus == UpdateAccepted) &&
           !elapsed(millis(), updateAt, 6000);
  }
  bool authorize(AsyncWebServerRequest* request) {
    boundApiClient(request->client());
    ++httpRequests;
    const IPAddress peer = request->client()->remoteIP();
    if (arenaClient(peer[0], peer[1], peer[2], peer[3])) return true;
    if (WiFi.status() == WL_CONNECTED &&
        (uint32_t(peer) & uint32_t(WiFi.subnetMask())) ==
            (uint32_t(WiFi.localIP()) & uint32_t(WiFi.subnetMask())))
      return true;
    request->send(403, "text/plain", F("Join the host gun Wi-Fi first"));
    return false;
  }
  bool privateAuthorize(AsyncWebServerRequest* request) {
    if (!authorize(request)) return false;
    if (request->authenticate("admin", LASERGAME_PASSWORD)) return true;
    request->requestAuthentication(AsyncAuthType::AUTH_BASIC, "LaserGame");
    return false;
  }
  static bool snapshotPage(const char* path, uint8_t& page) {
    if (!strcmp(path, "/api/devices")) {
      page = 0;
      return true;
    }
    if (strlen(path) == 14 && !strncmp(path, "/api/devices/", 13) && path[13] >= '1' &&
        path[13] <= '5') {
      page = path[13] - '0';
      return true;
    }
    return false;
  }
  class SnapshotCount : public Print {
   public:
    explicit SnapshotCount(size_t capacity) : limit(capacity) {}
    size_t write(const uint8_t*, size_t length) override {
      if (!good) return 0;
      if (length > limit - count) {
        good = false;
        return 0;
      }
      count += length;
      return length;
    }
    size_t write(uint8_t data) override { return write(&data, 1); }
    using Print::write;
    size_t size() const { return count; }
    bool valid() const { return good; }

   private:
    const size_t limit;
    size_t count = 0;
    bool good = true;
  };
  void httpSnapshot(AsyncWebServerRequest* request, uint8_t page) {
    if (!authorize(request)) return;
    if(largeReadBusy()){request->send(503,"text/plain",F("Host response busy; use /api/relay"));return;}
    if (cache.busy()) {
      request->send(503, "application/json",
                    F("{\"error\":{\"code\":\"CACHE_RECEIVING\",\"message\":\"Image cache busy; use "
                    "/api/relay for progress\"}}"));
      return;
    }
    if (relayToken && relayState >= 1 && relayState <= 3 && !relaySelf) {
      request->send(503, "application/json",
                    F("{\"error\":{\"code\":\"RECEIVER_UPDATING\",\"message\":\"Firmware stream in "
                    "progress; use /api/relay for progress\"}}"));
      return;
    }
    SnapshotCount count(snapshotCapacity(page));
    writeSnapshot(count, page);
    const size_t capacity = count.size() + 64;
    if (!count.valid()) {
      request->send(503, "text/plain", F("Snapshot too large"));
      return;
    }
    if (ESP.getFreeHeap() < capacity + 6512) {
      request->send(503, "text/plain", F("Host memory low"));
      return;
    }
    auto* response = new (std::nothrow) SnapshotResponse(capacity);
    if (!response || !response->valid()) {
      delete response;
      request->send(503, "text/plain", F("Host memory low"));
      return;
    }
    writeSnapshot(*response, page);
    if (!response->complete()) {
      delete response;
      request->send(503, "text/plain", F("Snapshot write failed"));
      return;
    }
    response->addHeader("Cache-Control", "no-store");
    response->addHeader("Connection", "close");
    ++httpReplies;
    request->send(response);
  }
  uint32_t snapshotCapacity(uint8_t page) const {
    uint32_t capacity = 4096 + (page ? 0 : uint32_t(eventCount) * 128);
    uint8_t index = 0;
    for (const auto& device : fleet.devices)
      if (device.seen && index++ / 8 == page) capacity += 1536;
    return capacity;
  }
  uint8_t pageCount() const {
    uint8_t count = 0;
    for (const auto& d : fleet.devices)
      if (d.seen) ++count;
    return max(uint8_t(1), uint8_t((count + 7) / 8));
  }
  size_t monitorCapacity() const {
    if (selfId < 1 || selfId > kPlayers || role.id < 1 || role.id > kPlayers || !role.generation ||
        wifi_get_channel() < 1 || wifi_get_channel() > 13 || relayState > 5 ||
        relayToken > 0xffffff || updateToken > 0xffffff)
      return 0;
    if (updateToken && !isGun(updateDevice) && !isTarget(updateDevice)) return 0;
    uint8_t devices = 0, relayLength = 0, cacheLength = 0;
    for (const auto& device : fleet.devices)
      if (device.seen) {
        if (!isGun(device.mac) && !isTarget(device.mac)) return 0;
        ++devices;
      }
    if (!monitorErrorLength(relayError, relayLength) ||
        !monitorErrorLength(cache.error, cacheLength))
      return 0;
    return monitorSize48(devices,eventCount,relayLength,cacheLength,homeSsid42().length(),arenaSsid42().length());
  }
  void httpMonitor(AsyncWebServerRequest* request) {
    if (!authorize(request)) return;
    if(largeReadBusy()){request->send(503,"text/plain",F("Host response busy; use /api/relay"));return;}
    if (cache.busy()) {
      request->send(503, "application/json",
                    F("{\"error\":{\"code\":\"CACHE_RECEIVING\",\"message\":\"Image cache busy; use "
                    "/api/relay for progress\"}}"));
      return;
    }
    if (relayToken && relayState >= 1 && relayState <= 3 && !relaySelf) {
      request->send(503, "application/json",
                    F("{\"error\":{\"code\":\"RECEIVER_UPDATING\",\"message\":\"Firmware stream in "
                    "progress; use /api/relay for progress\"}}"));
      return;
    }
    const size_t capacity = monitorCapacity();
    if (!capacity) {
      request->send(503, "text/plain", F("Monitor state unavailable"));
      return;
    }
    if (ESP.getFreeHeap() < capacity + 6512) {
      request->send(503, "text/plain", F("Host memory low"));
      return;
    }
    auto* response = new (std::nothrow) SnapshotResponse(capacity, kMonitorMime);
    if (!response || !response->valid()) {
      delete response;
      request->send(503, "text/plain", F("Host memory low"));
      return;
    }
    if (!writeMonitor(*response) || !response->complete()) {
      delete response;
      request->send(503, "text/plain", F("Monitor write failed"));
      return;
    }
    response->addHeader("Cache-Control", "no-store");
    response->addHeader("Connection", "close");
    ++httpReplies;
    request->send(response);
  }
  bool writeMonitor(Print& output, const ArenaSettings* profile = nullptr, const GameDescriptor42* descriptor = nullptr, const uint8_t* participantTeams = nullptr, uint16_t teamKnownMask = 32767) const {
    const ArenaSettings& frameArena=profile?*profile:arena;
    const GameDescriptor42& frameDescriptor=descriptor?*descriptor:descriptor42;
    const size_t capacity = monitorCapacity();
    if (!capacity) return false;
    const uint32_t now = millis();
    uint8_t devices = 0, relayLength = 0, cacheLength = 0;
    for (const auto& device : fleet.devices)
      if (device.seen) ++devices;
    if (!monitorErrorLength(relayError, relayLength) ||
        !monitorErrorLength(cache.error, cacheLength))
      return false;
    MonitorWriter48<Print> wire(output, capacity);
    wire.raw(kMonitorMagic48, sizeof(kMonitorMagic48));
    wire.u16(uint16_t(capacity));
    wire.u8(devices);
    wire.u8(eventCount);
    wire.u8(selfId);
    wire.u8(role.id);
    wire.u8(wifi_get_channel());
    wire.u8(kProtocolVersion);
    wire.u16((mainReady ? MonitorMainReady : 0) |
             (WiFi.status() == WL_CONNECTED ? MonitorHomeConnected : 0) |
             (enabled ? MonitorHttpEnabled : 0) |
             (WiFi.softAPDhcpServer().isRunning() ? MonitorDhcp : 0));
    wire.u16(kFirmwareCode);
    wire.u32(role.generation);
    wire.u16(frameDescriptor.valid()?frameDescriptor.match:fleet.runningMatch(now) ? fleet.runningMatch(now) : lastMatch);
    wire.u8(WiFi.softAPgetStationNum());
    wire.u8(esp_now_get_self_role());
    wire.u32(lastFlashResult());
    wire.u32(now / 1000);
    wire.u32(ESP.getFreeHeap());
    wire.u32(rx);
    wire.u32(queued);
    wire.u32(delivered);
    wire.u32(sendErrors);
    wire.u32(deliveryErrors);
    wire.u32(invalid);
    wire.u32(overflow);
    wire.u32(serviceGap);
    wire.u32(fleet.dropped);
    wire.u32(httpRequests);
    wire.u32(httpReplies);
    const IPAddress home = WiFi.localIP(), ap = WiFi.softAPIP();
    for (uint8_t index = 0; index < 4; ++index) wire.u8(home[index]);
    for (uint8_t index = 0; index < 4; ++index) wire.u8(ap[index]);
    uint8_t mac[6];
    WiFi.softAPmacAddress(mac);
    wire.raw(mac, sizeof(mac));
    wire.u8(relayState);
    wire.u8(0);
    wire.u32(relayToken);
    wire.u32(relayTransferred);
    wire.u32(relayBytes);
    wire.u32(cache.received);
    wire.u32(cache.expected);
    wire.u8(uint8_t(cache.receiving) | (uint8_t(cache.initializing) << 1));
    wire.u8(updateToken ? (isGun(updateDevice) ? 1 : 2) : 0);
    wire.u8(updateToken ? updateDevice.bytes[5] : 0);
    wire.u8(!updateToken                     ? 0
            : updateStatus == UpdateAccepted ? 2
            : updateStatus == UpdateBusy     ? 3
            : updateStatus == UpdateDisabled ? 4
            : elapsed(now, updateAt, 6000)   ? 5
                                             : 1);
    wire.u32(updateToken);
    wire.u8(relayLength);
    wire.u8(cacheLength);
    wire.u16(kProfileBytes48);
    const auto* self = fleet.find(host);
    WiFi.macAddress(mac);
    wire.raw(mac, sizeof(mac));
    wire.u16(self ? self->gun().clockEpoch : 0);
    const String homeName=homeSsid42(),arenaName=arenaSsid42();
    wire.u32(globalKnown42?globalRevision42:0);
    wire.u16((globalKnown42?2:0)|(globalKnown42&&globalPaused42?1:0));
    wire.u8(frameDescriptor.valid()?frameDescriptor.mode:0);
    wire.u8(frameDescriptor.valid()?(1|(frameDescriptor.ended?2:0)):0);
    const auto setup=profile?SetupState43():currentSetup43(now);
    const uint8_t policy=(profile?frameDescriptor.allTeams:1)|(frameDescriptor.valid()&&frameDescriptor.allTeams?2:0)|(setup.known?4:0)|(setup.busy?8:0)|(setup.failed?16:0)|(setup.errorCode<<5);
    wire.u32(frameArena.rulesRevision());wire.u8(4);wire.u8(homeName.length());wire.u8(arenaName.length());wire.u8(policy);
    wire.u32(frameDescriptor.valid()?uint32_t(frameDescriptor.id):0);wire.u32(frameDescriptor.valid()?uint32_t(frameDescriptor.id>>32):0);
    wire.u16(frameDescriptor.valid()?frameDescriptor.participants:0);wire.u16(setup.mask);wire.u32(setup.requestId);
    const bool creditsSettled=!frameDescriptor.valid()||!fleet.creditPending49(frameDescriptor.match,frameDescriptor.participants);
    for (const auto& device : fleet.devices)
      if (device.seen) {
        const bool teamKnown=!participantTeams||!isGun(device.mac)||!(frameDescriptor.participants&(uint16_t(1)<<(device.mac.bytes[5]-1)))||(teamKnownMask&(uint16_t(1)<<(device.mac.bytes[5]-1)));
        const bool fresh = teamKnown&&device.statusFresh(now),
                   clock = device.gun().hasClock && !elapsed(now, device.gun().clockAt, 4000);
        const bool rules = fleet.rulesFresh47(reporting47,device,now);
        const uint16_t flags =
            (device.online(now) ? MonitorOnline : 0) | (fresh ? MonitorStatusFresh : 0) |
            (device.hasDiagnostics && fleet.measurementFresh47(reporting47,device,MeasurementKind48::Diagnostics,now)
                 ? MonitorDiagnosticsFresh
                 : 0) |
            (device.hasResources && fleet.measurementFresh47(reporting47,device,MeasurementKind48::Resources,now) ? MonitorResourcesFresh
                                                                            : 0) |
            (device.hasUptime && fleet.measurementFresh47(reporting47,device,MeasurementKind48::Uptime,now) ? MonitorUptimeFresh : 0) |
            (device.scoreKnown() ? MonitorScoreKnown : 0) |
            (teamKnown&&creditsSettled&&device.scoreFresh(now) ? MonitorScoreFresh : 0) | (clock ? MonitorClockFresh : 0) |
            (device.gun().hasRules ? MonitorRulesKnown : 0) | (rules ? MonitorRulesFresh : 0) |
            (device.readyForMain(role.id, role.generation, now) ? MonitorControlReady : 0) |
            ((device.capabilities & 3) == 3 && fleet.capabilitiesFresh47(reporting47,device,now)
                 ? MonitorUpdateReady
                 : 0) |
            ((device.capabilities & 8) && fleet.capabilitiesFresh47(reporting47,device,now)
                 ? MonitorSharedReady
                 : 0) |
            (device.gun().friendlyFire ? MonitorFriendlyFire : 0) |
            (teamKnown&&device.hasStatus ? MonitorStatusKnown : 0)|(device.metadata.value.known&&device.metadata.value.valid(device.mac)?0x8000:0);
        wire.u8(isGun(device.mac) ? 1 : 2);
        wire.u8(device.mac.bytes[5]);
        wire.u8(device.protocol);
        wire.u8(((device.capabilities&16)&&fleet.capabilitiesFresh47(reporting47,device,now)?1:0)|(device.lowPower()?2:0)|(device.lowPowerKnown()?4:0)|
          (device.testMode()?8:0)|((fleet.testKnownMask411&(uint64_t(1)<<uint8_t(&device-fleet.devices)))?16:0));
        wire.u16(flags);
        wire.u16(device.firmware);
        wire.u16(device.match);
        wire.u8(device.gun().cheats);
        wire.u8(0);
        wire.u32(uint32_t(now - device.lastSeen));
        uint32_t status=device.status;
        if(participantTeams&&isGun(device.mac)&&(frameDescriptor.participants&(uint16_t(1)<<(device.mac.bytes[5]-1))))status=(status&~(uint32_t(15)<<13))|(uint32_t(participantTeams[device.mac.bytes[5]-1])<<13);
        wire.u32(status);
        wire.u32(device.uptime);
        wire.u32(device.rx);
        wire.u32(device.drops);
        wire.u32(device.heap);
        wire.u32(device.gap);
        wire.u32(clock ? (device.gun().globalPaused?device.gun().remaining:device.gun().remaining > uint32_t(now - device.gun().clockAt)
                              ? device.gun().remaining - uint32_t(now - device.gun().clockAt)
                              : 0)
                       : 0);
        wire.i32(device.gun().score);
        wire.u16(device.gun().kills);
        wire.u16(device.gun().deaths);
        wire.u32(device.gun().rules);
        const bool actionFresh = device.gun().hasAction && !elapsed(now, device.gun().actionAt, 4000);
        wire.u8(0);
        wire.u8(device.gun().capacity);
        wire.u8(uint8_t(device.gun().actionFlags &
                        (ActionReloading41 | ActionTeamConfirmed41 | ActionHasSavedKit41)) |
                (actionFresh ? ActionFresh41 : 0) | (device.gun().hasAction ? ActionKnown41 : 0)|
                (device.gun().disabled?32:0)|(device.gun().adminPaused?64:0)|
                (device.gun().shotsKnown&&fresh&&!elapsed(now,device.gun().shotsAt,4000)?128:0));
        wire.u8(device.gun().clockEpoch);
        wire.u32(actionFresh && (device.gun().disabled||device.gun().adminPaused||device.gun().globalPaused)?device.gun().actionRemaining:actionFresh && device.gun().actionRemaining > uint32_t(now - device.gun().actionAt)
                     ? device.gun().actionRemaining - uint32_t(now - device.gun().actionAt)
                     : 0);
        wire.u32(device.gun().namesRevision);
        wire.u32(device.gun().teamsRevision);
        wire.u32(device.gun().rulesRevision);
        wire.u32(device.gun().defaultsRevision);wire.u32(device.gun().adminRevision);wire.u32(device.gun().shots);
        uint8_t identity[8]={};if(device.metadata.value.known&&device.metadata.value.valid(device.mac))device.metadata.value.bytes(identity);wire.raw(identity,8);
      }
    for (uint8_t index = 0; index < eventCount; ++index) {
      const auto& event = events[(eventHead + 20 - 1 - index) % 20];
      wire.raw(event.from.bytes, sizeof(event.from.bytes));
      wire.u8(event.id);
      wire.u16(event.match);
      wire.u32(event.at);
      wire.u32(event.value);
      wire.u32(event.term);
    }
    wire.raw(reinterpret_cast<const uint8_t*>(relayError), relayLength);
    wire.raw(reinterpret_cast<const uint8_t*>(cache.error), cacheLength);
    wire.raw(reinterpret_cast<const uint8_t*>(homeName.c_str()),homeName.length());
    wire.raw(reinterpret_cast<const uint8_t*>(arenaName.c_str()),arenaName.length());
    uint8_t encodedProfile[kProfileBytes48];
    frameArena.encode(encodedProfile);
    wire.raw(encodedProfile, sizeof(encodedProfile));
    wire.u32(wire.checksum());
    return wire.complete();
  }
  static ApiResult apiError(uint16_t status, const String& message) {
    return {status, String("{\"error\":{\"code\":\"API_ERROR\",\"message\":\"") + message + "\"}}"};
  }
  static String macString(const Mac& mac) {
    char text[18];
    snprintf(text, sizeof(text), "%02x:%02x:%02x:%02x:%02x:%02x", mac.bytes[0], mac.bytes[1],
             mac.bytes[2], mac.bytes[3], mac.bytes[4], mac.bytes[5]);
    return String(text);
  }
  void httpRelay(AsyncWebServerRequest* request,bool scoped){
    if(!authorize(request))return;
    if(!scoped&&SnapshotResponse::largeBusy()){request->send(503,"text/plain",F("Host response busy; use /api/relay?scope=1"));return;}
    const String body=scoped?dispatchScopeSnapshot49():relaySnapshot();
    if(ESP.getFreeHeap()<body.length()+6512){request->send(503,"text/plain",F("Relay status memory unavailable"));return;}
    auto* response=new(std::nothrow) SnapshotResponse(body.length());
    if(!response||!response->valid()||response->write(reinterpret_cast<const uint8_t*>(body.c_str()),body.length())!=body.length()||!response->complete()){
      delete response;request->send(503,"text/plain",F("Relay status memory unavailable"));return;
    }
    ++httpReplies;request->send(response);
  }
  String relaySnapshot() const {
    const auto* device = fleet.find(relayDevice);
    const uint32_t heap=ESP.getFreeHeap(),block=ESP.getMaxFreeBlockSize();
    String result = F("{\"mainLease410\":true,\"lowPowerControl410\":true,\"kitControls49\":true,\"dispatchMemory49\":true,\"healthScope49\":true,\"irTiming49\":true,\"arena15V1\":true,\"scopedTelemetryV2\":true,\"scopedTelemetryV1\":true,\"efficientReportsV1\":true,\"runtimeMemoryV3\":true,\"relayFailureReport\":true,\"fleetMemoryV2\":true,\"txPeerCount\":")+String(Radio::registeredPeerCount())+F(",\"relayFirstBody\":true,\"relayCancel\":true,\"binaryCache\":true,\"cache\":{\"receiving\":") +
                    String(cache.receiving ? F("true") : F("false")) +
                    F(",\"initializing\":") + String(cache.initializing ? F("true") : F("false")) +
                    F(",\"total\":") + String(cache.expected) +
                    F(",\"received\":") + String(cache.received) + F(",\"error\":\"") +
                    String(cache.error) + F("\"},\"mainPlayer\":") + String(role.id) +
                    F(",\"mainTerm\":") + String(role.generation) +
                    F(",\"lastFlashToken\":") + String(lastFlashResult()) +
                    F(",\"relay\":{\"token\":") + String(relayToken) +
                    F(",\"state\":") + String(relayState) + F(",\"sent\":") + String(relayTransferred) +
                    F(",\"bytes\":") + String(relayBytes) + F(",\"error\":\"") + String(relayError) +
                    F("\",\"failureCode\":") + String(relayFailureCode) + F("}");
    result+=F(",\"dispatchImageGuard\":true,\"memory\":{\"heap\":")+String(heap)+F(",\"maxBlock\":")+String(block)+F(",\"monitorBytes\":")+String(monitorCapacity())+F(",\"apClients\":")+String(WiFi.softAPgetStationNum())+F(",\"largeSnapshot\":")+String(SnapshotResponse::largeBusy()?F("true"):F("false"))+F("},\"cachedImages\":{\"gun\":")+cachedManifest43("gun")+F(",\"target\":")+cachedManifest43("target")+F("}");
    result+=F(",\"standbyElectionV1\":true,\"homeOtaV1\":true,\"otaLifecycleV1\":true,\"gunOnlyPower412\":true,\"deviceTools411\":true,\"testMode411\":true,\"metadataReconcile410\":true,\"reconcileUpdates\":true,\"buildIdentity\":true,\"targetBuildIdentity\":true,\"buildNonce\":")+String(buildNonce)+F(",\"runningImageRelay\":true,\"runningImage\":")+runningManifest()+F(",\"device\":");
    if(!device)return result+F("null}");
    result += F("{\"kind\":\"") + String(isGun(relayDevice) ? F("gun") : F("target")) +
              F("\",\"id\":") + String(relayDevice.bytes[5]) +
              F(",\"online\":") + String(device->online(millis()) ? F("true") : F("false")) +
              F(",\"firmwareCode\":") + String(device->firmware) + F(",\"lastFlashToken\":") +
              String(relayDevice == host ? lastFlashResult() : device->lastFlashToken) + F("}}");
    return result;
  }
  String dispatchScopeSnapshot49()const{
    const auto* device=fleet.find(relayDevice);
    const uint32_t heap=ESP.getFreeHeap(),block=ESP.getMaxFreeBlockSize();
    String result=F("{\"dispatchMemory49\":true,\"mainPlayer\":")+String(role.id)+F(",\"mainTerm\":")+String(role.generation)+
      F(",\"lastFlashToken\":")+String(lastFlashResult())+F(",\"relay\":{\"token\":")+String(relayToken)+F(",\"state\":")+String(relayState)+
      F(",\"sent\":")+String(relayTransferred)+F(",\"bytes\":")+String(relayBytes)+F(",\"error\":\"")+String(relayError)+F("\"},\"device\":");
    if(!device)result+=F("null");
    else result+=F("{\"kind\":\"")+String(isGun(relayDevice)?F("gun"):F("target"))+F("\",\"id\":")+String(relayDevice.bytes[5])+
      F(",\"online\":")+String(device->online(millis())?F("true"):F("false"))+F(",\"firmwareCode\":")+String(device->firmware)+
      F(",\"lastFlashToken\":")+String(relayDevice==host?lastFlashResult():device->lastFlashToken)+F("}");
    return result+F(",\"memory\":{\"heap\":")+String(heap)+F(",\"maxBlock\":")+String(block)+
      F(",\"monitorBytes\":")+String(monitorCapacity())+F("}}");
  }
  String cachedManifest43(const char* kind)const{
    ImageMeta meta;if(!cache.metadata(kind,meta))return String(F("null"));for(uint8_t i=0;i<32;++i)if(hexDigit(meta.md5[i])<0)return String(F("null"));
    return F("{\"size\":")+String(meta.bytes)+F(",\"md5\":\"")+String(meta.md5)+F("\"}");
  }
  bool runningImageMeta(ImageMeta& meta)const {
    const auto& image=installedImage();if(!image.bytes||!image.fingerprint)return false;
    meta.bytes=image.bytes;memcpy(meta.md5,image.md5,33);return true;
  }
  void serviceBuildProbes(uint32_t now) {
    auto& target=fleet.targetBuild;
    if(target.pending){
      if(selfId!=role.id||target.mainTerm!=role.generation||elapsed(now,target.probeAt,3000)){target.pending=false;target.fingerprint=0;}
      else if(!target.attempts){Mac mac=gunMac(1);mac.bytes[4]=0x50;mac.bytes[5]=fleet.buildTargetId;
        if(queueDevice(mac,Packet(BuildProbe,target.nonce),now)){target.attempts=1;return;}}
    }
    for(uint8_t i=0;i<kPlayers;++i){auto& build=fleet.builds[i];if(!build.pending)continue;
      if(selfId!=role.id||build.mainTerm!=role.generation||elapsed(now,build.probeAt,3000)){build.pending=false;build.fingerprint=0;continue;}
      if(!build.attempts&&queueDevice(gunMac(i+1),Packet(BuildProbe,build.nonce),now)){build.attempts=1;return;}
    }
  }
  String runningManifest()const {
    ImageMeta meta;if(!runningImageMeta(meta))return String(F("null"));
    return F("{\"size\":")+String(meta.bytes)+F(",\"md5\":\"")+String(meta.md5)+F("\"}");
  }
  bool beginBuildProbe(uint16_t nonce,uint32_t now,uint8_t target=0) {
    if(startJob44.active())return false;
    if(!nonce||target==255||selfId!=role.id||fleet.anyPlaying(now)||cache.busy()||relayBusy())return false;
    if(target){Mac mac=gunMac(1);mac.bytes[4]=0x50;mac.bytes[5]=target;const auto* device=fleet.find(mac);if(!device||!device->statusFresh(now))return false;}
    if(nonce==buildNonce&&buildScope==role.generation&&target==fleet.buildTargetId)return true;
    if(fleet.targetBuild.pending&&!elapsed(now,fleet.targetBuild.probeAt,3000))return false;
    for(const auto& build:fleet.builds)if(build.pending&&!elapsed(now,build.probeAt,3000))return false;
    buildNonce=nonce;buildScope=role.generation;fleet.buildTargetId=target;fleet.targetBuild=GunBuildIdentity();
    if(target){Mac mac=gunMac(1);mac.bytes[4]=0x50;mac.bytes[5]=target;const auto* device=fleet.find(mac);
      if(!device||!device->statusFresh(now))return false;
      auto& build=fleet.targetBuild;build.nonce=nonce;build.probeAt=now;build.mainTerm=role.generation;build.firmware=device->firmware;build.pending=true;return true;}
    for(const auto& device:fleet.devices)if(device.mac!=host&&isGun(device.mac)&&device.statusFresh(now)){
      auto& build=fleet.builds[device.mac.bytes[5]-1];build=GunBuildIdentity();build.nonce=nonce;build.probeAt=now;build.mainTerm=role.generation;build.firmware=device.firmware;build.pending=true;
    }
    return true;
  }
  size_t buildsCapacity() const {if(fleet.buildTargetId)return 36;uint8_t count=0;for(const auto& device:fleet.devices)if(device.seen&&isGun(device.mac))++count;return 20+16*count;}
  bool writeBuilds(Print& output,uint16_t nonce,uint32_t now) const {
    uint8_t count=fleet.buildTargetId?1:0;if(!count)for(const auto& device:fleet.devices)if(device.seen&&isGun(device.mac))++count;
    MonitorWriter<Print,260> wire(output,20+16*count);
    wire.u8('L');wire.u8('G');wire.u8('B');wire.u8(2);wire.u8(selfId);wire.u8(role.id);wire.u8(count);wire.u8(0);wire.u32(role.generation);
    wire.u16(nonce);wire.u16(0);
    for(const auto& device:fleet.devices)if(device.seen&&(fleet.buildTargetId?isTarget(device.mac)&&device.mac.bytes[5]==fleet.buildTargetId:isGun(device.mac))) {
      const auto& build=fleet.buildTargetId?fleet.targetBuild:fleet.builds[device.mac.bytes[5]-1];
      const bool self=isGun(device.mac)&&device.mac==host&&installedImage().fingerprint;
      const bool known=device.online(now)&&device.statusFresh(now)&&(self||(build.fingerprint&&!build.pending&&(!nonce||build.nonce==nonce)&&build.mainTerm==role.generation&&build.firmware==device.firmware&&!elapsed(now,build.at,6000)));
      const uint64_t fingerprint=known?(self?installedImage().fingerprint:build.fingerprint):0;
      wire.u8(isGun(device.mac)?1:2);wire.u8(device.mac.bytes[5]);wire.u16(device.firmware);wire.u32(known?(self?0:uint32_t(now-build.at)):UINT32_MAX);
      wire.u32(uint32_t(fingerprint));wire.u32(uint32_t(fingerprint>>32));
    }
    wire.u32(wire.checksum());return wire.complete();
  }
  void httpBuilds(AsyncWebServerRequest* request) {
    if(!authorize(request))return;
    if(cache.busy()||relayBusy()){request->send(503,"text/plain",F("Build report busy"));return;}
    uint32_t nonce=0,target=0;const uint32_t now=millis();
    if(request->hasParam("target")&&(!request->hasParam("nonce")||!requestId(request->getParam("target")->value().c_str(),target)||target>254)){request->send(400,"text/plain",F("Invalid target probe"));return;}
    if(request->hasParam("nonce")){
      if(!privateAuthorize(request))return;
      if(!requestId(request->getParam("nonce")->value().c_str(),nonce)||nonce>65535||!beginBuildProbe(uint16_t(nonce),now,uint8_t(target))){request->send(409,"text/plain",F("Build probe unavailable"));return;}
    }
    const size_t size=buildsCapacity();
    if(ESP.getFreeHeap()<size+6000){request->send(503,"text/plain",F("Host memory low"));return;}
    auto* response=new(std::nothrow) SnapshotResponse(size,"application/vnd.lasergame.builds");
    if(!response||!response->valid()){delete response;request->send(503,"text/plain",F("Host memory low"));return;}
    if(!writeBuilds(*response,uint16_t(nonce),now)||!response->complete()){delete response;request->send(503,"text/plain",F("Build report unavailable"));return;}
    response->addHeader("Cache-Control","no-store");response->addHeader("Connection","close");request->send(response);
  }
  static void writeJsonString42(Print& json, const String& text) {
    json.print('"');
    for (size_t i=0;i<text.length();++i) {
      const uint8_t c=uint8_t(text[i]);
      if(c=='"'||c=='\\'){json.print('\\');json.print(char(c));}
      else if(c<32){char escaped[7];snprintf_P(escaped,sizeof(escaped),PSTR("\\u%04x"),c);json.print(escaped);}
      else json.print(char(c));
    }
    json.print('"');
  }
  void writeSnapshot(Print& json, uint8_t page = 0) const {
    const uint32_t now=millis();
    json.print(F("{\"apiVersion\":1,\"compactMonitor\":true,\"controlVersion\":4,\"firmware\":\"" LASERGAME_FIRMWARE_VERSION "\""));
    json.print(F(",\"demo\":false,\"hostPlayer\":")+String(selfId)+F(",\"mainPlayer\":")+String(role.id)+F(",\"mainTerm\":")+String(role.generation));
    const auto* mainPower=fleet.find(gunMac(role.id));json.print(F(",\"lowPower\":"));
    if(mainPower&&mainPower->statusFresh(now)&&mainPower->lowPowerKnown())json.print(mainPower->lowPower()?F("true"):F("false"));else json.print(F("null"));
    json.print(F(",\"testMode\":"));
    if(mainPower&&mainPower->firmware>=411&&mainPower->statusFresh(now)&&(fleet.testKnownMask411&(uint64_t(1)<<uint8_t(mainPower-fleet.devices))))json.print(mainPower->testMode()?F("true"):F("false"));else json.print(F("null"));
    const auto* clockSelf=fleet.find(host);json.print(F(",\"clockEpoch\":")+String(clockSelf?clockSelf->gun().clockEpoch:0));
    json.print(F(",\"page\":")+String(page)+F(",\"pages\":")+String(pageCount())+F(",\"protocol\":5,\"channel\":")+String(wifi_get_channel()));
    json.print(F(",\"radioIdentity\":{\"transportRole\":")+String(esp_now_get_self_role())+F(",\"station\":"));writeJsonString42(json,WiFi.macAddress());
    json.print(F(",\"ap\":"));writeJsonString42(json,WiFi.softAPmacAddress());json.print(F("}"));
    json.print(F(",\"httpEnabled\":")+String(enabled?F("true"):F("false"))+F(",\"httpRequests\":")+String(httpRequests)+F(",\"httpReplies\":")+String(httpReplies));
    json.print(F(",\"mainReady\":")+String(mainReady?F("true"):F("false"))+F(",\"lastFlashToken\":")+String(lastFlashResult()));
    json.print(F(",\"home\":{\"connected\":")+String(WiFi.status()==WL_CONNECTED?F("true"):F("false"))+F(",\"ip\":"));writeJsonString42(json,WiFi.localIP().toString());
    json.print(F(",\"ssid\":"));const String home=homeSsid42();if(home.length())writeJsonString42(json,home);else json.print(F("null"));json.print(F("}"));
    json.print(F(",\"ap\":{\"ip\":"));writeJsonString42(json,WiFi.softAPIP().toString());json.print(F(",\"dhcp\":")+String(WiFi.softAPDhcpServer().isRunning()?F("true"):F("false"))+F(",\"clients\":")+String(WiFi.softAPgetStationNum())+F(",\"ssid\":"));
    const String ap=arenaSsid42();if(ap.length())writeJsonString42(json,ap);else json.print(F("null"));json.print(F("},\"authMode\":\"wifi\",\"usbApiVersion\":1"));
    json.print(F(",\"relay\":{\"token\":")+String(relayToken)+F(",\"state\":")+String(relayState)+F(",\"sent\":")+String(relayTransferred)+F(",\"bytes\":")+String(relayBytes)+F(",\"error\":"));writeJsonString42(json,String(relayError));json.print(F("}"));
    json.print(F(",\"cache\":{\"receiving\":")+String(cache.receiving?F("true"):F("false"))+F(",\"initializing\":")+String(cache.initializing?F("true"):F("false"))+F(",\"received\":")+String(cache.received)+F(",\"total\":")+String(cache.expected)+F(",\"error\":"));writeJsonString42(json,String(cache.error));json.print(F("}"));
    const bool descriptorKnown=descriptor42.valid();
    json.print(F(",\"match\":")+String(descriptorKnown?descriptor42.match:fleet.runningMatch(now)?fleet.runningMatch(now):lastMatch));
    json.print(F(",\"meta\":{\"descriptorKnown\":")+String(descriptorKnown?F("true"):F("false"))+F(",\"gameId\":"));
    if(descriptorKnown){char id[17];snprintf_P(id,sizeof(id),PSTR("%08lx%08lx"),static_cast<unsigned long>(descriptor42.id>>32),static_cast<unsigned long>(uint32_t(descriptor42.id)));writeJsonString42(json,String(id));}else json.print(F("null"));
    json.print(F(",\"gameEnded\":"));json.print(descriptorKnown?descriptor42.ended?F("true"):F("false"):F("null"));
    json.print(F(",\"participantMask\":"));json.print(descriptorKnown?String(descriptor42.participants):String(F("null")));
    json.print(F(",\"mode\":"));json.print(descriptorKnown?descriptor42.mode?F("\"lives\""):F("\"score\""):F("null"));
    json.print(F(",\"teamPolicy\":"));json.print(descriptorKnown?descriptor42.allTeams?F("\"all-teams\""):F("\"zero-is-solo\""):F("null"));
    json.print(F(",\"rulesRevision\":")+String(arena.rulesRevision())+F("}"));
    json.print(F(",\"globalAdmin\":{\"known\":")+String(globalKnown42?F("true"):F("false"))+F(",\"revision\":"));json.print(globalKnown42?String(globalRevision42):String(F("null")));
    json.print(F(",\"paused\":"));json.print(globalKnown42?globalPaused42?F("true"):F("false"):F("null"));json.print(F("}"));
    const auto setup=currentSetup43(now);json.print(F(",\"setup\":{\"known\":")+String(setup.known?F("true"):F("false"))+F(",\"busy\":"));json.print(!setup.known?F("null"):setup.busy?F("true"):F("false"));json.print(F(",\"failed\":"));json.print(!setup.known?F("null"):setup.failed?F("true"):F("false"));json.print(F(",\"errorCode\":"));json.print(setup.known?String(setup.errorCode):String(F("null")));json.print(F(",\"mask\":"));json.print(setup.known?String(setup.mask):String(F("null")));json.print(F(",\"requestId\":"));json.print(setup.known?String(setup.requestId):String(F("null")));json.print('}');
    json.print(F(",\"uptime\":")+String(now/1000)+F(",\"heap\":")+String(ESP.getFreeHeap())+F(",\"rx\":")+String(rx)+F(",\"queued\":")+String(queued)+F(",\"delivered\":")+String(delivered)+F(",\"sendErrors\":")+String(sendErrors)+F(",\"deliveryErrors\":")+String(deliveryErrors)+F(",\"malformed\":")+String(invalid)+F(",\"overflow\":")+String(overflow)+F(",\"serviceGap\":")+String(serviceGap)+F(",\"registryDrops\":")+String(fleet.dropped)+F(",\"devices\":["));
    bool first=true;uint8_t index=0;
    const bool creditsSettled=!descriptor42.valid()||!fleet.creditPending49(descriptor42.match,descriptor42.participants);
    for(const auto& device:fleet.devices){
      if(!device.seen||index++/8!=page)continue;if(!first)json.print(',');first=false;
      const bool gun=isGun(device.mac),fresh=device.statusFresh(now),actionFresh=device.gun().hasAction&&!elapsed(now,device.gun().actionAt,4000),score=device.scoreKnown();
      const bool clock=device.gun().hasClock&&!elapsed(now,device.gun().clockAt,4000),shots=device.gun().shotsKnown&&fresh&&!elapsed(now,device.gun().shotsAt,4000);
      const bool metadata=device.metadata.value.known&&device.metadata.value.valid(device.mac);const uint32_t value=device.status;
      json.print(F("{\"mac\":"));writeJsonString42(json,macString(device.mac));json.print(F(",\"kind\":")+String(gun?F("\"gun\""):F("\"target\""))+F(",\"id\":")+String(device.mac.bytes[5])+F(",\"online\":")+String(device.online(now)?F("true"):F("false")));
      json.print(F(",\"lowPower\":"));if(device.statusFresh(now)&&device.lowPowerKnown())json.print(device.lowPower()?F("true"):F("false"));else json.print(F("null"));
      const bool testKnown411=device.firmware>=411&&fresh&&(fleet.testKnownMask411&(uint64_t(1)<<uint8_t(&device-fleet.devices)));
      json.print(F(",\"testMode\":"));if(testKnown411)json.print(device.testMode()?F("true"):F("false"));else json.print(F("null"));
      if(!gun){json.print(F(",\"idleHue\":"));if(device.firmware>=411&&fresh&&(value&(1u<<15)))json.print(String(uint8_t(value>>24)));else json.print(F("null"));
        json.print(F(",\"testDark\":"));if(testKnown411&&device.testMode())json.print(value&(1u<<14)?F("true"):F("false"));else json.print(F("null"));}
      json.print(F(",\"age\":"));json.print(device.hasStatus?String(uint32_t(now-device.lastSeen)/1000):String(F("null")));
      json.print(F(",\"hue\":")+String(uint8_t(value))+F(",\"protocol\":")+String(device.protocol)+F(",\"match\":")+String(device.match)+F(",\"statusFresh\":")+String(fresh?F("true"):F("false")));
      json.print(F(",\"updateReady\":")+String((device.capabilities&3)==3&&fleet.capabilitiesFresh47(reporting47,device,now)?F("true"):F("false"))+F(",\"sharedUpdateReady\":")+String((device.capabilities&8)&&fleet.capabilitiesFresh47(reporting47,device,now)?F("true"):F("false"))+F(",\"controlReady\":")+String(device.readyForMain(role.id,role.generation,now)?F("true"):F("false"))+F(",\"firmwareCode\":")+String(device.firmware));
      json.print(F(",\"uptime\":"));json.print(device.hasUptime&&fleet.measurementFresh47(reporting47,device,MeasurementKind48::Uptime,now)?String(device.uptime):String(F("null")));
      json.print(F(",\"rx\":"));json.print(device.hasDiagnostics&&fleet.measurementFresh47(reporting47,device,MeasurementKind48::Diagnostics,now)?String(device.rx):String(F("null")));
      json.print(F(",\"drops\":"));json.print(device.hasDiagnostics&&fleet.measurementFresh47(reporting47,device,MeasurementKind48::Diagnostics,now)?String(device.drops):String(F("null")));
      json.print(F(",\"heap\":"));json.print(device.hasResources&&fleet.measurementFresh47(reporting47,device,MeasurementKind48::Resources,now)?String(device.heap):String(F("null")));
      json.print(F(",\"gap\":"));json.print(device.hasResources&&fleet.measurementFresh47(reporting47,device,MeasurementKind48::Resources,now)?String(device.gap):String(F("null")));
      json.print(F(",\"factoryMac\":"));if(metadata){char factory[18];const auto& m=device.metadata.value.factory;snprintf_P(factory,sizeof(factory),PSTR("%02X:%02X:%02X:%02X:%02X:%02X"),m.bytes[0],m.bytes[1],m.bytes[2],m.bytes[3],m.bytes[4],m.bytes[5]);writeJsonString42(json,String(factory));}else json.print(F("null"));
      json.print(F(",\"sibling\":"));json.print(!gun&&metadata?String(device.metadata.value.sibling):String(F("null")));
      if(gun){
        const auto* team=arena.team(gunStatusTeam48(value));json.print(F(",\"name\":"));writeJsonString42(json,String(arena.playerName(device.mac.bytes[5])));
        json.print(F(",\"teamName\":"));if(device.hasStatus)writeJsonString42(json,String(team->name));else json.print(F("null"));char color[8];snprintf_P(color,sizeof(color),PSTR("#%06lx"),static_cast<unsigned long>(team->color()));json.print(F(",\"color\":"));if(device.hasStatus)writeJsonString42(json,String(color));else json.print(F("null"));
        json.print(F(",\"actionKnown\":")+String(device.gun().hasAction?F("true"):F("false"))+F(",\"actionFresh\":")+String(actionFresh?F("true"):F("false")));
        json.print(F(",\"teamConfirmed\":"));json.print(!device.gun().hasAction?F("null"):device.gun().actionFlags&ActionTeamConfirmed41?F("true"):F("false"));
        json.print(F(",\"hasSavedKit\":"));json.print(!device.gun().hasAction?F("null"):device.gun().actionFlags&ActionHasSavedKit41?F("true"):F("false"));
        json.print(F(",\"ammoMax\":"));json.print(actionFresh?String(device.gun().capacity):String(F("null")));
        json.print(F(",\"actionMs\":"));json.print(actionFresh?String(device.gun().disabled||device.gun().adminPaused||device.gun().globalPaused?device.gun().actionRemaining:device.gun().actionRemaining>uint32_t(now-device.gun().actionAt)?device.gun().actionRemaining-uint32_t(now-device.gun().actionAt):0):String(F("null")));
        json.print(F(",\"reloading\":")+String(actionFresh&&(device.gun().actionFlags&ActionReloading41)?F("true"):F("false"))+F(",\"clockEpoch\":")+String(device.gun().clockEpoch));
        json.print(F(",\"setupRevs\":{\"names\":")+String(device.gun().namesRevision)+F(",\"teams\":")+String(device.gun().teamsRevision)+F(",\"rules\":")+String(device.gun().rulesRevision)+F(",\"defaults\":")+String(device.gun().defaultsRevision)+F("}"));
        json.print(F(",\"team\":"));json.print(device.hasStatus?String(gunStatusTeam48(value)):String(F("null")));json.print(F(",\"remainingMs\":"));json.print(clock?String(device.gun().globalPaused?device.gun().remaining:device.gun().remaining>uint32_t(now-device.gun().clockAt)?device.gun().remaining-uint32_t(now-device.gun().clockAt):0):String(F("null")));
        json.print(F(",\"front\":")+String(fresh&&bool(value&256)?1:0)+F(",\"back\":")+String(fresh&&bool(value&512)?1:0)+F(",\"playing\":"));json.print(fresh?String(bool(value&1024)) :String(F("null")));
        json.print(F(",\"alive\":"));json.print(fresh?String(bool(value&2048)):String(F("null")));json.print(F(",\"lights\":")+String(bool(value&4096))+F(",\"ammo\":"));json.print(fresh?String((value>>17)&127):String(F("null")));
        const bool sameGame=descriptorKnown&&device.match==descriptor42.match;
        json.print(F(",\"respawns\":"));json.print(fresh&&sameGame&&!descriptor42.mode?String(value>>24):String(F("null")));json.print(F(",\"respawnsUnlimited\":"));json.print(!fresh||!sameGame?F("null"):!descriptor42.mode&&(value>>24)==255?F("true"):F("false"));
        json.print(F(",\"lives\":"));json.print(fresh&&sameGame&&descriptor42.mode?String((value>>24)+uint32_t(bool(value&2048))):String(F("null")));
        json.print(F(",\"score\":"));json.print(score?String(device.gun().score):String(F("null")));json.print(F(",\"kills\":"));json.print(score?String(device.gun().kills):String(F("null")));json.print(F(",\"deaths\":"));json.print(score?String(device.gun().deaths):String(F("null")));json.print(F(",\"scoreFresh\":")+String(creditsSettled&&device.scoreFresh(now)?F("true"):F("false")));
        json.print(F(",\"adminRevision\":"));json.print(device.gun().hasAction?String(device.gun().adminRevision):String(F("null")));
        json.print(F(",\"cheats\":"));json.print(device.gun().hasAction?String(device.gun().cheats):String(F("null")));
        json.print(F(",\"disabled\":"));json.print(!device.gun().hasAction?F("null"):device.gun().disabled?F("true"):F("false"));json.print(F(",\"enabled\":"));json.print(!device.gun().hasAction?F("null"):device.gun().disabled?F("false"):F("true"));
        json.print(F(",\"paused\":"));json.print(!device.gun().hasAction?F("null"):device.gun().adminPaused?F("true"):F("false"));json.print(F(",\"shotsKnown\":")+String(shots?F("true"):F("false"))+F(",\"shots\":"));json.print(shots?String(device.gun().shots):String(F("null")));
      }else{
        json.print(F(",\"actionKnown\":false,\"actionFresh\":false,\"ammoMax\":null,\"actionMs\":null,\"reloading\":false,\"teamConfirmed\":null,\"hasSavedKit\":null,\"clockEpoch\":")+String(device.gun().clockEpoch));
        json.print(F(",\"setupRevs\":{\"names\":")+String(device.gun().namesRevision)+F(",\"teams\":")+String(device.gun().teamsRevision)+F(",\"rules\":")+String(device.gun().rulesRevision)+F(",\"defaults\":")+String(device.gun().defaultsRevision)+F("}"));
        json.print(F(",\"cheats\":null,\"disabled\":null,\"paused\":null,\"enabled\":null,\"adminRevision\":null,\"shotsKnown\":false,\"shots\":null"));
        json.print(F(",\"finalized\":"));json.print(!device.hasStatus?F("null"):value&2048?F("true"):F("false"));json.print(F(",\"linked\":")+String(fresh&&bool(value&256)?1:0)+F(",\"paired\":"));json.print(device.hasStatus?String(bool(value&1024)):String(F("null")));json.print(F(",\"gun\":"));json.print(device.hasStatus?String((value>>16)&255):String(F("null")));json.print(F(",\"position\":"));
        if(metadata)json.print(device.metadata.value.position==2?F("\"Back\""):F("\"Front\""));else json.print(F("null"));
      }
      json.print('}');
    }
    json.print(F("],\"events\":["));for(uint8_t i=0;i<(page?0:eventCount);++i){if(i)json.print(',');const auto& event=events[(eventHead+19-i)%20];json.print(F("{\"at\":")+String(event.at)+F(",\"from\":"));writeJsonString42(json,macString(event.from));json.print(F(",\"id\":")+String(event.id)+F(",\"match\":")+String(event.match)+F(",\"value\":")+String(event.value)+F(",\"term\":")+String(event.term)+F("}"));}
    json.print(F("],\"arena\":"));writeArena41(json);json.print(F(",\"update\":"));
    if(updateToken){String state=updateStatus==UpdateAccepted?F("accepted"):updateStatus==UpdateBusy?F("busy"):updateStatus==UpdateDisabled?F("disabled"):elapsed(now,updateAt,6000)?F("timeout"):F("queued");json.print(F("{\"token\":")+String(updateToken)+F(",\"state\":"));writeJsonString42(json,String(state));json.print(F(",\"kind\":")+String(isGun(updateDevice)?F("\"gun\""):F("\"target\""))+F(",\"id\":")+String(updateDevice.bytes[5])+F(",\"ap\":\"lasergame-")+String(isGun(updateDevice)?F("gun"):F("target"))+F("-")+String(updateDevice.bytes[5])+F("\"}"));}else json.print(F("null"));json.print('}');
  }
  static void writeRules42(Print& json,const GameRules& r){
    json.print(F("{\"unsafeIr\":")+String(r.unsafeIr()?F("true"):F("false"))+F(",\"irCorrection\":")+String(r.irCorrection()?F("true"):F("false"))+F(",\"mode\":")+String(r.livesMode()?F("\"lives\""):F("\"score\""))+F(",\"respawnMs\":")+String(r.respawnMs)+F(",\"reloadMs\":")+String(r.reloadMs)+F(",\"fireIntervalMs\":")+String(r.fireIntervalMs)+F(",\"ammoMax\":")+String(r.ammoMax)+F(",\"lives\":")+String(r.lives)+F(",\"minutes\":")+String(r.minutes)+F(",\"lights\":")+String(r.lights()?F("true"):F("false"))+F(",\"friendlyFire\":")+String(r.friendlyFire()?F("true"):F("false"))+F(",\"ammoUnlimited\":")+String(r.unlimitedAmmo()?F("true"):F("false"))+F(",\"holdToFire\":")+String(r.holdToFire()?F("true"):F("false"))+F(",\"disableShootingSound\":")+String(r.disableShootingSound()?F("true"):F("false"))+F(",\"disableKillConfirmationSound\":")+String(r.disableKillConfirmationSound()?F("true"):F("false"))+F(",\"killFront\":")+String(r.killFront)+F(",\"killBack\":")+String(r.killBack)+F(",\"deathFront\":")+String(r.deathFront)+F(",\"deathBack\":")+String(r.deathBack));
    if(r.irDecoder())json.print(F(",\"irDecoder\":")+String(r.irDecoder()));
    json.print('}');
  }
  void writeArena41(Print& json) const {
    json.print(F("{\"teamPolicy\":\"all-teams\",\"names\":["));for(uint8_t i=1;i<=kPlayers;++i){if(i>1)json.print(',');writeJsonString42(json,String(arena.playerName(i)));}
    json.print(F("],\"teams\":["));for(uint8_t i=0;i<kTeams;++i){if(i)json.print(',');const auto* t=arena.team(i);char color[8];snprintf_P(color,sizeof(color),PSTR("#%06lx"),static_cast<unsigned long>(t->color()));json.print(F("{\"id\":")+String(i)+F(",\"name\":"));writeJsonString42(json,String(t->name));json.print(F(",\"color\":"));writeJsonString42(json,String(color));json.print(F(",\"lightsOff\":")+String(t->lightsOff()?F("true"):F("false"))+F("}"));}
    json.print(F("],\"rules\":"));writeRules42(json,arena.rules());json.print(F(",\"defaults\":"));writeRules42(json,arena.defaults());
    json.print(F(",\"revisions\":{\"names\":")+String(arena.namesRevision())+F(",\"teams\":")+String(arena.teamsRevision())+F(",\"rules\":")+String(arena.rulesRevision())+F(",\"defaults\":")+String(arena.defaultsRevision())+F("}}"));
  }
  void httpControl(AsyncWebServerRequest* request, uint8_t route) {
    if (!authorize(request)) return;
    if(route<=1){request->send(409,"text/plain",F("Use scoped LGC4 controls"));return;}
    if (!request->hasHeader("X-LaserGame-Control") ||
        request->getHeader("X-LaserGame-Control")->value() != "1") {
      request->send(403, "text/plain", F("Missing control header"));
      return;
    }
    if (request->contentLength() > 256) {
      request->send(400, "text/plain", F("Invalid request"));
      return;
    }
    const auto param = [request](const char* key) -> String {
      return request->hasParam(key, true) ? request->getParam(key, true)->value() : String();
    };
    const String action = param("action"), player = param("player"), kind = param("kind"),
                 id = param("id");
    const ApiResult result =
        route == 0   ? controlAction(player.c_str(), action.c_str())
        : route == 1 ? matchAction(action.c_str())
        : route == 2 ? maintenanceAction(kind.c_str(), id.c_str())
                     : configAction(player.c_str(), param("rule").c_str(), param("value").c_str());
    request->send(result.status, "application/json", result.body);
  }
  void httpImage(AsyncWebServerRequest* request, uint8_t route) {
    if (!privateAuthorize(request)) return;
    if (!request->hasHeader("X-LaserGame-Control") ||
        request->getHeader("X-LaserGame-Control")->value() != "1" ||
        request->contentLength() > 256) {
      request->send(400, "text/plain", F("Invalid image request"));
      return;
    }
    FormFields fields;
    for (size_t i = 0; i < request->params(); ++i) {
      auto* p = request->getParam(i);
      if (!p->isPost() || p->isFile()) continue;
      if (!fields.add(p->name().c_str(),p->value().c_str())) {
        request->send(400, "text/plain", F("Invalid fields"));
        return;
      }
    }
    if (pendingHttpWrite || httpWriteRunning || pendingBlobRequest) {
      request->send(503, "text/plain", F("A flash write is pending"));
      return;
    }
    if(ESP.getFreeHeap()<6512+sizeof(FormFields)+sizeof(DeferredApiResponse)){
      request->send(503,"text/plain",F("Write snapshot memory unavailable"));return;
    }
    std::unique_ptr<FormFields> snapshot(new(std::nothrow) FormFields(fields));
    auto* response = new(std::nothrow) DeferredApiResponse();
    if(!snapshot||!response){delete response;request->send(503,"text/plain",F("Write snapshot memory unavailable"));return;}
    pendingHttpFields = std::move(snapshot);
    pendingHttpRoute = route;
    pendingHttpWrite = response;
    request->onDisconnect([this, response]() {
      if (pendingHttpWrite == response) {
        pendingHttpWrite = nullptr;
        if(!httpWriteRunning)pendingHttpFields.reset();
      }
    });
    request->send(response);
  }
  bool blobHeaders(AsyncWebServerRequest* request, uint32_t& offset) const {
    if (!request->contentLength() || request->contentLength() > ImageCache::kMaxBinaryChunk ||
        request->contentType() != "application/octet-stream" ||
        !request->hasHeader("X-LaserGame-Control") ||
        request->getHeader("X-LaserGame-Control")->value() != "1" ||
        !request->hasHeader("X-LaserGame-Offset"))
      return false;
    const String value = request->getHeader("X-LaserGame-Offset")->value();
    offset = 0;
    return value.length() <= 10 && (value == "0" || requestId(value.c_str(), offset));
  }
  void httpBlobBody(AsyncWebServerRequest* request, uint8_t* data, size_t length, size_t index,
                    size_t total) {
    if (!index && pendingBlobRequest != request) {
      boundApiClient(request->client());
      uint32_t offset = 0;
      if (pendingBlobRequest || pendingHttpWrite || httpWriteRunning ||
          !cache.receiving || !cache.chunkWorkspace() ||
          !blobHeaders(request, offset) || !request->authenticate("admin", LASERGAME_PASSWORD) ||
          total != request->contentLength())
        return;
      pendingBlobBytes=cache.chunkWorkspace();
      pendingBlobRequest = request;
      pendingBlobOffset = offset;
      pendingBlobSize = total;
      pendingBlobUsed = 0;
      pendingBlobValid = true;
      request->onDisconnect([this, request]() {
        if (pendingBlobRequest == request) pendingBlobRequest = nullptr;
      });
    }
    if (pendingBlobRequest != request) return;
    if (!pendingBlobValid || total != pendingBlobSize || index != pendingBlobUsed ||
        length > pendingBlobSize - pendingBlobUsed || (!data && length)) {
      pendingBlobValid = false;
      return;
    }
    if (length) memcpy(pendingBlobBytes + pendingBlobUsed, data, length);
    pendingBlobUsed += length;
  }
  void httpBlob(AsyncWebServerRequest* request) {
    if(setupBusy43()){request->send(409,"text/plain",F("Team setup in progress"));return;}
    if (!privateAuthorize(request)) {
      if (pendingBlobRequest == request) pendingBlobRequest = nullptr;
      return;
    }
    uint32_t offset = 0;
    if (!blobHeaders(request, offset) ||
        (pendingBlobRequest == request &&
         (!pendingBlobValid || pendingBlobUsed != pendingBlobSize ||
          offset != pendingBlobOffset))) {
      if (pendingBlobRequest == request) pendingBlobRequest = nullptr;
      request->send(400, "text/plain", F("Invalid binary image chunk"));
      return;
    }
    if (pendingBlobRequest != request || pendingHttpWrite || httpWriteRunning) {
      request->send(503, "text/plain", F("A binary cache write is pending"));
      return;
    }
    auto* response = new DeferredApiResponse();
    pendingHttpRoute = 3;
    pendingHttpWrite = response;
    request->onDisconnect([this, request, response]() {
      if (pendingBlobRequest == request) pendingBlobRequest = nullptr;
      if (pendingHttpWrite == response) pendingHttpWrite = nullptr;
    });
    request->send(response);
  }
  ApiResult blobAction() {
    if (selfId != role.id || fleet.anyPlaying(millis()) || relayBusy())
      return apiError(409, F("Image upload is unavailable"));
    if (!cache.chunkBytes(pendingBlobOffset, pendingBlobBytes, pendingBlobSize))
      return apiError(409, cache.error);
    return {200, "{\"received\":" + String(cache.received) + "}"};
  }
  bool relayBusy() const { return homeJobs.busy()||(relayToken && relayState != 4 && relayState != 5); }
  bool saveHomeJournal(){
    uint8_t bytes[101]={};memcpy(bytes,"HO13",4);
    for(uint8_t i=0;i<HomeOtaJobs::kCapacity;++i){const auto& job=homeJobs.jobs[i];const size_t at=4+i*31;
      memcpy(bytes+at,&job.image.packet,12);memcpy(bytes+at+12,job.image.extra,12);memcpy(bytes+at+24,job.device.bytes,6);bytes[at+30]=job.state;}
    profileWrite32(bytes+97,profileCrc41(bytes,97));
    File file=LittleFS.open("/lg-home.tmp","w");
    if(!file||file.write(bytes,sizeof(bytes))!=sizeof(bytes)){file.close();return false;}
    file.close();uint8_t verified[101];File check=LittleFS.open("/lg-home.tmp","r");
    const bool valid=check&&check.size()==sizeof(verified)&&check.read(verified,sizeof(verified))==sizeof(verified)&&!memcmp(bytes,verified,sizeof(bytes));check.close();
    if(!valid||!LittleFS.rename("/lg-home.tmp","/lg-home.bin"))return false;homeJobs.dirty=false;return true;
  }
  void loadHomeJournal(){
    if(!cache.mounted||!LittleFS.exists("/lg-home.bin"))return;
    uint8_t bytes[101];File file=LittleFS.open("/lg-home.bin","r");
    homeJournalValid=file&&file.size()==sizeof(bytes)&&file.read(bytes,sizeof(bytes))==sizeof(bytes)&&
      !memcmp(bytes,"HO13",4)&&profileRead32(bytes+97)==profileCrc41(bytes,97);file.close();
    if(!homeJournalValid)return;
    for(uint8_t i=0;i<HomeOtaJobs::kCapacity;++i){auto& job=homeJobs.jobs[i];const size_t at=4+i*31;
      job.state=bytes[at+30];if(!job.state)continue;
      memcpy(&job.image.packet,bytes+at,12);memcpy(job.image.extra,bytes+at+12,12);memcpy(job.device.bytes,bytes+at+24,6);
      if(!validReport47(job.image)||job.image.packet.idMessage!=kHomeOta||(!isGun(job.device)&&!isTarget(job.device))||job.state>5){homeJournalValid=false;return;}
      if(job.busy()){job.state=job.device==host&&job.image.packet.term==role.generation&&lastFlashResult()==job.image.packet.value&&kFirmwareCode==profileRead16(job.image.extra+8)?5:4;homeJobs.dirty=true;}
    }
  }
  void serviceHomeJobs(uint32_t now){
    if(!homeJournalValid||!radioForCommands41)return;
    for(auto& job:homeJobs.jobs)if(job.busy()){
      if(role.id!=selfId||job.image.packet.term!=role.generation){homeJobs.fail(job);continue;}
      const auto* device=fleet.find(job.device);
      if(device)homeJobs.recovered(job,device->firmware,job.device==host?lastFlashResult():device->lastFlashToken,device->statusFresh(now));
    }
    if(homeJobs.dirty&&!saveHomeJournal()){homeJournalValid=false;return;}
    auto* job=homeJobs.next(now);if(!job)return;
    if(job->device==host){
      // Announce the existing bounded election hold before Main leaves radio.
      if(job->attempts<2){Packet hold(MainClaim,role.id);hold.term=role.generation;
        hold.inSession(kMainLeaseTag410|kMainMature410|kMainFrozen410);radioForCommands41->broadcast(hold);++job->attempts;return;}
      job->attempts=3;job->state=2;homeSelfRequested=job;return;
    }
    if(job->announce){Packet claim(MainClaim,role.id);claim.term=role.generation;radioForCommands41->send(job->device,claim);job->announce=false;}
    else{radioForCommands41->sendReport(job->device,job->image);++job->attempts;job->announce=true;job->state=2;}
  }
  String homeSnapshot(uint32_t token){
    const auto* job=homeJobs.find(token);const auto* device=job?fleet.find(job->device):nullptr;
    String body=F("{\"mainPlayer\":")+String(role.id)+F(",\"mainTerm\":")+String(role.generation)+F(",\"token\":")+String(token)+
      F(",\"state\":")+String(job?job->state:0)+F(",\"kind\":\"")+String(job&&isGun(job->device)?F("gun"):F("target"))+
      F("\",\"id\":")+String(job?job->device.bytes[5]:0)+F(",\"online\":")+String(device&&device->statusFresh(millis())?F("true"):F("false"))+
      F(",\"firmwareCode\":")+String(device?device->firmware:0)+F(",\"lastFlashToken\":")+String(job&&job->device==host?lastFlashResult():device?device->lastFlashToken:0)+
      F(",\"memory\":{\"heap\":")+String(ESP.getFreeHeap())+F(",\"maxBlock\":")+String(ESP.getMaxFreeBlockSize())+F(",\"monitorBytes\":")+String(monitorCapacity())+F("}}");
    return body;
  }
  ApiResult homeAction(const FormFields& fields){
    uint32_t token=0;if(!fields.get("token")||!requestId(fields.get("token"),token)||token>0xffffff)return apiError(400,F("Invalid home token"));
    if(fields.get("action")){
      if(strcmp(fields.get("action"),"cancel")||selfId!=role.id||!homeJobs.cancel(token))return apiError(409,F("Home job may already be flashing; wait for its result"));
      if(!saveHomeJournal())return apiError(503,F("Cannot journal home cancellation"));return {200,homeSnapshot(token)};
    }
    if(selfId!=role.id||!mainReady||storageGuard().failed||!homeJournalValid||!cache.mounted||cache.busy()||
       (relayToken&&relayState!=4&&relayState!=5)||fleet.anyPlaying(millis())||(descriptor42.valid()&&!descriptor42.ended)||
       test411.mode.state.on()||startJob44.active()||setupBusy43()||commandPending41()||commandExecuting41)
      return apiError(409,F("Stop games/testing and finish pending operations before home OTA"));
    const String scope=String(role.id)+","+String(role.generation);
    if(!fields.get("scope")||scope!=fields.get("scope"))return apiError(409,F("Home OTA Main scope changed"));
    uint8_t id=0;if(!fields.get("kind")||!fields.get("id")||!ImageCache::kindValid(fields.get("kind"))||!parseDeviceId(fields.get("id"),id)||
       (!strcmp(fields.get("kind"),"gun")&&id>kPlayers))return apiError(400,F("Invalid home receiver"));
    RadioReport47 image;image.packet=Packet(kHomeOta,token);image.packet.term=role.generation;
    if(!parseHomeOtaSpec(fields.get("job"),image))return apiError(400,F("Invalid home image job"));
    const IPAddress address(image.extra[0],image.extra[1],image.extra[2],image.extra[3]);const uint32_t mask=uint32_t(WiFi.subnetMask()),local=uint32_t(WiFi.localIP());
    if(WiFi.status()!=WL_CONNECTED||!*LASERGAME_HOME_SSID||!mask||(uint32_t(address)&mask)!=(local&mask)||uint32_t(address)==local)
      return apiError(409,F("Connect Main and the updater to the same home LAN"));
    const uint32_t heap=ESP.getFreeHeap();const bool large=SnapshotResponse::largeBusy();
    if(heap<12422||large)return {503,F("{\"error\":{\"code\":\"API_ERROR\",\"message\":\"Home dispatch memory busy; receiver untouched\"},\"memory\":{\"heap\":")+
      String(heap)+F(",\"required\":12422,\"largeSnapshot\":")+String(large?F("true"):F("false"))+F("}}")};
    Mac receiver=gunMac(id);if(!strcmp(fields.get("kind"),"target"))receiver.bytes[4]=0x50;
    const auto* device=fleet.find(receiver);
    if(!device||!device->statusFresh(millis())||device->firmware<413||!(device->capabilities&8)||
       (receiver!=host&&!device->readyForMain(role.id,role.generation,millis()))||token==device->lastFlashToken)
      return apiError(409,F("Receiver needs verified home OTA migration/readiness first"));
    if(receiver==host&&homeJobs.busy())return apiError(409,F("Verify receivers before Main"));
    if(!homeJobs.add(receiver,image,millis()))return apiError(409,F("Home OTA slots busy or token reused"));
    if(!saveHomeJournal()){homeJobs.cancel(token);return apiError(503,F("Cannot journal home job; receiver untouched"));}
    return {202,homeSnapshot(token)};
  }
  bool arpMaintenanceAddresses(const Mac& client, uint32_t& occupied) const {
    if (!client.valid()) return false;
    bool known = false;
    for (size_t index = 0; index < ARP_TABLE_SIZE; ++index) {
      ip4_addr_t* address = nullptr;
      struct netif* interface = nullptr;
      struct eth_addr* hardware = nullptr;
      if (!etharp_get_entry(index, &address, &interface, &hardware) || !address || !interface ||
          !hardware || netif_ip4_addr(interface)->addr != uint32_t(WiFi.softAPIP()) ||
          memcmp(hardware->addr, client.bytes, 6))
        continue;
      const IPAddress ip(address->addr);
      if (ip[0] != 192 || ip[1] != 168 || ip[2] != 4 || ip[3] < 2 || ip[3] == 255) continue;
      known = true;
      if (ip[3] >= 20 && ip[3] <= 51) occupied |= uint32_t(1) << (ip[3] - 20);
    }
    return known;
  }
  uint8_t availableMaintenanceAddress(uint8_t slot, bool main, const Mac& candidate = Mac()) const {
    if (slot >= Fleet::kCapacity) return 0;
    if (main) return maintenanceAddress(slot, true);
    uint32_t occupied = 0;
    const uint8_t relayAddress = uint8_t(relayToken), updateAddress = uint8_t(updateToken);
    const bool knownRelay = relayToken && !relaySelf && relayAddress >= 20 && relayAddress <= 51;
    const bool knownUpdate = updateShared && updateToken && updateStatus <= UpdateAccepted &&
                             updateAddress >= 20 && updateAddress <= 51;
    const auto* receiver = fleet.find(relayDevice);
    if (knownRelay && relayState == 4 && (!receiver || !receiver->online(millis())))
      occupied |= uint32_t(1) << (relayAddress - 20);
    const auto* maintenanceDevice = fleet.find(updateDevice);
    if (knownUpdate &&
        (!maintenanceDevice || !maintenanceDevice->online(millis()) || updateTransition()))
      occupied |= uint32_t(1) << (updateAddress - 20);
    // SDK IPs are network-order words; IPAddress indexes their raw octets.
    // Static clients may have IP=0 because only DHCP populates this SDK field.
    // Valid AP ARP entries or a bound job supply known assignments. ARP entry
    // ages are not exposed; this checks cached observations, not DHCP leases.
    const uint8_t expected = wifi_softap_get_station_num();
    auto* station = wifi_softap_get_station_info();
    uint8_t count = 0;
    bool verified = expected <= 4, alreadyAssociated = false;
    while (station && count < 4) {
      ++count;
      const Mac client(station->bssid);
      if (candidate.valid() && client == candidate) alreadyAssociated = true;
      const IPAddress ip(station->ip.addr);
      if (station->ip.addr) {
        if (ip[0] == 192 && ip[1] == 168 && ip[2] == 4 && ip[3] >= 20 && ip[3] <= 51)
          occupied |= uint32_t(1) << (ip[3] - 20);
      } else {
        bool known = arpMaintenanceAddresses(client, occupied);
        if (knownRelay && client == relayDevice) {
          occupied |= uint32_t(1) << (relayAddress - 20);
          known = true;
        }
        if (knownUpdate && client == updateDevice) {
          occupied |= uint32_t(1) << (updateAddress - 20);
          known = true;
        }
        if (!known) verified = false;
      }
      station = STAILQ_NEXT(station, next);
    }
    if (station || count != expected || expected != wifi_softap_get_station_num()) verified = false;
    // An existing receiver needs no additional AP slot; a new one does.
    if (expected >= 4 && !alreadyAssociated) verified = false;
    wifi_softap_free_station_info();
    return verified ? maintenanceAddress(slot, false, occupied) : 0;
  }
  ApiResult reconcileAction(const FormFields& fields) {
    if(startJob44.active())return apiError(409,F("Game start pending"));
    uint8_t id=0;uint32_t expected=0,main=0;
    const char* kind=fields.get("kind")?fields.get("kind"):"target";
    if(!parseDeviceId(fields.get("id"),id)||!fields.get("term")||!requestId(fields.get("term"),expected)||!fields.get("main")||!requestId(fields.get("main"),main))return apiError(400,F("Invalid synchronization request"));
    if(!ImageCache::kindValid(kind)||(!strcmp(kind,"gun")&&id>kPlayers))return apiError(400,F("Invalid synchronization device"));
    if(selfId!=role.id||main!=role.id||expected!=role.generation)return apiError(409,F("Main changed; synchronization cancelled"));
    if((mainChangeBlocked410&&mainChangeBlocked410())||(descriptor42.valid()&&!descriptor42.ended)||cache.busy()||relayBusy()||fleet.anyPlaying(millis())||setupBusy43()||commandPending41()||commandExecuting41)return apiError(409,F("Stop games and finish pending operations first"));
    Mac target=gunMac(id);if(!strcmp(kind,"target"))target.bytes[4]=0x50;const uint32_t now=millis();const auto* device=fleet.find(target);
    if(!device||!(device->capabilities&8)||!fleet.capabilitiesFresh47(reporting47,*device,now))return apiError(409,F("Target update capability is not fresh"));
    uint32_t maximum=role.generation;bool changed=false;
    const uint8_t reported=device->mainPlayer;const uint32_t reportedTerm=device->mainGeneration;
    const bool renew=reportedTerm&&(reportedTerm>role.generation||(reportedTerm==role.generation&&reported>role.id));
    if((renew||!device->readyForMain(role.id,role.generation,now))&&!commands.canAddDevice(target))
      return apiError(409,F("Synchronization command slot busy; retry when it clears"));
    if(renew){
      for(const auto& peer:fleet.devices)if(fleet.capabilitiesFresh47(reporting47,peer,now)&&peer.mainGeneration>maximum)maximum=peer.mainGeneration;
      if(maximum==UINT32_MAX)return apiError(409,F("Controller counter exhausted; USB recovery required"));
      MainRole next=role;if(!next.accept(selfId,maximum+1))return apiError(409,F("Cannot renew controller claim"));
      saveRole(next);if(next.dirty)return apiError(503,F("Controller claim could not be saved"));
      role=next;changed=true;
      // Queue only after persistence; ordinary gameplay state is not changed.
    }
    if(!device->readyForMain(role.id,role.generation,now)&&!queueDevice(target,Packet(MainClaim,role.id),now))
      return apiError(409,F("Synchronization command could not be queued; retry when it clears"));
    return {200,F("{\"hostPlayer\":")+String(selfId)+F(",\"mainTerm\":")+String(role.generation)+F(",\"reportedMain\":")+String(reported)+F(",\"reportedTerm\":")+String(reportedTerm)+F(",\"changed\":")+String(changed?F("true"):F("false"))+F("}")};
  }
  ApiResult imageAction(const FormFields& fields) {
    if(test411.mode.state.on()){
      const auto stopped=beginTestTransition411(0,millis());
      return apiError(stopped.status==200?409:stopped.status,F("Testing must finish stopping before an update; no image was dispatched"));
    }
    if(startJob44.active())return apiError(409,F("Game start pending"));
    if(setupBusy43())return apiError(409,F("Team setup in progress"));
    if (commandPending41() || commandExecuting41)
      return apiError(409, F("Finish the pending game command first"));
    if (selfId != role.id) return apiError(409, F("Connect to the main gun for firmware dispatch"));
    const char* action = fields.get("action");
    if (action && !strcmp(action, "abort")) {
      if (relayBusy()) return apiError(409, F("Programming cannot be cancelled blindly"));
      cache.cancel();
      return {200, "{\"cancelled\":true}"};
    }
    if (fleet.anyPlaying(millis()) || relayBusy())
      return apiError(409, F("Stop games and finish the current update first"));
    const bool okay = action && !strcmp(action, "finish")
                          ? cache.finish()
                          : cache.start(fields.get("kind"), fields.get("size"), fields.get("md5"));
    if(!okay&&!strcmp(cache.error,"Image workspace memory unavailable"))return apiError(503,cache.error);
    return okay ? ApiResult{200, "{\"cached\":" + String(cache.initializing ? "false" : "true") +
                                     ",\"initializing\":" +
                                     String(cache.initializing ? "true" : "false") + "}"}
                : apiError(409, cache.error);
  }
  ApiResult chunkAction(const FormFields& fields) {
    if (commandPending41() || commandExecuting41)
      return apiError(409, F("Finish the pending game command first"));
    if (selfId != role.id || fleet.anyPlaying(millis()) || relayBusy())
      return apiError(409, F("Image upload is unavailable"));
    if (!cache.chunk(fields.get("offset"), fields.get("data"))) return apiError(409, cache.error);
    return {200, "{\"received\":" + String(cache.received) + "}"};
  }
  ApiResult dispatchAction(const char* kind, const char* idText, bool recovery = false,const char* expectedMd5=nullptr,const char* expectedSize=nullptr) {
    if(test411.mode.state.on()){
      const auto stopped=beginTestTransition411(0,millis());
      return apiError(stopped.status==200?409:stopped.status,F("Testing must finish stopping before an update; no receiver was dispatched"));
    }
    if(startJob44.active())return apiError(409,F("Game start pending"));
    if(setupBusy43())return apiError(409,F("Team setup in progress"));
    if (commandPending41() || commandExecuting41)
      return apiError(409, F("Finish the pending game command first"));
    if (storageGuard().failed)
      return apiError(503, F("Identity/storage verification failed; inspect before updating"));
    if (selfId != role.id || fleet.anyPlaying(millis()) || cache.busy() || relayBusy())
      return apiError(409, F("Firmware dispatch is unavailable"));
    if(descriptor42.valid()&&!descriptor42.ended)return apiError(409,F("Stop the game before updating"));
    const uint32_t dispatchHeap=ESP.getFreeHeap();const bool dispatchLarge=SnapshotResponse::largeBusy();
    if(dispatchHeap<kMonitorMaxBytes48+6512||dispatchLarge){
      dispatchReadFence49.busy(millis());
      return {503,F("{\"error\":{\"code\":\"API_ERROR\",\"message\":\"Relay memory busy; wait for status response\"},\"memory\":{\"heap\":")+
        String(dispatchHeap)+F(",\"required\":")+String(kMonitorMaxBytes48+6512)+F(",\"largeSnapshot\":")+String(dispatchLarge?F("true"):F("false"))+F("}}")};
    }
    uint8_t id;
    ImageMeta image;
    if (!ImageCache::kindValid(kind) || !parseDeviceId(idText, id) ||
        (!strcmp(kind, "gun") && id > kPlayers))
      return apiError(400, F("No verified role image or invalid identity"));
    if(bool(expectedMd5)!=bool(expectedSize))return apiError(400,F("Both image size and digest are required"));
    bool fromRunning=false;
    if(expectedMd5&&!strcmp(kind,"gun")&&runningImageMeta(image)) {
      uint32_t bytes=0;fromRunning=requestId(expectedSize,bytes)&&bytes==image.bytes&&strlen(expectedMd5)==32;
      for(uint8_t i=0;i<32&&fromRunning;++i)fromRunning=hexDigit(expectedMd5[i])==hexDigit(image.md5[i]);
    }
    if(!fromRunning&&!cache.metadata(kind,image))return apiError(400,F("No verified role image or invalid identity"));
    if(expectedMd5){
      uint32_t bytes;if(!requestId(expectedSize,bytes)||strlen(expectedMd5)!=32)return apiError(400,F("Invalid expected image manifest"));
      for(uint8_t i=0;i<32;++i)if(hexDigit(expectedMd5[i])<0)return apiError(400,F("Invalid expected image digest"));
      bool same=bytes==image.bytes;for(uint8_t i=0;i<32&&same;++i)same=hexDigit(expectedMd5[i])==hexDigit(image.md5[i]);
      if(!same)return apiError(409,F("Cached image does not match the requested size/digest"));
    }
    Mac target = gunMac(id);
    if (!strcmp(kind, "target")) target.bytes[4] = 0x50;
    if(!commands.canAddDevice(target))return apiError(409,F("Command pending"));
    if(fromRunning&&target==host)return apiError(409,F("Main already runs this exact image"));
    const auto* device = fleet.find(target);
    if (recovery && (!isGun(target) || target == host))
      return apiError(400, F("Recovery is only for a known other gun station ID"));
    if (!recovery && (!device || !device->online(millis()) ||
                      device->protocol != kProtocolVersion || !(device->capabilities & 8)))
      return apiError(409, F("Install relay firmware on this device by USB first"));
    if (!recovery && !device->readyForMain(role.id, role.generation, millis()))
      return apiError(409, F("Waiting for the device to synchronize Main"));
    // Explicit authenticated bootstrap only: old AP+STA COMBO guns report
    // from their AP MAC, so they cannot enter the station-identity registry.
    // No firmware is served until the selected ID pulls its bound job token.
    const uint8_t address = availableMaintenanceAddress(
        recovery ? 31 : uint8_t(device - fleet.devices), target == host, target);
    if (!address)
      return apiError(409,
                      F("No verified free maintenance address; disconnect stale AP clients first"));
    uint32_t token;
    do {
      token = (os_random() & 0xffff00) | address;
    } while ((device && token == device->lastFlashToken) ||
             (target == host && token == lastFlashResult()));
    const uint32_t record[3] = {token, role.generation,
                                id | (uint32_t(!strcmp(kind, "target")) << 8)};
    File journal = LittleFS.open("/lg-job.bin", "w");
    if (!journal ||
        journal.write(reinterpret_cast<const uint8_t*>(record), sizeof(record)) != sizeof(record))
      return apiError(503, F("Cannot journal update job"));
    journal.close();
    if (!queueDevice(target, Packet(RelayUpdate, token).inSession(kRelayStoppedAssertion), millis()))
      return apiError(409, F("Command pending"));
    relayDevice = target;
    relayToken = token;
    relayAt = millis();
    relayState = 1;
    setRelayError43(F(""));
    relaySelf = target == host;
    relayFromRunningImage=fromRunning;
    relayTransferred = 0;
    relayBytes = image.bytes;
    relayFailureCode = 0;
    dispatchReadFence49.clear();
    return {202, "{\"token\":" + String(token) + ",\"kind\":\"" + kind + "\",\"id\":" + String(id) +
                     "}"};
  }
  ApiResult cancelRelayAction(const char* text){
    uint32_t token;if(!requestId(text,token)||!token||token!=relayToken||selfId!=role.id)return apiError(409,F("Update job changed"));
    if(relayState==4||relayState==5)return {200,String(F("{\"cancelled\":false}"))};
    if(relayState!=1||relayTransferred)return apiError(409,F("Receiver flashing; stop after current device"));
    const uint32_t record[3]={relayToken,role.generation,uint32_t(relayDevice.bytes[5])|(isTarget(relayDevice)?256u:0u)|0x80000000u};
    File journal=LittleFS.open("/lg-job.bin","w");
    if(!journal||journal.write(reinterpret_cast<const uint8_t*>(record),sizeof(record))!=sizeof(record))return apiError(503,F("Cannot journal cancellation"));
    journal.close();commands.cancel(relayDevice,RelayUpdate,relayToken,role.generation);relayState=4;
    setRelayError43(F("Cancelled before receiver pull"));return {200,String(F("{\"cancelled\":true}"))};
  }
  ApiResult configAction(const char*, const char*, const char*) {
    return apiError(409,
                    F("Use firmware 4.3 packed settings; legacy per-gun rules would diverge from the "
                    "arena profile"));
  }
  ApiResult maintenanceAction(const char* kindText, const char* idText) {
    if(setupBusy43())return apiError(409,F("Team setup in progress"));
    if (commandPending41() || commandExecuting41)
      return apiError(409, F("Finish the pending game command first"));
    if (selfId != role.id || cache.busy() || relayBusy())
      return apiError(409, F("Use the current Main and finish other updates first"));
    if (!kindText || !idText) return apiError(400, F("Invalid device"));
    uint8_t id;
    const String kind = kindText;
    if (!parseDeviceId(idText, id) || (kind != "gun" && kind != "target") ||
        (kind == "gun" && id > kPlayers)) {
      return apiError(400, F("Invalid device"));
    }
    Mac mac = gunMac(id);
    if (kind == "target") mac.bytes[4] = 0x50;
    const auto* device = fleet.find(mac);
    if (!device || !device->online(millis()) || device->protocol != kProtocolVersion) {
      return apiError(409, F("Device offline or outdated"));
    }
    if ((device->capabilities & 3) != 3 || !fleet.capabilitiesFresh47(reporting47,*device,millis())) {
      return apiError(409,
                      F("Remote update unavailable: install current firmware and configure its OTA "
                      "password first"));
    }
    if (fleet.anyPlaying(millis())) return apiError(409, F("Stop the match before updating"));
    if (updateToken && !updateStatus && !elapsed(millis(), updateAt, 6000)) {
      return apiError(409, F("Update request pending"));
    }
    const bool shared = device->capabilities & 4;
    const uint8_t address =
        shared ? availableMaintenanceAddress(uint8_t(device - fleet.devices), mac == host, mac) : 1;
    if (!address)
      return apiError(409,
                      F("No verified free maintenance address; disconnect stale AP clients first"));
    const uint32_t token =
        shared ? ((os_random() & 0xffff00) | address) : ((os_random() & 0xffffff) | 1);
    if (!queueDevice(mac, Packet(EnterMaintenance, token), millis())) {
      return apiError(409, F("Command pending"));
    }
    updateDevice = mac;
    updateToken = token;
    updateAt = millis();
    updateStatus = 0;
    updateShared = shared;
    return {202,
            "{\"token\":" + String(token) + ",\"kind\":\"" + kind + "\",\"id\":" + String(id) +
                ",\"shared\":" + (shared ? "true" : "false") + ",\"ip\":\"192.168.4." +
                String(shared ? address : 1) + "\",\"ap\":\"" +
                (shared ? "LaserGame-" + String(selfId) : "lasergame-" + kind + "-" + String(id)) +
                "\"}"};
  }
  ApiResult controlAction(const char* playerText, const char* actionText) {
    if (!playerText || !actionText) return apiError(400, F("Invalid request"));
    uint8_t player;
    if (!parsePlayer(playerText, player)) return apiError(400, F("Invalid player"));
    const String action = actionText;
    const bool start = action == "start";
    if(setupBusy43())return apiError(409,F("Team setup in progress"));
    if(start&&resultPending42)return apiError(409,F("Final result is being captured"));
    if (start && (updateTransition() || relayBusy() || cache.busy()))
      return apiError(409, F("Firmware update in progress"));
    if (start && (networkBusy || !mainReady)) return apiError(409, F("Channel discovery in progress"));
    Packet packet;
    if (start) {
      packet = Packet(Game, 1).inSession(matchForStart(millis()));
      if(!packet.session())return apiError(409,F("Fresh match ID unavailable"));
    } else if (action == "stop") {
      const auto* device = fleet.find(gunMac(player));
      packet = Packet(Game, 2).inSession(device ? device->match : 0);
    } else if (action == "lights-on")
      packet = Packet(LightsRule, 1);
    else if (action == "lights-off")
      packet = Packet(LightsRule, 0);
    else
      return apiError(400, F("Unknown action"));
    if (!fleet.canControl(gunMac(player), millis(), start) ||
        (start && !readyToStart41(player, millis())))
      return apiError(409, F("Gun/kit/settings not ready for 4.4"));
    const auto* controlled=fleet.find(gunMac(player));if(!controlled||controlled->firmware<403)return apiError(409,F("Firmware 4.3 required"));
    uint32_t ticket=0;
    if(action=="stop"&&!(controlled->status&(1u<<10)))return {200,"{\"queued\":false}"};
    if(start&&descriptor42.valid()&&!descriptor42.ended){
      if(!descriptor42.allTeams||!(descriptor42.participants&(uint16_t(1)<<(player-1))))return apiError(409,F("Player is not in this game"));
      if(!globalKnown42)return apiError(409,F("Game clock policy unavailable"));ticket=globalRevision42;
    }else if(!reserveTicket43||!reserveTicket43(controlled->gun().adminRevision>controlled->gun().globalRevision?controlled->gun().adminRevision:controlled->gun().globalRevision,ticket))return apiError(409,F("Administration ticket unavailable"));
    packet.value=(ticket<<8)|128|(action=="stop"?2:action=="lights-off"?0:1);
    if(action.startsWith("lights-"))packet.inSession(controlled->status&(1u<<10)?controlled->match:0);
    if(start){if(selfId!=role.id||!descriptorAction42)return apiError(409,F("Main descriptor unavailable"));
      if(startJob44.active())return apiError(409,F("Game start pending"));
      const bool fresh=!descriptor42.valid()||descriptor42.ended;
      if(descriptor42.valid()&&!descriptor42.ended&&!(descriptor42.participants&(uint16_t(1)<<(player-1))))return apiError(409,F("Player is not in this game"));
      if(!descriptorAction42(true,packet.session(),descriptor42.valid()&&!descriptor42.ended?descriptor42.participants:uint16_t(1)<<(player-1)))return apiError(409,F("Game descriptor not saved"));
      if(!startJob44.begin(descriptor42,uint16_t(1)<<(player-1),role.id,role.generation,ticket,millis(),fresh))return apiError(409,F("Game start unavailable"));}
    if (!queueCommand(player, packet, millis())) return apiError(409, F("Command pending"));
    return {202, "{\"queued\":true,\"player\":" + String(player) + ",\"action\":\"" + action +
                     "\",\"match\":" + String(packet.session()) +
                     "}"};
  }
  ApiResult matchAction(const char* actionText,uint16_t requested=0) {
    if(actionText&&!strcmp(actionText,"start")&&testExitNeeded411(millis())){
      const auto stopped=beginTestTransition411(0,millis());
      return apiError(stopped.status==200?409:stopped.status,F("Testing must stop and kits reconnect before Start; no game was started"));
    }
    if (!actionText) return apiError(400, F("Invalid request"));
    const String action = actionText;
    const bool start = action == "start";
    startRejected44=0;
    if(requested&~uint16_t(32767))return apiError(400,F("Invalid participant selection"));
    if(start&&startJob44.active())return apiError(409,F("Game start pending"));
    if(start&&power410.on)return apiError(409,F("Turn low power off before starting a game"));
    if(setupBusy43())return apiError(409,F("Team setup in progress"));
    if(start&&resultPending42)return apiError(409,F("Final result is being captured"));
    if (start && (updateTransition() || relayBusy() || cache.busy()))
      return apiError(409, F("Firmware update in progress"));
    if (start && (networkBusy || !mainReady)) return apiError(409, F("Channel discovery in progress"));
    if (!start && action != "stop") return apiError(400, F("Unknown action"));
    if (start && (fleet.runningMatch(millis())||(descriptor42.valid()&&!descriptor42.ended))) return apiError(409, F("Stop the current match first"));
    // A default Start means all observed online guns, never only the ready
    // subset. Explicit masks still select an intentional subset without shrink.
    if(start&&!requested)for(const auto& device:fleet.devices)
      if(isGun(device.mac)&&device.online(millis()))requested|=uint16_t(1)<<(device.mac.bytes[5]-1);
    uint8_t selected[kPlayers], count = 0;
    for (uint8_t player = 1; player <= kPlayers; ++player) {
      if(start&&requested&&!(requested&(uint16_t(1)<<(player-1))))continue;
      if(!start&&descriptor42.valid()&&!(descriptor42.participants&(uint16_t(1)<<(player-1))))continue;
      const auto* device = fleet.find(gunMac(player));
      if (!device || device->firmware<403||!fleet.canControl(gunMac(player), millis(), start) ||
          (start && !readyToStart41(player, millis())) || (!start && !descriptor42.valid() && !(device->status & (1 << 10))))
        {if(start&&requested)startRejected44|=uint16_t(1)<<(player-1);continue;}
      if (commands.items[player - 1].remaining) return apiError(409, F("Command pending"));
      selected[count++] = player;
    }
    if(startRejected44)return apiError(409,F("Selected gun/kit/settings not ready"));
    if (!count&&(start||!descriptor42.valid())) return apiError(409, F("No eligible guns"));
    if (start) currentMatch = 0;
    const uint16_t session = start ? matchForStart(millis()) : descriptor42.valid()?descriptor42.match:fleet.runningMatch(millis());
    if(start&&!session)return apiError(409,F("Fresh match ID unavailable"));
    uint16_t participants=0;for(uint8_t i=0;i<count;++i)participants|=uint16_t(1)<<(selected[i]-1);
    uint32_t minimum=globalRevision42,ticket;for(uint8_t i=0;i<count;++i){const auto* d=fleet.find(gunMac(selected[i]));if(d->gun().adminRevision>minimum)minimum=d->gun().adminRevision;if(d->gun().globalRevision>minimum)minimum=d->gun().globalRevision;}
    if(!reserveTicket43||!reserveTicket43(minimum,ticket))return apiError(409,F("Administration ticket unavailable"));
    if(selfId!=role.id||!descriptorAction42)return apiError(409,F("Game descriptor unavailable"));
    if(!start)startJob44.cancel();
    if(!descriptorAction42(start,session,start?participants:descriptor42.valid()?descriptor42.participants:participants))return apiError(409,F("Game descriptor not saved"));
    if(!start&&descriptor42.allTeams&&!(startJob44.freshRound&&!startJob44.dispatched&&startJob44.gameId==descriptor42.id))captureResult42(millis());
    if(start){globalRevision42=ticket;globalKnown42=true;globalPaused42=false;}
    if(start&&!startJob44.begin(descriptor42,participants,role.id,role.generation,ticket,millis(),true))return apiError(409,F("Game start unavailable"));
    String ids = "[";
    for (uint8_t i = 0; i < count; ++i) {
      const uint8_t player = selected[i];
      const auto* device = fleet.find(gunMac(player));
      queueCommand(player, Packet(Game,(ticket<<8)|128|(start?1:2)).inSession(start||descriptor42.valid() ? session : device->match),
                   millis());
      if (i) ids += ',';
      ids += String(player);
    }
    ids += ']';
    if (!start) currentMatch = 0;
    return {202, "{\"queued\":true,\"action\":\"" + action + "\",\"match\":" + String(session) +
                     ",\"players\":" + ids + "}"};
  }
};
}  // namespace lasergame
