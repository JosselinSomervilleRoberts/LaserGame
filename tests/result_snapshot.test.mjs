import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const source=readFileSync(new URL('../lib/LaserGame/console.h',import.meta.url),'utf8');
function block(marker){const start=source.indexOf(marker);assert.ok(start>=0,marker);const opening=source.indexOf('{',start);let depth=0;for(let end=opening;end<source.length;end++){if(source[end]==='{')depth++;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}throw new Error(marker);}
test('stored result validator checks actual terminal LGM3 length, descriptor, profile and full CRC through bounded file reads',()=>{
  mkdirSync('.build',{recursive:true});const fixture=new URL('./fixtures/monitor-v3-40-score-fresh-ended.hex',import.meta.url).pathname;
  const cpp=`
#define F(value) value
#include <algorithm>
#include <cassert>
#include <cstdint>
#include <cstring>
#include <fstream>
#include <string>
#include <vector>
#include "game_descriptor.h"
#include "team_setup.h"
#include "settings_wire.h"
#include "fleet.h"
using namespace lasergame;using std::min;
struct File {
 std::vector<uint8_t> bytes;size_t at=0;bool shortRead=false;size_t largest=0;
 explicit operator bool()const{return !bytes.empty();}size_t size()const{return bytes.size();}
 bool seek(size_t offset){if(offset>bytes.size())return false;at=offset;return true;}
 size_t read(uint8_t* out,size_t size){largest=std::max(largest,size);size=std::min(size,bytes.size()-at);if(shortRead&&size)size--;memcpy(out,bytes.data()+at,size);at+=size;return size;}
};
struct Context{${block('  static bool validResult(')}};
void seal(File& f){profileWrite32(f.bytes.data()+f.size()-4,profileCrc(f.bytes.data(),f.size()-4));}
int main(int argc,char** argv){assert(argc==2);std::ifstream input(argv[1]);std::string hex,part;while(input>>part)hex+=part;File original;for(size_t i=0;i<hex.size();i+=2)original.bytes.push_back(std::stoul(hex.substr(i,2),nullptr,16));
 assert(original.size()==4994&&Context::validResult(original));assert(original.at==0&&original.largest<=512);
 {File bad=original;bad.bytes.back()^=1;assert(!Context::validResult(bad));}
 {File bad=original;bad.shortRead=true;assert(!Context::validResult(bad));}
 {File bad=original;bad.bytes.pop_back();assert(!Context::validResult(bad));}
 {File bad=original;bad.bytes.push_back(0);assert(!Context::validResult(bad));}
 for(const auto field:std::vector<std::pair<size_t,uint8_t>>{{143,1},{148,1},{6,41},{149,33},{151,1},{142,2}}){File bad=original;bad.bytes[field.first]=field.second;seal(bad);assert(!Context::validResult(bad));}
 {File bad=original;memset(bad.bytes.data()+152,0,8);seal(bad);assert(!Context::validResult(bad));}
 {File bad=original;bad.bytes[bad.size()-252+168+8]=0;bad.bytes[bad.size()-252+168+9]=0;seal(bad);assert(!Context::validResult(bad));}
 {File bad=original;profileWrite16(bad.bytes.data()+160,512);seal(bad);assert(!Context::validResult(bad));}
 {File bad=original;bad.bytes[159]=10;seal(bad);assert(!Context::validResult(bad));}
 File modern=original;ArenaSettings migrated;assert(migrated.decode(modern.bytes.data()+modern.size()-252,248));
 uint8_t profile48[kProfileBytes];migrated.encode48(profile48);modern.bytes.insert(modern.bytes.begin()+164,4,0);
 modern.bytes.resize(modern.size()-252);modern.bytes.insert(modern.bytes.end(),profile48,profile48+kProfileBytes);modern.bytes.resize(modern.size()+4);
 modern.bytes[3]=5;modern.bytes[148]=4;modern.bytes[151]=3;profileWrite16(modern.bytes.data()+126,kProfileBytes);profileWrite16(modern.bytes.data()+4,modern.size());seal(modern);
 assert(Context::validResult(modern)&&modern.largest<=512);
 for(const auto field:std::vector<std::pair<size_t,uint8_t>>{{6,49},{148,3},{3,6}}){File bad=modern;bad.bytes[field.first]=field.second;seal(bad);assert(!Context::validResult(bad));}
 {File bad=modern;profileWrite16(bad.bytes.data()+126,248);seal(bad);assert(!Context::validResult(bad));}
 {File bad=modern;profileWrite16(bad.bytes.data()+160,0x8000);seal(bad);assert(!Context::validResult(bad));}
 File wide=modern;std::vector<uint8_t> records(8*96);for(uint8_t i=0;i<8;++i){memcpy(records.data()+i*96,wide.bytes.data()+168,96);records[i*96]=i<6?1:2;records[i*96+1]=i<6?10+i:251+i-6;}
 wide.bytes.insert(wide.bytes.begin()+168+40*96,records.begin(),records.end());wide.bytes[6]=48;wide.bytes[159]=15;
 profileWrite16(wide.bytes.data()+160,0x7fff);profileWrite16(wide.bytes.data()+4,wide.size());seal(wide);
 assert(wide.size()==kMonitorMaxBytes48&&Context::validResult(wide)&&wide.largest<=512);
 {File bad=wide;bad.bytes[bad.size()-kProfileBytes-4+112]=0;seal(bad);assert(!Context::validResult(bad));}
}
`;
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-Ilib/LaserGame','-o','.build/test_result_snapshot','-'],{input:cpp});execFileSync('.build/test_result_snapshot',[fixture]);
});
test('actual result cache freezes end settings, settles once, writes bounded chunks and preserves the previous commit on interruption',()=>{
  mkdirSync('.build',{recursive:true});const fixture=new URL('./fixtures/monitor-v4-40-score-fresh-ended.hex',import.meta.url).pathname;
  const fields=source.slice(source.indexOf('  union{ArenaSettings* resultArena='),source.indexOf('  void releaseResult()'));
  const cpp=`
#define F(value) value
#include <algorithm>
#include <cassert>
#include <cstdint>
#include <cstring>
#include <cstdlib>
#include <fstream>
#include <map>
#include <memory>
#include <new>
#include <string>
#include <vector>
#include "game_descriptor.h"
#include "team_setup.h"
#include "settings_wire.h"
#include "fleet.h"
using namespace lasergame;using std::min;
bool failProfileNew=false,failBodyNew=false;unsigned wrongDeletes=0;void* profiles[64]={},*bodies[64]={};
void track(void* p,void** pool){if(!p)return;for(unsigned i=0;i<64;++i)if(!pool[i]){pool[i]=p;return;}assert(false);}
bool untrack(void* p,void** pool){for(unsigned i=0;i<64;++i)if(p&&pool[i]==p){pool[i]=nullptr;return true;}return false;}
unsigned outstanding(){unsigned count=0;for(unsigned i=0;i<64;++i)count+=bool(profiles[i])+bool(bodies[i]);return count;}
void* operator new(size_t size,const std::nothrow_t&)noexcept{if(size==sizeof(ArenaSettings)&&failProfileNew)return nullptr;auto* p=std::malloc(size);if(size==sizeof(ArenaSettings))track(p,profiles);return p;}
void* operator new[](size_t size,const std::nothrow_t&)noexcept{if(failBodyNew)return nullptr;auto* p=std::malloc(size);track(p,bodies);return p;}
void operator delete(void* p)noexcept{untrack(p,profiles);if(untrack(p,bodies))++wrongDeletes;std::free(p);}
void operator delete[](void* p)noexcept{untrack(p,bodies);if(untrack(p,profiles))++wrongDeletes;std::free(p);}
struct Print{virtual ~Print(){};virtual size_t write(uint8_t)=0;virtual size_t write(const uint8_t*,size_t)=0;};
struct Node{std::vector<uint8_t> bytes;};
size_t biggestWrite=0,writes=0;bool failWrite=false;
struct File{std::shared_ptr<Node> node;size_t at=0;explicit operator bool()const{return bool(node);}size_t size()const{return node?node->bytes.size():0;}void close(){node.reset();at=0;}bool seek(size_t offset){if(!node||offset>size())return false;at=offset;return true;}
 size_t read(uint8_t* out,size_t count){if(!node)return 0;count=min(count,size()-at);memcpy(out,node->bytes.data()+at,count);at+=count;return count;}
 size_t write(const uint8_t* data,size_t count){if(!node)return 0;++writes;biggestWrite=std::max(biggestWrite,count);if(failWrite&&count)count--;node->bytes.insert(node->bytes.end(),data,data+count);at+=count;return count;}
};
struct FSInfo{size_t totalBytes=100000,usedBytes=0;};
struct FS{std::map<std::string,std::shared_ptr<Node>> files;bool failRename=false,failOpen=false,failInfo=false;
 bool info(FSInfo& out){if(failInfo)return false;out.usedBytes=0;for(const auto& entry:files)out.usedBytes+=entry.second->bytes.size();return true;}
 File open(const char* path,const char* mode){if(failOpen&&mode[0]=='w')return {};const std::string key(path);if(mode[0]=='w')files[key]=std::make_shared<Node>();File f;auto i=files.find(key);if(i!=files.end())f.node=i->second;return f;}
 bool rename(const char* from,const char* to){if(failRename||!files.count(from))return false;files[to]=files[from];files.erase(from);return true;}
}LittleFS;
struct{size_t heap=30000;size_t getFreeHeap()const{return heap;}}ESP;
bool leaseBusy=false;struct SnapshotResponse{static bool largeBusy(){return leaseBusy;}};
std::vector<uint8_t> base;
struct Context{
 ArenaSettings arena;GameDescriptor gameDescriptor;Fleet fleet;struct{struct{Packet packet;}items[kPlayers];}commands;bool storageMounted=true,updateActive=false;
 bool serializeOkay=true;
 void* pendingHttpWrite=nullptr;bool httpWriteRunning=false;bool updateBusy()const{return updateActive;}
 ${block('  class ResultPrint:')};
 ${fields}
 void setResultError(const char* value){resultError=value;}
 ${block('  void releaseResult()')}
 ~Context(){releaseResult();}
 ${block('  static bool validResult(')}
 size_t monitorCapacity()const{return base.size();}
 bool writeMonitor(Print& out,const ArenaSettings* profile,const GameDescriptor* descriptor,const uint8_t*,uint16_t)const{
   if(!serializeOkay)return false;std::vector<uint8_t> b=base;uint8_t encoded[kProfileBytes];profile->encode48(encoded);memcpy(b.data()+b.size()-kProfileBytes-4,encoded,kProfileBytes);profileWrite32(b.data()+144,profile->rulesRevision());profileWrite32(b.data()+152,uint32_t(descriptor->id));profileWrite32(b.data()+156,uint32_t(descriptor->id>>32));profileWrite16(b.data()+20,descriptor->match);profileWrite16(b.data()+160,descriptor->participants);b[142]=descriptor->mode;b[143]=3;b[148]=4;b[151]=(b[151]&~uint8_t(3))|1|(descriptor->allTeams?2:0);profileWrite32(b.data()+b.size()-4,profileCrc(b.data(),b.size()-4));return out.write(b.data(),b.size())==b.size();
 }
 ${block('  void captureResult(')}
 ${block('  void serviceResult(')}
};
void configure(Context& c,uint64_t id){c.gameDescriptor.id=id;c.gameDescriptor.match=7;c.gameDescriptor.participants=3;c.gameDescriptor.mode=0;c.gameDescriptor.ended=true;c.gameDescriptor.allTeams=true;
 for(uint8_t player=1;player<=2;++player){c.fleet.receive(gunMac(player),Packet(Telemetry,1u<<13).inSession(7),1000);auto* d=c.fleet.find(gunMac(player));d->gun().hasAction=true;d->gun().actionFlags=ActionTeamConfirmed;}}
int main(int argc,char** argv){assert(argc==2);std::ifstream input(argv[1]);std::string hex,part;while(input>>part)hex+=part;for(size_t i=0;i<hex.size();i+=2)base.push_back(std::stoul(hex.substr(i,2),nullptr,16));
 ArenaSettings oldProfile;assert(oldProfile.decode(base.data()+base.size()-252,248));uint8_t expanded[kProfileBytes];oldProfile.encode48(expanded);base.resize(base.size()-252);base.insert(base.end(),expanded,expanded+kProfileBytes);base.resize(base.size()+4);base[3]=5;base[148]=4;profileWrite16(base.data()+126,kProfileBytes);profileWrite16(base.data()+4,base.size());profileWrite32(base.data()+base.size()-4,profileCrc(base.data(),base.size()-4));const auto chunks=(base.size()+511)/512;
 Context legacy;configure(legacy,0x0900000001000001ULL);legacy.gameDescriptor.allTeams=false;legacy.captureResult(1000);assert(!legacy.resultPending&&writes==0);
 Context c;configure(c,0x0900000001000001ULL);c.captureResult(1000);assert(c.resultPending);assert(c.arena.setPlayerName(1,"CHANGED"));c.serviceResult(14999);assert(writes==0);
 for(uint32_t now=15000;c.resultPending&&now<15100;++now)c.serviceResult(now);assert(!c.resultPending&&writes==chunks&&biggestWrite<=512);File committed=LittleFS.open("/lg-result.bin","r");assert(Context::validResult(committed));auto saved=committed.node->bytes;
 ArenaSettings profile;assert(profile.decode(saved.data()+saved.size()-kProfileBytes-4,kProfileBytes));assert(!strcmp(profile.playerName(1),"MICHAEL"));c.captureResult(5000);c.serviceResult(9000);assert(writes==chunks);
 Context reboot;configure(reboot,0x0900000001000001ULL);reboot.serviceResult(10000);assert(writes==chunks&&!reboot.resultPending);
 Context unavailable;configure(unavailable,0x0900000001000002ULL);unavailable.storageMounted=false;unavailable.captureResult(1000);unavailable.serviceResult(15000);assert(!unavailable.resultPending&&writes==chunks&&LittleFS.files["/lg-result.bin"]->bytes==saved);
 Context interrupted;configure(interrupted,0x0900000001000002ULL);interrupted.captureResult(1000);failWrite=true;interrupted.serviceResult(15000);failWrite=false;assert(!interrupted.resultPending&&LittleFS.files["/lg-result.bin"]->bytes==saved);
 Context renameFailure;configure(renameFailure,0x0900000001000003ULL);renameFailure.captureResult(1000);LittleFS.failRename=true;for(uint32_t now=15000;renameFailure.resultPending&&now<15100;++now)renameFailure.serviceResult(now);LittleFS.failRename=false;assert(!renameFailure.resultPending&&LittleFS.files["/lg-result.bin"]->bytes==saved);
 for(unsigned failure=0;failure<6;++failure){Context blocked;configure(blocked,0x0900000001000010ULL+failure);
   if(failure==0)failProfileNew=true;blocked.captureResult(1000);failProfileNew=false;
   if(failure==1)ESP.heap=10000;if(failure==2)failBodyNew=true;if(failure==3)LittleFS.failInfo=true;if(failure==4)LittleFS.failOpen=true;if(failure==5)blocked.serializeOkay=false;
   blocked.serviceResult(15000);ESP.heap=30000;failBodyNew=false;LittleFS.failInfo=LittleFS.failOpen=false;
   assert(!blocked.resultPending&&!blocked.resultArena&&LittleFS.files["/lg-result.bin"]->bytes==saved);
   assert(blocked.arena.setPlayerName(1,"LATE"));blocked.captureResult(3100);assert(!blocked.resultPending); // Failed freeze never fabricates a later end profile.
 }
 {Context blocked;configure(blocked,0x0900000001000020ULL);blocked.updateActive=true;const uint32_t at=UINT32_MAX-100;blocked.captureResult(at);blocked.serviceResult(at+29999);assert(blocked.resultPending);blocked.serviceResult(at+30000);assert(!blocked.resultPending&&!blocked.resultArena);}
 {Context blocked;configure(blocked,0x0900000001000021ULL);leaseBusy=true;blocked.captureResult(1000);blocked.serviceResult(15000);assert(blocked.resultPending);blocked.serviceResult(31000);leaseBusy=false;assert(!blocked.resultPending&&!blocked.resultArena);}
 {Context destroyed;configure(destroyed,0x0900000001000030ULL);destroyed.captureResult(1000);assert(outstanding()==1);}
 assert(outstanding()==0&&wrongDeletes==0);
 {Context destroyed;configure(destroyed,0x0900000001000031ULL);destroyed.captureResult(1000);destroyed.serviceResult(15000);assert(destroyed.resultSize&&outstanding()==1);}
 assert(outstanding()==0&&wrongDeletes==0&&LittleFS.files["/lg-result.bin"]->bytes==saved);
 {Context replaced;configure(replaced,0x0900000001000040ULL);replaced.captureResult(1000);configure(replaced,0x0900000001000041ULL);replaced.captureResult(1001);assert(outstanding()==1);replaced.releaseResult();}
 assert(outstanding()==0&&wrongDeletes==0);static_assert(sizeof(ArenaSettings)==392,"Cold profile savings changed");
 {Context pending;configure(pending,0x0900000001000042ULL);pending.commands.items[0].packet=Packet(TeamAssign,(2u<<8)|130).inSession(7);
  pending.captureResult(1000);assert(pending.resultTeamsKnown==2);pending.releaseResult();}
 {Context applied;configure(applied,0x0900000001000043ULL);applied.commands.items[0].packet=Packet(TeamAssign,(2u<<8)|129).inSession(7);
  applied.fleet.find(gunMac(1))->gun().adminRevision=2;applied.captureResult(1000);assert(applied.resultTeamsKnown==3);applied.releaseResult();}
 {Context stale;configure(stale,0x0900000001000044ULL);stale.commands.items[0].packet=Packet(TeamAssign,(2u<<8)|130).inSession(6);
  stale.captureResult(1000);assert(stale.resultTeamsKnown==3);stale.releaseResult();}
 assert(outstanding()==0&&wrongDeletes==0);
}
`;
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-Ilib/LaserGame','-o','.build/test_result_cache','-'],{input:cpp});execFileSync('.build/test_result_cache',[fixture]);
});
