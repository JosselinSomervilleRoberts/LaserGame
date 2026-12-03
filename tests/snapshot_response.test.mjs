import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {decodeMonitor} from '../scripts/monitor-wire.mjs';

const response=readFileSync(new URL('../lib/LaserGame/snapshot_response.h',import.meta.url),'utf8')
  .replace('#pragma once','').replace('#include <ESPAsyncWebServer.h>','').replace('#include "retained_response.h"','');
const consoleSource=readFileSync(new URL('../lib/LaserGame/console.h',import.meta.url),'utf8');
function block(source,marker){
  const start=source.indexOf(marker);assert.ok(start>=0,marker);
  const brace=source.indexOf('{',start);let depth=0;
  for(let end=brace;end<source.length;++end){
    if(source[end]==='{')++depth;
    if(source[end]==='}'&&!--depth)return source.slice(start,end+1);
  }
  assert.fail('Unclosed '+marker);
}
function compile(name,fixture){
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});
  const binary=fileURLToPath(new URL('../.build/'+name,import.meta.url));
  const headers=fileURLToPath(new URL('../lib/LaserGame/',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-I'+headers,'-o',binary,'-'],{input:fixture});
  return execFileSync(binary,{encoding:'utf8',maxBuffer:16*1024*1024});
}
const stubs=`
#define F(value) value
#define PSTR(value) value
#define snprintf_P snprintf
#include <cassert>
#include <cstdint>
#include <cstring>
#include <limits>
#include <new>
#include <string>
#include <type_traits>
#include <utility>
#include <vector>
#include "power_policy.h"
uint32_t millis();
struct String {
  std::string text;size_t reserved=0;
  static bool failReserve;static int failAppend,appendCalls,reserveCalls;static size_t held,lastReserve;
  String()=default;String(const char* data):text(data){}String(const std::string& data):text(data){}String(char data):text(1,data){}
  template<class T,typename std::enable_if<std::is_integral<T>::value,int>::type=0>explicit String(T data):text(std::to_string(data)){}
  String(const String& other):text(other.text){}
  String(String&& other):text(std::move(other.text)),reserved(other.reserved){other.reserved=0;}
  bool reserve(size_t size){++reserveCalls;lastReserve=size;if(failReserve)return false;text.reserve(size);reserved=size;held+=size;return true;}
  bool concat(const char* data,size_t size){++appendCalls;if(failAppend==appendCalls)return false;assert(size<=reserved-text.size());text.append(data,size);return true;}
  String& operator=(const char* data){text=data;return *this;}
  String& operator=(String&& other){held-=reserved;reserved=other.reserved;other.reserved=0;text=std::move(other.text);return *this;}
  size_t length()const{return text.size();}const char* c_str()const{return text.c_str();}
  char operator[](size_t index)const{return text[index];}
  ~String(){held-=reserved;}
  static void reset(){assert(held==0);failReserve=false;failAppend=appendCalls=reserveCalls=0;lastReserve=0;}
};
bool String::failReserve=false;int String::failAppend=0,String::appendCalls=0,String::reserveCalls=0;size_t String::held=0,String::lastReserve=0;
String operator+(const String& left,const String& right){return String(left.text+right.text);}
struct Print {
  virtual ~Print()=default;
  virtual size_t write(const uint8_t*,size_t)=0;virtual size_t write(uint8_t)=0;
  size_t write(const char* data){return write(reinterpret_cast<const uint8_t*>(data),strlen(data));}
  size_t print(const char* data){return write(data);}size_t print(char data){return write(uint8_t(data));}
  size_t print(const String& data){return write(reinterpret_cast<const uint8_t*>(data.c_str()),data.length());}
  template<class T,typename std::enable_if<std::is_integral<T>::value,int>::type=0>size_t print(T data){return print(std::to_string(data).c_str());}
};
struct AsyncWebServerRequest;
struct AsyncWebServerResponse {
 protected:
  int _code=0;String _contentType;size_t _contentLength=0,_sentLength=0;bool _sendContentLength=false,_chunked=true,started=false;
 public:
  virtual ~AsyncWebServerResponse()=default;
  virtual bool _sourceValid()const{return false;}
  virtual bool _started()const{return started;}
  virtual void _respond(AsyncWebServerRequest*){}
  virtual size_t _ack(AsyncWebServerRequest*,size_t,uint32_t){return 0;}
  int code()const{return _code;}size_t contentLength()const{return _contentLength;}const std::string& contentType()const{return _contentType.text;}
  bool addHeader(const char*,const char*){return true;}
};
struct AsyncAbstractResponse:AsyncWebServerResponse {
  void _respond(AsyncWebServerRequest*)override final{started=true;}
  size_t _ack(AsyncWebServerRequest*,size_t,uint32_t)override final{return 0;}
  virtual size_t _fillBuffer(uint8_t*,size_t){return 0;}
};
struct RetainedResponse:AsyncAbstractResponse{virtual const char* directData()const{return nullptr;}virtual void responseFailed(){}virtual void bodyAccepted(size_t){}};
${response}
struct AsyncWebServerRequest {
  int status=0;std::string error;AsyncAbstractResponse* response=nullptr;
  ~AsyncWebServerRequest(){delete response;}
  void send(int code,const char*,const char* text){assert(!status&&!response);status=code;error=text;}
  void send(AsyncAbstractResponse* value){assert(!status&&!response&&value->_sourceValid());response=value;status=value->code();value->_respond(this);}
};
std::string readBody(AsyncAbstractResponse& response,const std::vector<size_t>& chunks){
  std::string output;size_t index=0;
  for(;;){size_t capacity=chunks[index++%chunks.size()];std::vector<uint8_t> buffer(capacity);size_t size=response._fillBuffer(buffer.data(),capacity);assert(size<=capacity);if(!size)break;output.append(reinterpret_cast<const char*>(buffer.data()),size);}
  return output;
}
`;

test('actual snapshot response bulk-copies complete bodies and retains request ownership through TCP EOF',()=>{
  compile('test_snapshot_response',stubs+`
int main(){
  const std::string json="{\\"devices\\":[{\\"id\\":8}],\\"events\\":["+std::string(8000,'1')+"]}";
  for(const auto& chunks:std::vector<std::vector<size_t>>{{1},{7,536,1024,13},{1072,512,9},{16384}}){
    String::reset();
    {
      lasergame::SnapshotResponse response(json.size()+64);
      assert(response.valid()&&!response._sourceValid()&&response.contentLength()==0);
      assert(response.write(reinterpret_cast<const uint8_t*>(json.data()),100)==100);
      assert(response.write(reinterpret_cast<const uint8_t*>(json.data()+100),json.size()-100)==json.size()-100);
      assert(response.complete()&&response._sourceValid()&&response.contentLength()==json.size());
      size_t held=String::held;assert(held==json.size()+64);
      assert(readBody(response,chunks)==json&&String::held==held);
      uint8_t buffer[3];assert(response._fillBuffer(buffer,sizeof(buffer))==0&&response._fillBuffer(buffer,sizeof(buffer))==0);
      assert(response.write(uint8_t('x'))==0&&response._sourceValid());
    }
    assert(String::held==0);
  }
  String::reset();
  {
    lasergame::SnapshotResponse first(4),second(3);const uint8_t binary[4]={'a',0,'b','c'};
    assert(first.write(binary,4)==4&&second.write("xyz")==3&&first.complete()&&second.complete());
    uint8_t buffer[2];assert(first._fillBuffer(buffer,0)==0);assert(first._fillBuffer(nullptr,2)==0);
    assert(first._fillBuffer(buffer,2)==2&&buffer[0]=='a'&&buffer[1]==0);
    assert(readBody(second,{1,2})=="xyz");assert(readBody(first,{2})=="bc");assert(String::held==7);
  }
  assert(String::held==0);
  {lasergame::SnapshotResponse first(3000);assert(first.valid()&&lasergame::SnapshotResponse::largeBusy());lasergame::SnapshotResponse second(3000);assert(!second.valid()&&String::held==3000);}
  assert(!lasergame::SnapshotResponse::largeBusy()&&String::held==0);
  for(const size_t size:{size_t(512),size_t(3021),size_t(5910)}){struct Enqueued:lasergame::SnapshotResponse{explicit Enqueued(size_t n):SnapshotResponse(n){}void copy(size_t n){_sentLength+=n;bodyAccepted(n);}} copied(size);
    assert(copied.write(std::string(size,'x').c_str())==size&&copied.complete());
    copied.copy(size-1);assert(String::held==size&&copied._sourceValid());
    copied.copy(1);assert(String::held==0&&copied._sourceValid()&&lasergame::SnapshotResponse::largeBusy()==(size>512));
    uint8_t byte=0;assert(copied._fillBuffer(&byte,1)==0);
    if(size>512){lasergame::SnapshotResponse blocked(3000);assert(!blocked.valid());}
  }
  assert(!lasergame::SnapshotResponse::largeBusy()&&String::held==0);
  {lasergame::SnapshotResponse failed(3000);assert(failed.valid()&&String::held==3000);failed.responseFailed();assert(!failed.valid()&&!lasergame::SnapshotResponse::largeBusy()&&String::held==0);lasergame::SnapshotResponse next(3000);assert(next.valid());}
  assert(!lasergame::SnapshotResponse::largeBusy()&&String::held==0);
  String::reset();
  {AsyncWebServerRequest request;auto* response=new lasergame::SnapshotResponse(100);response->write("abandoned");assert(response->complete());request.send(response);assert(String::held==100);}
  assert(String::held==0);
}
`);
  assert.doesNotMatch(response,/readBytes|\.remove\(|\.read\(/);
  assert.match(response,/memcpy\(buffer,body\.c_str\(\)\+cursor,count\)/);
});

test('actual LGM5 writer emits bounded 48-device policy/setup, Score/Lives and terminal snapshots',()=>{
  const output=compile('test_snapshot_writer',stubs+`
#include <algorithm>
#include <iostream>
#include "fleet.h"
#include "monitor_wire.h"
#include "settings_wire.h"
#include "game_descriptor42.h"
#include "team_setup43.h"
using namespace lasergame;using std::max;
Mac targetMac(uint8_t id){Mac value=gunMac(id);value.bytes[4]=0x50;return value;}
const uint32_t clockNow=UINT32_MAX;uint32_t millis(){return clockNow;}
uint8_t esp_now_get_self_role(){return 1;}uint8_t wifi_get_channel(){return 13;}
uint32_t lastFlashResult(){return 0xffffff;}
const int WL_CONNECTED=3,WIFI_AP=2,WIFI_AP_STA=3;
struct Ip {const char* value;String toString()const{return String(value);}uint8_t operator[](size_t index)const{unsigned a,b,c,d;assert(sscanf(value,"%u.%u.%u.%u",&a,&b,&c,&d)==4);const uint8_t bytes[]={uint8_t(a),uint8_t(b),uint8_t(c),uint8_t(d)};return bytes[index];}};
using IPAddress=Ip;struct Dhcp{bool isRunning()const{return true;}};
struct {
 int status()const{return WL_CONNECTED;}int getMode()const{return WIFI_AP_STA;}
 String SSID()const{return String(std::string(32,'H'));}String softAPSSID()const{return String(std::string(32,'A'));}
 String macAddress()const{return String("32:32:32:32:32:09");}String softAPmacAddress()const{return String("F6:CF:A2:EF:F2:5D");}
 uint8_t* macAddress(uint8_t* output)const{const uint8_t b[]={0x32,0x32,0x32,0x32,0x32,9};memcpy(output,b,6);return output;}
 uint8_t* softAPmacAddress(uint8_t* output)const{const uint8_t b[]={0xf6,0xcf,0xa2,0xef,0xf2,0x5d};memcpy(output,b,6);return output;}
 Ip localIP()const{return {"192.168.123.123"};}Ip softAPIP()const{return {"192.168.4.1"};}Dhcp softAPDhcpServer()const{return {};}uint8_t softAPgetStationNum()const{return 255;}
}WiFi;
struct {uint32_t heap=UINT32_MAX;uint32_t getFreeHeap()const{return heap;}}ESP;
const uint8_t UpdateAccepted=1,UpdateBusy=2,UpdateDisabled=3;
${block(consoleSource,'struct RadioEvent')};
struct CollectPrint:Print{std::string text;size_t write(const uint8_t* b,size_t n)override{text.append(reinterpret_cast<const char*>(b),n);return n;}size_t write(uint8_t b)override{return write(&b,1);}using Print::write;};
struct Context {
 Fleet fleet;ReportState47 reporting47;ArenaSettings arena;GameDescriptor42 descriptor42;bool globalKnown42=true,globalPaused42=true;uint32_t globalRevision42=0xffffff;
 bool pendingHttpWrite=false,httpWriteRunning=false,pendingBlobRequest=false;
 DispatchReadFence49 dispatchReadFence49;
 size_t resultSize42=0;
 SetupState43 setup43;uint8_t setupMain43=9;uint32_t setupGeneration43=UINT32_MAX;
 Mac host=gunMac(9);struct{uint8_t id=9;uint32_t generation=UINT32_MAX;}role;
 struct{bool receiving=false,initializing=false;uint32_t received=UINT32_MAX,expected=UINT32_MAX;const char* error="";bool busy()const{return false;}}cache;
 uint8_t selfId=9;bool enabled=true,mainReady=true,relaySelf=false;
 uint32_t httpRequests=UINT32_MAX,httpReplies=UINT32_MAX-1,relayToken=0xffffff,relayTransferred=900000,relayBytes=900000;
 uint8_t relayState=5;const char* relayError="";uint16_t lastMatch=UINT16_MAX;
 uint32_t rx=UINT32_MAX,queued=UINT32_MAX,delivered=UINT32_MAX,sendErrors=UINT32_MAX,deliveryErrors=UINT32_MAX,invalid=UINT32_MAX,overflow=UINT32_MAX,serviceGap=UINT32_MAX;
 RadioEvent events[20];uint8_t eventHead=19,eventCount=20;Mac updateDevice=gunMac(9);uint32_t updateToken=0xffffff,updateAt=clockNow;uint8_t updateStatus=UpdateAccepted;
 bool authorize(AsyncWebServerRequest*){return true;}
 ${block(consoleSource,'String homeSsid42(')}
 ${block(consoleSource,'String arenaSsid42(')}
 ${block(consoleSource,'SetupState43 currentSetup43(')}
 ${block(consoleSource,'class SnapshotCount')};
 ${block(consoleSource,'uint32_t snapshotCapacity(')}
 ${block(consoleSource,'uint8_t pageCount(')}
 ${block(consoleSource,'static bool snapshotPage(')}
 ${block(consoleSource,'static String macString(')}
 ${block(consoleSource,'static void writeJsonString42(')}
 ${block(consoleSource,'static void writeRules42(')}
 ${block(consoleSource,'void writeSnapshot(')}
 ${block(consoleSource,'void writeArena41(')}
 ${block(consoleSource,'void httpSnapshot(')}
 ${block(consoleSource,'size_t monitorCapacity(')}
 ${block(consoleSource,'bool writeMonitor(')}
 ${block(consoleSource,'void httpMonitor(')}
 ${block(consoleSource,'bool largeReadBusy(')}
};
int main(){
 int scenario=0;
 for(int count:{32,36,48})for(bool stale:{false,true})for(bool ended:{false,true})for(bool lives:{false,true}){
  Context c;c.descriptor42.id=(uint64_t(15)<<56)|(uint64_t(UINT32_MAX)<<24)|0xffffff;c.descriptor42.match=UINT16_MAX;c.descriptor42.participants=0x7fff;c.descriptor42.mode=lives?1:0;c.descriptor42.ended=ended;c.descriptor42.allTeams=true;assert(c.descriptor42.valid());
  c.setup43.known=true;c.setup43.busy=!stale&&!ended;c.setup43.failed=stale;c.setup43.errorCode=stale?5:0;c.setup43.mask=stale?0x4000:ended?0:0x7fdf;c.setup43.requestId=UINT32_MAX;c.setup43.at=clockNow;assert(c.setup43.valid());
  GameRules r;r.mode=lives?1:0;r.respawnMs=600000;r.reloadMs=60000;r.fireIntervalMs=5000;r.ammoMax=99;r.lives=255;r.minutes=lives?0:255;r.flags=63;r.killFront=32767;r.killBack=-32768;r.deathFront=-32768;r.deathBack=32767;assert(r.valid());assert(c.arena.setRules(r));
  uint8_t profile[kProfileBytes48];c.arena.encode48(profile);for(uint8_t i=0;i<4;++i)profileWrite32(profile+376+i*4,UINT32_MAX);for(uint8_t i=0;i<16;++i)profile[120+i*12+11]=i%2;assert(c.arena.decode48(profile,sizeof(profile)));
  for(int i=0;i<count;++i){
   auto& d=c.fleet.devices[i];const bool gun=i<15;const uint8_t id=gun?i+1:i-14;d.mac=gun?gunMac(id):targetMac(id);
   d.gunData=gun?&c.fleet.guns[id-1]:nullptr;
   d.seen=d.hasStatus=d.hasDiagnostics=d.hasResources=d.hasUptime=true;
   d.diagnosticsValid=d.resourcesValid=d.uptimeValid=true;
   d.lastSeen=d.statusAt=d.capabilitiesAt=stale?0:clockNow;
   d.diagnosticsAt=d.resourcesAt=d.uptimeAt=uint16_t(stale?0:clockNow);
   d.onlineSince=clockNow-2000;d.mainPlayer=9;d.mainGeneration=UINT32_MAX;d.match=d.heap=d.gap=d.firmware=UINT16_MAX;
   d.protocol=5;d.capabilities=15;d.uptime=UINT32_MAX;d.rx=d.drops=UINT16_MAX;
   if(gun){auto& data=d.gun();data.hasScore=data.hasStats=data.hasClock=data.hasRules=data.hasAction=true;
    data.scoreAt=data.statsAt=data.clockAt=data.rulesAt=data.actionAt=data.shotsAt=stale?0:clockNow;
    data.rulesMatch=data.kills=data.deaths=UINT16_MAX;data.score=INT32_MIN;data.rules=data.remaining=data.shots=UINT32_MAX;
    data.cheats=7;data.friendlyFire=false;data.capacity=99;data.actionFlags=22;data.clockEpoch=255;data.actionRemaining=600000;
    data.namesRevision=data.teamsRevision=data.rulesRevision=data.defaultsRevision=UINT32_MAX;data.adminRevision=0xffffff;
    data.disabled=data.adminPaused=data.globalPaused=data.shotsKnown=true;
   }
   const uint8_t budget=lives?254:255;d.status=gun?255u|0x1f00u|(15u<<13)|(99u<<17)|(uint32_t(budget)<<24):224u|(1u<<8)|((id%2?0u:1u)<<9)|(1u<<10)|(1u<<11)|(9u<<16);
   const uint8_t factory[]={0xf4,0xcf,gun?uint8_t(0x32):uint8_t(0x50),1,2,id};d.metadata.value.factory=Mac(factory);d.metadata.value.known=true;
   if(!gun){d.metadata.value.sibling=id%2?id+1:id-1;d.metadata.value.position=id%2?1:2;}assert(d.metadata.value.valid(d.mac));
  }
  c.fleet.dropped=UINT32_MAX;const std::string relay(127,'r'),cache(127,'c');c.relayError=relay.c_str();c.cache.error=cache.c_str();
  for(auto& e:c.events){e.from=targetMac(254);e.at=e.value=e.term=UINT32_MAX;e.id=255;e.match=UINT16_MAX;}
  String::reset();
  {
   CollectPrint expected;assert(c.writeMonitor(expected));const size_t capacity=monitorSize48(count,20,127,127,32,32);assert(expected.text.size()==capacity);
   AsyncWebServerRequest request;c.httpMonitor(&request);assert(request.status==200&&request.response&&String::lastReserve==capacity);
   const auto bytes=readBody(*request.response,{1,536,7,1072,1024,13});assert(bytes==expected.text);
   // Even after reading, TCP owns the immutable body until disconnect. A
   // second laptop/phone must not allocate another fleet-sized buffer.
   const size_t held=String::held;AsyncWebServerRequest overlapping;
   c.httpMonitor(&overlapping);assert(overlapping.status==503&&!overlapping.response&&String::held==held);
   std::cout<<"MONITOR5:"<<scenario<<":";for(unsigned char byte:bytes){const char digits[]="0123456789abcdef";std::cout<<digits[byte>>4]<<digits[byte&15];}std::cout<<"\\n";
  }
  assert(String::held==0);
  for(uint8_t page=0;page<(count+7)/8;++page){
   String::reset();CollectPrint expected;c.writeSnapshot(expected,page);Context::SnapshotCount check(c.snapshotCapacity(page));c.writeSnapshot(check,page);assert(check.valid()&&check.size()==expected.text.size());
   AsyncWebServerRequest request;c.httpSnapshot(&request,page);assert(request.status==200&&request.response&&String::lastReserve==check.size()+64);const auto bytes=readBody(*request.response,{1,7,536,1072});assert(bytes==expected.text);
   std::cout<<"JSON5:"<<scenario<<":"<<bytes<<"\\n";
  }
  {
   const ArenaSettings frozen=c.arena;GameDescriptor42 endedDescriptor=c.descriptor42;endedDescriptor.ended=true;
   uint8_t originalTeams[15];memset(originalTeams,15,sizeof(originalTeams));originalTeams[0]=0;
   ArenaSettings changed;assert(changed.setPlayerName(1,"CHANGED"));GameRules later=changed.rules();later.killFront=42;assert(changed.setRules(later));c.arena=changed;
   CollectPrint frozenBody;assert(c.writeMonitor(frozenBody,&frozen,&endedDescriptor,originalTeams,0x7fff));
   const auto* data=reinterpret_cast<const uint8_t*>(frozenBody.text.data());uint8_t originalProfile[kProfileBytes48];frozen.encode48(originalProfile);
   assert(!memcmp(data+frozenBody.text.size()-kProfileBytes48-4,originalProfile,sizeof(originalProfile)));assert(data[143]==3);
   assert(((profileRead32(data+168+16)>>13)&15)==0);assert(profileRead32(data+144)==frozen.rulesRevision());
   assert(data[151]==3&&profileRead16(data+162)==0&&profileRead32(data+164)==0);
   CollectPrint unknownTeam;assert(c.writeMonitor(unknownTeam,&frozen,&endedDescriptor,originalTeams,0x7ffe));
   const auto* unknown=reinterpret_cast<const uint8_t*>(unknownTeam.text.data());const uint16_t knownFlags=profileRead16(unknown+168+4);
   assert(!(knownFlags&(MonitorStatusKnown|MonitorStatusFresh|MonitorScoreFresh)));assert(!(unknown[168+58]&128));
   ArenaSettings legacy=frozen;uint8_t oldProfile[248];legacy.encode(oldProfile);memset(oldProfile+72,0,8);memcpy(oldProfile+72,"SOLO",4);memset(oldProfile+80,255,3);oldProfile[83]=0;assert(legacy.decode(oldProfile,sizeof(oldProfile)));
   GameDescriptor42 legacyDescriptor=endedDescriptor;legacyDescriptor.id=(legacyDescriptor.id&0x00ffffffffffffffULL)|(uint64_t(9)<<56);--legacyDescriptor.id;legacyDescriptor.participants=511;legacyDescriptor.allTeams=false;assert(legacyDescriptor.valid());
   uint8_t legacyTeams[15];memset(legacyTeams,7,sizeof(legacyTeams));legacyTeams[0]=0;
   CollectPrint oldBody;assert(c.writeMonitor(oldBody,&legacy,&legacyDescriptor,legacyTeams,511));uint8_t projected[kProfileBytes48];legacy.encode48(projected);
   const auto* old=reinterpret_cast<const uint8_t*>(oldBody.text.data());assert(old[151]==0&&old[143]==3);assert(!memcmp(old+oldBody.text.size()-kProfileBytes48-4,projected,sizeof(projected)));
   c.arena=frozen;
  }
  {
   Context unknown=c;auto& gun=unknown.fleet.devices[0];gun.hasStatus=false;
   gun.gun().hasScore=gun.gun().hasStats=gun.gun().hasClock=gun.gun().hasAction=false;gun.status=0;gun.gun().shotsKnown=false;
   CollectPrint binary,json;assert(unknown.writeMonitor(binary));unknown.writeSnapshot(json,0);
   const auto* data=reinterpret_cast<const uint8_t*>(binary.text.data());assert(!(profileRead16(data+168+4)&MonitorStatusKnown));
   for(const char* field:{"team","teamName","color"}){const std::string pattern=std::string(1,char(34))+field+char(34)+":null";assert(json.text.find(pattern)!=std::string::npos);}
  }
  const auto emitExtra=[&](int key,const Context& extra){
   CollectPrint binary;assert(extra.writeMonitor(binary));std::cout<<"MONITOR5:"<<key<<":";for(unsigned char byte:binary.text){const char digits[]="0123456789abcdef";std::cout<<digits[byte>>4]<<digits[byte&15];}std::cout<<char(10);
   for(uint8_t page=0;page<(count+7)/8;++page){CollectPrint json;extra.writeSnapshot(json,page);std::cout<<"JSON5:"<<key<<":"<<json.text<<char(10);}
  };
  {Context unknown=c;unknown.descriptor42=GameDescriptor42();emitExtra(1000+scenario*5,unknown);}
  {Context other=c;other.fleet.devices[0].match=UINT16_MAX-1;emitExtra(1001+scenario*5,other);}
  {Context staleSetup=c;staleSetup.selfId=8;staleSetup.host=gunMac(8);staleSetup.setup43.at=clockNow-4000;emitExtra(1002+scenario*5,staleSetup);}
  {Context oldMain=c;oldMain.setupMain43=8;emitExtra(1003+scenario*5,oldMain);}
  {Context missing=c;missing.fleet.devices[15].hasStatus=false;missing.fleet.devices[15].status=0;emitExtra(1004+scenario*5,missing);}
  for(int failure=0;failure<7;++failure){
   String::reset();Context bad=c;AsyncWebServerRequest request;const std::string oversized(128,'x'),utf8(1,char(0xc0));
   if(failure==0)String::failReserve=true;if(failure==1)String::failAppend=1;if(failure==2)ESP.heap=bad.monitorCapacity()+5999;
   if(failure==3)bad.role.id=0;if(failure==4)bad.cache.error=oversized.c_str();if(failure==5)bad.relayError=utf8.c_str();if(failure==6)bad.fleet.devices[31].mac=Mac();
   bad.httpMonitor(&request);assert(request.status==503&&!request.response&&String::held==0);ESP.heap=UINT32_MAX;
  }
  String::reset();scenario++;
 }
}
`);
  const lines=output.trim().split('\n'),frames=new Map(),pages=new Map();
  for(const line of lines){const split=line.indexOf(':',line.indexOf(':')+1),kind=line.slice(0,line.indexOf(':')),scenario=Number(line.slice(line.indexOf(':')+1,split)),body=line.slice(split+1);if(kind==='MONITOR5')frames.set(scenario,Buffer.from(body,'hex'));else if(kind==='JSON5'){const entries=pages.get(scenario)??[];entries.push(JSON.parse(body));pages.set(scenario,entries);}else assert.fail('Unexpected fixture output');}
  assert.equal(frames.size,144);
  for(let scenario=0;scenario<24;scenario++){
    const count=[32,36,48][Math.floor(scenario/8)],stale=Math.floor(scenario/4)%2===1,ended=Math.floor(scenario/2)%2===1,lives=scenario%2===1,frame=frames.get(scenario);
    assert.equal(frame.length,168+count*96+20*21+254+64+392+4);assert.deepEqual([...frame.subarray(0,4)],[76,71,77,5]);assert.equal(frame.readUInt16LE(4),frame.length);assert.equal(frame.readUInt16LE(126),392);assert.equal(frame[143],ended?3:1);assert.equal(frame[148],4);
    assert.equal(frame[151],stale?183:ended?7:15);assert.equal(frame.readUInt16LE(162),stale?0x4000:ended?0:0x7fdf);assert.equal(frame.readUInt32LE(164),0xffffffff);
    assert.equal(frame.readUInt32LE(136),0xffffff);assert.equal(frame.readUInt16LE(140),3);assert.equal(frame.readUInt16LE(160),0x7fff);
    const json=pages.get(scenario);assert.equal(json.length,Math.ceil(count/8));assert.equal(json.reduce((n,p)=>n+p.devices.length,0),count);
    for(const [page,data]of json.entries()){assert.equal(data.page,page);assert.equal(data.pages,Math.ceil(count/8));assert.equal(data.firmware,'4.15');assert.equal(data.devices.length,Math.min(8,count-page*8));}
    const decoded=decodeMonitor(frame),readable={...json[0],devices:json.flatMap(page=>page.devices),page:0,pages:1};
    // Byte/JSON sampling differ only in age precision and the reply counter increment after each body.
    readable.httpReplies=decoded.httpReplies;for(let i=0;i<count;i++)readable.devices[i].age=decoded.devices[i].age;
    assert.deepEqual(decoded,readable,'Packed and readable actual C++ fields must agree: '+scenario);
    const label='monitor-v5-'+count+'-'+(lives?'lives':'score')+'-'+(stale?'stale':'fresh')+(ended?'-ended':'');
    writeFileSync(new URL('../.build/'+label+'.hex',import.meta.url),frame.toString('hex')+'\n');
    // Public portable fixtures come from the actual encoder, never the synthetic builder.
    if(count===48&&!lives&&!stale&&ended){
      writeFileSync(new URL('./fixtures/'+label+'.hex',import.meta.url),frame.toString('hex')+'\n');
      writeFileSync(new URL('./fixtures/'+label+'.json',import.meta.url),JSON.stringify(readable,null,2)+'\n');
    }
  }
  for(const [scenario,frame]of frames){
    if(scenario<1000)continue;const decoded=decodeMonitor(frame),json=pages.get(scenario),readable={...json[0],devices:json.flatMap(page=>page.devices),page:0,pages:1};
    readable.httpReplies=decoded.httpReplies;for(let i=0;i<decoded.devices.length;i++)readable.devices[i].age=decoded.devices[i].age;
    assert.deepEqual(decoded,readable,'Packed/readable extra policy/setup case '+scenario);
    const kind=(scenario-1000)%5;
    if(kind===0){assert.equal(decoded.meta.teamPolicy,null);assert.equal(decoded.meta.descriptorKnown,false);for(const gun of decoded.devices.filter(device=>device.kind==='gun'))for(const field of ['lives','respawns','respawnsUnlimited'])assert.equal(gun[field],null);}
    else if(kind===1)for(const field of ['lives','respawns','respawnsUnlimited'])assert.equal(decoded.devices[0][field],null);
    else if(kind===4)for(const field of ['gun','paired','finalized'])assert.equal(decoded.devices[15][field],null);
    else assert.deepEqual(decoded.setup,{known:false,busy:null,failed:null,errorCode:null,mask:null,requestId:null});
  }
});

test('actual snapshot response rejects reserve, append and capacity failures without publishing a body',()=>{
  compile('test_snapshot_response_errors',stubs+`
int main(){
  String::reset();String::failReserve=true;
  {lasergame::SnapshotResponse response(64);assert(!response.valid()&&response.write("{}")==0&&!response.complete()&&!response._sourceValid());}
  assert(String::held==0);
  String::reset();String::failAppend=2;
  {lasergame::SnapshotResponse response(64);assert(response.write("{")==1&&response.write("}")==0);assert(!response.valid()&&!response.complete()&&!response._sourceValid());uint8_t data[64];assert(response._fillBuffer(data,64)==0);}
  assert(String::held==0);
  String::reset();
  {lasergame::SnapshotResponse response(2);assert(response.write("{}")==2);assert(response.write("!")==0&&!response.complete());assert(String::appendCalls==1);}
  assert(String::held==0);
  String::reset();
  {lasergame::SnapshotResponse response(2);uint8_t data=0;assert(response.write(&data,std::numeric_limits<size_t>::max())==0&&!response.valid());assert(String::appendCalls==0);}
  assert(String::held==0);
  String::reset();
  {lasergame::SnapshotResponse response(2);assert(response.write(nullptr,1)==0&&!response.complete());}
  assert(String::held==0);
}
`);
});

test('actual HTTP snapshot counts its bounded size, keeps the memory guard and sends 503 on failed preparation',()=>{
  compile('test_snapshot_http',stubs+`
using lasergame::SnapshotResponse;
uint32_t clockNow=1000;uint32_t millis(){return clockNow;}
struct {size_t heap=30000;size_t getFreeHeap()const{return heap;}} ESP;
struct Context {
  struct {bool receiving=false;bool busy()const{return receiving;}}cache;
  bool pendingHttpWrite=false,httpWriteRunning=false,pendingBlobRequest=false;
  lasergame::DispatchReadFence49 dispatchReadFence49;
  size_t resultSize42=0;
  uint32_t relayToken=0;uint8_t relayState=0;bool relaySelf=false,allowed=true;uint32_t httpReplies=0;
  size_t bound=10000;mutable int writes=0;bool grow=false;
  std::string json="{\\"devices\\":[{\\"id\\":8}],\\"events\\":[]}";
  bool authorize(AsyncWebServerRequest* request){if(!allowed)request->send(403,"text/plain","Denied");return allowed;}
  size_t snapshotCapacity(uint8_t)const{return bound;}
  void writeSnapshot(Print& output,uint8_t page)const{assert(page==0);++writes;output.print(json.c_str());if(grow&&writes==2)output.print(std::string(100,'x').c_str());}
  ${block(consoleSource,'class SnapshotCount')};
  ${block(consoleSource,'void httpSnapshot(')}
  ${block(consoleSource,'bool largeReadBusy(')}
};
int main(){
  String::reset();
  {
    Context context;AsyncWebServerRequest request;context.httpSnapshot(&request,0);
    assert(request.status==200&&request.response&&context.writes==2&&context.httpReplies==1);
    assert(String::lastReserve==context.json.size()+64&&String::held==context.json.size()+64);
    assert(request.response->contentLength()==context.json.size()&&readBody(*request.response,{1,5,536})==context.json);
    assert(String::held==context.json.size()+64);
  }
  assert(String::held==0);
  for(int failure=0;failure<5;++failure){
    String::reset();Context context;AsyncWebServerRequest request;
    if(failure==0)String::failReserve=true;
    if(failure==1)String::failAppend=1;
    if(failure==2)context.grow=true;
    if(failure==3)context.bound=2;
    if(failure==4)ESP.heap=context.json.size()+64+5999;
    context.httpSnapshot(&request,0);
    assert(request.status==503&&!request.response&&!context.httpReplies&&String::held==0);
    if(failure>=3)assert(String::reserveCalls==0);
    ESP.heap=30000;
  }
  String::reset();
  {Context context;AsyncWebServerRequest request;ESP.heap=context.json.size()+64+6512;context.httpSnapshot(&request,0);assert(request.status==200);ESP.heap=30000;}
  assert(String::held==0);
  for(int paused=0;paused<7;++paused){
    String::reset();Context context;AsyncWebServerRequest request;
    if(paused==0)context.allowed=false;
    if(paused==1)context.cache.receiving=true;
    if(paused==2){context.relayToken=1;context.relayState=2;}
    if(paused==3)context.pendingHttpWrite=true;
    if(paused==4)context.httpWriteRunning=true;
    if(paused==5)context.pendingBlobRequest=true;
    if(paused==6)context.dispatchReadFence49.busy(clockNow);
    context.httpSnapshot(&request,0);assert(request.status==(paused==0?403:503)&&context.writes==0&&String::reserveCalls==0);
  }
  // Continuous competing readers cannot renew their own admission: only an
  // explicitly rejected dispatch renews the fence. No body/counting allocation.
  for(uint32_t start:{uint32_t(1000),UINT32_MAX-499}){
    String::reset();Context context;context.dispatchReadFence49.busy(start);
    for(uint32_t elapsed=0;elapsed<1000;elapsed+=10){
      clockNow=start+elapsed;AsyncWebServerRequest request;context.httpSnapshot(&request,0);
      assert(request.status==503&&!request.response&&context.writes==0&&String::reserveCalls==0);
    }
    clockNow=start+1000;AsyncWebServerRequest request;context.httpSnapshot(&request,0);
    assert(request.status==200&&context.writes==2);
  }
  {Context::SnapshotCount count(4);const uint8_t data=0;assert(count.write(&data,3)==3&&count.size()==3);assert(count.write(&data,std::numeric_limits<size_t>::max())==0&&!count.valid()&&count.size()==3);assert(count.write(uint8_t(0))==0);}
}
`);
  const handler=block(consoleSource,'void httpSnapshot(');
  assert.doesNotMatch(handler,/beginResponseStream/);
  assert.match(handler,/count\.size\(\)\s*\+\s*64/);
  assert.match(handler,/ESP\.getFreeHeap\(\)\s*<\s*capacity\s*\+\s*6512/);
  assert.ok(handler.indexOf('response->complete()')<handler.indexOf('request->send(response)'));
  assert.match(consoleSource,/index\+\+\s*\/\s*8\s*==\s*page/);
  assert.match(consoleSource,/events\[20\]/);
});
