import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const source=readFileSync(new URL('../lib/LaserGame/console.h',import.meta.url),'utf8');
function block(marker){const start=source.indexOf(marker);assert.ok(start>=0,marker);const at=source.indexOf('{',start);let depth=0;for(let end=at;end<source.length;end++){if(source[end]==='{')depth++;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}throw new Error(marker);}
const publicMethods=source.slice(source.indexOf('  void serviceCommand41('),source.indexOf('  MainRole role;'));
const privateMethods=source.slice(source.indexOf('  class CommandAckContent41'),source.indexOf('  AsyncWebServer server'));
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
#include "power_policy.h"
using namespace lasergame;using std::min;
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
struct IPAddress {uint8_t bytes[4];uint8_t operator[](size_t at)const{return bytes[at];}operator uint32_t()const{return uint32_t(bytes[0])<<24|uint32_t(bytes[1])<<16|uint32_t(bytes[2])<<8|bytes[3];}};
const int WL_CONNECTED=3;
struct {int status()const{return WL_CONNECTED;}IPAddress subnetMask()const{return {{255,255,255,0}};}IPAddress localIP()const{return {{192,168,1,99}};}} WiFi;
bool arenaClient(uint8_t a,uint8_t b,uint8_t c,uint8_t d){return a==192&&b==168&&c==4&&d>=2&&d<=254;}
struct Client {IPAddress ip{{192,168,4,200}};IPAddress remoteIP()const{return ip;}void setNoDelay(bool){}void setRxTimeout(uint32_t){}};
struct Header {String text;const String& value()const{return text;}};
struct AsyncWebServerRequest {
  Client peer;Header mime{String(kControlMime41)},intent{String("1")};bool hasIntent=true,hasMime=true;size_t total=25;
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
struct Device {bool live=true;uint16_t firmware=408;bool online(uint32_t)const{return live;}};
struct Fleet {Device target;bool present=true;const Device* find(const Mac&)const{return present?&target:nullptr;}};
uint32_t clockNow=0;uint32_t millis(){return clockNow;}
${block('struct CommandResult41')};
struct Context {
  struct {uint8_t id=9;uint32_t generation=57;}role;
  struct {bool active=false;bool busy()const{return active;}}cache;
  uint8_t selfId=9;bool localEnabled=true,enabled=true,relay=false,httpWriteRunning=false;
  void* pendingHttpWrite=nullptr;void* pendingBlobRequest=nullptr;Fleet fleet;
  CommandResult41 (*commandHandler41)(const ControlView41&)=nullptr;void (*commandError41)(AckCode41)=nullptr;
  bool relayBusy()const{return relay;}
  bool authorize(AsyncWebServerRequest* request){if(commandAccess41(request))return true;request->send(403,"text/plain","Denied");return false;}
${publicMethods}
${privateMethods.replaceAll('private:','public:')}
};
uint32_t calls[10]={};uint8_t executingSelf=9;std::function<void()> callbackHook;
CommandResult41 apply(const ControlView41& command){
  if(command.operation==TestSound41||command.operation==EditSoundMap41)assert(command.target==executingSelf);
  ++calls[executingSelf];if(callbackHook)callbackHook();return {202,AckOk41,0x80000001};
}
void admit(Context& context,AsyncWebServerRequest& request,const uint8_t* bytes,size_t size){request.total=size;context.commandBody41(&request,bytes,size,0,size);context.httpCommand41(&request);}
std::vector<uint8_t> ackBody(AsyncWebServerRequest& request){
  auto* response=static_cast<Context::CommandResponse41*>(request.response);assert(response&&response->_started());
  uint8_t bytes[32];const size_t count=response->content._fillBuffer(bytes,sizeof(bytes));assert(count==20);assert(response->content._fillBuffer(bytes,1)==0);
  return std::vector<uint8_t>(bytes,bytes+count);
}
int main(){
  uint8_t bytes[128],name[8]={'A',0};size_t size=encodeControl48(bytes,sizeof(bytes),1234,RenamePlayer41,1,0,name,8,9,57);assert(size==33&&bytes[16]==9&&controlRead32(bytes+17)==57);
  {
    Context context;Radio radio;context.commandRadio41(radio);context.commandHandler41=apply;AsyncWebServerRequest request;
    admit(context,request,bytes,size);assert(request.response&&!request.status);context.serviceCommand41(0);
    auto ack=ackBody(request);assert(request.status==202&&ack[3]==4&&ack[9]==0&&controlRead32(ack.data()+4)==1234&&controlRead32(ack.data()+16)==controlCrc41(ack.data(),16));assert(calls[9]==1);
    AsyncWebServerRequest duplicate;admit(context,duplicate,bytes,size);context.serviceCommand41(1);assert(duplicate.status==202&&calls[9]==1);
    name[0]='B';encodeControl48(bytes,sizeof(bytes),1234,RenamePlayer41,1,0,name,8,9,57);AsyncWebServerRequest conflict;
    admit(context,conflict,bytes,size);context.serviceCommand41(2);assert(conflict.status==409&&calls[9]==1);assert(controlRead16(ackBody(conflict).data()+10)==AckConflict41);
  }
  {
    Context context;Radio radio;context.commandRadio41(radio);context.commandHandler41=apply;AsyncWebServerRequest request;
    admit(context,request,bytes,size);context.role.generation++;context.serviceCommand41(1);assert(request.status==409&&calls[9]==1);assert(radio.sent.empty());
  }
  {
    Context context;context.selfId=5;Radio radio;context.commandRadio41(radio);AsyncWebServerRequest request;
    admit(context,request,bytes,size);context.role.id=8;context.serviceCommand41(1);
    assert(request.status==409&&radio.sent.empty()&&calls[5]==0);assert(controlRead16(ackBody(request).data()+10)==AckNotMain41);
  }
  {
    uint8_t stale[128];const size_t count=encodeControl48(stale,sizeof(stale),1235,RenamePlayer41,1,0,name,8,8,57);
    Context context;context.selfId=5;Radio radio;context.commandRadio41(radio);AsyncWebServerRequest request;
    admit(context,request,stale,count);context.serviceCommand41(1);assert(request.status==409&&radio.sent.empty()&&calls[5]==0);
  }
  {
    uint8_t legacy[128];const size_t count=encodeControl42(legacy,sizeof(legacy),1236,RenamePlayer41,1,0,name,8);
    Context context;Radio radio;context.commandRadio41(radio);AsyncWebServerRequest request;
    admit(context,request,legacy,count);assert(request.status==400&&!request.response&&radio.sent.empty());
  }
  {
    Context context;Radio radio;context.commandRadio41(radio);context.commandHandler41=apply;AsyncWebServerRequest request;
    admit(context,request,bytes,size);context.cache.active=true;context.serviceCommand41(1);assert(request.status==409&&calls[9]==1);
  }
  {
    Context context;context.commandHandler41=apply;AsyncWebServerRequest request;admit(context,request,bytes,size);context.serviceCommand41(1);assert(request.status==503&&calls[9]==1);
  }
  {
    Context context;Radio radio;context.commandRadio41(radio);context.commandHandler41=apply;AsyncWebServerRequest denied;denied.hasIntent=false;denied.total=size;
    context.commandBody41(&denied,bytes,size,0,size);assert(!context.commandOwner41);context.httpCommand41(&denied);assert(denied.status==403&&calls[9]==1);
    AsyncWebServerRequest request;request.total=size;context.commandBody41(&request,bytes,3,0,size);assert(context.commandOwner41==&request);
    context.serviceCommand41(3000);assert(!context.commandOwner41);AsyncWebServerRequest next;clockNow=3001;admit(context,next,bytes,size);context.serviceCommand41(3001);assert(next.status==202);
  }
  {
    Context context;Radio radio;context.commandRadio41(radio);context.commandHandler41=apply;AsyncWebServerRequest request;clockNow=0;
    failAllocation=true;admit(context,request,bytes,size);failAllocation=false;assert(request.status==503&&!context.commandOwner41);
    AsyncWebServerRequest gone;admit(context,gone,bytes,size);gone.disconnect();context.serviceCommand41(1);assert(!context.commandPending41());
  }
  {
    Context context;Radio radio;context.commandRadio41(radio);context.commandHandler41=apply;AsyncWebServerRequest request,next;
    admit(context,request,bytes,size);callbackHook=[&](){request.disconnect();next.total=size;context.commandBody41(&next,bytes,size,0,size);assert(!context.commandOwner41&&context.commandExecuting41);};
    context.serviceCommand41(1);callbackHook=nullptr;assert(!context.commandPending41()&&!context.commandExecuting41);
  }
  {
    // Dispatch can start later than HTTP admission. A late RX callback must
    // not extend the original request budget to the sender's later deadline.
    Context source;source.selfId=5;Radio radio;source.commandRadio41(radio);
    clockNow=0;size=encodeControl48(bytes,sizeof(bytes),5678,RenamePlayer41,1,0,name,8,9,57);
    AsyncWebServerRequest request;admit(source,request,bytes,size);source.serviceCommand41(2000);
    Packet revision(kForwardRevision41,9);revision.term=5678;
    source.observeCommand41({gunMac(9),revision},6500);
    Packet reply(kForwardAck41,5678);reply.term=57;reply.inSession(202);
    source.observeCommand41({gunMac(9),reply},6500);
    assert(request.status==504&&!source.commandPending41());
    assert(controlRead16(ackBody(request).data()+10)==AckTimeout41);
  }
  {
    const uint8_t track=7;size=encodeControl48(bytes,sizeof(bytes),4321,TestSound41,2,0,&track,1,9,57);
    Context source,main,target;source.selfId=5;target.selfId=2;Radio radios[3];Context* contexts[]={&source,&main,&target};
    for(int i=0;i<3;++i){contexts[i]->commandRadio41(radios[i]);contexts[i]->commandHandler41=apply;}
    AsyncWebServerRequest request;admit(source,request,bytes,size);bool dropped=false;
    for(clockNow=0;clockNow<6000&&!request.status;clockNow+=20){
      for(int i=0;i<3;++i){executingSelf=contexts[i]->selfId;contexts[i]->serviceCommand41(clockNow);}
      for(int i=0;i<3;++i){const auto sent=radios[i].sent;radios[i].sent.clear();for(const auto& event:sent){
        if(i==2&&event.packet.idMessage==kForwardAck41&&!dropped){dropped=true;continue;}
        for(int receiver=0;receiver<3;++receiver)if(event.to==gunMac(contexts[receiver]->selfId)){executingSelf=contexts[receiver]->selfId;contexts[receiver]->observeCommand41({gunMac(contexts[i]->selfId),event.packet},clockNow);}
      }}
    }
    assert(request.status==202&&calls[2]==1&&calls[5]==0);const auto ack=ackBody(request);assert(controlRead32(ack.data()+4)==4321&&controlRead32(ack.data()+12)==0x80000001);
    Context localMain;Radio localRadio;localMain.commandRadio41(localRadio);localMain.commandHandler41=apply;clockNow=0;
    assert(localMain.beginLocalCommand41(bytes,size,0));localMain.serviceCommand41(0);localMain.role.generation++;
    localMain.serviceCommand41(1);CommandResult41 result;uint32_t requestId=0;assert(localMain.takeLocalCommand41(result,requestId)&&result.code==AckNotMain41&&requestId==4321);
    assert(!localMain.takeLocalCommand41(result,requestId));
  }
}
`;
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-I'+fileURLToPath(new URL('../lib/LaserGame/',import.meta.url)),'-o',binary,'-'],{input:fixture,maxBuffer:2**20});
  execFileSync(binary,{encoding:'utf8'});
});
