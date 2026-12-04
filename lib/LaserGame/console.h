#pragma once
#include <ESPAsyncWebServer.h>
#include "installed_image.h"
#include <StreamString.h>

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
#include "game_descriptor.h"
#include "game_validation.h"
#include "http_access.h"
#include <LittleFS.h>
#include "home_ota.h"
#include "main_lease.h"
#include "local_api.h"
#include "main_role.h"
#include "kit_control.h"
#include "test_mode.h"
#include "monitor_wire.h"
#include "radio.h"
#include "home_receiver.h"
#include "settings_wire.h"
#include "start_job.h"
#include "snapshot_response.h"
#include "retained_response.h"
#include "device_id.h"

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
struct CommandResult {
  uint16_t status;
  AckCode code;
  uint32_t revision;
};
class Console {
 public:
  ArenaSettings arena;
  GameDescriptor gameDescriptor;
  StartJob startJob;
  uint16_t startRejected = 0;
  bool (*descriptorAction)(bool start, uint16_t match, uint16_t participantMask) = nullptr;
  bool (*reserveTicket)(uint32_t minimum,uint32_t& ticket)=nullptr;
  SetupState setupState;uint8_t setupMain=0;uint32_t setupGeneration=0;
  LowPowerState lowPowerState;
  TestModeController testController;
  AckCode (*testApply)(const Packet&) = nullptr;
  uint32_t testBroadcastAt=0,testScopeGeneration=0;
  uint8_t testScopeMain=0;bool testExit=false;
  void syncTestScope(){
    if(testScopeMain==role.id&&testScopeGeneration==role.generation)return;
    testScopeMain=role.id;testScopeGeneration=role.generation;fleet.testKnownMask=0;
    for(auto& device:fleet.devices)device.setTestMode(false);
    testController.pending=0;testController.mode.stop();testBroadcastAt=0;
  }
  bool testExitNeeded(uint32_t now)const{
    if(!testController.mode.state.valid||testController.mode.state.on())return true;
    for(uint8_t slot=0;slot<Fleet::kCapacity;++slot){const auto& device=fleet.devices[slot];
      if(device.online(now)&&device.firmware>=411&&
         (!(fleet.testKnownMask&(uint64_t(1)<<slot))||device.testMode()))return true;
    }
    return false;
  }
  CommandResult beginTestTransition(uint8_t flags,uint32_t now){
    syncTestScope();
    if(selfId!=role.id||!mainOwnershipReady)return {409,AckNotMain,0};
    if(!testFlagsValid(flags)||!testApply||!testController.mode.state.valid)return {500,AckStorage,0};
    const bool on=flags&1;
    if(on&&((mainChangeBlocked&&mainChangeBlocked())||fleet.anyPlaying(now)||
       (gameDescriptor.valid()&&!gameDescriptor.ended)||startJob.active()||setupBusy()))return {409,AckBusy,0};
    uint64_t selected=0;uint32_t minimum=testController.mode.state.ticket;
    for(uint8_t slot=0;slot<Fleet::kCapacity;++slot){const auto& device=fleet.devices[slot];if(!device.online(now))continue;
      if(on&&(device.firmware<411||!device.statusFresh(now)||!fleet.capabilitiesFresh(reporting,device,now)))return {409,AckUpgrade,0};
      if(device.firmware<411)continue;
      selected|=uint64_t(1)<<slot;
      if(device.powerTicket()>minimum)minimum=device.powerTicket();
      if(isGun(device.mac)&&device.gun().adminRevision>minimum)minimum=device.gun().adminRevision;
    }
    uint32_t ticket=0;if(!reserveTicket||!reserveTicket(minimum,ticket)||!ticket||ticket>0xffffff)return {500,AckStorage,0};
    TestModeState next;next.main=role.id;next.generation=role.generation;next.ticket=ticket;next.flags=flags;
    const auto code=testApply(next.packet());if(code!=AckOk)return {uint16_t(code==AckStorage?500:409),code,0};
    // A new global intent invalidates old mode proof, not board presence.
    fleet.testKnownMask=0;testController.begin(next,selected,now);testBroadcastAt=now-3000;
    const auto* self=fleet.find(host);if(self){const uint8_t slot=uint8_t(self-fleet.devices);
      testController.pending&=~(uint64_t(1)<<slot);fleet.devices[slot].setTestMode(on);fleet.testKnownMask|=uint64_t(1)<<slot;}
    return {200,AckOk,ticket};
  }
  void serviceTestMode(uint32_t now){
    syncTestScope();
    if(selfId!=role.id||!mainOwnershipReady||!radioForCommands||!radioForCommands->ready||
       updateBusy()||!testController.mode.state.valid)return;
    auto& state=testController.mode.state;
    // Rebind inherited intent once after an idle election. A real round always
    // wins over stale cached testing; neither operation is replayed on a timer.
    const bool game=(gameDescriptor.valid()&&!gameDescriptor.ended)||fleet.anyPlaying(now)||startJob.active();
    if(!commandPending()&&(state.main!=role.id||state.generation!=role.generation||!state.ticket)){
      const uint8_t flags=state.on()&&!game?testFlags(arena.rules(),true):0;
      const auto result=beginTestTransition(flags,now);if(result.status!=200)return;
    }else if(!commandPending()&&state.on()&&game){
      const auto result=beginTestTransition(0,now);if(result.status!=200)return;
    }else if(!commandPending()&&state.on()&&uint8_t(state.flags&~kTestWake)!=testFlags(arena.rules(),true)){
      const auto result=beginTestTransition(testFlags(arena.rules(),true),now);if(result.status!=200)return;
    }else if(state.on()&&!testController.mode.accepted&&state.main==role.id&&state.generation==role.generation&&!game){
      if(testApply(state.packet())!=AckOk)return;
    }
    if(state.main!=role.id||state.generation!=role.generation||!state.ticket)return;
    if(testController.pending&&!testController.done(now)){
      testController.tick(now,[this](uint8_t slot,Packet packet){radioForCommands->send(fleet.devices[slot].mac,packet);});return;
    }
    if(!elapsed(now,testBroadcastAt,3000))return;
    bool needed=state.on();for(uint8_t slot=0;slot<Fleet::kCapacity&&!needed;++slot){const auto& d=fleet.devices[slot];
      needed=d.online(now)&&d.firmware>=411&&(!(fleet.testKnownMask&(uint64_t(1)<<slot))||d.testMode());}
    if(needed){testBroadcastAt=now;radioForCommands->broadcast(state.packet());}
  }
  uint64_t powerPending=0;
  uint32_t powerExpected=0;
  uint32_t powerScopeGeneration=0;uint8_t powerScopeMain=0;
  void syncPowerScope(){
    if(powerScopeMain==role.id&&powerScopeGeneration==role.generation)return;
    powerScopeMain=role.id;powerScopeGeneration=role.generation;powerPending=0;
    for(auto& device:fleet.devices){device.setPowerTicket(0);device.setLowPower(device.lowPower(),false);}
  }
  SetupState currentSetup(uint32_t now)const{
    if(setupMain!=role.id||setupGeneration!=role.generation||(selfId!=role.id&&elapsed(now,setupState.at,4000)))return SetupState();return setupState;
  }
  bool setupBusy()const{const auto state=currentSetup(millis());return state.known&&state.busy;}
  uint32_t globalRevision42=1;
  bool globalKnown=false,globalPaused42=false;
  String homeSsid42()const{const String name=WiFi.status()==WL_CONNECTED?WiFi.SSID():String();uint8_t length=0;return name.length()<=32&&monitorErrorLength(name.c_str(),length)?name:String();}
  String arenaSsid42()const{const auto mode=WiFi.getMode();const String name=mode==WIFI_AP||mode==WIFI_AP_STA?WiFi.softAPSSID():String();uint8_t length=0;return name.length()<=32&&monitorErrorLength(name.c_str(),length)?name:String();}
  CommandResult (*commandHandler)(const ControlView&) = nullptr;
  void (*commandError)(AckCode) = nullptr;
  void serviceCommand(uint32_t now) {
    commandReceiver.authority(role.id, role.generation);
    commandReceiver.tick(now);
    if (commandOwner && !commandResponse && !commandExecuting &&
        elapsed(now, commandStarted, 3000))
      cancelCommand();
    if (!commandPending()) return;
    if(selfId==role.id&&!mainOwnershipReady){finishCommand({409,AckUnavailable,0},now);return;}
    if(elapsed(now,commandStarted,commandDeadline)){finishCommand({504,AckTimeout,0},now);return;}
    if (commandMain != role.id || commandTerm != role.generation) {
      if(commandHandoff()&&role.id==commandBytes[9]&&role.generation==commandTerm+1)return; // Wait for the selected gun's own proof, not a forwarded claim.
      finishCommand({409, AckNotMain, 0}, now);
      return;
    }
    if (!radioForCommands || !radioForCommands->ready) {
      finishCommand({503, AckUnavailable, 0}, now);
      return;
    }
    if (updateBusy() || pendingHttpWrite || httpWriteRunning ) {
      finishCommand({409, AckBusy, 0}, now);
      return;
    }
    if (commandIssued) {
      if(testExit||commandTest()){
        serviceTestMode(now);
        if(!testController.done(now))return;
        const auto code=testController.result(now);
        // Old/direct callers must not receive their original mutation after
        // a compound wait exceeded its normal budget. Modern UI exits testing
        // first, then submits a fresh Start/reset/power request.
        if(testExit&&code==AckOk){testExit=false;finishCommand({409,AckBusy,testController.mode.state.ticket},now);return;}
        finishCommand({uint16_t(code==AckOk?200:code==AckStorage?500:504),code,testController.mode.state.ticket},now);return;
      }
      if(commandPower()&&selfId==commandMain){
        if(!powerPending){finishCommand({200,AckOk,resetValue>>8},now);return;}
        if(elapsed(now,resetAt,25)){
            const uint8_t index=resetCopies++%Fleet::kCapacity;resetAt=now;
            if(powerPending&(uint64_t(1)<<index)){
            Packet packet(kLowPowerCommand,resetValue);packet.term=commandTerm;packet.inSession(kLowPowerScope);
            radioForCommands->send(fleet.devices[index].mac,packet);}
        }
        return;
      }
      if(handoffDescriptor){
        if(!gameDescriptor.valid()||!gameDescriptor.ended||mainHandoffProof(gameDescriptor,arena)!=resetValue){finishCommand({409,AckConflict,0},now);return;}
        const uint32_t interval=resetCopies%4?25:250;
        if(resetCopies<16&&elapsed(now,resetAt,interval)){
          Packet packet;if(descriptorPacket(gameDescriptor,resetCopies%4,commandTerm,packet))radioForCommands->send(gunMac(commandDestination),packet);
          resetAt=now;++resetCopies;
        }
        return;
      }
      if((commandReset()||commandColour())&&selfId==commandMain){
        if(resetCopies<8&&elapsed(now,resetAt,250)){
          const bool colour=commandColour();
          Packet packet(colour?kTargetColourCommand:kKitReset,resetValue);packet.term=commandTerm;packet.inSession(colour?kTargetColourScope:kKitResetScope);
          radioForCommands->send(colour?kitControlMac(2,commandBytes[21]):kitControlMac(commandBytes[21],commandBytes[22]),packet);
          resetAt=now;++resetCopies;
        }
        return;
      }
      Packet packet;
      if (commandSender.next(now, packet))
        radioForCommands->send(gunMac(commandDestination), packet);
      return;
    }
    if (!commandResponse && !commandLocal && !commandForwarded) return;
    ControlView command;
    if (!decodeControl48(commandBytes, commandSize, command)) {
      finishCommand({400, AckInvalid, 0}, now);
      return;
    }
    if(command.expectedMain!=role.id||command.expectedMainTerm!=role.generation){finishCommand({409,AckNotMain,0},now);return;}
    commandRequest = command.request;
    if (selfId != commandMain) {
      commandDestination = commandMain;
      if (!commandSender.begin(commandBytes, commandSize, commandDestination, commandTerm,
                                 now, 6000)) {
        finishCommand({400, AckInvalid, 0}, now);
        return;
      }
      commandIssued = true;
      return;
    }
    if(command.operation==MatchAction&&command.size==3&&command.payload[0]==2){
      const uint16_t match=controlRead16(command.payload+1);
      const uint16_t current=gameDescriptor.valid()?gameDescriptor.match:fleet.runningMatch(now);
      if(!match||match!=current){finishCommand({409,AckConflict,0},now);return;}
      // An applied control may still own its bounded retry copies. Retain
      // this exact Stop request while the normal loop drains them; do not
      // cancel accepted controls or invoke/repeat the Stop handler early.
      commandDeadline=3000;
      if(elapsed(now,commandStarted,commandDeadline)){finishCommand({504,AckTimeout,0},now);return;}
      for(uint8_t id=1;id<=kPlayers;++id){
        if(gameDescriptor.valid()&&!(gameDescriptor.participants&(uint16_t(1)<<(id-1))))continue;
        if(commands.items[id-1].remaining)return;
      }
    }
    if(command.operation==LowPower&&command.size==1){
      // Unknown is not a legacy/unsupported board. A global action must not
      // silently omit reachable equipment, even before an automatic test exit.
      for(const auto& device:fleet.devices)if(device.online(now)&&!device.firmware){
        finishCommand({409,AckBusy,0},now);return;
      }
    }
    if(command.operation==SelectMain&&command.target==selfId&&role.id==selfId){
      // Reaffirming this settled Main changes no authority, testing or power.
      // It must not trigger the different-Main handoff's compulsory Off job.
      if((mainChangeBlocked&&mainChangeBlocked())||fleet.anyPlaying(now)||
         (gameDescriptor.valid()&&!gameDescriptor.ended)||startJob.active()||setupBusy()){
        finishCommand({409,AckBusy,0},now);return;
      }
      finishCommand(executeCommand(selfId,commandBytes,commandSize,now),now);return;
    }
    if(command.operation==TestMode){
      if(command.expectedRevision){finishCommand({409,AckConflict,0},now);return;}
      const uint8_t flags=command.payload[0]?uint8_t(testFlags(arena.rules(),true)|kTestWake):0;
      const auto result=beginTestTransition(flags,now);if(result.status!=200){finishCommand(result,now);return;}
      commandIssued=true;commandStarted=now;commandDeadline=kTestTransactionMs;return;
    }
    const bool globalPower=command.operation==LowPower&&command.size==1;
    const bool startAction=command.operation==MatchAction&&command.payload[0]==1;
    const bool exclusive=command.operation==ResetDevice||command.operation==SelectMain||startAction||globalPower;
    bool needsExit=globalPower?testController.mode.state.on():testExitNeeded(now);
    if(globalPower&&!needsExit)for(uint8_t slot=0;slot<Fleet::kCapacity;++slot){const auto& d=fleet.devices[slot];
      if(d.statusFresh(now)&&(fleet.testKnownMask&(uint64_t(1)<<slot))&&d.testMode()){needsExit=true;break;}}
    if(exclusive&&needsExit){
      const auto result=beginTestTransition(0,now);if(result.status!=200){finishCommand(result,now);return;}
      testExit=true;commandIssued=true;commandStarted=now;commandDeadline=kTestTransactionMs+100;return;
    }
    if(command.operation==LowPower){
      if(command.expectedRevision||fleet.anyPlaying(now)||(gameDescriptor.valid()&&!gameDescriptor.ended)||startJob.active()||setupBusy()){
        finishCommand({409,AckBusy,0},now);return;
      }
      const uint8_t requester=commandForwarded?commandRequester:selfId;const uint32_t crc=controlRead32(commandBytes+commandSize-4);
      const auto* previous=commandHistory.find(requester,command.request,now);
      if(previous){finishCommand(previous->crc==crc?CommandResult{previous->status,AckCode(previous->code),previous->revision}:CommandResult{409,AckConflict,0},now);return;}
      syncPowerScope();uint64_t selected=0;uint32_t minimum=0;
      const bool targeted=command.size==3,enabled=command.payload[command.size-1];
      const uint8_t kind=targeted?command.payload[0]:0,id=targeted?command.payload[1]:0;
      const Mac primary=targeted?kitControlMac(kind,id):Mac();
      const auto* requested=targeted?fleet.find(primary):nullptr;
      if(targeted&&(!requested||!requested->statusFresh(now))){finishCommand({409,AckUnavailable,0},now);return;}
      for(uint8_t index=0;index<Fleet::kCapacity;++index){const auto& device=fleet.devices[index];if(!device.online(now))continue;
        bool included=!targeted||device.mac==primary;
        if(targeted&&kind==1&&isTarget(device.mac)&&requested){
          const auto& ids=reporting.kitTargets[id-1];
          const bool front=ids[0]==device.mac.bytes[5]&&(requested->status&256),back=ids[1]==device.mac.bytes[5]&&(requested->status&512);
          included=(front||back)&&device.firmware>=410&&device.statusFresh(now)&&fleet.capabilitiesFresh(reporting,device,now)&&
            device.readyForMain(role.id,role.generation,now)&&((device.status>>16)&255)==id&&(device.status&256)&&(device.status&2048);
        }
        if(!included)continue;
        if(device.firmware<(kind==3?412:410)){if(!targeted||(kind==1&&isTarget(device.mac)))continue;finishCommand({409,AckUpgrade,0},now);return;}
        if(!device.statusFresh(now)||!fleet.capabilitiesFresh(reporting,device,now)){finishCommand({409,AckUpgrade,0},now);return;}
        if(!device.readyForMain(role.id,role.generation,now)){finishCommand({409,AckBusy,0},now);return;}
        selected|=uint64_t(1)<<index;minimum=max(minimum,device.powerTicket());if(isGun(device.mac)&&device.gun().adminRevision>minimum)minimum=device.gun().adminRevision;
      }
      uint32_t ticket=0;if(!selected||!reserveTicket||!reserveTicket(minimum,ticket)||!ticket||ticket>0xffffff){finishCommand({500,AckStorage,0},now);return;}
      auto* self=fleet.find(host);const uint64_t selfBit=self?uint64_t(1)<<uint8_t(self-fleet.devices):0;
      if(selected&selfBit){
        ControlView applied=command;applied.expectedRevision=ticket;commandExecuting=true;
        const auto result=commandHandler?commandHandler(applied):CommandResult{503,AckUnavailable,0};commandExecuting=false;
        if(result.status!=200){finishCommand(result,now);return;}
      }
      resetValue=(ticket<<8)|uint32_t(enabled);powerExpected=resetValue;
      for(uint8_t index=0;index<Fleet::kCapacity;++index)if(selected&(uint64_t(1)<<index)){
        fleet.devices[index].setPowerTicket(ticket);fleet.devices[index].setLowPower(enabled,false);
      }
      if(selected&selfBit)self->observePower(resetValue);
      powerPending=selected&~selfBit;resetAt=now-25;resetCopies=0;
      if(!powerPending){finishCommand({200,AckOk,ticket},now);return;}
      commandIssued=true;commandStarted=now;commandDeadline=6000;return;
    }
    if(command.operation==TargetSetup){
      if(command.expectedRevision||fleet.anyPlaying(now)||(gameDescriptor.valid()&&!gameDescriptor.ended)||startJob.active()||setupBusy()){
        finishCommand({409,AckBusy,0},now);return;
      }
      const uint32_t crc=controlRead32(commandBytes+commandSize-4);const uint8_t requester=commandForwarded?commandRequester:selfId;
      const auto* previous=commandHistory.find(requester,command.request,now);
      if(previous){finishCommand(previous->crc==crc?CommandResult{previous->status,AckCode(previous->code),previous->revision}:CommandResult{409,AckConflict,0},now);return;}
      const auto* device=fleet.find(kitControlMac(2,command.payload[0]));
      if(!device||!device->statusFresh(now)){finishCommand({409,AckUnavailable,0},now);return;}
      if(device->firmware<411||!(device->capabilities&16)||!fleet.capabilitiesFresh(reporting,*device,now)){finishCommand({409,AckUpgrade,0},now);return;}
      uint32_t ticket=0;if(!reserveTicket||!reserveTicket(device->powerTicket(),ticket)||!ticket||ticket>0xffffff){finishCommand({500,AckStorage,0},now);return;}
      resetValue=(ticket<<8)|command.payload[1];resetAt=now-250;resetCopies=0;
      commandIssued=true;commandDeadline=3000;return;
    }
    if(command.operation==ResetDevice){
      if(command.expectedRevision||fleet.anyPlaying(now)||(gameDescriptor.valid()&&!gameDescriptor.ended)||startJob.active()||setupBusy()){
        finishCommand({409,AckBusy,0},now);return;
      }
      const uint32_t crc=controlRead32(commandBytes+commandSize-4);const uint8_t requester=commandForwarded?commandRequester:selfId;
      const auto* previous=commandHistory.find(requester,command.request,now);
      if(previous){finishCommand(previous->crc==crc?CommandResult{previous->status,AckCode(previous->code),previous->revision}:CommandResult{409,AckConflict,0},now);return;}
      const Mac recipient=kitControlMac(command.payload[0],command.payload[1]);const auto* device=fleet.find(recipient);
      if(!device||!device->statusFresh(now)){finishCommand({409,AckUnavailable,0},now);return;}
      if(device->firmware<411||!(device->capabilities&16)||!fleet.capabilitiesFresh(reporting,*device,now)){finishCommand({409,AckUpgrade,0},now);return;}
      if(command.payload[0]==1&&(!device->gun().hasAction||!device->gun().adminRevision||elapsed(now,device->gun().actionAt,4000))){finishCommand({409,AckUnavailable,0},now);return;}
      syncPowerScope();uint32_t ticket=0;const uint32_t minimum=max(command.payload[0]==1?device->gun().adminRevision:0,device->powerTicket());
      if(!reserveTicket||!reserveTicket(minimum,ticket)||!ticket||ticket>0xffffff){finishCommand({500,AckStorage,0},now);return;}
      if(recipient==gunMac(selfId)){
        ControlView applied=command;applied.expectedRevision=ticket;commandExecuting=true;
        const auto result=commandHandler?commandHandler(applied):CommandResult{503,AckUnavailable,0};commandExecuting=false;
        if(result.status==200){auto* self=fleet.find(host);if(self){self->setPowerTicket(ticket);self->setLowPower(false,false);self->observePower(ticket<<8);}}
        finishCommand(result,now);return;
      }
      auto* resetDevice=fleet.find(recipient);resetDevice->setPowerTicket(ticket);resetDevice->setLowPower(false,false);
      resetValue=(ticket<<8)|command.payload[2];resetAt=now-250;resetCopies=0;
      commandIssued=true;commandDeadline=3000;return;
    }
    if (remoteSound(command)) {
      const auto* target = fleet.find(gunMac(command.target));
      if (!target || !target->online(now)) {
        finishCommand({503, AckUnavailable, 0}, now);
        return;
      }
      if (target->firmware < (command.operation == SelectMain ? 409 : command.operation == EditVolume ? 404 : 403)) {
        finishCommand({409, AckUpgrade, 0}, now);
        return;
      }
      if(command.operation==SelectMain&&(!(target->capabilities&16)||!fleet.capabilitiesFresh(reporting,*target,now))){finishCommand({409,AckUpgrade,0},now);return;}
      if(command.operation==SelectMain&&(!profileReady||target->gun().namesRevision!=arena.namesRevision()||target->gun().teamsRevision!=arena.teamsRevision()||target->gun().rulesRevision!=arena.rulesRevision()||target->gun().defaultsRevision!=arena.defaultsRevision())){finishCommand({409,AckConflict,0},now);return;}
      if(command.operation==SelectMain&&((mainChangeBlocked&&mainChangeBlocked())||command.expectedRevision||fleet.anyPlaying(now)||(gameDescriptor.valid()&&!gameDescriptor.ended)||startJob.active()||setupBusy())){finishCommand({409,AckBusy,0},now);return;}
      commandDestination = command.target;
      commandDownstream = true;
      commandDeadline = 3000;
      if(command.operation==SelectMain&&gameDescriptor.valid()){
        resetValue=mainHandoffProof(gameDescriptor,arena);
        resetCopies=0;resetAt=now-250;handoffDescriptor=true;commandIssued=true;return;
      }
      if(command.operation==SelectMain){
        controlWrite32(commandBytes+12,mainHandoffProof(gameDescriptor,arena));
        controlWrite32(commandBytes+commandSize-4,controlCrc(commandBytes,commandSize-4));
      }
      commandStarted = now;
      if (!commandSender.begin(commandBytes, commandSize, commandDestination, commandTerm,
                                 now)) {
        finishCommand({400, AckInvalid, 0}, now);
        return;
      }
      commandIssued = true;
      return;
    }
    finishCommand(executeCommand(commandForwarded?commandRequester:selfId, commandBytes, commandSize, now), now);
  }
  void commandRadio(Radio& radio) { radioForCommands = &radio; }
  bool beginLocalCommand(const uint8_t* bytes, size_t size, uint32_t now) {
    ControlView command;
    if (commandPending() || commandExecuting || localCommandReady || !localEnabled ||
        !radioForCommands || !radioForCommands->ready  ||
        updateBusy() || pendingHttpWrite || httpWriteRunning ||
        size>sizeof(commandBytes)||!decodeControl48(bytes, size, command) ||command.expectedMain!=role.id||command.expectedMainTerm!=role.generation|| (!(command.operation==AssignTeam&&command.target==selfId)&&command.operation!=ResetDevice&&command.operation!=SelectMain&&command.operation!=LowPower&&command.operation!=TargetSetup&&!remoteSound(command)))
      return false;
    memcpy(commandBytes, bytes, size);
    commandSize = commandUsed = size;
    commandBodyValid = true;
    commandRequest = command.request;
    commandCrc = controlRead32(bytes + size - 4);
    commandMain = role.id;
    commandTerm = role.generation;
    commandStarted = now;
    commandDeadline = 6000;
    commandLocal = true;
    commandIssued = false;
    return true;
  }
  bool takeLocalCommand(CommandResult& result, uint32_t& request) {
    if (!localCommandReady) return false;
    result = localCommandResult;
    request = localCommandRequest;
    localCommandReady = false;
    return true;
  }
  void observeCommand(const Received& event, uint32_t now) {
    commandReceiver.authority(role.id, role.generation);
    if(commandPending()&&elapsed(now,commandStarted,commandDeadline)){finishCommand({504,AckTimeout,0},now);return;}
    if (commandPending() && (commandMain != role.id || commandTerm != role.generation)) {
      if(commandHandoff()&&role.id==commandBytes[9]&&role.generation==commandTerm+1){
        if(event.from==gunMac(commandBytes[9])&&event.packet.reserved[0]==kProtocolVersion&&event.packet.idMessage==MainClaim&&
           event.packet.value==commandBytes[9]&&event.packet.term==commandTerm+1)finishCommand({200,AckOk,role.generation},now);
        else if(commandSender.acknowledge(event.from,event.packet,commandDestination,commandTerm,now))
          finishCommand({commandSender.responseStatus(),AckCode(commandSender.responseCode()),commandSender.responseRevision()},now);
        return;
      }
      finishCommand({409, AckNotMain, 0}, now);
      return;
    }
    if(handoffDescriptor&&commandPending()&&commandIssued&&event.from==gunMac(commandDestination)&&
       event.packet.reserved[0]==kProtocolVersion&&event.packet.idMessage==DescriptorAck&&event.packet.term==commandTerm&&
       event.packet.value==uint32_t(gameDescriptor.id)&&event.packet.session()==gameDescriptor.match){
      if(mainHandoffProof(gameDescriptor,arena)!=resetValue){finishCommand({409,AckConflict,0},now);return;}
      handoffDescriptor=false;controlWrite32(commandBytes+12,resetValue);
      controlWrite32(commandBytes+commandSize-4,controlCrc(commandBytes,commandSize-4));
      if(!commandSender.begin(commandBytes,commandSize,commandDestination,commandTerm,now,3000))finishCommand({400,AckInvalid,0},now);
      return;
    }
    if(commandReset()&&selfId==commandMain&&commandIssued&&event.from==kitControlMac(commandBytes[21],commandBytes[22])&&
       event.packet.reserved[0]==kProtocolVersion&&event.packet.idMessage==kKitResetAck&&event.packet.term==commandTerm&&
       event.packet.value==resetValue&&event.packet.session()<=AckUpgrade){
      const auto code=AckCode(event.packet.session());
      if(code==AckOk){auto* device=fleet.find(event.from);if(device){device->observePower((resetValue>>8)<<8);powerPending&=~(uint64_t(1)<<uint8_t(device-fleet.devices));}}
      finishCommand({uint16_t(code==AckOk?200:code==AckStorage?500:409),code,resetValue>>8},now);return;
    }
    if(commandColour()&&selfId==commandMain&&commandIssued&&event.from==kitControlMac(2,commandBytes[21])&&
       event.packet.reserved[0]==kProtocolVersion&&event.packet.idMessage==kTargetColourAck&&event.packet.term==commandTerm&&
       event.packet.value==resetValue&&event.packet.session()<=AckUpgrade){
      const auto code=AckCode(event.packet.session());
      if(code==AckOk){auto* device=fleet.find(event.from);if(device)device->status=(device->status&0x00ffffffu)|(uint32_t(uint8_t(resetValue))<<24)|(1u<<15);}
      finishCommand({uint16_t(code==AckOk?200:code==AckStorage?500:409),code,resetValue>>8},now);return;
    }
    if(commandPower()&&selfId==commandMain&&commandIssued&&event.packet.reserved[0]==kProtocolVersion&&
       event.packet.idMessage==kLowPowerAck&&event.packet.term==commandTerm&&event.packet.value==resetValue&&event.packet.session()<=AckUpgrade){
      const auto* device=fleet.find(event.from);if(!device)return;const uint8_t index=device-fleet.devices;
      if(!(powerPending&(uint64_t(1)<<index)))return;const auto code=AckCode(event.packet.session());
      // A just-stopped owner's heartbeat can briefly leave its target busy.
      // This exact rejection is safe to retry with the existing ticket and
      // paced copies; it never renews the original six-second deadline.
      if(code==AckBusy)return;
      if(code!=AckOk){finishCommand({uint16_t(code==AckStorage?500:409),code,resetValue>>8},now);return;}
      if(!fleet.devices[index].observePower(resetValue)){finishCommand({409,AckConflict,resetValue>>8},now);return;}
      powerPending&=~(uint64_t(1)<<index);
      if(!powerPending)finishCommand({200,AckOk,resetValue>>8},now);return;
    }
    if (commandPending() && commandIssued &&
        commandSender.acknowledge(event.from, event.packet, commandDestination, commandTerm,
                                    now)) {
      finishCommand({commandSender.responseStatus(), AckCode(commandSender.responseCode()),
                       commandSender.responseRevision()},
                      now);
      return;
    }
    if (!radioForCommands || !radioForCommands->ready) return;
    if (selfId != role.id && event.from != gunMac(role.id)) return;
    if (!commandReceiver.receive(event.from, event.packet, role.generation, now)) return;
    ControlView command;
    if (!decodeControl48(commandReceiver.data(), commandReceiver.size(), command)) {
      commandReceiver.cancel();
      return;
    }
    if(command.expectedMain!=role.id||command.expectedMainTerm!=role.generation){commandReceiver.cancel();return;}
    const Mac source = event.from;
    const uint32_t request = command.request,
                   crc = controlRead32(commandReceiver.data() + commandReceiver.size() - 4);
    if (updateBusy() || pendingHttpWrite || httpWriteRunning  ||
        commandExecuting) {
      sendCommandResult(source, request, {409, AckBusy, 0}, role.generation);
      commandReceiver.cancel();
      return;
    }
    if (selfId != role.id) {
      if ((command.operation != TestSound && command.operation != EditSoundMap && command.operation != EditVolume && command.operation != SelectMain) ||
          command.target != selfId) {
        sendCommandResult(source, request, {409, AckNotMain, 0}, role.generation);
        commandReceiver.cancel();
        return;
      }
      const CommandResult result = executeCommand(source.bytes[5], commandReceiver.data(),
                                                      commandReceiver.size(), now);
      sendCommandResult(source, request, result, command.expectedMainTerm);
      commandReceiver.cancel();
      return;
    }
    if (commandPending()) {
      if (!(commandForwarded && commandRequester == source.bytes[5] &&
            commandRequest == request && commandCrc == crc))
        sendCommandResult(source, request, {409, AckBusy, 0}, role.generation);
      commandReceiver.cancel();
      return;
    }
    const auto* previous = commandHistory.find(source.bytes[5], request, now);
    if (previous) {
      sendCommandResult(
          source, request,
          previous->crc == crc
              ? CommandResult{previous->status, AckCode(previous->code), previous->revision}
              : CommandResult{409, AckConflict, 0},
          role.generation);
      commandReceiver.cancel();
      return;
    }
    if (remoteSound(command)||command.operation==ResetDevice||command.operation==LowPower||command.operation==TargetSetup||command.operation==TestMode||
        (command.operation==MatchAction&&command.size==3&&command.payload[0]==2)) {
      commandSize = commandUsed = commandReceiver.size();
      memcpy(commandBytes, commandReceiver.data(), commandSize);
      commandRequest = request;
      commandCrc = crc;
      commandRequester = source.bytes[5];
      commandMain = role.id;
      commandTerm = role.generation;
      commandStarted = now;
      commandDeadline = 6000;
      commandForwarded = true;
      commandIssued = false;
      commandReceiver.cancel();
      return;
    }
    const CommandResult result =
        executeCommand(source.bytes[5], commandReceiver.data(), commandReceiver.size(), now);
    sendCommandResult(source, request, result, role.generation);
    commandReceiver.cancel();
  }
  MainRole role;
  bool storageMounted=false;
  HomeOtaJobs homeJobs;
  HomeOtaJob* homeSelfRequested=nullptr;
  bool homeJournalValid=true;
  bool updateBusy() const { return homeJobs.busy(); }
  uint8_t selfId = 0;
  DispatchReadFence dispatchReadFence;
  uint16_t buildNonce=0;uint32_t buildScope=0;
  Fleet fleet;
  ReportState reporting;
  CommandQueue commands;
  bool enabled = false;
  uint16_t currentMatch = 0;
  uint16_t lastMatch = 0;
  uint32_t lastStart = 0;
  bool localEnabled = false;
  bool networkBusy = false;
  bool mainReady = false;
  bool mainOwnershipReady = true;
  bool (*mainChangeBlocked)() = nullptr;
  bool profileReady = false;
  bool readyToStart(uint8_t id, uint32_t now) const {
    if (!profileReady || !powerStartReady(id,now)||!testStartReady(id,now)) return false;
    const auto* main = fleet.find(gunMac(role.id));
    if (!main || !main->online(now) || main->firmware < kMinimumGunFirmware) return false;
    const auto* gun = fleet.find(gunMac(id));
    if(gun&&gun->firmware>=409&&(!gun->gun().hasRules||!gun->gun().hasRuleMode||gun->gun().livesMode!=arena.rules().livesMode()))return false;
    if (!gun || !gun->statusFresh(now) || gun->firmware < kMinimumGunFirmware || !gun->gun().adminRevision || !gun->gun().globalRevision || gun->gun().disabled || (gun->status & 0x300) != 0x300 ||
        !gun->gun().hasAction || elapsed(now, gun->gun().actionAt, 4000) ||
        !(gun->gun().actionFlags & ActionTeamConfirmed) ||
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
    if(!pendingHttpWrite)return;
    auto* response=pendingHttpWrite;httpWriteRunning=true;
    FormFields fields;if(pendingHttpFields)fields=*pendingHttpFields;
    pendingHttpFields.reset(); // Immutable stack copy survives flash yields/disconnects.
    const auto result=fields.count?homeAction(fields):apiError(503,F("Write fields unavailable"));
    if(pendingHttpWrite==response)response->complete(result.status,result.body);
    if(pendingHttpWrite==response)pendingHttpWrite=nullptr;
    httpWriteRunning=false;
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
    if (!strcmp(request.method, "GET") && (!strcmp(request.path, "/api/relay")||!strcmp(request.path,"/api/ota")) && !*request.body)
      return {200, updateInfo(true)};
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
      if(updateBusy())return apiError(503,F("Build report busy"));
      const size_t size=buildsCapacity();if(ESP.getFreeHeap()<size*2+6032)return apiError(503,F("Host memory low"));
      StreamString output;if(!output.reserve(size*2+32))return apiError(503,F("Host memory low"));
      output.print(F("{\"buildsWire\":\""));HexMonitorPrint hex(output);
      if(!writeBuilds(hex,uint16_t(nonce),millis())||!hex.good||output.print(F("\"}"))!=2)return apiError(503,F("Build report unavailable"));
      return {200,std::move(static_cast<String&>(output))};
    }
    if(!strcmp(request.method,"GET")&&!strcmp(request.path,"/api/result")&&!*request.body){
      if(largeReadBusy())return apiError(503,F("Host response busy; use /api/ota"));
      if(!storageMounted||resultPending)return apiError(503,resultError);
      File file=LittleFS.open("/lg-result.bin","r");if(!validResult(file))return apiError(404,F("No valid completed result captured"));
      const size_t size=file.size();if(ESP.getFreeHeap()<size*2+6032)return apiError(503,F("Result memory unavailable"));
      StreamString output;if(!output.reserve(size*2+32))return apiError(503,F("Result memory unavailable"));output.print("{\"monitor\":\"");HexMonitorPrint hex(output);uint8_t bytes[512];size_t left=size;
      while(left){const size_t count=min(left,sizeof(bytes));if(file.read(bytes,count)!=count||hex.write(bytes,count)!=count)return apiError(503,F("Result read failed"));left-=count;}
      if(!hex.good||output.print("\"}")!=2)return apiError(503,F("Result read failed"));return {200,std::move(static_cast<String&>(output))};
    }
    if (!strcmp(request.method, "GET") && !strcmp(request.path, "/api/monitor") && !*request.body) {
      if(largeReadBusy())return apiError(503,F("Host response busy; use /api/ota"));

      const size_t capacity = monitorCapacity();
      if (!capacity || ESP.getFreeHeap() < capacity * 2 + 32 + 6000)
        return apiError(503, F("Host memory low"));
      StreamString output;
      if (!output.reserve(capacity * 2 + 32)) return apiError(503, F("Host memory low"));
      output.print("{\"monitor\":\"");
      HexMonitorPrint hex(output);
      if (!writeMonitor(hex) || !hex.good) return apiError(503, F("Monitor write failed"));
      if (output.print("\"}") != 2) return apiError(503, F("Monitor write failed"));
      return {200, std::move(static_cast<String&>(output))};
    }
    uint8_t page = 0;
    if (!strcmp(request.method, "GET") && snapshotPage(request.path, page) && !*request.body) {
      if(largeReadBusy())return apiError(503,F("Host response busy; use /api/ota"));
      const uint32_t capacity = snapshotCapacity(page);

      if (ESP.getFreeHeap() < capacity + 6000) return apiError(503, F("Host memory low"));

      StreamString output;
      if (!output.reserve(capacity)) return apiError(503, F("Host memory low"));
      writeSnapshot(output, page);
      return {200, output};
    }
    if (strcmp(request.method, "POST")) return apiError(404, F("Not found"));
    if (!strcmp(request.path, "/api/command")) {
      const size_t length = strlen(request.body);
      uint8_t bytes[kCommandBufferBytes];
      if (length < 40 || length % 2 || length > sizeof(bytes) * 2)
        return apiError(400, F("Invalid packed command"));
      for (size_t i = 0; i < length; i += 2) {
        const int a = hexDigit(request.body[i]), b = hexDigit(request.body[i + 1]);
        if (a < 0 || b < 0) return apiError(400, F("Invalid packed command"));
        bytes[i / 2] = uint8_t(a * 16 + b);
      }
      ControlView command;
      if (!decodeControl48(bytes, length / 2, command))
        return apiError(400, F("Invalid packed command"));
      if (selfId != role.id) return apiError(409, F("Select this USB gun as Main first"));
      if (updateBusy()) return apiError(409, F("Firmware operation in progress"));
      const auto result = executeCommand(selfId, bytes, length / 2, millis());
      return {result.status, String("{\"request\":") + String(command.request) + ",\"status\":" +
                                 String(result.status) + ",\"code\":" + String(result.code) +
                                 ",\"revision\":" + String(result.revision) + "}"};
    }
    FormFields fields;
    if (!parseForm(request.body, fields)) return apiError(400, F("Invalid request"));
    if(!strcmp(request.path,"/api/home"))return homeAction(fields);
    if (!strcmp(request.path, "/api/control")||!strcmp(request.path,"/api/match"))return apiError(409,F("Use scoped LGC4 controls"));
    if (!strcmp(request.path, "/api/maintenance"))
      return maintenanceAction(fields.get("kind"), fields.get("id"));
    if (!strcmp(request.path, "/api/session")) {
      if ((mainChangeBlocked&&mainChangeBlocked()) || updateBusy() || fleet.anyPlaying(millis()) || (gameDescriptor.valid()&&!gameDescriptor.ended))
        return apiError(409, F("Finish the update before changing main"));
      if (networkBusy) return apiError(409, F("Main/channel discovery in progress"));
      if (strcmp(fields.get("action") ? fields.get("action") : "", "main"))
        return apiError(400, F("Invalid session action"));
      if (!role.claim(selfId)) return apiError(409, F("Main generation exhausted"));
      return {202, "{\"queued\":true}"};
    }
    if (!strcmp(request.path, "/api/config"))
      return configAction(fields.get("player"), fields.get("rule"), fields.get("value"));
    return apiError(404, F("Not found"));
  }
  void end() {
    releaseResult();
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
    server.on("/api/result",HTTP_GET,[this](AsyncWebServerRequest* request){httpResult(request);});
    server.on("/api/ota",HTTP_GET,[this](AsyncWebServerRequest* request){httpUpdateInfo(request);});
    // Read-only compatibility alias, never an image transport.
    server.on("/api/relay",HTTP_GET,[this](AsyncWebServerRequest* request){httpUpdateInfo(request,true);});
    server.on("/api/home",HTTP_POST,[this](AsyncWebServerRequest* request){httpHomeWrite(request);});
    server.on("/api/home",HTTP_GET,[this](AsyncWebServerRequest* request){httpHomeStatus(request);});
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
        [this](AsyncWebServerRequest* request) { httpCommand(request); }, nullptr,
        [this](AsyncWebServerRequest* request, uint8_t* data, size_t length, size_t index,
               size_t total) { commandBody(request, data, length, index, total); });
    LittleFSConfig config;config.setAutoFormat(false);LittleFS.setConfig(config);
    storageMounted=LittleFS.begin();loadHomeJournal();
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
    if(event.packet.idMessage==kTestStateAck||event.packet.idMessage==kTestStateReport){
      syncTestScope();auto* device=fleet.find(event.from);
      if(!device||!device->statusFresh(now)||device->firmware<411||event.packet.term!=role.generation)return;
      const uint8_t slot=uint8_t(device-fleet.devices);bool accepted=false;
      if(event.packet.idMessage==kTestStateAck){
        accepted=testController.mode.state.main==role.id&&testController.acknowledge(slot,event.packet,now)&&event.packet.session()==AckOk;
      }else if(testStateShape(event.packet,false)&&(event.packet.session()&15)==role.id){
        const auto& expected=testController.mode.state;
        accepted=expected.on()?event.packet.value==expected.value():!(event.packet.value&255)&&(event.packet.value>>8)>=expected.ticket;
        if(accepted){testController.acknowledge(slot,event.packet,now);testController.pending&=~(uint64_t(1)<<slot);}
      }
      if(accepted){device->setTestMode(bool(event.packet.value&1));fleet.testKnownMask|=uint64_t(1)<<slot;}
      return; // Mode proof never creates or refreshes presence.
    }
    if(event.packet.idMessage==kTestHit){
      const auto* device=fleet.find(event.from);const auto& mode=testController.mode;
      if(selfId==role.id&&mode.enabled()&&mode.state.main==role.id&&mode.state.generation==role.generation&&
         device&&isTarget(event.from)&&device->statusFresh(now)&&testHitShape(event.packet)&&
         event.packet.term==role.generation&&(event.packet.value>>8)==mode.state.ticket&&
         ((event.packet.session()>>4)&15)==role.id&&(event.packet.session()&kTestUnattributed)&&radioForCommands)
        radioForCommands->send(event.from,testHitAck(event.packet));
      return;
    }
    if(event.packet.idMessage==kLowPowerReport){
      if(!lowPowerShape(event.packet,false)||event.packet.term!=role.generation)return;
      auto* device=fleet.find(event.from);if(!device||!device->statusFresh(now)||device->firmware<410)return;
      syncPowerScope();const uint8_t owner=event.packet.session()&15;
      if(!owner){
        if(!device->lowPowerKnown()&&!device->powerTicket()&&(event.packet.value&1))device->setLowPower(true,false);
        return; // Legacy reports cannot prove a new receipt or undo a newer Off ACK.
      }
      if(device->firmware<411||owner!=role.id||(!(event.packet.value>>8)&&event.packet.value))return;
      if(!device->observePower(event.packet.value))return;
      if(selfId==role.id&&event.packet.value==powerExpected)powerPending&=~(uint64_t(1)<<uint8_t(device-fleet.devices));
      return; // Power receipt is never presence proof.
    }
    if(event.packet.idMessage==kTargetMetadata){
      RadioReport report;report.packet=event.packet;memcpy(report.extra,event.extra,sizeof(report.extra));
      Mac source;Packet inner;if(!fleet.targetMetadataSource(event.from,report,now,reporting,source,inner))return;
      auto* device=fleet.find(source);const uint32_t seen=device->lastSeen;
      observe(Received(source,inner),now);device->lastSeen=seen;
      return;
    }
    if(event.packet.idMessage==kKitScope){
      RadioReport report;report.packet=event.packet;memcpy(report.extra,event.extra,sizeof(report.extra));
      fleet.receiveKitScope(event.from,report,reporting);return;
    }
    if(selfId==role.id&&startJob.main==role.id&&startJob.generation==role.generation)
      startJob.acknowledge(event.from,event.packet,now);
    if(event.packet.idMessage==BuildIdentity&&(selfId!=role.id||
      (isGun(event.from)?fleet.builds[event.from.bytes[5]-1].mainTerm!=role.generation:
       !isTarget(event.from)||event.from.bytes[5]!=fleet.buildTargetId||fleet.targetBuild.mainTerm!=role.generation)))return;
    if(event.packet.idMessage==kSetupReport&&role.controls(event.from,event.packet)){
      RadioReport report;report.packet=event.packet;memcpy(report.extra,event.extra,sizeof(report.extra));
      if(setupState.decode48(report,now)){setupMain=role.id;setupGeneration=role.generation;}
    }
    if(event.packet.idMessage==kStatsReport||event.packet.idMessage==kKitReport||event.packet.idMessage==kHealthReport){
      RadioReport report;report.packet=event.packet;memcpy(report.extra,event.extra,sizeof(report.extra));
      if(event.packet.idMessage==kStatsReport)fleet.receiveStats(event.from,report,now);
      else if(event.packet.idMessage==kKitReport)fleet.receiveKit(event.from,report,now,reporting);
      else fleet.receiveHealth(event.from,report,now,reporting);
    }
    else fleet.receive(event.from, event.packet, now);
    if(event.packet.idMessage==BuildIdentity){
      const auto& b=isGun(event.from)?fleet.builds[event.from.bytes[5]-1]:fleet.targetBuild;
      if(!b.pending&&b.fingerprint&&b.nonce==event.packet.session()&&b.at==now&&b.mainTerm==role.generation)
        commands.cancel(event.from,BuildProbe,b.nonce,role.generation);
    }
    const auto* administration=fleet.find(event.from);
    if(event.packet.idMessage==StateReport&&administration&&event.from==gunMac(role.id)&&administration->gun().globalRevision){globalKnown=true;globalRevision42=administration->gun().globalRevision;globalPaused42=administration->gun().globalPaused;}

    if (event.packet.idMessage == FlashResult && event.packet.reserved[0] == kProtocolVersion &&
        event.packet.value && event.packet.value <= 0xffffff) {
      auto* device = fleet.find(event.from);
      if (device) device->lastFlashToken = event.packet.value;
    }
    const auto* reported = fleet.find(event.from);
    if ((event.packet.idMessage == Telemetry||event.packet.idMessage==kKitReport) && reported && isGun(event.from) &&
        reported->protocol == kProtocolVersion && reported->match && (reported->status & (1 << 10)))
      lastMatch = reported->match;
    if (!enabled || event.packet.idMessage == kStatsReport || event.packet.idMessage == kKitReport || event.packet.idMessage == kHealthReport || event.packet.idMessage == Ping || event.packet.idMessage == Pong ||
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
    if(startJob.active())now=millis(); // A job may have been created after the caller's loop timestamp.
    bool ready=true;
    if(startJob.phase==StartPhase::Preparing)for(uint8_t id=1;id<=kPlayers;++id)
      if((startJob.participants&(uint16_t(1)<<(id-1)))&&!readyToStart(id,now))ready=false;
    startJob.tick(role.id, role.generation, gameDescriptor, now,ready);
    if(startJob.phase==StartPhase::Starting)for(uint8_t id=1;id<=kPlayers;++id){
      const auto* device=fleet.find(gunMac(id));
      if(device&&device->statusFresh(now)&&device->match==startJob.match&&
         uint32_t(device->statusAt-startJob.at)<10000&&
         (device->status&(1u<<10)))startJob.observeStarted(id,device->match,device->gun().globalRevision,now);
    }
    if(startJob.next(gameDescriptor,now,outgoing))return true;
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
      if(startJob.active()&&startJob.match==packet.session()&&
         (startJob.participants&(uint16_t(1)<<(player-1))))return true;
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
  void serviceMaintenance(uint32_t now) {
    serviceHomeJobs(now);serviceTestMode(now);serviceMetadataRecovery(now);serviceBuildProbes(now);serviceResult(now);
  }
  void serviceMetadataRecovery(uint32_t now){
    if(selfId!=role.id||!mainOwnershipReady||!mainReady||networkBusy||commandPending()||pendingHttpWrite||httpWriteRunning||
       updateBusy()||startJob.active()||setupBusy()||
       fleet.anyPlaying(now)||(gameDescriptor.valid()&&!gameDescriptor.ended))return;
    for(const auto& device:fleet.devices){
      if(!isTarget(device.mac)||!device.statusFresh(now)||!fleet.reportBoot(reporting,device.mac))continue;
      Mac receiver=device.mac;
      if(device.mainGeneration&&(device.mainPlayer!=role.id||device.mainGeneration!=role.generation)){
        // The target needs a direct authoritative claim, not an owner's
        // unchanged cached metadata after an idle Main handoff.
      }else if(!device.firmware||!fleet.capabilitiesFresh(reporting,device,now)){
        const uint8_t owner=device.status>>16;
        if(validPlayer(owner)&&owner!=selfId)receiver=gunMac(owner);
      }else if(device.firmware<411||device.lowPowerKnown())continue;
      // A late first health report can clear already-ACKed forwarded metadata.
      // Reuse the bounded three claim/read pairs and five-second cooldown;
      // never evict a control or change power to recover an observation.
      Packet claim(MainClaim,role.id);claim.inSession(kMainLeaseTag|kMainMature);
      if(commands.metadataRepairReady(receiver,now)&&queueDevice(receiver,claim,now))return;
    }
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
  RoundResult roundOutcome(uint8_t player,uint32_t now)const{
    if(resultDescriptor.id!=gameDescriptor.id)return RoundResult::Unknown;
    return roundResult(fleet,resultDescriptor,player,now,resultTeams,resultTeamsKnown);
  }
  ~Console(){releaseResult();}
  void captureResult(uint32_t now) {
    if(!gameDescriptor.valid()||!gameDescriptor.allTeams||!gameDescriptor.ended||resultDescriptor.id==gameDescriptor.id)return;
    releaseResult();resultDescriptor=gameDescriptor;resultAt42=now;
    resultTeamsKnown=0;memset(resultTeams,0,sizeof(resultTeams));
    for(uint8_t id=1;id<=kPlayers;++id)if(gameDescriptor.participants&(uint16_t(1)<<(id-1))){
      const auto* d=fleet.find(gunMac(id));
      const auto& pending=commands.items[id-1].packet;
      // A sent hot-team edit may have persisted without its state report. Stop
      // must not freeze the old observed affiliation as a proven end team.
      const bool unsettled=d&&pending.idMessage==TeamAssign&&pending.session()==gameDescriptor.match&&
        (d->gun().adminRevision<(pending.value>>8)||gunStatusTeam(d->status)!=(pending.value&15));
      if(d&&!unsettled&&d->statusFresh(now)&&d->match==gameDescriptor.match&&d->gun().hasAction&&(d->gun().actionFlags&ActionTeamConfirmed)){resultTeams[id-1]=gunStatusTeam(d->status);resultTeamsKnown|=uint16_t(1)<<(id-1);}
    }
    if(ESP.getFreeHeap()<sizeof(ArenaSettings)+6512){setResultError(F("Result memory unavailable"));return;}
    resultArena=new(std::nothrow) ArenaSettings(arena);
    if(!resultArena){setResultError(F("Result memory unavailable"));return;}
    resultPending=true;setResultError(F("Result settling"));
  }
  void serviceResult(uint32_t now) {
    if(gameDescriptor.valid()&&gameDescriptor.allTeams&&!gameDescriptor.ended)resultObservedId=gameDescriptor.id;
    if(gameDescriptor.valid()&&gameDescriptor.ended&&resultObservedId==gameDescriptor.id)captureResult(now);
    if(!resultPending)return;
    if(elapsed(now,resultAt42,30000)){setResultError(F("Result capture timed out"));releaseResult();return;}
    if(!elapsed(now,resultAt42,resultDescriptor.mode?2000:14000))return;
    if(updateBusy()||pendingHttpWrite||httpWriteRunning||SnapshotResponse::largeBusy())return;
    if(!resultSize){
      if(!storageMounted){setResultError(F("Result storage is unavailable"));releaseResult();return;}
      const size_t capacity=monitorCapacity();
      if(!capacity||capacity>kMonitorMaxBytes48||ESP.getFreeHeap()<capacity+8000){setResultError(F("Result memory unavailable"));releaseResult();return;}
      FSInfo info{};if(!LittleFS.info(info)||info.usedBytes>info.totalBytes||info.totalBytes-info.usedBytes<capacity+4096){setResultError(F("Result storage is full"));releaseResult();return;}
      auto* body=new(std::nothrow) uint8_t[capacity];if(!body){setResultError(F("Result memory unavailable"));releaseResult();return;}
      ResultPrint output(body,capacity);
      if(!writeMonitor(output,resultArena,&resultDescriptor,resultTeams,resultTeamsKnown)||output.used!=capacity){delete[] body;setResultError(F("Result serialization failed"));releaseResult();return;}
      delete resultArena;resultBuffer=body;resultSize=capacity;resultOffset=0;resultFile=LittleFS.open("/lg-result.tmp","w");
      if(!resultFile){setResultError(F("Cannot stage result"));releaseResult();return;}
    }
    const size_t count=min(size_t(512),resultSize-resultOffset);
    if(count&&resultFile.write(resultBuffer+resultOffset,count)!=count){setResultError(F("Result write failed"));releaseResult();return;}
    resultOffset+=count;if(resultOffset!=resultSize)return;
    resultFile.close();File verify=LittleFS.open("/lg-result.tmp","r");
    if(!validResult(verify)){setResultError(F("Result verification failed"));releaseResult();return;}
    verify.close();if(!LittleFS.rename("/lg-result.tmp","/lg-result.bin")){setResultError(F("Result commit failed"));releaseResult();return;}
    setResultError(F(""));releaseResult();
  }
  ApiResult requestMatch(const char* action,uint16_t selected=0) { return matchAction(action,selected); }
  bool resultsSettling()const{return resultPending;}
  ApiResult requestPlayer(uint8_t player, const char* action) {
    return controlAction(String(player).c_str(), action);
  }

 private:
  class ResultPrint:public Print {
   public:
    ResultPrint(uint8_t* data,size_t capacity):bytes(data),limit(capacity){}
    size_t used=0;
    size_t write(uint8_t byte)override{return write(&byte,1);}
    size_t write(const uint8_t* data,size_t size)override{if(size>limit-used||(!data&&size))return 0;memcpy(bytes+used,data,size);used+=size;return size;}
   private:uint8_t* bytes;size_t limit;
  };
  // The single pointer owns a frozen profile while size==0, then the encoded
  // result body while size>0. Neither cold buffer occupies permanent DRAM.
  union{ArenaSettings* resultArena=nullptr;uint8_t* resultBuffer;};
  GameDescriptor resultDescriptor;
  uint8_t resultTeams[kPlayers]={};
  uint16_t resultTeamsKnown=0;
  uint32_t resultAt42=0;
  uint64_t resultObservedId=0;
  size_t resultSize=0,resultOffset=0;
  bool resultPending=false;
  const char* resultError="No completed result captured";
  char resultErrorStorage[80]={};
  File resultFile;
  void releaseResult(){resultFile.close();if(resultSize)delete[] resultBuffer;else delete resultArena;resultArena=nullptr;resultSize=resultOffset=0;resultPending=false;}
  void setResultError(const __FlashStringHelper* message){strncpy_P(resultErrorStorage,reinterpret_cast<PGM_P>(message),sizeof(resultErrorStorage)-1);resultErrorStorage[sizeof(resultErrorStorage)-1]=0;resultError=resultErrorStorage;}
  static bool validResult(File& file){
    const size_t size=file?file.size():0;if(size<416||size>kMonitorMaxBytes48||!file.seek(0))return false;
    uint8_t h[168]={};if(file.read(h,164)!=164||memcmp(h,"LGM",3)||(h[3]!=3&&h[3]!=4&&h[3]!=5))return false;
    const bool current=h[3]==5,modern=h[3]>=4;const size_t header=modern?168:164;
    const size_t profile=current?kProfileBytes:kProfileBytes42;
    const uint16_t mask=current?0x7fff:0x1ff;
    if(modern&&file.read(h+164,4)!=4)return false;
    if(size>(current?kMonitorMaxBytes48:modern?kPolicyMonitorMaxBytes:kLegacyMonitorMaxBytes)||
       profileRead16(h+4)!=size||h[6]>(current?48:40)||h[7]>20||h[124]>127||h[125]>127||h[149]>32||h[150]>32||
       profileRead16(h+126)!=profile||h[143]!=3||h[142]>1||h[148]!=(current?4:modern?3:2)||
       (!modern&&(h[151]||profileRead16(h+162))))return false;
    if(modern){SetupState state;state.known=h[151]&4;state.busy=h[151]&8;state.failed=h[151]&16;state.errorCode=h[151]>>5;state.mask=profileRead16(h+162);state.requestId=profileRead32(h+164);if((state.mask&~mask)||!state.valid())return false;}
    if(size!=header+size_t(h[6])*96+size_t(h[7])*21+h[124]+h[125]+h[149]+h[150]+profile+4)return false;
    GameDescriptor descriptor;descriptor.id=uint64_t(profileRead32(h+152))|(uint64_t(profileRead32(h+156))<<32);descriptor.match=profileRead16(h+20);descriptor.participants=profileRead16(h+160);descriptor.mode=h[142];descriptor.ended=true;descriptor.allTeams=modern&&bool(h[151]&2);
    if((descriptor.participants&~mask)||(!current&&uint8_t(descriptor.id>>56)>9)||!descriptor.valid())return false;
    uint8_t trailer[4];if(!file.seek(size-4)||file.read(trailer,4)!=4||!file.seek(0))return false;
    uint32_t crc=UINT32_MAX;uint8_t bytes[512];size_t left=size-4;while(left){const size_t count=min(left,sizeof(bytes));if(file.read(bytes,count)!=count)return false;for(size_t i=0;i<count;++i){crc^=bytes[i];for(uint8_t bit=0;bit<8;++bit)crc=(crc>>1)^((crc&1)?0xedb88320u:0);}left-=count;}
    if((~crc)!=profileRead32(trailer)||!file.seek(size-profile-4))return false;
    uint8_t bytesProfile[kProfileBytes];ArenaSettings settings;if(file.read(bytesProfile,profile)!=profile||!settings.decode(bytesProfile,profile))return false;
    return file.seek(0);
  }
  bool largeReadBusy()const {
    // Journal writes yield while serviced in the loop. Do not admit a
    // fleet-sized read between dispatch's memory check and its journal commit.
    return pendingHttpWrite||httpWriteRunning||resultSize||SnapshotResponse::largeBusy()||dispatchReadFence.active(millis());
  }
  void httpResult(AsyncWebServerRequest* request){
    if(largeReadBusy()){request->send(503,"text/plain",F("Host response busy; use /api/ota"));return;}
    if(!authorize(request))return;if(!storageMounted||resultPending){request->send(503,"text/plain",resultError);return;}
    File file=LittleFS.open("/lg-result.bin","r");if(!validResult(file)){request->send(404,"text/plain",F("No valid completed result captured"));return;}
    const size_t size=file.size();if(ESP.getFreeHeap()<size+6512){request->send(503,"text/plain",F("Result memory unavailable"));return;}
    auto* response=new(std::nothrow) SnapshotResponse(size,kMonitorMime);if(!response||!response->valid()){delete response;request->send(503,"text/plain",F("Result memory unavailable"));return;}
    uint8_t bytes[512];size_t left=size;while(left){const size_t count=min(left,sizeof(bytes));if(file.read(bytes,count)!=count||response->write(bytes,count)!=count){delete response;request->send(503,"text/plain",F("Result read failed"));return;}left-=count;}
    if(!response->complete()){delete response;request->send(503,"text/plain",F("Result read failed"));return;}response->addHeader("Cache-Control","no-store");response->addHeader("Connection","close");request->send(response);
  }
  class HexMonitorPrint : public Print {
   public:
    explicit HexMonitorPrint(Print& target) : output(target) {}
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
  class CommandAckContent : public RetainedResponse {
   public:
    // LGA1 contains zero bytes. String-based HTTP responses truncate at NUL;
    // this request-owned buffer is retained unchanged through the final TCP ACK.
    CommandAckContent() {
      _contentType = kAckMime;
      _contentLength = 20;
      _sendContentLength = true;
      _chunked = false;
    }
    bool valid() const { return _contentType.length() == strlen(kAckMime); }
    void prepare(uint32_t request, const CommandResult& result) {
      _code = result.status;
      encodeAck48(bytes, request, result.status, result.code, result.revision);
      sealed = true;
    }
    bool _sourceValid() const override { return sealed; }
    const char* directData() const override {return reinterpret_cast<const char*>(bytes);}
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
  class CommandResponse : public AsyncWebServerResponse {
   public:
    bool valid() const { return content.valid(); }
    void complete(uint32_t request, const CommandResult& result) {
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
    CommandAckContent content;
    AsyncWebServerRequest* owner = nullptr;
    bool ready = false, started = false;
  };
  Radio* radioForCommands = nullptr;
  CommandResponse* commandResponse = nullptr;
  AsyncWebServerRequest* commandOwner = nullptr;
  uint8_t commandBytes[kCommandBufferBytes] = {};
  size_t commandSize = 0, commandUsed = 0;
  uint32_t commandRequest = 0, commandStarted = 0, commandTerm = 0, commandCrc = 0,
           commandDeadline = 6000;
  uint8_t commandMain = 0, commandDestination = 0, commandRequester = 0;
  uint32_t resetValue=0,resetAt=0;uint8_t resetCopies=0;
  bool handoffDescriptor=false;
  bool commandReset()const{return commandPending()&&commandSize>=28&&commandBytes[8]==ResetDevice;}
  bool commandPower()const{return commandPending()&&(commandSize==26||commandSize==28)&&commandBytes[8]==LowPower;}
  bool commandColour()const{return commandPending()&&commandSize==27&&commandBytes[8]==TargetSetup;}
  bool commandTest()const{return commandPending()&&commandSize==26&&commandBytes[8]==TestMode;}
  bool testStartReady(uint8_t player,uint32_t now)const{
    if(!validPlayer(player)||!testController.mode.state.valid||testController.mode.state.on())return false;
    const auto* gun=fleet.find(gunMac(player));if(!gun||!gun->statusFresh(now))return false;
    const uint8_t g=uint8_t(gun-fleet.devices);if(!(fleet.testKnownMask&(uint64_t(1)<<g))||gun->testMode())return false;
    for(uint8_t side=0;side<2;++side){const uint8_t id=reporting.kitTargets[player-1][side];if(!id||id==255)return false;
      const auto* target=fleet.find(kitControlMac(2,id));if(!target||!target->statusFresh(now))return false;
      const uint8_t slot=uint8_t(target-fleet.devices);if(!(fleet.testKnownMask&(uint64_t(1)<<slot))||target->testMode())return false;}
    return true;
  }
  bool powerStartReady(uint8_t player,uint32_t now)const{
    if(lowPowerState.on||!validPlayer(player))return false;
    const auto* gun=fleet.find(gunMac(player));if(!gun||!gun->statusFresh(now)||!gun->lowPowerKnown()||gun->lowPower())return false;
    if(powerPending&(uint64_t(1)<<uint8_t(gun-fleet.devices)))return false;
    for(uint8_t slot=0;slot<2;++slot){const uint8_t id=reporting.kitTargets[player-1][slot];if(!id||id==255)return false;
      const Mac target=kitControlMac(2,id);const auto* device=fleet.find(target);
      if(!device||!device->statusFresh(now)||!device->lowPowerKnown()||device->lowPower()||(powerPending&(uint64_t(1)<<uint8_t(device-fleet.devices))))return false;
    }
    return true;
  }
  bool commandHandoff()const{return commandPending()&&commandIssued&&!handoffDescriptor&&commandSize==25&&commandBytes[8]==SelectMain&&commandTerm!=UINT32_MAX;}
  bool commandIssued = false, commandBodyValid = false, commandDownstream = false,
       commandForwarded = false, commandLocal = false, commandExecuting = false;
  bool localCommandReady = false;
  uint32_t localCommandRequest = 0;
  CommandResult localCommandResult{503, AckUnavailable, 0};
  CommandSender commandSender;
  CommandReceiver commandReceiver;
  CommandHistory commandHistory;
  bool commandPending() const {
    return commandOwner || commandResponse || commandForwarded || commandLocal;
  }
  bool remoteSound(const ControlView& command) const {
    return (command.operation == TestSound || command.operation == EditSoundMap || command.operation == EditVolume || command.operation == SelectMain) &&
           command.target != selfId;
  }
  void cancelCommand() {
    commandSender.cancel();
    commandReceiver.cancel();
    commandOwner = nullptr;
    commandResponse = nullptr;
    commandSize = commandUsed = 0;
    commandRequest = commandCrc = 0;
    handoffDescriptor=false;
    testExit=false;
    commandIssued = commandBodyValid = commandDownstream = commandForwarded =
        commandLocal = false;
  }
  CommandResult executeCommand(uint8_t source, const uint8_t* bytes, size_t size,
                                   uint32_t now) {
    ControlView command;
    if (source < 1 || source > kPlayers || !decodeControl48(bytes, size, command))
      return {400, AckInvalid, 0};
    if(selfId==role.id&&!mainOwnershipReady)return {409,AckUnavailable,0};
    if(command.expectedMain!=role.id||command.expectedMainTerm!=role.generation)return {409,AckNotMain,0};
    // Compare the validated payload's checksum. CRC(frame including its CRC)
    // has a constant residue and cannot distinguish same-ID conflicting drafts.
    const uint32_t crc = controlRead32(bytes + size - 4);
    const auto* previous = commandHistory.find(source, command.request, now);
    if (previous) {
      if (previous->crc != crc) return {409, AckConflict, 0};
      return {previous->status, AckCode(previous->code), previous->revision};
    }
    if (remoteSound(command)) return {409, AckUnavailable, 0};
    if (commandExecuting) return {409, AckBusy, 0};
    // Persistence can yield to TCP callbacks. Keep admission closed while the
    // handler borrows commandBytes41 so another body cannot overwrite its draft.
    commandExecuting = true;
    const CommandResult result =
        commandHandler ? commandHandler(command) : CommandResult{503, AckUnavailable, 0};
    commandExecuting = false;
    commandHistory.remember(source, command.request, crc, result.status, result.code,
                              result.revision, now);
    return result;
  }
  void sendCommandResult(const Mac& peer, uint32_t request, const CommandResult& result,
                           uint32_t generation) {
    if (!request || !isGun(peer) || !radioForCommands || !radioForCommands->ready) return;
    Packet revision(kForwardRevision, result.revision);
    revision.term = request;
    revision.inSession(0);
    radioForCommands->send(peer, revision);
    Packet ack(kForwardAck, request);
    ack.term = generation;
    ack.inSession(result.status | (uint16_t(result.code) << 9));
    radioForCommands->send(peer, ack);
  }
  void finishCommand(const CommandResult& result, uint32_t now) {
    auto* response = commandResponse;
    const uint32_t request = commandRequest, crc = commandCrc, generation = commandTerm;
    const uint8_t requester = commandForwarded?commandRequester:selfId, main = commandMain;
    const bool forwarded = commandForwarded, local = commandLocal;
    const bool handedOff=commandHandoff()&&role.id==commandBytes[9]&&role.generation==generation+1&&result.status==200;
    if ((forwarded||commandReset()||commandPower()||commandColour()||commandTest()) && request&&(!(commandReset()||commandPower()||commandColour()||commandTest())||!commandHistory.find(requester,request,now)))
      commandHistory.remember(requester, request, crc, result.status, result.code,
                                result.revision, now);
    cancelCommand();
    if (local) {
      localCommandResult = result;
      localCommandRequest = request;
      localCommandReady = true;
    }
    if (response)
      response->complete(request, result);
    else if (forwarded && ((role.id == main && role.generation == generation && selfId == main)||handedOff))
      sendCommandResult(gunMac(requester), request, result, generation);
    if (result.status >= 400 && commandError) commandError(result.code);
  }
  bool commandAccess(AsyncWebServerRequest* request) const {
    if (!request || !request->client()) return false;
    const IPAddress peer = request->client()->remoteIP();
    if (arenaClient(peer[0], peer[1], peer[2], peer[3])) return true;
    return WiFi.status() == WL_CONNECTED &&
           (uint32_t(peer) & uint32_t(WiFi.subnetMask())) ==
               (uint32_t(WiFi.localIP()) & uint32_t(WiFi.subnetMask()));
  }
  void commandBody(AsyncWebServerRequest* request, const uint8_t* bytes, size_t size,
                     size_t index, size_t total) {
    if (!index) {
      boundApiClient(request->client());
      const uint32_t now = millis();
      if (commandOwner && !commandResponse && !commandExecuting &&
          elapsed(now, commandStarted, 3000))
        cancelCommand();
      if (commandPending() || commandExecuting || !enabled || !commandAccess(request) ||
          updateBusy() || pendingHttpWrite || httpWriteRunning ||
          total < 20 || total > sizeof(commandBytes) ||
          total != request->contentLength() || !request->hasHeader("X-LaserGame-Control") ||
          request->getHeader("X-LaserGame-Control")->value() != "1" ||
          !request->hasHeader("Content-Type") ||
          request->getHeader("Content-Type")->value() != kControlMime)
        return;
      commandOwner = request;
      commandSize = total;
      commandUsed = 0;
      commandBodyValid = true;
      commandStarted = now;
      commandDeadline = 6000;
      commandMain = role.id;
      commandTerm = role.generation;
      commandRequest = 0;
      commandIssued = false;
      request->onDisconnect([this, request]() {
        if (commandOwner == request) cancelCommand();
      });
    }
    if (commandOwner != request || !commandBodyValid) return;
    if (!bytes || total != commandSize || index != commandUsed ||
        size > commandSize - commandUsed || commandMain != role.id ||
        commandTerm != role.generation) {
      commandBodyValid = false;
      return;
    }
    memcpy(commandBytes + index, bytes, size);
    commandUsed += size;
  }
  void httpCommand(AsyncWebServerRequest* request) {
    if (!authorize(request)) {
      if (commandOwner == request) cancelCommand();
      return;
    }
    if (!request->hasHeader("X-LaserGame-Control") ||
        request->getHeader("X-LaserGame-Control")->value() != "1") {
      request->send(403, "text/plain", F("Missing control header"));
      if (commandOwner == request) cancelCommand();
      return;
    }
    ControlView command;
    if (commandOwner != request) {
      request->send(503, "text/plain", F("Command slot unavailable"));
      return;
    }
    if (!commandBodyValid || commandUsed != commandSize ||
        elapsed(millis(), commandStarted, 3000) || commandMain != role.id ||
        commandTerm != role.generation ||
        !decodeControl48(commandBytes, commandSize, command)) {
      cancelCommand();
      request->send(400, "text/plain", F("Invalid or expired packed command"));
      return;
    }
    auto* response = new (std::nothrow) CommandResponse();
    if (!response || !response->valid()) {
      delete response;
      cancelCommand();
      request->send(503, "text/plain", F("No command response memory"));
      return;
    }
    commandRequest = command.request;
    commandCrc = controlRead32(commandBytes + commandSize - 4);
    commandIssued = false;
    commandResponse = response;
    request->send(response);
  }
  AsyncWebServer server{80};
  bool routesRegistered = false;
  DeferredApiResponse* pendingHttpWrite = nullptr;
  std::unique_ptr<FormFields> pendingHttpFields;
  bool httpWriteRunning = false;
  Mac host;
  RadioEvent events[20];
  uint8_t eventHead = 0, eventCount = 0;
  uint32_t rx = 0, queued = 0, delivered = 0, sendErrors = 0, deliveryErrors = 0;
  uint32_t invalid = 0, overflow = 0, serviceGap = 0;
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
    if(largeReadBusy()){request->send(503,"text/plain",F("Host response busy; use /api/ota"));return;}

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
        wifi_get_channel() < 1 || wifi_get_channel() > 13)
      return 0;
    uint8_t devices = 0;
    for (const auto& device : fleet.devices)
      if (device.seen) {
        if (!isGun(device.mac) && !isTarget(device.mac)) return 0;
        ++devices;
      }
    return monitorSize48(devices,eventCount,0,0,homeSsid42().length(),arenaSsid42().length());
  }
  void httpMonitor(AsyncWebServerRequest* request) {
    if (!authorize(request)) return;
    if(largeReadBusy()){request->send(503,"text/plain",F("Host response busy; use /api/ota"));return;}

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
    if(selfId==role.id&&mainOwnershipReady&&mainReady)
      response->addHeader("X-LaserGame-Result-Pending",resultsSettling()?"1":"0");
    response->addHeader("Cache-Control", "no-store");
    response->addHeader("Connection", "close");
    ++httpReplies;
    request->send(response);
  }
  bool writeMonitor(Print& output, const ArenaSettings* profile = nullptr, const GameDescriptor* descriptor = nullptr, const uint8_t* participantTeams = nullptr, uint16_t teamKnownMask = 32767) const {
    const ArenaSettings& frameArena=profile?*profile:arena;
    const GameDescriptor& frameDescriptor=descriptor?*descriptor:gameDescriptor;
    const size_t capacity = monitorCapacity();
    if (!capacity) return false;
    const uint32_t now = millis();
    uint8_t devices = 0;
    for (const auto& device : fleet.devices)
      if (device.seen) ++devices;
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
    wire.u8(0);
    wire.u8(0);
    wire.u32(0);
    wire.u32(0);
    wire.u32(0);
    wire.u32(0);
    wire.u32(0);
    wire.u8(0); // Retain the historical cache/relay wire slots, always empty.
    wire.u8(0);wire.u8(0);wire.u8(0);wire.u32(0); // Retired ArduinoOTA entry slots.
    wire.u8(0);
    wire.u8(0);
    wire.u16(kProfileBytes);
    const auto* self = fleet.find(host);
    WiFi.macAddress(mac);
    wire.raw(mac, sizeof(mac));
    wire.u16(self ? self->gun().clockEpoch : 0);
    const String homeName=homeSsid42(),arenaName=arenaSsid42();
    wire.u32(globalKnown?globalRevision42:0);
    wire.u16((globalKnown?2:0)|(globalKnown&&globalPaused42?1:0));
    wire.u8(frameDescriptor.valid()?frameDescriptor.mode:0);
    wire.u8(frameDescriptor.valid()?(1|(frameDescriptor.ended?2:0)):0);
    const auto setup=profile?SetupState():currentSetup(now);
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
        const bool rules = fleet.rulesFresh(reporting,device,now);
        const uint16_t flags =
            (device.online(now) ? MonitorOnline : 0) | (fresh ? MonitorStatusFresh : 0) |
            (device.hasDiagnostics && fleet.measurementFresh(reporting,device,MeasurementKind::Diagnostics,now)
                 ? MonitorDiagnosticsFresh
                 : 0) |
            (device.hasResources && fleet.measurementFresh(reporting,device,MeasurementKind::Resources,now) ? MonitorResourcesFresh
                                                                            : 0) |
            (device.hasUptime && fleet.measurementFresh(reporting,device,MeasurementKind::Uptime,now) ? MonitorUptimeFresh : 0) |
            (device.scoreKnown() ? MonitorScoreKnown : 0) |
            (teamKnown&&creditsSettled&&device.scoreFresh(now) ? MonitorScoreFresh : 0) | (clock ? MonitorClockFresh : 0) |
            (device.gun().hasRules ? MonitorRulesKnown : 0) | (rules ? MonitorRulesFresh : 0) |
            (device.readyForMain(role.id, role.generation, now) ? MonitorControlReady : 0) |
            ((device.capabilities & 3) == 3 && fleet.capabilitiesFresh(reporting,device,now)
                 ? MonitorUpdateReady
                 : 0) |
            ((device.capabilities & 8) && fleet.capabilitiesFresh(reporting,device,now)
                 ? MonitorSharedReady
                 : 0) |
            (device.gun().friendlyFire ? MonitorFriendlyFire : 0) |
            (teamKnown&&device.hasStatus ? MonitorStatusKnown : 0)|(device.metadata.value.known&&device.metadata.value.valid(device.mac)?0x8000:0);
        wire.u8(isGun(device.mac) ? 1 : 2);
        wire.u8(device.mac.bytes[5]);
        wire.u8(device.protocol);
        wire.u8(((device.capabilities&16)&&fleet.capabilitiesFresh(reporting,device,now)?1:0)|(device.lowPower()?2:0)|(device.lowPowerKnown()?4:0)|
          (device.testMode()?8:0)|((fleet.testKnownMask&(uint64_t(1)<<uint8_t(&device-fleet.devices)))?16:0));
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
                        (ActionReloading | ActionTeamConfirmed | ActionHasSavedKit)) |
                (actionFresh ? ActionFresh : 0) | (device.gun().hasAction ? ActionKnown : 0)|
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
    wire.raw(reinterpret_cast<const uint8_t*>(homeName.c_str()),homeName.length());
    wire.raw(reinterpret_cast<const uint8_t*>(arenaName.c_str()),arenaName.length());
    uint8_t encodedProfile[kProfileBytes];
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
    const auto& image=installedImage();if(!image.bytes||!image.fingerprint)return String(F("null"));
    return F("{\"size\":")+String(image.bytes)+F(",\"md5\":\"")+String(image.md5)+F("\"}");
  }
  static bool updateKindValid(const char* kind){return kind&&(!strcmp(kind,"gun")||!strcmp(kind,"target"));}
  ApiResult maintenanceAction(const char*,const char*){return apiError(409,F("Use direct home OTA or checked USB"));}
  String updateInfo(bool legacy=false)const {
    const uint32_t heap=ESP.getFreeHeap(),block=ESP.getMaxFreeBlockSize();
    String body=F("{\"mainPlayer\":")+String(role.id)+F(",\"mainTerm\":")+String(role.generation)+
      F(",\"lastFlashToken\":")+String(lastFlashResult())+F(",\"homeOtaV1\":true,\"busy\":")+String(homeJobs.busy()?F("true"):F("false"))+
      F(",\"storageReady\":")+String(storageMounted&&homeJournalValid?F("true"):F("false"))+F(",\"runningImage\":")+runningManifest()+
      F(",\"memory\":{\"heap\":")+String(heap)+F(",\"maxBlock\":")+String(block)+F(",\"monitorBytes\":")+String(monitorCapacity())+
      F("},\"device\":{\"kind\":\"gun\",\"id\":")+String(selfId)+F(",\"online\":")+String(mainReady?F("true"):F("false"))+
      F(",\"firmwareCode\":")+String(kFirmwareCode)+F(",\"lastFlashToken\":")+String(lastFlashResult())+F("}");
    if(legacy)body+=F(",\"relay\":{\"token\":0,\"state\":0,\"sent\":0,\"bytes\":0,\"error\":\"\"}");
    return body+'}';
  }
  void httpUpdateInfo(AsyncWebServerRequest* request,bool legacy=false){
    if(!authorize(request))return;
    const String body=updateInfo(legacy);
    if(body.length()>512||ESP.getFreeHeap()<body.length()+6512){request->send(503,"text/plain",F("Update status memory unavailable"));return;}
    auto* response=new(std::nothrow) SnapshotResponse(body.length());
    if(!response||!response->valid()||response->write(reinterpret_cast<const uint8_t*>(body.c_str()),body.length())!=body.length()||!response->complete()){
      delete response;request->send(503,"text/plain",F("Update status memory unavailable"));return;
    }
    ++httpReplies;request->send(response);
  }
  bool beginBuildProbe(uint16_t nonce,uint32_t now,uint8_t target=0) {
    if(startJob.active())return false;
    if(!nonce||target==255||selfId!=role.id||fleet.anyPlaying(now)||updateBusy())return false;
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
    if(updateBusy()){request->send(503,"text/plain",F("Build report busy"));return;}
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
  static void writeJsonString(Print& json, const String& text) {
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
    if(mainPower&&mainPower->firmware>=411&&mainPower->statusFresh(now)&&(fleet.testKnownMask&(uint64_t(1)<<uint8_t(mainPower-fleet.devices))))json.print(mainPower->testMode()?F("true"):F("false"));else json.print(F("null"));
    const auto* clockSelf=fleet.find(host);json.print(F(",\"clockEpoch\":")+String(clockSelf?clockSelf->gun().clockEpoch:0));
    json.print(F(",\"page\":")+String(page)+F(",\"pages\":")+String(pageCount())+F(",\"protocol\":5,\"channel\":")+String(wifi_get_channel()));
    json.print(F(",\"radioIdentity\":{\"transportRole\":")+String(esp_now_get_self_role())+F(",\"station\":"));writeJsonString(json,WiFi.macAddress());
    json.print(F(",\"ap\":"));writeJsonString(json,WiFi.softAPmacAddress());json.print(F("}"));
    json.print(F(",\"httpEnabled\":")+String(enabled?F("true"):F("false"))+F(",\"httpRequests\":")+String(httpRequests)+F(",\"httpReplies\":")+String(httpReplies));
    json.print(F(",\"mainReady\":")+String(mainReady?F("true"):F("false"))+F(",\"lastFlashToken\":")+String(lastFlashResult()));
    json.print(F(",\"home\":{\"connected\":")+String(WiFi.status()==WL_CONNECTED?F("true"):F("false"))+F(",\"ip\":"));writeJsonString(json,WiFi.localIP().toString());
    json.print(F(",\"ssid\":"));const String home=homeSsid42();if(home.length())writeJsonString(json,home);else json.print(F("null"));json.print(F("}"));
    json.print(F(",\"ap\":{\"ip\":"));writeJsonString(json,WiFi.softAPIP().toString());json.print(F(",\"dhcp\":")+String(WiFi.softAPDhcpServer().isRunning()?F("true"):F("false"))+F(",\"clients\":")+String(WiFi.softAPgetStationNum())+F(",\"ssid\":"));
    const String ap=arenaSsid42();if(ap.length())writeJsonString(json,ap);else json.print(F("null"));json.print(F("},\"authMode\":\"wifi\",\"usbApiVersion\":1"));
    json.print(F(",\"relay\":{\"token\":0,\"state\":0,\"sent\":0,\"bytes\":0,\"error\":\"\"},\"cache\":{\"receiving\":false,\"initializing\":false,\"received\":0,\"total\":0,\"error\":\"\"}"));
    const bool descriptorKnown=gameDescriptor.valid();
    json.print(F(",\"match\":")+String(descriptorKnown?gameDescriptor.match:fleet.runningMatch(now)?fleet.runningMatch(now):lastMatch));
    json.print(F(",\"meta\":{\"descriptorKnown\":")+String(descriptorKnown?F("true"):F("false"))+F(",\"gameId\":"));
    if(descriptorKnown){char id[17];snprintf_P(id,sizeof(id),PSTR("%08lx%08lx"),static_cast<unsigned long>(gameDescriptor.id>>32),static_cast<unsigned long>(uint32_t(gameDescriptor.id)));writeJsonString(json,String(id));}else json.print(F("null"));
    json.print(F(",\"gameEnded\":"));json.print(descriptorKnown?gameDescriptor.ended?F("true"):F("false"):F("null"));
    json.print(F(",\"participantMask\":"));json.print(descriptorKnown?String(gameDescriptor.participants):String(F("null")));
    json.print(F(",\"mode\":"));json.print(descriptorKnown?gameDescriptor.mode?F("\"lives\""):F("\"score\""):F("null"));
    json.print(F(",\"teamPolicy\":"));json.print(descriptorKnown?gameDescriptor.allTeams?F("\"all-teams\""):F("\"zero-is-solo\""):F("null"));
    json.print(F(",\"rulesRevision\":")+String(arena.rulesRevision())+F("}"));
    json.print(F(",\"globalAdmin\":{\"known\":")+String(globalKnown?F("true"):F("false"))+F(",\"revision\":"));json.print(globalKnown?String(globalRevision42):String(F("null")));
    json.print(F(",\"paused\":"));json.print(globalKnown?globalPaused42?F("true"):F("false"):F("null"));json.print(F("}"));
    const auto setup=currentSetup(now);json.print(F(",\"setup\":{\"known\":")+String(setup.known?F("true"):F("false"))+F(",\"busy\":"));json.print(!setup.known?F("null"):setup.busy?F("true"):F("false"));json.print(F(",\"failed\":"));json.print(!setup.known?F("null"):setup.failed?F("true"):F("false"));json.print(F(",\"errorCode\":"));json.print(setup.known?String(setup.errorCode):String(F("null")));json.print(F(",\"mask\":"));json.print(setup.known?String(setup.mask):String(F("null")));json.print(F(",\"requestId\":"));json.print(setup.known?String(setup.requestId):String(F("null")));json.print('}');
    json.print(F(",\"uptime\":")+String(now/1000)+F(",\"heap\":")+String(ESP.getFreeHeap())+F(",\"rx\":")+String(rx)+F(",\"queued\":")+String(queued)+F(",\"delivered\":")+String(delivered)+F(",\"sendErrors\":")+String(sendErrors)+F(",\"deliveryErrors\":")+String(deliveryErrors)+F(",\"malformed\":")+String(invalid)+F(",\"overflow\":")+String(overflow)+F(",\"serviceGap\":")+String(serviceGap)+F(",\"registryDrops\":")+String(fleet.dropped)+F(",\"devices\":["));
    bool first=true;uint8_t index=0;
    const bool creditsSettled=!gameDescriptor.valid()||!fleet.creditPending49(gameDescriptor.match,gameDescriptor.participants);
    for(const auto& device:fleet.devices){
      if(!device.seen||index++/8!=page)continue;if(!first)json.print(',');first=false;
      const bool gun=isGun(device.mac),fresh=device.statusFresh(now),actionFresh=device.gun().hasAction&&!elapsed(now,device.gun().actionAt,4000),score=device.scoreKnown();
      const bool clock=device.gun().hasClock&&!elapsed(now,device.gun().clockAt,4000),shots=device.gun().shotsKnown&&fresh&&!elapsed(now,device.gun().shotsAt,4000);
      const bool metadata=device.metadata.value.known&&device.metadata.value.valid(device.mac);const uint32_t value=device.status;
      json.print(F("{\"mac\":"));writeJsonString(json,macString(device.mac));json.print(F(",\"kind\":")+String(gun?F("\"gun\""):F("\"target\""))+F(",\"id\":")+String(device.mac.bytes[5])+F(",\"online\":")+String(device.online(now)?F("true"):F("false")));
      json.print(F(",\"lowPower\":"));if(device.statusFresh(now)&&device.lowPowerKnown())json.print(device.lowPower()?F("true"):F("false"));else json.print(F("null"));
      const bool testKnown=device.firmware>=411&&fresh&&(fleet.testKnownMask&(uint64_t(1)<<uint8_t(&device-fleet.devices)));
      json.print(F(",\"testMode\":"));if(testKnown)json.print(device.testMode()?F("true"):F("false"));else json.print(F("null"));
      if(!gun){json.print(F(",\"idleHue\":"));if(device.firmware>=411&&fresh&&(value&(1u<<15)))json.print(String(uint8_t(value>>24)));else json.print(F("null"));
        json.print(F(",\"testDark\":"));if(testKnown&&device.testMode())json.print(value&(1u<<14)?F("true"):F("false"));else json.print(F("null"));}
      json.print(F(",\"age\":"));json.print(device.hasStatus?String(uint32_t(now-device.lastSeen)/1000):String(F("null")));
      json.print(F(",\"hue\":")+String(uint8_t(value))+F(",\"protocol\":")+String(device.protocol)+F(",\"match\":")+String(device.match)+F(",\"statusFresh\":")+String(fresh?F("true"):F("false")));
      json.print(F(",\"updateReady\":")+String((device.capabilities&3)==3&&fleet.capabilitiesFresh(reporting,device,now)?F("true"):F("false"))+F(",\"sharedUpdateReady\":")+String((device.capabilities&8)&&fleet.capabilitiesFresh(reporting,device,now)?F("true"):F("false"))+F(",\"controlReady\":")+String(device.readyForMain(role.id,role.generation,now)?F("true"):F("false"))+F(",\"firmwareCode\":")+String(device.firmware));
      json.print(F(",\"uptime\":"));json.print(device.hasUptime&&fleet.measurementFresh(reporting,device,MeasurementKind::Uptime,now)?String(device.uptime):String(F("null")));
      json.print(F(",\"rx\":"));json.print(device.hasDiagnostics&&fleet.measurementFresh(reporting,device,MeasurementKind::Diagnostics,now)?String(device.rx):String(F("null")));
      json.print(F(",\"drops\":"));json.print(device.hasDiagnostics&&fleet.measurementFresh(reporting,device,MeasurementKind::Diagnostics,now)?String(device.drops):String(F("null")));
      json.print(F(",\"heap\":"));json.print(device.hasResources&&fleet.measurementFresh(reporting,device,MeasurementKind::Resources,now)?String(device.heap):String(F("null")));
      json.print(F(",\"gap\":"));json.print(device.hasResources&&fleet.measurementFresh(reporting,device,MeasurementKind::Resources,now)?String(device.gap):String(F("null")));
      json.print(F(",\"factoryMac\":"));if(metadata){char factory[18];const auto& m=device.metadata.value.factory;snprintf_P(factory,sizeof(factory),PSTR("%02X:%02X:%02X:%02X:%02X:%02X"),m.bytes[0],m.bytes[1],m.bytes[2],m.bytes[3],m.bytes[4],m.bytes[5]);writeJsonString(json,String(factory));}else json.print(F("null"));
      json.print(F(",\"sibling\":"));json.print(!gun&&metadata?String(device.metadata.value.sibling):String(F("null")));
      if(gun){
        const auto* team=arena.team(gunStatusTeam(value));json.print(F(",\"name\":"));writeJsonString(json,String(arena.playerName(device.mac.bytes[5])));
        json.print(F(",\"teamName\":"));if(device.hasStatus)writeJsonString(json,String(team->name));else json.print(F("null"));char color[8];snprintf_P(color,sizeof(color),PSTR("#%06lx"),static_cast<unsigned long>(team->color()));json.print(F(",\"color\":"));if(device.hasStatus)writeJsonString(json,String(color));else json.print(F("null"));
        json.print(F(",\"actionKnown\":")+String(device.gun().hasAction?F("true"):F("false"))+F(",\"actionFresh\":")+String(actionFresh?F("true"):F("false")));
        json.print(F(",\"teamConfirmed\":"));json.print(!device.gun().hasAction?F("null"):device.gun().actionFlags&ActionTeamConfirmed?F("true"):F("false"));
        json.print(F(",\"hasSavedKit\":"));json.print(!device.gun().hasAction?F("null"):device.gun().actionFlags&ActionHasSavedKit?F("true"):F("false"));
        json.print(F(",\"ammoMax\":"));json.print(actionFresh?String(device.gun().capacity):String(F("null")));
        json.print(F(",\"actionMs\":"));json.print(actionFresh?String(device.gun().disabled||device.gun().adminPaused||device.gun().globalPaused?device.gun().actionRemaining:device.gun().actionRemaining>uint32_t(now-device.gun().actionAt)?device.gun().actionRemaining-uint32_t(now-device.gun().actionAt):0):String(F("null")));
        json.print(F(",\"reloading\":")+String(actionFresh&&(device.gun().actionFlags&ActionReloading)?F("true"):F("false"))+F(",\"clockEpoch\":")+String(device.gun().clockEpoch));
        json.print(F(",\"setupRevs\":{\"names\":")+String(device.gun().namesRevision)+F(",\"teams\":")+String(device.gun().teamsRevision)+F(",\"rules\":")+String(device.gun().rulesRevision)+F(",\"defaults\":")+String(device.gun().defaultsRevision)+F("}"));
        json.print(F(",\"team\":"));json.print(device.hasStatus?String(gunStatusTeam(value)):String(F("null")));json.print(F(",\"remainingMs\":"));json.print(clock?String(device.gun().globalPaused?device.gun().remaining:device.gun().remaining>uint32_t(now-device.gun().clockAt)?device.gun().remaining-uint32_t(now-device.gun().clockAt):0):String(F("null")));
        json.print(F(",\"front\":")+String(fresh&&bool(value&256)?1:0)+F(",\"back\":")+String(fresh&&bool(value&512)?1:0)+F(",\"playing\":"));json.print(fresh?String(bool(value&1024)) :String(F("null")));
        json.print(F(",\"alive\":"));json.print(fresh?String(bool(value&2048)):String(F("null")));json.print(F(",\"lights\":")+String(bool(value&4096))+F(",\"ammo\":"));json.print(fresh?String((value>>17)&127):String(F("null")));
        const bool sameGame=descriptorKnown&&device.match==gameDescriptor.match;
        json.print(F(",\"respawns\":"));json.print(fresh&&sameGame&&!gameDescriptor.mode?String(value>>24):String(F("null")));json.print(F(",\"respawnsUnlimited\":"));json.print(!fresh||!sameGame?F("null"):!gameDescriptor.mode&&(value>>24)==255?F("true"):F("false"));
        json.print(F(",\"lives\":"));json.print(fresh&&sameGame&&gameDescriptor.mode?String((value>>24)+uint32_t(bool(value&2048))):String(F("null")));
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
    json.print(F("],\"events\":["));for(uint8_t i=0;i<(page?0:eventCount);++i){if(i)json.print(',');const auto& event=events[(eventHead+19-i)%20];json.print(F("{\"at\":")+String(event.at)+F(",\"from\":"));writeJsonString(json,macString(event.from));json.print(F(",\"id\":")+String(event.id)+F(",\"match\":")+String(event.match)+F(",\"value\":")+String(event.value)+F(",\"term\":")+String(event.term)+F("}"));}
    json.print(F("],\"arena\":"));writeArena(json);json.print(F(",\"update\":"));
    json.print(F("null"));json.print('}');
  }
  static void writeRules(Print& json,const GameRules& r){
    json.print(F("{\"unsafeIr\":")+String(r.unsafeIr()?F("true"):F("false"))+F(",\"irCorrection\":")+String(r.irCorrection()?F("true"):F("false"))+F(",\"mode\":")+String(r.livesMode()?F("\"lives\""):F("\"score\""))+F(",\"respawnMs\":")+String(r.respawnMs)+F(",\"reloadMs\":")+String(r.reloadMs)+F(",\"fireIntervalMs\":")+String(r.fireIntervalMs)+F(",\"ammoMax\":")+String(r.ammoMax)+F(",\"lives\":")+String(r.lives)+F(",\"minutes\":")+String(r.minutes)+F(",\"lights\":")+String(r.lights()?F("true"):F("false"))+F(",\"friendlyFire\":")+String(r.friendlyFire()?F("true"):F("false"))+F(",\"ammoUnlimited\":")+String(r.unlimitedAmmo()?F("true"):F("false"))+F(",\"holdToFire\":")+String(r.holdToFire()?F("true"):F("false"))+F(",\"disableShootingSound\":")+String(r.disableShootingSound()?F("true"):F("false"))+F(",\"disableKillConfirmationSound\":")+String(r.disableKillConfirmationSound()?F("true"):F("false"))+F(",\"killFront\":")+String(r.killFront)+F(",\"killBack\":")+String(r.killBack)+F(",\"deathFront\":")+String(r.deathFront)+F(",\"deathBack\":")+String(r.deathBack));
    if(r.irDecoder())json.print(F(",\"irDecoder\":")+String(r.irDecoder()));
    json.print('}');
  }
  void writeArena(Print& json) const {
    json.print(F("{\"teamPolicy\":\"all-teams\",\"names\":["));for(uint8_t i=1;i<=kPlayers;++i){if(i>1)json.print(',');writeJsonString(json,String(arena.playerName(i)));}
    json.print(F("],\"teams\":["));for(uint8_t i=0;i<kTeams;++i){if(i)json.print(',');const auto* t=arena.team(i);char color[8];snprintf_P(color,sizeof(color),PSTR("#%06lx"),static_cast<unsigned long>(t->color()));json.print(F("{\"id\":")+String(i)+F(",\"name\":"));writeJsonString(json,String(t->name));json.print(F(",\"color\":"));writeJsonString(json,String(color));json.print(F(",\"lightsOff\":")+String(t->lightsOff()?F("true"):F("false"))+F("}"));}
    json.print(F("],\"rules\":"));writeRules(json,arena.rules());json.print(F(",\"defaults\":"));writeRules(json,arena.defaults());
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
  void httpHomeWrite(AsyncWebServerRequest* request) {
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
    if (pendingHttpWrite || httpWriteRunning ) {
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
    pendingHttpWrite = response;
    request->onDisconnect([this, response]() {
      if (pendingHttpWrite == response) {
        pendingHttpWrite = nullptr;
        if(!httpWriteRunning)pendingHttpFields.reset();
      }
    });
    request->send(response);
  }
  bool saveHomeJournal(){
    uint8_t bytes[101]={};memcpy(bytes,"HO13",4);
    for(uint8_t i=0;i<HomeOtaJobs::kCapacity;++i){const auto& job=homeJobs.jobs[i];const size_t at=4+i*31;
      memcpy(bytes+at,&job.image.packet,12);memcpy(bytes+at+12,job.image.extra,12);memcpy(bytes+at+24,job.device.bytes,6);bytes[at+30]=job.state;}
    profileWrite32(bytes+97,profileCrc(bytes,97));
    File file=LittleFS.open("/lg-home.tmp","w");
    if(!file||file.write(bytes,sizeof(bytes))!=sizeof(bytes)){file.close();return false;}
    file.close();uint8_t verified[101];File check=LittleFS.open("/lg-home.tmp","r");
    const bool valid=check&&check.size()==sizeof(verified)&&check.read(verified,sizeof(verified))==sizeof(verified)&&!memcmp(bytes,verified,sizeof(bytes));check.close();
    if(!valid||!LittleFS.rename("/lg-home.tmp","/lg-home.bin"))return false;homeJobs.dirty=false;return true;
  }
  void loadHomeJournal(){
    if(!storageMounted||!LittleFS.exists("/lg-home.bin"))return;
    uint8_t bytes[101];File file=LittleFS.open("/lg-home.bin","r");
    homeJournalValid=file&&file.size()==sizeof(bytes)&&file.read(bytes,sizeof(bytes))==sizeof(bytes)&&
      !memcmp(bytes,"HO13",4)&&profileRead32(bytes+97)==profileCrc(bytes,97);file.close();
    if(!homeJournalValid)return;
    for(uint8_t i=0;i<HomeOtaJobs::kCapacity;++i){auto& job=homeJobs.jobs[i];const size_t at=4+i*31;
      job.state=bytes[at+30];if(!job.state)continue;
      memcpy(&job.image.packet,bytes+at,12);memcpy(job.image.extra,bytes+at+12,12);memcpy(job.device.bytes,bytes+at+24,6);
      if(!validReport(job.image)||job.image.packet.idMessage!=kHomeOta||(!isGun(job.device)&&!isTarget(job.device))||job.state>5){homeJournalValid=false;return;}
      if(job.busy()){job.state=job.device==host&&job.image.packet.term==role.generation&&lastFlashResult()==job.image.packet.value&&kFirmwareCode==profileRead16(job.image.extra+8)?5:4;homeJobs.dirty=true;}
    }
  }
  void serviceHomeJobs(uint32_t now){
    if(!homeJournalValid||!radioForCommands)return;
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
        hold.inSession(kMainLeaseTag|kMainMature|kMainFrozen);radioForCommands->broadcast(hold);++job->attempts;return;}
      job->attempts=3;job->state=2;homeSelfRequested=job;return;
    }
    if(job->announce){Packet claim(MainClaim,role.id);claim.term=role.generation;radioForCommands->send(job->device,claim);job->announce=false;}
    else{radioForCommands->sendReport(job->device,job->image);++job->attempts;job->announce=true;job->state=2;}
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
  void httpHomeStatus(AsyncWebServerRequest* request){
    if(!privateAuthorize(request))return;
    uint32_t token=0;
    if(!request->hasParam("t")||!requestId(request->getParam("t")->value().c_str(),token)){request->send(400,"text/plain",F("Invalid home job"));return;}
    const String body=homeSnapshot(token);
    if(body.length()>512||ESP.getFreeHeap()<body.length()+6512){request->send(503,"text/plain",F("Home status memory unavailable"));return;}
    auto* response=new(std::nothrow) SnapshotResponse(body.length());
    if(!response||!response->valid()||response->write(reinterpret_cast<const uint8_t*>(body.c_str()),body.length())!=body.length()||!response->complete()){
      delete response;request->send(503,"text/plain",F("Home status memory unavailable"));return;
    }
    ++httpReplies;request->send(response);
  }
  ApiResult homeAction(const FormFields& fields){
    if(!homeOtaFields(fields))return apiError(400,F("Invalid home fields"));
    uint32_t token=0;if(!fields.get("token")||!requestId(fields.get("token"),token)||token>0xffffff)return apiError(400,F("Invalid home token"));
    if(fields.get("action")){
      if(strcmp(fields.get("action"),"cancel")||selfId!=role.id||!homeJobs.cancel(token))return apiError(409,F("Home job may already be flashing; wait for its result"));
      if(!saveHomeJournal())return apiError(503,F("Cannot journal home cancellation"));return {200,homeSnapshot(token)};
    }
    if(selfId!=role.id||!mainReady||storageGuard().failed||!homeJournalValid||!storageMounted||
       fleet.anyPlaying(millis())||(gameDescriptor.valid()&&!gameDescriptor.ended)||
       testController.mode.state.on()||startJob.active()||setupBusy()||commandPending()||commandExecuting)
      return apiError(409,F("Stop games/testing and finish pending operations before home OTA"));
    const String scope=String(role.id)+","+String(role.generation);
    if(!fields.get("scope")||scope!=fields.get("scope"))return apiError(409,F("Home OTA Main scope changed"));
    uint8_t id=0;if(!fields.get("kind")||!fields.get("id")||!updateKindValid(fields.get("kind"))||!parseDeviceId(fields.get("id"),id)||
       (!strcmp(fields.get("kind"),"gun")&&id>kPlayers))return apiError(400,F("Invalid home receiver"));
    RadioReport image;image.packet=Packet(kHomeOta,token);image.packet.term=role.generation;
    if(!parseHomeOtaSpec(fields.get("job"),image))return apiError(400,F("Invalid home image job"));
    const IPAddress address(image.extra[0],image.extra[1],image.extra[2],image.extra[3]);const uint32_t mask=uint32_t(WiFi.subnetMask()),local=uint32_t(WiFi.localIP());
    if(WiFi.status()!=WL_CONNECTED||!*LASERGAME_HOME_SSID||!mask||(uint32_t(address)&mask)!=(local&mask)||uint32_t(address)==local)
      return apiError(409,F("Connect Main and the updater to the same home LAN"));
    const uint32_t heap=ESP.getFreeHeap();const bool large=SnapshotResponse::largeBusy();
    if(heap<12422||large){
      dispatchReadFence.busy(millis());
      return {503,F("{\"error\":{\"code\":\"API_ERROR\",\"message\":\"Home dispatch memory busy; receiver untouched\"},\"memory\":{\"heap\":")+
        String(heap)+F(",\"required\":12422,\"largeSnapshot\":")+String(large?F("true"):F("false"))+F("}}")};
    }
    Mac receiver=gunMac(id);if(!strcmp(fields.get("kind"),"target"))receiver.bytes[4]=0x50;
    const auto* device=fleet.find(receiver);
    if(!device||!device->statusFresh(millis())||device->firmware<413||!(device->capabilities&8)||
       (receiver!=host&&!device->readyForMain(role.id,role.generation,millis()))||token==device->lastFlashToken)
      return apiError(409,F("Receiver needs verified home OTA migration/readiness first"));
    if(receiver==host&&homeJobs.busy())return apiError(409,F("Verify receivers before Main"));
    if(!homeJobs.add(receiver,image,millis()))return apiError(409,F("Home OTA slots busy or token reused"));
    if(!saveHomeJournal()){homeJobs.cancel(token);return apiError(503,F("Cannot journal home job; receiver untouched"));}
    dispatchReadFence.clear();
    return {202,homeSnapshot(token)};
  }
  ApiResult configAction(const char*, const char*, const char*) {
    return apiError(409,
                    F("Use firmware 4.3 packed settings; legacy per-gun rules would diverge from the "
                    "arena profile"));
  }
  ApiResult controlAction(const char* playerText, const char* actionText) {
    if (!playerText || !actionText) return apiError(400, F("Invalid request"));
    uint8_t player;
    if (!parsePlayer(playerText, player)) return apiError(400, F("Invalid player"));
    const String action = actionText;
    const bool start = action == "start";
    if(setupBusy())return apiError(409,F("Team setup in progress"));
    if(start&&resultPending)return apiError(409,F("Final result is being captured"));
    if (start && updateBusy())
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
        (start && !readyToStart(player, millis())))
      return apiError(409, F("Gun/kit/settings not ready for 4.4"));
    const auto* controlled=fleet.find(gunMac(player));if(!controlled||controlled->firmware<403)return apiError(409,F("Firmware 4.3 required"));
    uint32_t ticket=0;
    if(action=="stop"&&!(controlled->status&(1u<<10)))return {200,"{\"queued\":false}"};
    if(start&&gameDescriptor.valid()&&!gameDescriptor.ended){
      if(!gameDescriptor.allTeams||!(gameDescriptor.participants&(uint16_t(1)<<(player-1))))return apiError(409,F("Player is not in this game"));
      if(!globalKnown)return apiError(409,F("Game clock policy unavailable"));ticket=globalRevision42;
    }else if(!reserveTicket||!reserveTicket(controlled->gun().adminRevision>controlled->gun().globalRevision?controlled->gun().adminRevision:controlled->gun().globalRevision,ticket))return apiError(409,F("Administration ticket unavailable"));
    packet.value=(ticket<<8)|128|(action=="stop"?2:action=="lights-off"?0:1);
    if(action.startsWith("lights-"))packet.inSession(controlled->status&(1u<<10)?controlled->match:0);
    if(start){if(selfId!=role.id||!descriptorAction)return apiError(409,F("Main descriptor unavailable"));
      if(startJob.active())return apiError(409,F("Game start pending"));
      const bool fresh=!gameDescriptor.valid()||gameDescriptor.ended;
      if(gameDescriptor.valid()&&!gameDescriptor.ended&&!(gameDescriptor.participants&(uint16_t(1)<<(player-1))))return apiError(409,F("Player is not in this game"));
      if(!descriptorAction(true,packet.session(),gameDescriptor.valid()&&!gameDescriptor.ended?gameDescriptor.participants:uint16_t(1)<<(player-1)))return apiError(409,F("Game descriptor not saved"));
      if(!startJob.begin(gameDescriptor,uint16_t(1)<<(player-1),role.id,role.generation,ticket,millis(),fresh))return apiError(409,F("Game start unavailable"));}
    if (!queueCommand(player, packet, millis())) return apiError(409, F("Command pending"));
    return {202, "{\"queued\":true,\"player\":" + String(player) + ",\"action\":\"" + action +
                     "\",\"match\":" + String(packet.session()) +
                     "}"};
  }
  ApiResult matchAction(const char* actionText,uint16_t requested=0) {
    if(actionText&&!strcmp(actionText,"start")&&testExitNeeded(millis())){
      const auto stopped=beginTestTransition(0,millis());
      return apiError(stopped.status==200?409:stopped.status,F("Testing must stop and kits reconnect before Start; no game was started"));
    }
    if (!actionText) return apiError(400, F("Invalid request"));
    const String action = actionText;
    const bool start = action == "start";
    startRejected=0;
    if(requested&~uint16_t(32767))return apiError(400,F("Invalid participant selection"));
    if(start&&startJob.active())return apiError(409,F("Game start pending"));
    if(start&&lowPowerState.on)return apiError(409,F("Turn low power off before starting a game"));
    if(setupBusy())return apiError(409,F("Team setup in progress"));
    if(start&&resultPending)return apiError(409,F("Final result is being captured"));
    if (start && updateBusy())
      return apiError(409, F("Firmware update in progress"));
    if (start && (networkBusy || !mainReady)) return apiError(409, F("Channel discovery in progress"));
    if (!start && action != "stop") return apiError(400, F("Unknown action"));
    if (start && (fleet.runningMatch(millis())||(gameDescriptor.valid()&&!gameDescriptor.ended))) return apiError(409, F("Stop the current match first"));
    // A default Start means all observed online guns, never only the ready
    // subset. Explicit masks still select an intentional subset without shrink.
    if(start&&!requested)for(const auto& device:fleet.devices)
      if(isGun(device.mac)&&device.online(millis()))requested|=uint16_t(1)<<(device.mac.bytes[5]-1);
    uint8_t selected[kPlayers], count = 0;
    for (uint8_t player = 1; player <= kPlayers; ++player) {
      if(start&&requested&&!(requested&(uint16_t(1)<<(player-1))))continue;
      if(!start&&gameDescriptor.valid()&&!(gameDescriptor.participants&(uint16_t(1)<<(player-1))))continue;
      const auto* device = fleet.find(gunMac(player));
      if (!device || device->firmware<403||!fleet.canControl(gunMac(player), millis(), start) ||
          (start && !readyToStart(player, millis())) || (!start && !gameDescriptor.valid() && !(device->status & (1 << 10))))
        {if(start&&requested)startRejected|=uint16_t(1)<<(player-1);continue;}
      if (commands.items[player - 1].remaining) return apiError(409, F("Command pending"));
      selected[count++] = player;
    }
    if(startRejected)return apiError(409,F("Selected gun/kit/settings not ready"));
    if (!count&&(start||!gameDescriptor.valid())) return apiError(409, F("No eligible guns"));
    if (start) currentMatch = 0;
    const uint16_t session = start ? matchForStart(millis()) : gameDescriptor.valid()?gameDescriptor.match:fleet.runningMatch(millis());
    if(start&&!session)return apiError(409,F("Fresh match ID unavailable"));
    uint16_t participants=0;for(uint8_t i=0;i<count;++i)participants|=uint16_t(1)<<(selected[i]-1);
    uint32_t minimum=globalRevision42,ticket;for(uint8_t i=0;i<count;++i){const auto* d=fleet.find(gunMac(selected[i]));if(d->gun().adminRevision>minimum)minimum=d->gun().adminRevision;if(d->gun().globalRevision>minimum)minimum=d->gun().globalRevision;}
    if(!reserveTicket||!reserveTicket(minimum,ticket))return apiError(409,F("Administration ticket unavailable"));
    if(selfId!=role.id||!descriptorAction)return apiError(409,F("Game descriptor unavailable"));
    if(!start)startJob.cancel();
    if(!descriptorAction(start,session,start?participants:gameDescriptor.valid()?gameDescriptor.participants:participants))return apiError(409,F("Game descriptor not saved"));
    if(!start&&gameDescriptor.allTeams&&!(startJob.freshRound&&!startJob.dispatched&&startJob.gameId==gameDescriptor.id))captureResult(millis());
    if(start){globalRevision42=ticket;globalKnown=true;globalPaused42=false;}
    if(start&&!startJob.begin(gameDescriptor,participants,role.id,role.generation,ticket,millis(),true))return apiError(409,F("Game start unavailable"));
    String ids = "[";
    for (uint8_t i = 0; i < count; ++i) {
      const uint8_t player = selected[i];
      const auto* device = fleet.find(gunMac(player));
      queueCommand(player, Packet(Game,(ticket<<8)|128|(start?1:2)).inSession(start||gameDescriptor.valid() ? session : device->match),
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
