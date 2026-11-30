import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const response=readFileSync(new URL('../lib/LaserGame/snapshot_response.h',import.meta.url),'utf8')
  .replace('#pragma once','').replace('#include <ESPAsyncWebServer.h>','');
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
  return execFileSync(binary,{encoding:'utf8'});
}
const stubs=`
#include <cassert>
#include <cstdint>
#include <cstring>
#include <limits>
#include <new>
#include <string>
#include <type_traits>
#include <utility>
#include <vector>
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
  size_t length()const{return text.size();}const char* c_str()const{return text.c_str();}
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
  int _code=0;String _contentType;size_t _contentLength=0;bool _sendContentLength=false,_chunked=true,started=false;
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
  String::reset();
  {AsyncWebServerRequest request;auto* response=new lasergame::SnapshotResponse(100);response->write("abandoned");assert(response->complete());request.send(response);assert(String::held==100);}
  assert(String::held==0);
}
`);
  assert.doesNotMatch(response,/readBytes|\.remove\(|\.read\(/);
  assert.match(response,/memcpy\(buffer,body\.c_str\(\)\+cursor,count\)/);
});

test('actual snapshot writer retains 32-device compatibility and fits 40-device monitoring and five full JSON pages',()=>{
  const output=compile('test_snapshot_writer',stubs+`
#include <algorithm>
#include <iostream>
#include "fleet.h"
#include "monitor_wire.h"
#include "settings_wire.h"
using namespace lasergame;
using std::max;
const uint32_t clockNow=UINT32_MAX;
uint32_t millis(){return clockNow;}
uint8_t esp_now_get_self_role(){return 1;}uint8_t wifi_get_channel(){return 13;}
uint32_t lastFlashResult(){return 0xffffff;}
const int WL_CONNECTED=3;
struct Ip {const char* value;String toString()const{return String(value);}uint8_t operator[](size_t index)const{unsigned a,b,c,d;assert(sscanf(value,"%u.%u.%u.%u",&a,&b,&c,&d)==4);const uint8_t bytes[]={uint8_t(a),uint8_t(b),uint8_t(c),uint8_t(d)};return bytes[index];}};
using IPAddress=Ip;
struct Dhcp {bool isRunning()const{return true;}};
struct {
  int status()const{return WL_CONNECTED;}
  String macAddress()const{return String("32:32:32:32:32:09");}
  String softAPmacAddress()const{return String("F6:CF:A2:EF:F2:5D");}
  uint8_t* macAddress(uint8_t* output)const{const uint8_t bytes[]={0x32,0x32,0x32,0x32,0x32,9};memcpy(output,bytes,6);return output;}
  uint8_t* softAPmacAddress(uint8_t* output)const{const uint8_t bytes[]={0xf6,0xcf,0xa2,0xef,0xf2,0x5d};memcpy(output,bytes,6);return output;}
  Ip localIP()const{return {"192.168.123.123"};}Ip softAPIP()const{return {"192.168.4.1"};}
  Dhcp softAPDhcpServer()const{return {};}
  uint8_t softAPgetStationNum()const{return 255;}
} WiFi;
struct {uint32_t heap=UINT32_MAX;uint32_t getFreeHeap()const{return heap;}} ESP;
const uint8_t UpdateAccepted=1,UpdateBusy=2,UpdateDisabled=3;
${block(consoleSource,'struct RadioEvent')};
struct CollectPrint:Print {
  std::string text;
  size_t write(const uint8_t* data,size_t size)override{text.append(reinterpret_cast<const char*>(data),size);return size;}
  size_t write(uint8_t data)override{return write(&data,1);}using Print::write;
};
struct Context {
  Fleet fleet;
  ArenaSettings arena;
  Mac host=gunMac(9);
  struct{uint8_t id=9;uint32_t generation=UINT32_MAX;}role;
  struct{bool receiving=false,initializing=false;uint32_t received=UINT32_MAX,expected=UINT32_MAX;const char* error="";bool busy()const{return false;}}cache;
  uint8_t selfId=9;bool enabled=true,mainReady=true,relaySelf=false;
  uint32_t httpRequests=UINT32_MAX,httpReplies=UINT32_MAX-1,relayToken=0xffffff,relayTransferred=900000,relayBytes=900000;
  uint8_t relayState=5;const char* relayError="No verified firmware recovery; remaining devices were not updated";
  uint16_t lastMatch=UINT16_MAX;
  uint32_t rx=UINT32_MAX,queued=UINT32_MAX,delivered=UINT32_MAX,sendErrors=UINT32_MAX,deliveryErrors=UINT32_MAX,invalid=UINT32_MAX,overflow=UINT32_MAX,serviceGap=UINT32_MAX;
  RadioEvent events[20];uint8_t eventHead=19,eventCount=20;
  Mac updateDevice=gunMac(9);uint32_t updateToken=0xffffff,updateAt=clockNow;uint8_t updateStatus=UpdateAccepted;
  bool authorize(AsyncWebServerRequest*){return true;}
  ${block(consoleSource,'class SnapshotCount')};
  ${block(consoleSource,'uint32_t snapshotCapacity(')}
  ${block(consoleSource,'uint8_t pageCount(')}
  ${block(consoleSource,'static bool snapshotPage(')}
  ${block(consoleSource,'static String macString(')}
  ${block(consoleSource,'void writeSnapshot(')}
  ${block(consoleSource,'void writeArena41(')}
  ${block(consoleSource,'void httpSnapshot(')}
  ${block(consoleSource,'size_t monitorCapacity(')}
  ${block(consoleSource,'bool writeMonitor(')}
  ${block(consoleSource,'void httpMonitor(')}
};
int main(){
  for(int deviceCount:{32,40})for(bool stale:{false,true}){
    Context context;assert(context.fleet.devices[39].seen==false);
    uint8_t parsedPage=99;assert(Context::snapshotPage("/api/devices",parsedPage)&&parsedPage==0);
    for(uint8_t page=1;page<=4;++page){const std::string path="/api/devices/"+std::to_string(page);assert(Context::snapshotPage(path.c_str(),parsedPage)&&parsedPage==page);}
    for(const char* path:{"/api/devices/0","/api/devices/5","/api/devices/4x","/api/devices/44"})assert(!Context::snapshotPage(path,parsedPage));
    for(int index=0;index<deviceCount;++index){
      auto& device=context.fleet.devices[index];device.mac=gunMac(index<9?index+1:index-8);if(index>=9)device.mac.bytes[4]=0x50;
      device.seen=device.hasStatus=device.hasDiagnostics=device.hasResources=device.hasUptime=true;
      device.hasScore=device.hasStats=device.hasClock=device.hasRules=index<9;
      device.lastSeen=device.statusAt=device.scoreAt=device.statsAt=device.clockAt=device.rulesAt=device.diagnosticsAt=device.resourcesAt=device.uptimeAt=device.capabilitiesAt=stale?0:clockNow;
      device.onlineSince=clockNow-2000;device.mainPlayer=9;device.mainGeneration=UINT32_MAX;
      device.match=device.rulesMatch=device.kills=device.deaths=device.heap=device.gap=device.firmware=UINT16_MAX;
      device.protocol=5;device.capabilities=15;device.score=INT32_MIN;device.rules=device.remaining=device.rx=device.drops=device.uptime=UINT32_MAX;
      device.usedBaseReturns=255;device.friendlyFire=false;
      device.hasAction=index<9;device.health=9;device.capacity=99;device.actionFlags=22;device.clockEpoch=7;
      device.actionAt=stale?0:clockNow;device.actionRemaining=600000;
      device.namesRevision=device.teamsRevision=device.rulesRevision=UINT32_MAX;
      device.status=index<9?255u|0x1f00u|(7u<<13)|(50u<<16)|(255u<<24):224u|(1u<<8)|((index%2u)<<9)|(1u<<10)|(1u<<11)|(9u<<16);
    }
    context.fleet.dropped=UINT32_MAX;
    const std::string relayError(127,'r'),cacheError(127,'c');context.relayError=relayError.c_str();context.cache.error=cacheError.c_str();
    for(auto& event:context.events){event.from=gunMac(254);event.from.bytes[4]=0x50;event.at=event.value=event.term=UINT32_MAX;event.id=255;event.match=UINT16_MAX;}
    const uint8_t pages=uint8_t(deviceCount/8);assert(context.pageCount()==pages);
    String::reset();
    {
      const size_t capacity=monitorSize41(deviceCount,20,127,127);
      CollectPrint expected;assert(context.writeMonitor(expected)&&expected.text.size()==capacity);
      AsyncWebServerRequest request;context.httpMonitor(&request);assert(request.status==200&&request.response&&String::lastReserve==capacity&&request.response->contentType()==kMonitorMime);
      const std::string actual=readBody(*request.response,{1,536,7,1072,1024,13});assert(actual==expected.text&&String::held==capacity);
      std::cout<<"MONITOR:";for(unsigned char byte:actual){const char digits[]="0123456789abcdef";std::cout<<digits[byte>>4]<<digits[byte&15];}std::cout<<"\\n";
    }
    assert(String::held==0);
    for(uint8_t page=0;page<pages;++page){
      CollectPrint expected;context.writeSnapshot(expected,page);
      Context::SnapshotCount count(context.snapshotCapacity(page));context.writeSnapshot(count,page);
      assert(count.valid()&&count.size()==expected.text.size());
      String::reset();
      {
        AsyncWebServerRequest request;context.httpSnapshot(&request,page);
        assert(request.status==200&&request.response&&String::lastReserve==count.size()+64);
        // httpReplies changes only after the immutable body has been prepared.
        assert(request.response->contentLength()==expected.text.size());
        const std::string actual=readBody(*request.response,{1,536,7,1072,1024,13});
        assert(actual==expected.text&&String::held==count.size()+64);
        std::cout<<actual<<"\\n";
      }
      assert(String::held==0);
    }
    {
      Context unknown=context;auto& target=unknown.fleet.devices[26];target.hasStatus=false;target.protocol=4;target.firmware=0;target.status=0;
      auto& gun=unknown.fleet.devices[0];gun.hasStatus=gun.hasScore=gun.hasStats=gun.hasClock=gun.hasRules=false;
      CollectPrint output;assert(unknown.writeMonitor(output));
      const auto* data=reinterpret_cast<const uint8_t*>(output.text.data());
      const size_t targetAt=136+26*76;const uint16_t targetFlags=data[targetAt+4]|uint16_t(data[targetAt+5])<<8;
      assert(data[targetAt]==2&&data[targetAt+1]==18&&data[targetAt+2]==4&&data[targetAt+6]==0&&data[targetAt+7]==0);
      assert(!(targetFlags&(MonitorStatusKnown|MonitorStatusFresh)));
      const uint16_t gunFlags=data[140]|uint16_t(data[141])<<8;
      assert(!(gunFlags&(MonitorStatusKnown|MonitorStatusFresh|MonitorScoreKnown|MonitorScoreFresh|MonitorClockFresh|MonitorRulesKnown|MonitorRulesFresh)));
    }
    for(int failure=0;failure<7;++failure){
      String::reset();Context failed=context;AsyncWebServerRequest request;
      const std::string oversized(128,'x'),invalidUtf8(1,char(0xc0));
      if(failure==0)String::failReserve=true;
      if(failure==1)String::failAppend=1;
      if(failure==2)ESP.heap=failed.monitorCapacity()+5999;
      if(failure==3)failed.role.id=0;
      if(failure==4)failed.cache.error=oversized.c_str();
      if(failure==5)failed.relayError=invalidUtf8.c_str();
      if(failure==6)failed.fleet.devices[31].mac=Mac();
      failed.httpMonitor(&request);assert(request.status==503&&!request.response&&String::held==0);ESP.heap=UINT32_MAX;
    }
    String::reset();
  }
}
`);
  const lines=output.trim().split('\n');
  const frames=lines.filter(line=>line.startsWith('MONITOR:')).map(line=>Buffer.from(line.slice(8),'hex'));
  assert.equal(frames.length,4);
  for(let scenario=0;scenario<4;scenario++){
    const stale=scenario%2,deviceCount=scenario<2?32:40,total=136+deviceCount*76+20*21+254+212;
    const frame=frames[scenario];assert.equal(frame.length,total);assert.deepEqual([...frame.subarray(0,4)],[76,71,77,2]);
    assert.equal(frame.readUInt16LE(4),total);assert.equal(frame[6],deviceCount);assert.equal(frame[7],20);
    assert.deepEqual([...frame.subarray(8,12)],[9,9,13,5]);assert.equal(frame.readUInt16LE(12),15);
    assert.equal(frame.readUInt16LE(14),401);assert.equal(frame.readUInt32LE(16),0xffffffff);assert.equal(frame.readUInt16LE(20),65535);
    assert.equal(frame[22],255);assert.equal(frame[23],1);assert.equal(frame.readUInt32LE(24),0xffffff);
    assert.equal(frame.readUInt32LE(28),4294967);
    for(const offset of [32,36,40,44,48,52,56,60,64,68,72])assert.equal(frame.readUInt32LE(offset),0xffffffff);
    assert.equal(frame.readUInt32LE(76),0xfffffffe);
    assert.deepEqual([...frame.subarray(80,88)],[192,168,123,123,192,168,4,1]);
    assert.deepEqual([...frame.subarray(88,94)],[246,207,162,239,242,93]);assert.equal(frame[94],5);assert.equal(frame[95],0);
    assert.equal(frame.readUInt32LE(96),0xffffff);assert.equal(frame.readUInt32LE(100),900000);assert.equal(frame.readUInt32LE(104),900000);
    assert.equal(frame.readUInt32LE(108),0xffffffff);assert.equal(frame.readUInt32LE(112),0xffffffff);
    assert.deepEqual([...frame.subarray(116,120)],[0,1,9,2]);assert.equal(frame.readUInt32LE(120),0xffffff);
    assert.deepEqual([...frame.subarray(124,128)],[127,127,212,0]);assert.deepEqual([...frame.subarray(128,136)],[50,50,50,50,50,9,7,0]);
    for(let index=0;index<deviceCount;index++){
      const start=136+index*76,gun=index<9,flags=frame.readUInt16LE(start+4);
      assert.deepEqual([...frame.subarray(start,start+4)],[gun?1:2,gun?index+1:index-8,5,0]);
      assert.equal(flags,stale?(gun?0x4120:0x4000):(gun?0x5fff:0x5c1f));
      assert.equal(frame.readUInt16LE(start+6),65535);assert.equal(frame.readUInt16LE(start+8),65535);
      assert.equal(frame[start+10],255);assert.equal(frame[start+11],0);assert.equal(frame.readUInt32LE(start+12),stale?0xffffffff:0);
      for(const offset of [20,24,28])assert.equal(frame.readUInt32LE(start+offset),0xffffffff);
      assert.equal(frame.readUInt32LE(start+32),65535);assert.equal(frame.readUInt32LE(start+36),65535);
      assert.equal(frame.readUInt32LE(start+40),!stale&&gun?0xffffffff:0);
      assert.equal(frame.readInt32LE(start+44),-2147483648);assert.equal(frame.readUInt16LE(start+48),65535);assert.equal(frame.readUInt16LE(start+50),65535);assert.equal(frame.readUInt32LE(start+52),0xffffffff);
      assert.deepEqual([...frame.subarray(start+56,start+60)],[9,99,gun?(stale?30:31):22,7]);
      assert.equal(frame.readUInt32LE(start+60),!stale&&gun?600000:0);
      for(const offset of [64,68,72])assert.equal(frame.readUInt32LE(start+offset),0xffffffff);
    }
    for(let index=0;index<20;index++){
      const start=136+deviceCount*76+index*21;
      assert.deepEqual([...frame.subarray(start,start+6)],[50,50,50,50,80,254]);assert.equal(frame[start+6],255);assert.equal(frame.readUInt16LE(start+7),65535);
      for(const offset of [9,13,17])assert.equal(frame.readUInt32LE(start+offset),0xffffffff);
    }
    const errorAt=136+deviceCount*76+20*21;
    assert.equal(frame.subarray(errorAt,errorAt+127).toString(),'r'.repeat(127));assert.equal(frame.subarray(errorAt+127,errorAt+254).toString(),'c'.repeat(127));
    assert.equal(frame.subarray(errorAt+254,errorAt+261).toString(),'MICHAEL');assert.equal(frame.readUInt32LE(errorAt+254+200),1);
    if(scenario>=2)writeFileSync(new URL('../.build/monitor-v2-40-'+(stale?'stale':'fresh')+'.hex',import.meta.url),frame.toString('hex')+'\n');
  }
  const pages=lines.filter(line=>!line.startsWith('MONITOR:')).map(text=>({bytes:Buffer.byteLength(text),data:JSON.parse(text)}));
  assert.equal(pages.length,18);let pageIndex=0;
  for(let scenario=0;scenario<4;scenario++){
    const deviceCount=scenario<2?32:40,count=deviceCount/8,fresh=scenario%2===0;
    const seen=new Set();let guns=0,targets=0;
    for(let page=0;page<count;page++){
      const {bytes,data}=pages[pageIndex++];
      assert.equal(data.page,page);assert.equal(data.pages,count);assert.equal(data.devices.length,8);
      assert.ok(bytes<=3072+(page===0?20*128:0)+8*1152);
      assert.equal(data.controlVersion,1);assert.equal(data.firmware,'4.1');assert.equal(data.arena.names[0],'MICHAEL');
      assert.equal(data.events.length,page===0?20:0);assert.equal(data.mainTerm,0xffffffff);
      for(const event of data.events){assert.equal(event.at,0xffffffff);assert.equal(event.value,0xffffffff);assert.equal(event.term,0xffffffff);assert.equal(event.match,65535);}
      for(const device of data.devices){
        assert.ok(!seen.has(device.mac));seen.add(device.mac);
        assert.equal(device.match,65535);assert.equal(device.firmwareCode,65535);
        assert.equal(device.online,fresh);assert.equal(device.statusFresh,fresh);
        assert.equal(device.rx,fresh?0xffffffff:null);
        if(device.kind==='gun'){
          guns++;assert.equal(device.score,-2147483648);assert.equal(device.kills,65535);assert.equal(device.deaths,65535);
          assert.deepEqual(device.rules,{respawns:255,returns:255,respawn:255,minutes:255});
          assert.equal(device.friendlyFire,false);assert.equal(device.usedBaseReturns,fresh?255:null);
          assert.equal(device.remainingMs,fresh?0xffffffff:null);
        }else{targets++;assert.equal(device.gun,9);assert.equal(device.finalized,true);}
      }
    }
    assert.equal(seen.size,deviceCount);assert.equal(guns,9);assert.equal(targets,deviceCount-9);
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
struct {size_t heap=30000;size_t getFreeHeap()const{return heap;}} ESP;
struct Context {
  struct {bool receiving=false;bool busy()const{return receiving;}}cache;
  uint32_t relayToken=0;uint8_t relayState=0;bool relaySelf=false,allowed=true;uint32_t httpReplies=0;
  size_t bound=10000;mutable int writes=0;bool grow=false;
  std::string json="{\\"devices\\":[{\\"id\\":8}],\\"events\\":[]}";
  bool authorize(AsyncWebServerRequest* request){if(!allowed)request->send(403,"text/plain","Denied");return allowed;}
  size_t snapshotCapacity(uint8_t)const{return bound;}
  void writeSnapshot(Print& output,uint8_t page)const{assert(page==0);++writes;output.print(json.c_str());if(grow&&writes==2)output.print(std::string(100,'x').c_str());}
  ${block(consoleSource,'class SnapshotCount')};
  ${block(consoleSource,'void httpSnapshot(')}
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
  {Context context;AsyncWebServerRequest request;ESP.heap=context.json.size()+64+6000;context.httpSnapshot(&request,0);assert(request.status==200);ESP.heap=30000;}
  assert(String::held==0);
  for(int paused=0;paused<3;++paused){
    String::reset();Context context;AsyncWebServerRequest request;
    if(paused==0)context.allowed=false;
    if(paused==1)context.cache.receiving=true;
    if(paused==2){context.relayToken=1;context.relayState=2;}
    context.httpSnapshot(&request,0);assert(request.status==(paused==0?403:503)&&context.writes==0&&String::reserveCalls==0);
  }
  {Context::SnapshotCount count(4);const uint8_t data=0;assert(count.write(&data,3)==3&&count.size()==3);assert(count.write(&data,std::numeric_limits<size_t>::max())==0&&!count.valid()&&count.size()==3);assert(count.write(uint8_t(0))==0);}
}
`);
  const handler=block(consoleSource,'void httpSnapshot(');
  assert.doesNotMatch(handler,/beginResponseStream/);
  assert.match(handler,/count\.size\(\)\s*\+\s*64/);
  assert.match(handler,/ESP\.getFreeHeap\(\)\s*<\s*capacity\s*\+\s*6000/);
  assert.ok(handler.indexOf('response->complete()')<handler.indexOf('request->send(response)'));
  assert.match(consoleSource,/index\+\+\s*\/\s*8\s*==\s*page/);
  assert.match(consoleSource,/events\[20\]/);
});
