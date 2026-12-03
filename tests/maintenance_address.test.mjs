import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const source=readFileSync(new URL('../lib/LaserGame/console.h',import.meta.url),'utf8');
function block(marker){
  const start=source.indexOf(marker);assert.ok(start>=0,marker);
  const brace=source.indexOf('{',start);let depth=0;
  for(let end=brace;end<source.length;++end){if(source[end]==='{')++depth;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}
  assert.fail('Unclosed '+marker);
}

test('actual maintenance allocator excludes associated and failed clients and rejects unverified IPs before dispatch writes',()=>{
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});
  const binary=fileURLToPath(new URL('../.build/test_maintenance_address',import.meta.url));
  const headers=fileURLToPath(new URL('../lib/LaserGame/',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-I'+headers,'-o',binary,'-'],{input:`
#include <cassert>
#define F(value) value
#include <string>
#include <vector>
#include <type_traits>
#include "fleet.h"
#include "settings_wire.h"
#include "update_mode.h"
#include "local_api.h"
#include "start_job.h"
#include "power_policy.h"
#include "test_mode411.h"
using namespace lasergame;
struct String:std::string {
  using std::string::string;String(const std::string& text):std::string(text){}
  template<class T,typename std::enable_if<std::is_integral<T>::value,int>::type=0>explicit String(T value):std::string(std::to_string(value)){}
};
struct ApiResult{uint16_t status;String body;};
struct{uint32_t heap=14000;uint32_t getFreeHeap(){return heap;}}ESP;
bool snapshotBusy=false;struct SnapshotResponse{static bool largeBusy(){return snapshotBusy;}};
uint32_t millis(){return 10000;}uint32_t os_random(){return 0x123400;}uint32_t lastFlashResult(){return 0;}
struct Guard{bool failed=false;};Guard& storageGuard(){static Guard guard;return guard;}
struct IPAddress{uint32_t address;explicit IPAddress(uint32_t value):address(value){}operator uint32_t()const{return address;}uint8_t operator[](uint8_t index)const{return uint8_t(address>>(index*8));}};
struct station_info{struct{station_info* stqe_next=nullptr;}next;uint8_t bssid[6]={};struct{uint32_t addr=0;}ip;};
#define STAILQ_NEXT(node,field) ((node)->field.stqe_next)
station_info* stations=nullptr;uint8_t stationCount=0;int sdkReads=0,frees=0,numCalls=0;bool changed=false;
uint8_t wifi_softap_get_station_num(){return uint8_t(stationCount+(changed&&numCalls++>0?1:0));}
station_info* wifi_softap_get_station_info(){++sdkReads;return stations;}
void wifi_softap_free_station_info(){++frees;}
uint32_t ip(uint8_t address){return 192u|(168u<<8)|(4u<<16)|(uint32_t(address)<<24);}
struct {IPAddress softAPIP()const{return IPAddress(ip(1));}}WiFi;
struct ip4_addr_t{uint32_t addr=0;};struct netif{ip4_addr_t address;};struct eth_addr{uint8_t addr[6]={};};
#define netif_ip4_addr(node) (&((node)->address))
const size_t ARP_TABLE_SIZE=10;int arpReads=0;
struct ArpEntry{bool valid=false;ip4_addr_t address;netif network;eth_addr hardware;};ArpEntry arpEntries[ARP_TABLE_SIZE];
int etharp_get_entry(size_t index,ip4_addr_t** address,netif** network,eth_addr** hardware){++arpReads;assert(index<ARP_TABLE_SIZE);auto& entry=arpEntries[index];if(!entry.valid)return 0;*address=&entry.address;*network=&entry.network;*hardware=&entry.hardware;return 1;}
void learn(const Mac& client,uint8_t address,size_t index=0,bool home=false){auto& entry=arpEntries[index];entry.valid=true;entry.address.addr=ip(address);entry.network.address.addr=home?ip(1)-(3u<<16):ip(1);memcpy(entry.hardware.addr,client.bytes,6);}
void reset(){stations=nullptr;stationCount=0;sdkReads=frees=numCalls=arpReads=0;changed=false;ESP.heap=14000;snapshotBusy=false;for(auto& entry:arpEntries)entry=ArpEntry();}
struct ImageMeta{uint32_t bytes=4096;char md5[33]="0123456789abcdef0123456789abcdef";};
struct ImageCache{static bool kindValid(const char* kind){return kind&&(!strcmp(kind,"gun")||!strcmp(kind,"target"));}};
int opens=0,writes=0;
struct File{explicit operator bool()const{return true;}size_t write(const uint8_t*,size_t size){++writes;return size;}void close(){}};
struct {File open(const char*,const char*){++opens;return {};}}LittleFS;
struct Context {
  struct{bool busy()const{return false;}}homeJobs;
  TestModeController411 test411;struct TestResult{uint16_t status;AckCode41 code;uint32_t revision;};
  TestResult beginTestTransition411(uint8_t,uint32_t){assert(false);return {409,AckBusy41,0};}
  bool teamSetup=false;int setupChecks=0;bool setupBusy43(){++setupChecks;return teamSetup;}
  Fleet fleet;ReportState47 reporting47;StartJob44 startJob44;uint8_t selfId=9;Mac host=gunMac(9);
  GameDescriptor42 descriptor42;
  DispatchReadFence49 dispatchReadFence49;
  struct{uint8_t id=9;uint32_t generation=1;}role;
  struct{bool busy()const{return false;}bool metadata(const char*,ImageMeta&){return true;}}cache;
  uint32_t relayToken=0,relayAt=0,relayTransferred=0,relayBytes=0;Mac relayDevice;uint8_t relayState=0;bool relaySelf=false;const char* relayError="";int32_t relayFailureCode=0;
  Mac updateDevice;uint32_t updateToken=0,updateAt=0;uint8_t updateStatus=0;bool updateShared=false;
  struct Counter{int n=0;bool canAddDevice(const Mac&)const{return true;}operator int()const{return n;}Counter& operator++(){++n;return *this;}}commands;uint32_t lastCommand=0;
  void setRelayError43(const char* value){relayError=value;}
  bool relayFromRunningImage=false;bool runningImageMeta(ImageMeta&){return false;}
  bool pendingGameCommand=false,commandExecuting41=false;bool commandPending41()const{return pendingGameCommand;}
  ApiResult apiError(uint16_t status,const char* message){return {status,message};}
  bool queueDevice(const Mac&,Packet packet,uint32_t){++commands;lastCommand=packet.value;return true;}
  ${block('bool updateTransition(')}
  ${block('bool relayBusy(')}
  ${block('bool arpMaintenanceAddresses(')}
  ${block('uint8_t availableMaintenanceAddress(')}
  ${block('ApiResult dispatchAction(')}
  ${block('ApiResult maintenanceAction(')}
  Context(){auto& device=fleet.devices[32];device.mac=gunMac(18);device.mac.bytes[4]=0x50;device.seen=device.hasStatus=true;device.lastSeen=device.statusAt=device.capabilitiesAt=10000;device.onlineSince=8000;device.protocol=5;device.capabilities=15;}
};
int main(){
  for(bool overlap:{false,true}){reset();opens=writes=0;Context context;
    if(overlap)snapshotBusy=true;else ESP.heap=11509;
    const auto result=context.dispatchAction("target","18");
    assert(result.status==503&&result.body.find("Relay memory busy; wait for status response")!=String::npos);
    assert(result.body.find("\\\"required\\\":12422")!=String::npos);
    assert(result.body.find(overlap?"\\\"largeSnapshot\\\":true":"\\\"largeSnapshot\\\":false")!=String::npos);
    assert(opens==0&&writes==0&&context.commands==0&&sdkReads==0&&!context.relayToken);
    assert(context.dispatchReadFence49.active(10000));
    ESP.heap=14000;snapshotBusy=false;
    assert(context.dispatchAction("target","18").status==202&&opens==1&&writes==1&&context.commands==1);
    assert(!context.dispatchReadFence49.active(10000));
  }
  for(int mismatch=0;mismatch<3;++mismatch){reset();opens=writes=0;Context context;
    const auto result=context.dispatchAction("target","18",false,mismatch==1?"fedcba9876543210fedcba9876543210":"0123456789abcdef0123456789abcdef",mismatch==0?"8192":mismatch==2?nullptr:"4096");
    assert(result.status>=400&&opens==0&&writes==0&&context.commands==0&&sdkReads==0);}
  for(bool maintenance:{false,true}){reset();opens=writes=0;Context context;context.teamSetup=true;
    const auto result=maintenance?context.maintenanceAction("target","18"):context.dispatchAction("target","18");
    assert(result.status==409&&context.setupChecks==1&&opens==0&&writes==0&&context.commands==0&&sdkReads==0&&frees==0);}
  for(uint8_t slot=0;slot<40;++slot){assert(maintenanceAddress(slot,false)==20+slot%32);assert(maintenanceAddress(slot,true,UINT32_MAX)==1);assert(maintenanceAddress(slot,false,UINT32_MAX)==0);}
  assert(!maintenanceAddress(40,false)&&!maintenanceAddress(40,true)&&!maintenanceAddress(255,false));
  for(uint8_t preferred=0;preferred<32;++preferred){const uint32_t allButOne=~(uint32_t(1)<<preferred);for(uint8_t slot=0;slot<40;++slot)assert(maintenanceAddress(slot,false,allButOne)==20+preferred);}
  {
    reset();Context context;assert(context.availableMaintenanceAddress(32,false)==20&&sdkReads==1&&frees==1);
    assert(context.availableMaintenanceAddress(31,true)==1&&sdkReads==1&&frees==1);
    assert(!context.availableMaintenanceAddress(40,true)&&sdkReads==1&&frees==1);
  }
  {
    reset();Context context;station_info station;station.ip.addr=ip(20);stations=&station;stationCount=1;
    assert(context.availableMaintenanceAddress(32,false)==21&&frees==1);
    station.ip.addr=ip(51);assert(context.availableMaintenanceAddress(31,false)==20&&frees==2);
    station.ip.addr=ip(2);assert(context.availableMaintenanceAddress(32,false)==20&&frees==3);
  }
  {
    reset();Context context;context.relayToken=0x100014;context.relayState=4;context.relayDevice=gunMac(19);context.relayDevice.bytes[4]=0x50;
    assert(context.availableMaintenanceAddress(32,false)==21&&frees==1);
    station_info station;memcpy(station.bssid,context.relayDevice.bytes,6);stations=&station;stationCount=1;
    assert(context.availableMaintenanceAddress(32,false)==21&&frees==2);
    context.relayToken=0;assert(!context.availableMaintenanceAddress(32,false)&&frees==3);
  }
  {
    reset();Context context;context.updateDevice=context.fleet.devices[32].mac;context.updateShared=true;context.updateToken=0x100014;context.updateAt=9000;
    assert(context.availableMaintenanceAddress(32,false)==21&&frees==1);
    station_info station;memcpy(station.bssid,context.updateDevice.bytes,6);stations=&station;stationCount=1;
    assert(context.availableMaintenanceAddress(32,false)==21&&frees==2);
    context.updateStatus=UpdateBusy;assert(!context.availableMaintenanceAddress(32,false)&&frees==3);
  }
  for(int invalid=0;invalid<5;++invalid){
    reset();Context context;station_info nodes[5];
    if(invalid==0){stations=&nodes[0];stationCount=1;} // Unknown static client.
    if(invalid==1)stationCount=1; // SDK failed to return its associated list.
    if(invalid==2){stations=&nodes[0];stationCount=5;for(int index=0;index<5;++index){nodes[index].ip.addr=ip(uint8_t(20+index));if(index<4)nodes[index].next.stqe_next=&nodes[index+1];}}
    if(invalid==3){stations=&nodes[0];stationCount=1;nodes[0].ip.addr=ip(20);changed=true;}
    if(invalid==4){stations=&nodes[0];stationCount=4;for(int index=0;index<4;++index){nodes[index].ip.addr=ip(uint8_t(20+index));if(index<3)nodes[index].next.stqe_next=&nodes[index+1];}} // No association slot remains.
    assert(!context.availableMaintenanceAddress(32,false)&&sdkReads==1&&frees==1);
  }
  {
    reset();Context context;station_info nodes[4];stations=&nodes[0];stationCount=4;
    for(int index=0;index<4;++index){nodes[index].ip.addr=ip(uint8_t(20+index));if(index<3)nodes[index].next.stqe_next=&nodes[index+1];}
    memcpy(nodes[0].bssid,context.fleet.devices[32].mac.bytes,6);
    assert(context.availableMaintenanceAddress(32,false,context.fleet.devices[32].mac)==24&&frees==1);
    assert(!context.availableMaintenanceAddress(32,false,gunMac(3))&&frees==2);
  }
  {
    const uint8_t phoneBytes[]={0xde,0xad,0xbe,0xef,1,2};const Mac phone(phoneBytes);
    reset();Context context;station_info station;stations=&station;stationCount=1;memcpy(station.bssid,phone.bytes,6);
    learn(phone,210);assert(context.availableMaintenanceAddress(32,false)==20&&frees==1&&arpReads==10);
    opens=writes=0;assert(context.dispatchAction("target","18").status==202&&(context.lastCommand&255)==20&&opens==1&&writes==1);
    context.relayState=5;
    learn(phone,20,1);assert(context.availableMaintenanceAddress(32,false)==21&&frees==3&&arpReads==30);
    reset();stations=&station;stationCount=1;learn(phone,210,0,true);assert(!context.availableMaintenanceAddress(32,false)&&frees==1);
    reset();stations=&station;stationCount=1;learn(gunMac(3),210);assert(!context.availableMaintenanceAddress(32,false)&&frees==1);
  }
  for(bool maintenance:{false,true}){
    reset();opens=writes=0;Context context;station_info station;stations=&station;stationCount=1;
    const auto result=maintenance?context.maintenanceAction("target","18"):context.dispatchAction("target","18");
    assert(result.status==409&&result.body.find("verified")!=std::string::npos&&opens==0&&writes==0&&context.commands==0&&frees==1);
  }
  for(bool executing:{false,true}){reset();opens=writes=0;Context context;context.pendingGameCommand=!executing;context.commandExecuting41=executing;assert(context.dispatchAction("target","18").status==409&&opens==0&&writes==0&&context.commands==0&&frees==0);}
  for(bool maintenance:{false,true}){
    reset();opens=writes=0;Context context;station_info station;stations=&station;stationCount=1;station.ip.addr=ip(20);
    const auto result=maintenance?context.maintenanceAction("target","18"):context.dispatchAction("target","18");
    assert(result.status==202&&context.commands==1&&(context.lastCommand&255)==21&&frees==1);
    assert(maintenance?(opens==0&&writes==0&&context.updateShared):(opens==1&&writes==1));
  }
  {
    reset();opens=writes=0;Context context;station_info station;stations=&station;stationCount=1;station.ip.addr=ip(51);
    assert(context.dispatchAction("gun","3",true).status==202&&(context.lastCommand&255)==20&&opens==1&&writes==1);
  }
  {
    reset();Context context;context.fleet.devices[32].capabilities=3;station_info station;stations=&station;stationCount=1;
    assert(context.maintenanceAction("target","18").status==202&&!context.updateShared&&sdkReads==0&&frees==0);
  }
}
`});
  execFileSync(binary);
  const wrapper=block('uint8_t availableMaintenanceAddress(');
  assert.doesNotMatch(wrapper,/EEPROM|LittleFS|queueDevice|String/);
  assert.match(wrapper,/wifi_softap_free_station_info\(\)/);
  const dispatch=block('ApiResult dispatchAction(');
  assert.ok(dispatch.indexOf('if(!address)')<dispatch.indexOf('LittleFS.open'));
  assert.ok(dispatch.indexOf('if(!address)')<dispatch.indexOf('queueDevice'));
  const maintenance=block('ApiResult maintenanceAction(');
  assert.ok(maintenance.indexOf('if(!address)')<maintenance.indexOf('queueDevice'));
});
