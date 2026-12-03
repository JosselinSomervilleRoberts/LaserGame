import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const source=readFileSync(new URL('../lib/LaserGame/console.h',import.meta.url),'utf8');
function block(marker){const start=source.indexOf(marker);assert.ok(start>=0,marker);let depth=0,quote=null;for(let end=source.indexOf('{',start);end<source.length;++end){const c=source[end];if(quote){if(c==='\\'){++end;continue;}if(c===quote)quote=null;continue;}if(c==='"'||c==="'"){quote=c;continue;}if(c==='{')++depth;if(c==='}'&&!--depth)return source.slice(start,end+1);}assert.fail(marker);}
function compile(name,cpp){mkdirSync('.build',{recursive:true});const path=fileURLToPath(new URL('../.build/'+name,import.meta.url));execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-Ilib/LaserGame','-o',path,'-'],{input:cpp});return execFileSync(path,{encoding:'utf8'});}
test('small relay publishes bounded memory and verified retained image manifests without a large snapshot',()=>{
  const cpp=`
#define F(value) value
#include <cassert>
#include <iostream>
#include <string>
#include <type_traits>
#include "fleet.h"
#include "local_api.h"
using namespace lasergame;
struct String:std::string{using std::string::string;String(const std::string& value):std::string(value){}template<class T,typename std::enable_if<std::is_integral<T>::value,int>::type=0>String(T value):std::string(std::to_string(value)){}};
struct ImageMeta{uint32_t bytes=4096;char md5[33]="0123456789abcdef0123456789abcdef";};
struct {uint32_t getFreeHeap()const{return 6500;}uint32_t getMaxFreeBlockSize()const{return 3000;}}ESP;
struct Radio{static uint8_t registeredPeerCount(){return 6;}};
struct{uint8_t softAPgetStationNum(){return 2;}}WiFi;
struct SnapshotResponse{static bool largeBusy(){return false;}};
uint32_t millis(){return 10000;}uint32_t lastFlashResult(){return 42;}
struct Context{Fleet fleet;Mac host=gunMac(2),relayDevice=gunMac(2);struct{uint8_t id=2;uint32_t generation=7;}role;
 uint8_t relayState=5;uint16_t buildNonce=0;uint32_t relayToken=42,relayTransferred=0,relayBytes=0;int32_t relayFailureCode=0;const char* relayError="";
 String runningManifest()const{return String("null");}
 struct{bool receiving=false,initializing=false;uint32_t received=0,expected=0;const char* error="";bool metadata(const char* kind,ImageMeta& output)const{output=ImageMeta();return !strcmp(kind,"gun");}}cache;
 size_t monitorCapacity()const{return 800;}
 ${block('String relaySnapshot() const')}
 ${block('String dispatchScopeSnapshot49()const')}
 ${block('String cachedManifest43(')}
};
int main(){Context c;c.fleet.receive(gunMac(2),Packet(Telemetry,0),10000);c.fleet.find(gunMac(2))->firmware=403;std::cout<<c.relaySnapshot()<<std::endl<<c.dispatchScopeSnapshot49();}
`;
  const [full,brief]=compile('test_relay_memory43',cpp).split('\n');const data=JSON.parse(full),scope=JSON.parse(brief);
  assert.deepEqual(data.memory,{heap:6500,maxBlock:3000,monitorBytes:800,apClients:2,largeSnapshot:false});assert.equal(data.dispatchImageGuard,true);
  assert.equal(data.runtimeMemoryV3,true);
  assert.equal(data.otaLifecycleV1,true);
  assert.equal(data.fleetMemoryV2,true);assert.equal(data.txPeerCount,6);
  assert.equal(data.relayFailureReport,true);
  assert.deepEqual(data.cachedImages,{gun:{size:4096,md5:'0123456789abcdef0123456789abcdef'},target:null});
  assert.equal(data.device.firmwareCode,403);assert.equal(data.mainTerm,7);assert.equal(data.lastFlashToken,42);
  assert.equal(data.dispatchMemory49,true);assert.equal(scope.dispatchMemory49,true);
  for(const key of ['mainPlayer','mainTerm','lastFlashToken','device'])assert.deepEqual(scope[key],data[key]);
  for(const key of ['token','state','sent','bytes','error'])assert.deepEqual(scope.relay[key],data.relay[key]);
  assert.ok(brief.length<512&&brief.length<full.length/2);assert.equal('cachedImages' in scope,false);assert.equal('runningImage' in scope,false);
  assert.deepEqual(scope.memory,{heap:6500,maxBlock:3000,monitorBytes:800});
});
test('verified migration checkpoints its successful self job once, atomically, with no normal-boot authority exception',()=>{
  compile('test_self_job_checkpoint43',`
#define F(value) value
#include <cassert>
#include <cstring>
#include <map>
#include <string>
#include <vector>
#include "protocol.h"
using namespace lasergame;
uint32_t flashToken=42;uint32_t lastFlashResult(){return flashToken;}
std::map<std::string,std::vector<uint8_t>> files;unsigned writes=0,renames=0;bool shortWrite=false,badRead=false,badRename=false;
struct File{std::string path;bool writable=false;File(const std::string& value,bool write):path(value),writable(write){}explicit operator bool()const{return files.count(path);}
 size_t write(const uint8_t* data,size_t size){++writes;assert(writable);if(shortWrite)return size-1;files[path].assign(data,data+size);return size;}
 size_t read(uint8_t* data,size_t size){if(badRead)return 0;if(files[path].size()!=size)return 0;memcpy(data,files[path].data(),size);return size;}
 void close(){}
};
struct{File open(const char* path,const char* mode){if(!strcmp(mode,"w"))files[path]={};return {path,!strcmp(mode,"w")};}
 bool rename(const char* from,const char* to){++renames;if(badRename)return false;files[to]=files[from];files.erase(from);return true;}}LittleFS;
struct Context{bool pendingSelfJobCommit43=true;uint32_t pendingSelfToken43=42,pendingSelfGeneration43=7;uint8_t selfId=2;
 Mac host=gunMac(2),relayDevice=gunMac(2);struct{bool mounted=true;}cache;uint8_t relayState=5;uint32_t relayToken=42;const char* relayError="";
 struct{uint8_t id=2;uint32_t generation=7;}role;
 void setRelayError43(const char* value){relayError=value;}
 ${block('void serviceVerifiedSelfJob43(')}
};
void reset(){files.clear();const uint32_t previous[3]={42,6,2};files["/lg-job.bin"]=std::vector<uint8_t>(reinterpret_cast<const uint8_t*>(previous),reinterpret_cast<const uint8_t*>(previous)+12);writes=renames=0;shortWrite=badRead=badRename=false;flashToken=42;}
uint32_t savedTerm(){uint32_t term;memcpy(&term,files["/lg-job.bin"].data()+4,4);return term;}
int main(){
 reset();Context good;good.serviceVerifiedSelfJob43();assert(!good.pendingSelfJobCommit43&&writes==1&&renames==1&&savedTerm()==7);good.serviceVerifiedSelfJob43();assert(writes==1&&renames==1);
 for(int invalid=0;invalid<6;++invalid){reset();Context c;if(invalid==0)c.pendingSelfJobCommit43=false;if(invalid==1)c.role.id=3;if(invalid==2)c.role.generation=8;if(invalid==3)c.relayDevice=gunMac(3);if(invalid==4)flashToken=43;if(invalid==5)c.relayState=4;c.serviceVerifiedSelfJob43();assert(writes==0&&renames==0&&savedTerm()==6);}
 for(int broken=0;broken<3;++broken){reset();Context c;shortWrite=broken==0;badRead=broken==1;badRename=broken==2;c.serviceVerifiedSelfJob43();assert(!c.pendingSelfJobCommit43&&savedTerm()==6&&strlen(c.relayError));const unsigned count=writes;c.serviceVerifiedSelfJob43();assert(writes==count);}
}
`);
});
