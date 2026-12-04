import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const source=readFileSync(new URL('../lib/LaserGame/console.h',import.meta.url),'utf8');
function block(marker){const start=source.indexOf(marker);assert.ok(start>=0,marker);const at=source.indexOf('{',start);let depth=0;for(let end=at;end<source.length;end++){if(source[end]==='{')depth++;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}throw new Error(marker);}
const publicMethods=source.slice(source.indexOf('  void serviceCommand('),source.indexOf('  MainRole role;'));
const privateMethods=source.slice(source.indexOf('  class CommandAckContent'),source.indexOf('  AsyncWebServer server'));
test('actual Console commands own binary ACKs, fence admission/authority and execute downstream sound once',()=>{
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});
  const binary=fileURLToPath(new URL('../.build/test_command_lifecycle',import.meta.url));
  const fixture=`
#include <algorithm>
#define F(value) value
#include <cassert>
#include <cstdint>
#include <cstring>
#include <cstdlib>
#include <functional>
#include <new>
#include <string>
#include <vector>
#include "command_forward.h"
#include "commands.h"
#include "power_policy.h"
#include "kit_control.h"
#include "test_mode.h"
#include "game_descriptor.h"
using namespace lasergame;using std::min;using std::max;
bool failAllocation=false;
void* operator new(std::size_t size,const std::nothrow_t&) noexcept {return failAllocation?nullptr:std::malloc(size);}
void operator delete(void* pointer,const std::nothrow_t&) noexcept {std::free(pointer);}
struct String {std::string value;String()=default;String(const char* text):value(text){}size_t length()const{return value.size();}bool operator==(const char* text)const{return value==text;}bool operator!=(const char* text)const{return value!=text;}};
struct AsyncWebServerRequest;
struct AsyncWebServerResponse {
  int _code=0;String _contentType;size_t _contentLength=0;bool _sendContentLength=false,_chunked=true,started=false;
  virtual ~AsyncWebServerResponse()=default;virtual bool _sourceValid()const{return false;}virtual bool _started()const{return started;}
  virtual bool _finished()const{return false;}virtual bool _failed()const{return false;}
  virtual void _respond(AsyncWebServerRequest*){}virtual size_t _ack(AsyncWebServerRequest*,size_t,uint32_t){return 0;}
};
struct AsyncAbstractResponse:AsyncWebServerResponse {void _respond(AsyncWebServerRequest*)override final;size_t _ack(AsyncWebServerRequest*,size_t,uint32_t)override final{return 0;}virtual size_t _fillBuffer(uint8_t*,size_t){return 0;}};
// Lifecycle checks abstract TCP; command_response_tcp tests the real retained engine.
namespace lasergame {struct RetainedResponse:AsyncAbstractResponse {virtual const char* directData()const{return nullptr;}};}
struct IPAddress {uint8_t bytes[4];uint8_t operator[](size_t at)const{return bytes[at];}operator uint32_t()const{return uint32_t(bytes[0])<<24|uint32_t(bytes[1])<<16|uint32_t(bytes[2])<<8|bytes[3];}};
const int WL_CONNECTED=3;
struct {int status()const{return WL_CONNECTED;}IPAddress subnetMask()const{return {{255,255,255,0}};}IPAddress localIP()const{return {{192,168,1,99}};}} WiFi;
bool arenaClient(uint8_t a,uint8_t b,uint8_t c,uint8_t d){return a==192&&b==168&&c==4&&d>=2&&d<=254;}
struct Client {IPAddress ip{{192,168,4,200}};IPAddress remoteIP()const{return ip;}void setNoDelay(bool){}void setRxTimeout(uint32_t){}};
struct Header {String text;const String& value()const{return text;}};
struct AsyncWebServerRequest {
  Client peer;Header mime{String(kControlMime)},intent{String("1")};bool hasIntent=true,hasMime=true;size_t total=25;
  AsyncWebServerResponse* response=nullptr;int status=0;std::string error;std::function<void()> disconnected;
  ~AsyncWebServerRequest(){delete response;}
  Client* client(){return &peer;}size_t contentLength()const{return total;}
  bool hasHeader(const char* key)const{return !strcmp(key,"Content-Type")?hasMime:hasIntent;}
  Header* getHeader(const char* key){return !strcmp(key,"Content-Type")?&mime:&intent;}
  template<class F>void onDisconnect(F callback){disconnected=callback;}
  void disconnect(){if(disconnected)disconnected();delete response;response=nullptr;}
  void send(int code,const char*,const char* body){assert(!status&&!response);status=code;error=body;}
  void send(AsyncWebServerResponse* value){assert(!status&&!response);response=value;value->_respond(this);}
};
void AsyncAbstractResponse::_respond(AsyncWebServerRequest* request){started=true;request->status=_code;}
struct Received{Mac from;Packet packet;uint8_t extra[12]={};Received()=default;Received(const Mac& m,const Packet& p):from(m),packet(p){}};
struct Sent {Mac to;Packet packet;};
struct Radio {bool ready=true;std::vector<Sent> sent;bool send(const Mac& to,const Packet& packet){sent.push_back({to,packet});return true;}};
struct Device {bool live=false,power=false,known=false;Mac mac;uint16_t firmware=408;uint8_t capabilities=0;uint32_t status=0,powerRevision=0;struct Gun{uint32_t adminRevision=1,actionAt=0,namesRevision=1,teamsRevision=1,rulesRevision=1,defaultsRevision=1;bool hasAction=true;}data;const Gun& gun()const{return data;}bool statusFresh(uint32_t)const{return live;}bool online(uint32_t)const{return live;}bool readyForMain(uint8_t,uint32_t,uint32_t)const{return live;}bool lowPower()const{return power;}bool lowPowerKnown()const{return known;}bool testMode()const{return false;}void setLowPower(bool on,bool valid=true){power=on;known=valid;}uint32_t powerTicket()const{return powerRevision;}void setPowerTicket(uint32_t n){powerRevision=n;}bool observePower(uint32_t n){if((n>>8)<powerRevision)return false;powerRevision=n>>8;setLowPower(n&1);return true;}};
struct Fleet {static constexpr uint8_t kCapacity=48;Device devices[48];Device& target=devices[0];uint64_t testKnownMask=UINT64_MAX;bool present=true;Fleet(){target.live=true;}const Device* find(const Mac& mac)const{if(!present)return nullptr;for(const auto& device:devices)if(device.live&&device.mac.valid()&&device.mac==mac)return &device;return &target;}Device* find(const Mac& mac){return const_cast<Device*>(static_cast<const Fleet&>(*this).find(mac));}bool anyPlaying(uint32_t)const{return false;}uint16_t runningMatch(uint32_t)const{return 0;}template<class T>bool capabilitiesFresh(const T&,const Device&,uint32_t)const{return true;}};
uint32_t clockNow=0;uint32_t millis(){return clockNow;}
${block('struct CommandResult')};
struct Context {
  struct {uint8_t id=9;uint32_t generation=57;}role;
  struct {bool active=false;bool busy()const{return active;}}updates;
  uint8_t selfId=9;bool localEnabled=true,enabled=true,relay=false,httpWriteRunning=false,mainOwnershipReady=true;
  void* pendingHttpWrite=nullptr;void* pendingBlobRequest=nullptr;Fleet fleet;
  GameDescriptor gameDescriptor;
  Mac host=gunMac(9);LowPowerState lowPowerState;uint64_t powerPending=0;uint32_t powerExpected=0;
  TestModeController testController;bool testExit=false;
  CommandQueue commands;
  uint8_t powerScopeMain=0;uint32_t powerScopeGeneration=0;
  ${block('bool testExitNeeded(')}
  void serviceTestMode(uint32_t){}
  bool allowTestBarrier=false;
  CommandResult beginTestTransition(uint8_t flags,uint32_t now){
    if(!allowTestBarrier)return {409,AckBusy,0};
    TestModeState next;next.main=role.id;next.generation=role.generation;next.ticket=259;next.flags=flags;
    testController.begin(next,2,now);return {200,AckOk,259};
  }
  ${block('void syncPowerScope(')}
  bool(*mainChangeBlocked)()=nullptr;
  ArenaSettings arena;bool profileReady=true;
  struct{bool active()const{return false;}}startJob;struct{uint8_t kitTargets[kPlayers][2]={};}reporting;
  bool setupBusy()const{return false;}bool (*reserveTicket)(uint32_t,uint32_t&)=nullptr;
  CommandResult (*commandHandler)(const ControlView&)=nullptr;void (*commandError)(AckCode)=nullptr;
  bool updateBusy()const{return updates.active||relay;}
  bool authorize(AsyncWebServerRequest* request){if(commandAccess(request))return true;request->send(403,"text/plain","Denied");return false;}
${publicMethods}
${privateMethods.replaceAll('private:','public:')}
};
uint32_t calls[10]={};uint8_t executingSelf=9;std::function<void()> callbackHook;
unsigned reaffirmCalls=0;
unsigned stopCalls=0;Context* stopping=nullptr;
unsigned globalReservations=0,globalApplications=0;
CommandResult applyStop(const ControlView& command){
  assert(command.operation==MatchAction&&command.payload[0]==2&&controlRead16(command.payload+1)==7);
  assert(!stopping->commands.items[0].remaining);++stopCalls;stopping->gameDescriptor.ended=true;
  Packet stop(Game,(101u<<8)|0x82);stop.inSession(7);stop.term=57;
  assert(stopping->commands.add(1,stop,millis(),9));return {202,AckOk,7};
}
CommandResult apply(const ControlView& command){
  if(command.operation==TestSound||command.operation==EditSoundMap)assert(command.target==executingSelf);
  ++calls[executingSelf];if(callbackHook)callbackHook();return {202,AckOk,0x80000001};
}
void admit(Context& context,AsyncWebServerRequest& request,const uint8_t* bytes,size_t size){request.total=size;context.commandBody(&request,bytes,size,0,size);context.httpCommand(&request);}
std::vector<uint8_t> ackBody(AsyncWebServerRequest& request){
  auto* response=static_cast<Context::CommandResponse*>(request.response);assert(response&&response->_started());
  uint8_t bytes[32];const size_t count=response->content._fillBuffer(bytes,sizeof(bytes));assert(count==20);assert(response->content._fillBuffer(bytes,1)==0);
  return std::vector<uint8_t>(bytes,bytes+count);
}
int main(){
  uint8_t bytes[128],name[8]={'A',0};size_t size=encodeControl48(bytes,sizeof(bytes),1234,RenamePlayer,1,0,name,8,9,57);assert(size==33&&bytes[16]==9&&controlRead32(bytes+17)==57);
  {
    Context context;Radio radio;context.commandRadio(radio);context.commandHandler=apply;AsyncWebServerRequest request;
    admit(context,request,bytes,size);assert(request.response&&!request.status);context.serviceCommand(0);
    auto ack=ackBody(request);assert(request.status==202&&ack[3]==4&&ack[9]==0&&controlRead32(ack.data()+4)==1234&&controlRead32(ack.data()+16)==controlCrc(ack.data(),16));assert(calls[9]==1);
    AsyncWebServerRequest duplicate;admit(context,duplicate,bytes,size);context.serviceCommand(1);assert(duplicate.status==202&&calls[9]==1);
    name[0]='B';encodeControl48(bytes,sizeof(bytes),1234,RenamePlayer,1,0,name,8,9,57);AsyncWebServerRequest conflict;
    admit(context,conflict,bytes,size);context.serviceCommand(2);assert(conflict.status==409&&calls[9]==1);assert(controlRead16(ackBody(conflict).data()+10)==AckConflict);
  }
  {
    Context context;Radio radio;context.commandRadio(radio);context.commandHandler=apply;AsyncWebServerRequest request;
    admit(context,request,bytes,size);context.role.generation++;context.serviceCommand(1);assert(request.status==409&&calls[9]==1);assert(radio.sent.empty());
  }
  {
    Context context;context.selfId=5;Radio radio;context.commandRadio(radio);AsyncWebServerRequest request;
    admit(context,request,bytes,size);context.role.id=8;context.serviceCommand(1);
    assert(request.status==409&&radio.sent.empty()&&calls[5]==0);assert(controlRead16(ackBody(request).data()+10)==AckNotMain);
  }
  {
    uint8_t stale[128];const size_t count=encodeControl48(stale,sizeof(stale),1235,RenamePlayer,1,0,name,8,8,57);
    Context context;context.selfId=5;Radio radio;context.commandRadio(radio);AsyncWebServerRequest request;
    admit(context,request,stale,count);context.serviceCommand(1);assert(request.status==409&&radio.sent.empty()&&calls[5]==0);
  }
  {
    uint8_t legacy[128];const size_t count=encodeControl42(legacy,sizeof(legacy),1236,RenamePlayer,1,0,name,8);
    Context context;Radio radio;context.commandRadio(radio);AsyncWebServerRequest request;
    admit(context,request,legacy,count);assert(request.status==400&&!request.response&&radio.sent.empty());
  }
  {
    Context context;Radio radio;context.commandRadio(radio);context.commandHandler=apply;AsyncWebServerRequest request;
    admit(context,request,bytes,size);context.updates.active=true;context.serviceCommand(1);assert(request.status==409&&calls[9]==1);
  }
  {
    Context context;context.commandHandler=apply;AsyncWebServerRequest request;admit(context,request,bytes,size);context.serviceCommand(1);assert(request.status==503&&calls[9]==1);
  }
  {
    Context context;Radio radio;context.commandRadio(radio);context.commandHandler=apply;AsyncWebServerRequest denied;denied.hasIntent=false;denied.total=size;
    context.commandBody(&denied,bytes,size,0,size);assert(!context.commandOwner);context.httpCommand(&denied);assert(denied.status==403&&calls[9]==1);
    AsyncWebServerRequest request;request.total=size;context.commandBody(&request,bytes,3,0,size);assert(context.commandOwner==&request);
    context.serviceCommand(3000);assert(!context.commandOwner);AsyncWebServerRequest next;clockNow=3001;admit(context,next,bytes,size);context.serviceCommand(3001);assert(next.status==202);
  }
  {
    Context context;Radio radio;context.commandRadio(radio);context.commandHandler=apply;AsyncWebServerRequest request;clockNow=0;
    failAllocation=true;admit(context,request,bytes,size);failAllocation=false;assert(request.status==503&&!context.commandOwner);
    AsyncWebServerRequest gone;admit(context,gone,bytes,size);gone.disconnect();context.serviceCommand(1);assert(!context.commandPending());
  }
  {
    Context context;Radio radio;context.commandRadio(radio);context.commandHandler=apply;AsyncWebServerRequest request,next;
    admit(context,request,bytes,size);callbackHook=[&](){request.disconnect();next.total=size;context.commandBody(&next,bytes,size,0,size);assert(!context.commandOwner&&context.commandExecuting);};
    context.serviceCommand(1);callbackHook=nullptr;assert(!context.commandPending()&&!context.commandExecuting);
  }
  {
    // Dispatch can start later than HTTP admission. A late RX callback must
    // not extend the original request budget to the sender's later deadline.
    Context source;source.selfId=5;Radio radio;source.commandRadio(radio);
    clockNow=0;size=encodeControl48(bytes,sizeof(bytes),5678,RenamePlayer,1,0,name,8,9,57);
    AsyncWebServerRequest request;admit(source,request,bytes,size);source.serviceCommand(2000);
    Packet revision(kForwardRevision,9);revision.term=5678;
    source.observeCommand({gunMac(9),revision},6500);
    Packet reply(kForwardAck,5678);reply.term=57;reply.inSession(202);
    source.observeCommand({gunMac(9),reply},6500);
    assert(request.status==504&&!source.commandPending());
    assert(controlRead16(ackBody(request).data()+10)==AckTimeout);
  }
  {
    const uint8_t track=7;size=encodeControl48(bytes,sizeof(bytes),4321,TestSound,2,0,&track,1,9,57);
    Context source,main,target;source.selfId=5;target.selfId=2;Radio radios[3];Context* contexts[]={&source,&main,&target};
    for(int i=0;i<3;++i){contexts[i]->commandRadio(radios[i]);contexts[i]->commandHandler=apply;}
    AsyncWebServerRequest request;admit(source,request,bytes,size);bool dropped=false;
    for(clockNow=0;clockNow<6000&&!request.status;clockNow+=20){
      for(int i=0;i<3;++i){executingSelf=contexts[i]->selfId;contexts[i]->serviceCommand(clockNow);}
      for(int i=0;i<3;++i){const auto sent=radios[i].sent;radios[i].sent.clear();for(const auto& event:sent){
        if(i==2&&event.packet.idMessage==kForwardAck&&!dropped){dropped=true;continue;}
        for(int receiver=0;receiver<3;++receiver)if(event.to==gunMac(contexts[receiver]->selfId)){executingSelf=contexts[receiver]->selfId;contexts[receiver]->observeCommand({gunMac(contexts[i]->selfId),event.packet},clockNow);}
      }}
    }
    assert(request.status==202&&calls[2]==1&&calls[5]==0);const auto ack=ackBody(request);assert(controlRead32(ack.data()+4)==4321&&controlRead32(ack.data()+12)==0x80000001);
    Context localMain;Radio localRadio;localMain.commandRadio(localRadio);localMain.commandHandler=apply;clockNow=0;
    assert(localMain.beginLocalCommand(bytes,size,0));localMain.serviceCommand(0);localMain.role.generation++;
    localMain.serviceCommand(1);CommandResult result;uint32_t requestId=0;assert(localMain.takeLocalCommand(result,requestId)&&result.code==AckNotMain&&requestId==4321);
    assert(!localMain.takeLocalCommand(result,requestId));
  }
  {
    const uint8_t reset[]={2,5,32};size=encodeControl48(bytes,sizeof(bytes),9010,ResetDevice,0,0,reset,3,9,57);
    Context main;Radio radio;main.commandRadio(radio);main.fleet.target.firmware=411;main.fleet.target.capabilities=16;
    main.reserveTicket=[](uint32_t,uint32_t& ticket){ticket=42;return true;};clockNow=0;
    AsyncWebServerRequest request;admit(main,request,bytes,size);main.serviceCommand(0);assert(main.commandIssued&&!request.status);
    main.serviceCommand(0);assert(radio.sent.size()==1&&radio.sent[0].to==kitControlMac(2,5));
    const auto packet=radio.sent[0].packet;assert(kitResetShape(packet)&&packet.value==((42u<<8)|32));
    Packet ack=kitResetAck(packet,AckOk);ack.term++;main.observeCommand({kitControlMac(2,5),ack},1);assert(!request.status);
    ack=kitResetAck(packet,AckOk);main.observeCommand({kitControlMac(2,6),ack},2);assert(!request.status);
    main.observeCommand({kitControlMac(2,5),ack},3);assert(request.status==200&&controlRead32(ackBody(request).data()+12)==42);
    AsyncWebServerRequest duplicate;admit(main,duplicate,bytes,size);main.serviceCommand(4);assert(duplicate.status==200&&radio.sent.size()==1);
    main.fleet.target.capabilities=0;size=encodeControl48(bytes,sizeof(bytes),9011,ResetDevice,0,0,reset,3,9,57);
    AsyncWebServerRequest old;admit(main,old,bytes,size);main.serviceCommand(5);assert(old.status==409&&controlRead16(ackBody(old).data()+10)==AckUpgrade&&radio.sent.size()==1);
  }
  for(uint32_t start:{0u,UINT32_MAX-2000}){
    Context main;Radio radio;main.commandRadio(radio);main.fleet.target.firmware=411;main.fleet.target.capabilities=16;
    main.reserveTicket=[](uint32_t,uint32_t& ticket){ticket=43;return true;};clockNow=start;
    const uint8_t reset[]={2,5,48};size=encodeControl48(bytes,sizeof(bytes),9012,ResetDevice,0,0,reset,3,9,57);
    AsyncWebServerRequest request;admit(main,request,bytes,size);main.serviceCommand(start);main.serviceCommand(start);
    main.observeCommand({kitControlMac(2,5),kitResetAck(radio.sent[0].packet,AckOk)},start+3000);
    assert(request.status==504&&!main.commandPending());
  }
  for(bool testing:{false,true}){
    Context main;Radio radio;main.commandRadio(radio);clockNow=0;globalReservations=globalApplications=0;
    const uint8_t guns[8]={9,1,2,3,4,5,7,8};
    for(uint8_t index=0;index<24;++index){auto& d=main.fleet.devices[index];d.live=true;d.mac=index<8?gunMac(guns[index]):kitControlMac(2,index-7);
      d.firmware=index<8?420:417;d.capabilities=16;d.setPowerTicket(3);d.setLowPower(false);}
    main.fleet.devices[23].firmware=0;main.testController.mode.state.flags=testing?1:0;main.allowTestBarrier=true;
    main.reserveTicket=[](uint32_t,uint32_t& ticket){++globalReservations;ticket=44;return true;};
    main.commandHandler=[](const ControlView& c){assert(c.operation==LowPower&&c.expectedRevision==44);++globalApplications;return CommandResult{200,AckOk,44};};
    const uint8_t power[]={1};size=encodeControl48(bytes,sizeof(bytes),9044+testing,LowPower,0,0,power,1,9,57);
    AsyncWebServerRequest rejected;admit(main,rejected,bytes,size);main.serviceCommand(0);
    const auto rejectedAck=ackBody(rejected);
    assert(rejected.status==409&&controlRead16(rejectedAck.data()+10)==AckBusy&&!controlRead32(rejectedAck.data()+12));
    assert(!globalReservations&&!globalApplications&&radio.sent.empty()&&!main.commandPending()&&!main.powerPending&&main.powerScopeMain==0);
    assert(main.testController.mode.state.flags==uint8_t(testing)&&!main.testController.mode.state.ticket&&!main.testExit);
    for(uint8_t index=0;index<24;++index)assert(main.fleet.devices[index].powerTicket()==3&&main.fleet.devices[index].lowPowerKnown()&&!main.fleet.devices[index].lowPower());
    if(!testing){
      main.fleet.devices[23].firmware=417; // A later real metadata observation, not inferred support.
      size=encodeControl48(bytes,sizeof(bytes),9046,LowPower,0,0,power,1,9,57);
      AsyncWebServerRequest retry;admit(main,retry,bytes,size);main.serviceCommand(1);
      assert(!retry.status&&main.commandIssued&&globalReservations==1&&globalApplications==1);
      assert(main.powerPending==((uint64_t(1)<<24)-2));
      for(uint8_t index=0;index<24;++index)assert(main.fleet.devices[index].powerTicket()==44);
      retry.disconnect();
    }
  }
  for(bool late:{false,true}){
    Context main;Radio radio;main.commandRadio(radio);main.fleet.target.firmware=409;main.fleet.target.capabilities=16;clockNow=UINT32_MAX-2000;
    size=encodeControl48(bytes,sizeof(bytes),9013,SelectMain,5,0,nullptr,0,9,57);AsyncWebServerRequest request;admit(main,request,bytes,size);
    main.serviceCommand(clockNow);assert(main.commandIssued);main.role.id=5;main.role.generation=58;
    main.serviceCommand(clockNow+10);assert(!request.status); // A forwarded role observation alone is not the selected gun's proof.
    Packet claim(MainClaim,5);claim.term=58;main.observeCommand({gunMac(3),claim},clockNow+20);assert(!request.status);
    main.observeCommand({gunMac(5),claim},clockNow+(late?3000:30));assert(request.status==(late?504:200));
    if(!late)assert(controlRead32(ackBody(request).data()+12)==58);
  }
  {
    Context main;Radio radio;main.commandRadio(radio);main.fleet.target.firmware=411;main.fleet.target.capabilities=16;clockNow=0;
    main.fleet.target.data.hasAction=false;main.reserveTicket=[](uint32_t,uint32_t&){assert(false);return false;};
    const uint8_t reset[]={1,5,64};size=encodeControl48(bytes,sizeof(bytes),9014,ResetDevice,0,0,reset,3,9,57);AsyncWebServerRequest request;admit(main,request,bytes,size);main.serviceCommand(0);assert(request.status==409&&radio.sent.empty());
  }
  {
    Context main;Radio radio;main.commandRadio(radio);main.fleet.target.firmware=410;main.fleet.target.capabilities=16;clockNow=0;main.mainChangeBlocked=[](){return true;};
    main.reserveTicket=[](uint32_t,uint32_t&){assert(false);return false;};
    size=encodeControl48(bytes,sizeof(bytes),9019,SelectMain,5,0,nullptr,0,9,57);AsyncWebServerRequest request;admit(main,request,bytes,size);main.serviceCommand(0);
    assert(request.status==409&&radio.sent.empty()&&main.role.id==9&&main.role.generation==57&&!main.handoffDescriptor);
  }
  for(bool profileChanged:{false,true}){
    Context main;Radio radio;main.commandRadio(radio);main.fleet.target.firmware=409;main.fleet.target.capabilities=16;clockNow=0;
    main.gameDescriptor.id=(uint64_t(9)<<56)|(uint64_t(57)<<24)|5;main.gameDescriptor.match=7;main.gameDescriptor.participants=31;main.gameDescriptor.ended=true;
    size=encodeControl48(bytes,sizeof(bytes),9015,SelectMain,5,0,nullptr,0,9,57);AsyncWebServerRequest request;admit(main,request,bytes,size);main.serviceCommand(0);
    assert(main.handoffDescriptor&&!request.status);for(uint32_t tick:{0u,25u,50u,75u})main.serviceCommand(tick);assert(radio.sent.size()==4&&radio.sent[0].packet.idMessage==DescriptorBegin&&radio.sent[3].packet.idMessage==DescriptorCommit);
    if(profileChanged){assert(main.arena.setPlayerName(1,"CHANGE"));main.serviceCommand(80);assert(request.status==409);}
    else{Packet ack(DescriptorAck,uint32_t(main.gameDescriptor.id));ack.term=57;ack.inSession(7);main.observeCommand({gunMac(5),ack},80);assert(!main.handoffDescriptor&&controlRead32(main.commandBytes+12)==mainHandoffProof(main.gameDescriptor,main.arena));}
  }
  for(unsigned blocked=0;blocked<4;++blocked){
    Context main;Radio radio;main.commandRadio(radio);clockNow=0;
    main.fleet.target.firmware=416;main.fleet.target.capabilities=16;main.fleet.testKnownMask=0;
    main.lowPowerState.on=true;main.testController.mode.state.ticket=258;
    main.commandHandler=[](const ControlView& c){assert(c.operation==SelectMain&&c.target==9);++reaffirmCalls;return CommandResult{200,AckOk,57};};
    if(blocked==1)main.mainChangeBlocked=[](){return true;};
    if(blocked==2)main.mainOwnershipReady=false;
    size=encodeControl48(bytes,sizeof(bytes),9021+blocked,SelectMain,9,0,nullptr,0,blocked==3?8:9,57);
    AsyncWebServerRequest request;admit(main,request,bytes,size);main.serviceCommand(0);
    assert(request.status==(blocked?409:200));const auto ack=ackBody(request);
    if(!blocked){assert(controlRead32(ack.data()+12)==57&&controlRead16(ack.data()+10)==AckOk);}
    assert(reaffirmCalls==1&&!main.testExit&&!main.handoffDescriptor&&!main.commandPending()&&radio.sent.empty());
    assert(main.role.id==9&&main.role.generation==57&&main.lowPowerState.on&&main.testController.mode.state.ticket==258&&main.fleet.testKnownMask==0);
  }
  for(unsigned change=0;change<4;++change){
    Context main;Radio radio;main.commandRadio(radio);main.commandHandler=applyStop;stopping=&main;clockNow=0;
    main.gameDescriptor.id=(uint64_t(9)<<56)|(uint64_t(57)<<24)|1;main.gameDescriptor.match=7;main.gameDescriptor.participants=1;
    Packet kill(PlayerState,(100u<<8)|0x84);kill.term=57;kill.inSession(7);assert(main.commands.add(1,kill,0,9));
    Outgoing queued;assert(main.commands.next(0,queued)&&queued.packet.idMessage==PlayerState&&main.commands.items[0].remaining==2);
    const uint8_t stop[]={2,7,0};size=encodeControl48(bytes,sizeof(bytes),9030+change,MatchAction,0,0,stop,3,9,57);
    AsyncWebServerRequest request;clockNow=20;admit(main,request,bytes,size);main.serviceCommand(20);
    assert(!request.status&&!main.commandIssued&&main.commands.items[0].remaining==2&&stopCalls==0);
    if(change){if(change==1)main.role.generation=58;if(change==2)main.gameDescriptor.match=8;main.serviceCommand(change==3?3020:250);
      assert(request.status==(change==3?504:409)&&!main.commandPending()&&stopCalls==0&&main.commands.items[0].remaining==2);continue;}
    assert(main.commands.next(250,queued)&&queued.packet.idMessage==PlayerState);main.serviceCommand(250);assert(!request.status&&!stopCalls);
    assert(main.commands.next(500,queued)&&queued.packet.idMessage==PlayerState);clockNow=500;main.serviceCommand(500);
    assert(request.status==202&&main.gameDescriptor.ended&&stopCalls==1&&controlRead32(ackBody(request).data()+12)==7);
    unsigned copies=0;for(uint32_t now=500;now<=1000;now+=250)if(main.commands.next(now,queued)){assert(queued.packet.idMessage==Game&&(queued.packet.value&255)==0x82);++copies;}
    assert(copies==3&&!main.commands.items[0].remaining);main.serviceCommand(1250);assert(stopCalls==1);stopCalls=0;
  }
  {
    Context main;Radio radio;main.commandRadio(radio);main.commandHandler=applyStop;stopping=&main;clockNow=0;
    main.gameDescriptor.id=(uint64_t(9)<<56)|(uint64_t(57)<<24)|1;main.gameDescriptor.match=7;main.gameDescriptor.participants=1;
    Packet kill(PlayerState,(100u<<8)|0x84);kill.term=57;kill.inSession(7);assert(main.commands.add(1,kill,0,9));
    Outgoing queued;assert(main.commands.next(0,queued));
    const uint8_t stop[]={2,7,0};size=encodeControl48(bytes,sizeof(bytes),9040,MatchAction,0,0,stop,3,9,57);
    // Another caller's same request number must not supply this caller's result.
    main.commandHistory.remember(9,9040,0xdead,200,AckOk,99,0);
    CommandSender forwarded;assert(forwarded.begin(bytes,size,9,57,0));Packet fragment;
    for(uint32_t now=0;now<=180;now+=20)if(forwarded.next(now,fragment))main.observeCommand({gunMac(5),fragment},now);
    assert(main.commandForwarded&&main.commandRequester==5);main.serviceCommand(200);assert(!stopCalls&&main.commandPending());
    assert(main.commands.next(250,queued));main.serviceCommand(250);assert(!stopCalls);
    assert(main.commands.next(500,queued));clockNow=500;main.serviceCommand(500);
    assert(stopCalls==1&&main.gameDescriptor.ended&&!main.commandPending());
    const auto* result=main.commandHistory.find(5,9040,500);assert(result&&result->status==202&&result->revision==7);
    assert(radio.sent.size()==2&&radio.sent[0].to==gunMac(5)&&radio.sent[0].packet.idMessage==kForwardRevision&&radio.sent[0].packet.value==7);
    assert(radio.sent[1].packet.idMessage==kForwardAck&&radio.sent[1].packet.value==9040);stopCalls=0;
  }
  for(bool acknowledged:{false,true}){
    Context main;Radio radio;main.commandRadio(radio);clockNow=0;
    main.fleet.target.firmware=416;main.fleet.target.capabilities=16;main.allowTestBarrier=true;
    main.fleet.testKnownMask&=~uint64_t(1); // Observed Off is not current-scope Off proof.
    assert(main.testExitNeeded(0)&&!main.fleet.target.testMode());
    size=encodeControl48(bytes,sizeof(bytes),9020,SelectMain,5,0,nullptr,0,9,57);
    AsyncWebServerRequest request;admit(main,request,bytes,size);main.serviceCommand(0);
    assert(main.testExit&&main.commandIssued&&!main.handoffDescriptor&&radio.sent.empty()&&!request.status);
    if(acknowledged){assert(main.testController.acknowledge(1,testStateAck(main.testController.mode.state.packet(),AckOk),100));main.serviceCommand(100);}
    else main.serviceCommand(6000);
    assert(request.status==(acknowledged?409:504));const auto ack=ackBody(request);
    assert(controlRead16(ack.data()+10)==(acknowledged?AckBusy:AckTimeout)&&controlRead32(ack.data()+12)==259);
    assert(!main.commandPending()&&!main.handoffDescriptor&&radio.sent.empty()&&main.role.id==9&&main.role.generation==57);
    // A completed Off barrier never silently replays the old Make Main intent.
  }
  {
    Context follower;follower.selfId=1;Radio radio;follower.commandRadio(radio);clockNow=0;
    size=encodeControl48(bytes,sizeof(bytes),9016,SelectMain,5,0,nullptr,0,9,57);AsyncWebServerRequest request;admit(follower,request,bytes,size);follower.serviceCommand(0);assert(follower.commandDestination==9);
    follower.role.id=5;follower.role.generation=58;Packet claim(MainClaim,5);claim.term=58;follower.observeCommand({gunMac(5),claim},20);assert(request.status==200&&controlRead32(ackBody(request).data()+12)==58);
  }
  for(bool late:{false,true}){
    Context main;Radio radio;main.commandRadio(radio);clockNow=0;
    for(uint8_t index=0;index<3;++index){auto& d=main.fleet.devices[index];d.live=true;d.firmware=410;d.capabilities=16;d.mac=index==0?gunMac(9):index==1?gunMac(1):kitControlMac(2,1);}
    main.reserveTicket=[](uint32_t minimum,uint32_t& ticket){assert(minimum==1);ticket=44;return true;};
    main.commandHandler=[](const ControlView& c){assert(c.operation==LowPower&&c.expectedRevision==44);return CommandResult{200,AckOk,44};};
    const uint8_t power[]={1};size=encodeControl48(bytes,sizeof(bytes),9018,LowPower,0,0,power,1,9,57);AsyncWebServerRequest request;admit(main,request,bytes,size);main.serviceCommand(0);
    assert(main.powerPending==6&&!request.status);main.serviceCommand(0);main.serviceCommand(25);main.serviceCommand(50);
    assert(radio.sent.size()==2&&radio.sent[0].packet.idMessage==kLowPowerCommand&&radio.sent[0].packet.value==((44u<<8)|1));
    Packet ack(kLowPowerAck,(44u<<8)|1);ack.term=57;ack.inSession(AckOk);
    main.observeCommand({gunMac(1),ack},100);assert(main.powerPending==4&&!request.status);
    auto busy=ack;busy.inSession(AckBusy);const auto startedAt=main.commandStarted;
    main.observeCommand({kitControlMac(2,1),busy},101);
    assert(main.powerPending==4&&!request.status&&main.commandStarted==startedAt&&main.commandDeadline==6000);
    // Only the exact pending sender/ticket/scope may participate; completed
    // devices cannot be re-armed, and stale busy replies cannot extend time.
    main.observeCommand({gunMac(1),busy},102);main.observeCommand({kitControlMac(2,2),busy},103);
    auto wrong=busy;wrong.term++;main.observeCommand({kitControlMac(2,1),wrong},104);
    wrong=busy;wrong.value+=256;main.observeCommand({kitControlMac(2,1),wrong},105);
    assert(main.powerPending==4&&!request.status&&main.commandStarted==startedAt);
    assert(main.fleet.devices[0].lowPowerKnown()&&main.fleet.devices[0].lowPower());
    assert(!main.fleet.devices[2].lowPowerKnown());
    if(late){main.observeCommand({kitControlMac(2,1),busy},5900);assert(main.powerPending==4&&!request.status&&main.commandStarted==startedAt);}
    else{
      const auto copies=radio.sent.size();for(uint32_t now=125;now<=1350;now+=25)main.serviceCommand(now);
      assert(radio.sent.size()==copies+1&&radio.sent.back().to==kitControlMac(2,1));
      assert(radio.sent.back().packet.idMessage==kLowPowerCommand&&radio.sent.back().packet.value==ack.value&&radio.sent.back().packet.term==57);
      assert(main.commandStarted==startedAt&&!request.status);
    }
    main.observeCommand({kitControlMac(2,1),ack},late?6000:1400);
    assert(request.status==(late?504:200));assert(main.powerPending==(late?4:0));
    assert(main.fleet.devices[2].lowPowerKnown()==!late);
  }
  {
    Context follower,main;follower.selfId=1;Radio routes[2];follower.commandRadio(routes[0]);main.commandRadio(routes[1]);main.fleet.target.firmware=411;main.fleet.target.capabilities=16;
    main.reserveTicket=[](uint32_t,uint32_t& ticket){ticket=44;return true;};clockNow=0;
    const uint8_t reset[]={2,5,48};size=encodeControl48(bytes,sizeof(bytes),9017,ResetDevice,0,0,reset,3,9,57);AsyncWebServerRequest request;admit(follower,request,bytes,size);
    for(clockNow=0;clockNow<3000&&!request.status;clockNow+=20){
      follower.serviceCommand(clockNow);main.serviceCommand(clockNow);
      const auto sent=routes[0].sent;routes[0].sent.clear();for(const auto& event:sent){assert(event.packet.idMessage!=kKitReset);main.observeCommand({gunMac(1),event.packet},clockNow);}
      const auto responses=routes[1].sent;routes[1].sent.clear();for(const auto& event:responses){
        if(event.packet.idMessage==kKitReset)main.observeCommand({kitControlMac(2,5),kitResetAck(event.packet,AckOk)},clockNow);
        else follower.observeCommand({gunMac(9),event.packet},clockNow);
      }
    }
    assert(request.status==200&&controlRead32(ackBody(request).data()+12)==44);
  }
}
`;
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-I'+fileURLToPath(new URL('../lib/LaserGame/',import.meta.url)),'-o',binary,'-'],{input:fixture,maxBuffer:2**20});
  execFileSync(binary,{encoding:'utf8'});
});
