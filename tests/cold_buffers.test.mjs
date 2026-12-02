import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
function compile(name,cpp){
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/'+name,'-'],{input:cpp});
  return execFileSync('.build/'+name,{encoding:'utf8'});
}
test('settings workspaces are exact-sized, overlap safely, and release on ACK/cancel/timeout/OOM',()=>{
  const output=compile('test_cold_settings',`
#include <cassert>
#include <cstdio>
#include <cstdlib>
#include <new>
#include <vector>
size_t liveBytes=0,peakBytes=0,allocations=0;bool failNext=false;
void* operator new[](size_t size,const std::nothrow_t&) noexcept{
  if(failNext){failNext=false;return nullptr;}
  auto* raw=static_cast<size_t*>(std::malloc(size+sizeof(size_t)));if(!raw)return nullptr;
  *raw=size;liveBytes+=size;if(liveBytes>peakBytes)peakBytes=liveBytes;++allocations;return raw+1;
}
void operator delete[](void* pointer) noexcept{if(pointer){auto* raw=static_cast<size_t*>(pointer)-1;liveBytes-=*raw;std::free(raw);}}
#include "settings_wire.h"
using namespace lasergame;
size_t budget=100000;bool permit(size_t size){return size<=budget-liveBytes;}
Packet begin(SettingsDataset kind,uint32_t revision,uint32_t term){Packet p(settingsMessage41(kind,0),revision);p.term=term;p.inSession(settingsSession41(revision,0));return p;}
Packet ack(SettingsDataset kind,uint32_t revision,uint32_t term){Packet p(settingsMessage41(kind,3),revision);p.term=term;p.inSession(settingsSession41(revision,0));return p;}
int main(){
  static_assert(sizeof(SettingsSender)<=40&&sizeof(SettingsReceiver)<=40,"Cold settings state grew");
  ArenaSettings current,updated;auto team=*updated.team(15);team.name[0]='T';assert(updated.setTeam(15,team));
  settingsMemoryPermit41()=permit;
  {
    SettingsSender sender;SettingsReceiver receiver;receiver.authority(15,22);assert(liveBytes==0);
    assert(sender.begin(RulesDataset,current,22,100)&&liveBytes==32);
    assert(receiver.receive(gunMac(15),begin(TeamsDataset,2,22),100,current)==SettingsPending41&&liveBytes==224);
    const size_t before=allocations;assert(receiver.receive(gunMac(15),begin(TeamsDataset,2,22),500,current)==SettingsPending41&&allocations==before);
    receiver.cancel();assert(liveBytes==32&&!receiver.acknowledgement().idMessage);
    assert(!sender.acknowledge(ack(RulesDataset,1,23))&&liveBytes==32);
    assert(sender.acknowledge(ack(RulesDataset,1,22))&&liveBytes==0);Packet packet;assert(!sender.next(600,packet));
  }
  {
    SettingsSender sender;SettingsReceiver receiver;receiver.authority(15,22);budget=255;
    assert(sender.begin(TeamsDataset,updated,22,1000)&&liveBytes==192);
    const size_t before=allocations;
    assert(receiver.receive(gunMac(15),begin(NamesDataset,1,22),1000,current)==SettingsRejected41&&allocations==before&&liveBytes==192);
    ArenaSettings candidate;assert(!receiver.candidate(current,candidate)&&!receiver.acknowledgement().idMessage);
    sender.cancel();assert(liveBytes==0);
    assert(receiver.receive(gunMac(15),begin(NamesDataset,1,22),1001,current)==SettingsPending41&&liveBytes==120);
    receiver.cancel();budget=100000;
    failNext=true;assert(!sender.begin(TeamsDataset,updated,22,2000)&&liveBytes==0);
    assert(sender.begin(TeamsDataset,updated,22,2001)&&liveBytes==192);sender.cancel();
    failNext=true;assert(receiver.receive(gunMac(15),begin(TeamsDataset,2,22),2000,current)==SettingsRejected41&&liveBytes==0);
    assert(receiver.receive(gunMac(15),begin(TeamsDataset,2,22),2001,current)==SettingsPending41&&liveBytes==192);
    failNext=true;assert(receiver.receive(gunMac(15),begin(TeamsDataset,3,22),2002,current)==SettingsRejected41&&liveBytes==0&&!receiver.acknowledgement().idMessage);
  }
  {
    const uint32_t start=UINT32_MAX-100;SettingsSender sender;SettingsReceiver receiver;receiver.authority(15,22);
    assert(sender.begin(TeamsDataset,updated,22,start));assert(receiver.receive(gunMac(15),begin(TeamsDataset,2,22),start,current)==SettingsPending41);
    assert(liveBytes==384);receiver.tick(start+2999);assert(liveBytes==384);
    receiver.tick(start+3000);assert(liveBytes==192);Packet p;assert(!sender.next(start+3000,p)&&liveBytes==0&&sender.expired(start+3000));
  }
  {
    SettingsSender sender;SettingsReceiver receiver;receiver.authority(15,22);assert(sender.begin(TeamsDataset,updated,22,0));
    bool ready=false;Packet packet;
    for(uint32_t now=0;now<3000&&!ready;++now)if(sender.next(now,packet)){
      const auto result=receiver.receive(gunMac(15),packet,now,current);
      if(result==SettingsReady41){ArenaSettings candidate;assert(receiver.candidate(current,candidate));current=candidate;assert(sender.acknowledge(receiver.acknowledgement()));receiver.cancel();ready=true;}
    }
    assert(ready&&liveBytes==0);
  }
  {SettingsSender sender;SettingsReceiver receiver;receiver.authority(15,22);assert(sender.begin(TeamsDataset,updated,22,0));assert(receiver.receive(gunMac(15),begin(TeamsDataset,3,22),0,current)==SettingsPending41);assert(liveBytes==384);}
  assert(liveBytes==0&&peakBytes==384);settingsMemoryPermit41()=nullptr;
  std::printf("settings idle=0B, peak datasets=%zuB; sender=%zu receiver=%zu\\n",peakBytes,sizeof(SettingsSender),sizeof(SettingsReceiver));
}
`);
  assert.match(output,/settings idle=0B, peak datasets=384B; sender=40 receiver=40/);
});
test('USB storage is idle-free with OOM-before-read, bounded RX, partial TX and final LGC4 remote ACK',()=>{
  const source=readFileSync('lib/LaserGame/serial_console.h','utf8');
  const body=source.slice(source.indexOf('class SerialConsole'),source.lastIndexOf('} // namespace'));
  assert.ok(body.startsWith('class SerialConsole'));
  const output=compile('test_cold_serial',`
#include <cassert>
#include <cstdio>
#include <cstdlib>
#include <deque>
#include <memory>
#include <new>
#include <string>
#include <type_traits>
size_t liveBytes=0,peakBytes=0,allocations=0;bool failNext=false;
void* operator new[](size_t size,const std::nothrow_t&) noexcept{
 if(failNext){failNext=false;return nullptr;}
 auto* raw=static_cast<size_t*>(std::malloc(size+sizeof(size_t)));if(!raw)return nullptr;
 *raw=size;liveBytes+=size;if(liveBytes>peakBytes)peakBytes=liveBytes;++allocations;return raw+1;
}
void operator delete[](void* pointer) noexcept{if(pointer){auto* raw=static_cast<size_t*>(pointer)-1;liveBytes-=*raw;std::free(raw);}}
struct EspMock{size_t heap=100000;size_t getFreeHeap()const{return heap-liveBytes;}}ESP;
#include "control_wire.h"
#include "local_api.h"
using namespace lasergame;
#undef LASERGAME_PASSWORD
#define LASERGAME_PASSWORD "p"
#define F(value) value
#define PSTR(value) value
#define snprintf_P snprintf
struct String:std::string{using std::string::string;String()=default;String(const std::string& value):std::string(value){}
 template<class T,typename std::enable_if<std::is_integral<T>::value||std::is_enum<T>::value,int>::type=0>String(T value):std::string(std::to_string(static_cast<long long>(value))){}
};
struct ApiResult{uint16_t status;String body;};struct CommandResult41{uint16_t status;AckCode41 code;uint32_t revision;};
uint32_t clockNow=100;uint32_t millis(){return clockNow;}
struct SerialMock{std::deque<char> input;std::string output;size_t room=2,writeLimit=SIZE_MAX,reads=0;
 int availableForWrite()const{return room;}int available()const{return input.size();}
 int read(){const auto value=input.front();input.pop_front();++reads;return value;}
 size_t write(const uint8_t* data,size_t count){assert(count<=room);if(count>writeLimit)count=writeLimit;output.append(reinterpret_cast<const char*>(data),count);return count;}
 void enqueue(const std::string& value){for(char c:value)input.push_back(c);}
}Serial;
struct Console{bool localEnabled=true,ready=false,pending=false,emptyReply=false;uint8_t selfId=15;unsigned localCalls=0,remoteCalls=0;uint32_t request=0;std::string lastBody,lastPath;
 bool beginLocalCommand41(const uint8_t* bytes,size_t size,uint32_t){ControlView41 command;assert(decodeControl48(bytes,size,command)&&command.expectedMain==15&&command.expectedMainTerm==42);++remoteCalls;request=command.request;pending=true;return true;}
 bool takeLocalCommand41(CommandResult41& result,uint32_t& id){if(!pending||!ready)return false;pending=ready=false;id=request;result={200,AckOk41,22};return true;}
 ApiResult localRequest(const LocalRequest& value){++localCalls;lastBody=value.body;lastPath=value.path;return {200,emptyReply?String():String("{\\"ok\\":true}")};}
};
namespace lasergame {${body}}
std::string hex(const uint8_t* data,size_t size){std::string out;const char* digits="0123456789abcdef";for(size_t i=0;i<size;++i){out+=digits[data[i]>>4];out+=digits[data[i]&15];}return out;}
void tick(lasergame::SerialConsole& bridge,Console& api){const size_t reads=Serial.reads;bridge.service(api);assert(Serial.reads-reads<=128);++clockNow;}
void drain(lasergame::SerialConsole& bridge,Console& api){for(unsigned count=0;count<2000&&(bridge.writing()||Serial.available()||api.pending);++count)tick(bridge,api);assert(!bridge.writing()&&!Serial.available()&&!api.pending&&liveBytes==0);}
int main(){
 static_assert(sizeof(lasergame::SerialConsole)<=96,"USB pending-only RAM regression");
 lasergame::SerialConsole bridge;Console api;
 for(unsigned n=0;n<10;++n)tick(bridge,api);assert(liveBytes==0&&allocations==0);
 uint8_t encoded[148],volume=22;const size_t size=encodeControl48(encoded,sizeof(encoded),77,EditVolume44,1,0,&volume,1,15,42);assert(size);
 Serial.enqueue("LG1 request 5 70 POST /api/command "+hex(encoded,size)+"\\n");
 const size_t firstReads=Serial.reads;ESP.heap=7023;tick(bridge,api);assert(Serial.reads==firstReads&&allocations==0&&liveBytes==0&&!api.pending);
 ESP.heap=7024;failNext=true;tick(bridge,api);assert(!failNext&&Serial.reads==firstReads&&liveBytes==0&&!api.pending&&Serial.output.empty());
 clockNow+=68; // A completed IR send leaves the first USB frame in the UART ring.
 for(unsigned n=0;n<4&&!api.pending;++n)tick(bridge,api);ESP.heap=100000;
 assert(api.pending&&api.remoteCalls==1&&api.localCalls==0&&!bridge.writing()&&Serial.output.empty()&&liveBytes==512);
 Serial.enqueue("LG1 request 6 70 GET /api/devices -\\n");const size_t reads=Serial.reads;
 const size_t pendingAllocations=allocations;
 for(unsigned n=0;n<100;++n)tick(bridge,api);assert(Serial.reads==reads&&Serial.output.empty()&&allocations==pendingAllocations&&liveBytes==512);
 api.ready=true;bridge.service(api);assert(bridge.writing());Serial.room=0;
 for(unsigned n=0;n<100;++n)bridge.service(api);assert(Serial.output.empty()&&Serial.reads==reads&&liveBytes==512);
 Serial.room=8;Serial.writeLimit=0;tick(bridge,api);assert(Serial.output.empty()&&liveBytes==512);
 Serial.writeLimit=1;while(bridge.writing())tick(bridge,api);assert(Serial.reads==reads&&liveBytes==0);Serial.writeLimit=SIZE_MAX;
 assert(Serial.output=="LG1 response 5 200 {\\"request\\":77,\\"status\\":200,\\"code\\":0,\\"revision\\":22}\\n");
 drain(bridge,api);assert(api.localCalls==1&&api.lastPath=="/api/devices"&&Serial.output.find("LG1 response 6 200 {\\"ok\\":true}\\n")!=std::string::npos);
 Serial.output.clear();const std::string password(126,'7'),path="/"+std::string(22,'a'),payload(256,'x');
 const auto maximum="LG1 request 4294967295 "+password+" POST "+path+" "+payload+"\\n";assert(maximum.size()==436);
 Serial.enqueue(maximum);drain(bridge,api);assert(api.localCalls==2&&api.lastBody==payload&&api.lastPath==path);
 // The full 511-byte raw line is bounded but invalid when its body exceeds256.
 const std::string prefix="LG1 request 8 70 POST /api/image ";Serial.enqueue(prefix+std::string(511-prefix.size(),'x')+"\\n");drain(bridge,api);assert(api.localCalls==2);
 Serial.enqueue(std::string(512,'x')+"\\nLG1 request 9 70 GET /api/devices -\\n");drain(bridge,api);assert(api.localCalls==3&&Serial.output.find("LG1 response 9 200")!=std::string::npos);
 const unsigned calls=api.localCalls;
 Serial.enqueue("LG1 request 10 70 GET ");tick(bridge,api);assert(liveBytes==512);
 clockNow+=1000;tick(bridge,api);assert(liveBytes==0&&api.localCalls==calls);
 const size_t discardAllocations=allocations;Serial.enqueue("/api/devices -\\n");tick(bridge,api);assert(liveBytes==0&&allocations==discardAllocations&&api.localCalls==calls);
 Serial.enqueue("LG1 request 11 70 GET /api/devices -\\n");drain(bridge,api);assert(api.localCalls==calls+1);
 clockNow=UINT32_MAX-500;Serial.enqueue("LG1 request ");tick(bridge,api);assert(liveBytes==512);
 clockNow=498;tick(bridge,api);assert(liveBytes==512);clockNow=499;tick(bridge,api);assert(liveBytes==0);
 Serial.enqueue("discarded\\n");tick(bridge,api);
 Serial.enqueue(std::string("x")+char(1));tick(bridge,api);assert(liveBytes==0);
 const size_t invalidAllocations=allocations;Serial.enqueue(std::string(500,'x')+"\\n");drain(bridge,api);assert(allocations==invalidAllocations&&api.localCalls==calls+1);
 Serial.enqueue("\\r");tick(bridge,api);assert(liveBytes==0);
 api.emptyReply=true;Serial.output.clear();Serial.enqueue("LG1 request 12 70 GET /api/devices -\\n");drain(bridge,api);assert(Serial.output=="LG1 response 12 200 \\n");api.emptyReply=false;
 {lasergame::SerialConsole partial;Serial.enqueue("unfinished");tick(partial,api);assert(liveBytes==512);}assert(liveBytes==0);
 for(unsigned n=0;n<100;++n)tick(bridge,api);assert(api.remoteCalls==1&&liveBytes==0&&peakBytes==512);
 for(uint8_t operation:{uint8_t(ResetDevice49),uint8_t(SelectMain49)}){
  Serial.output.clear();const uint8_t reset[]={2,5,48};const auto count=encodeControl48(encoded,sizeof(encoded),88+operation,operation,operation==SelectMain49?1:0,0,operation==ResetDevice49?reset:nullptr,operation==ResetDevice49?3:0,15,42);assert(count);
  const auto before=api.remoteCalls;Serial.enqueue("LG1 request 13 70 POST /api/command "+hex(encoded,count)+"\\n");for(unsigned i=0;i<10&&!api.pending;++i)tick(bridge,api);
  assert(api.pending&&api.remoteCalls==before+1&&Serial.output.empty());api.ready=true;drain(bridge,api);assert(Serial.output.find("LG1 response 13 200")!=std::string::npos&&liveBytes==0);
 }
 std::printf("Serial=%zu; idle0B/peak512B, OOM-before-read/line511/partialTX/finalACK passed\\n",sizeof(bridge));
}
`);
  assert.match(output,/idle0B\/peak512B, OOM-before-read\/line511\/partialTX\/finalACK passed/);
});
