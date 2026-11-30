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
#include "game_descriptor42.h"
#include "team_setup43.h"
using namespace lasergame;using std::min;
struct File {
 std::vector<uint8_t> bytes;size_t at=0;bool shortRead=false;size_t largest=0;
 explicit operator bool()const{return !bytes.empty();}size_t size()const{return bytes.size();}
 bool seek(size_t offset){if(offset>bytes.size())return false;at=offset;return true;}
 size_t read(uint8_t* out,size_t size){largest=std::max(largest,size);size=std::min(size,bytes.size()-at);if(shortRead&&size)size--;memcpy(out,bytes.data()+at,size);at+=size;return size;}
};
struct Context{${block('  static bool validResult42(')}};
void seal(File& f){profileWrite32(f.bytes.data()+f.size()-4,profileCrc41(f.bytes.data(),f.size()-4));}
int main(int argc,char** argv){assert(argc==2);std::ifstream input(argv[1]);std::string hex,part;while(input>>part)hex+=part;File original;for(size_t i=0;i<hex.size();i+=2)original.bytes.push_back(std::stoul(hex.substr(i,2),nullptr,16));
 assert(original.size()==4994&&Context::validResult42(original));assert(original.at==0&&original.largest<=512);
 {File bad=original;bad.bytes.back()^=1;assert(!Context::validResult42(bad));}
 {File bad=original;bad.shortRead=true;assert(!Context::validResult42(bad));}
 {File bad=original;bad.bytes.pop_back();assert(!Context::validResult42(bad));}
 {File bad=original;bad.bytes.push_back(0);assert(!Context::validResult42(bad));}
 for(const auto field:std::vector<std::pair<size_t,uint8_t>>{{143,1},{148,1},{6,41},{149,33},{151,1},{142,2}}){File bad=original;bad.bytes[field.first]=field.second;seal(bad);assert(!Context::validResult42(bad));}
 {File bad=original;memset(bad.bytes.data()+152,0,8);seal(bad);assert(!Context::validResult42(bad));}
 {File bad=original;bad.bytes[bad.size()-252+168+8]=0;bad.bytes[bad.size()-252+168+9]=0;seal(bad);assert(!Context::validResult42(bad));}
}
`;
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-Ilib/LaserGame','-o','.build/test_result_snapshot','-'],{input:cpp});execFileSync('.build/test_result_snapshot',[fixture]);
});
test('actual result cache freezes end settings, settles once, writes bounded chunks and preserves the previous commit on interruption',()=>{
  mkdirSync('.build',{recursive:true});const fixture=new URL('./fixtures/monitor-v4-40-score-fresh-ended.hex',import.meta.url).pathname;
  const fields=source.slice(source.indexOf('  ArenaSettings resultArena42;'),source.indexOf('  void releaseResult42()'));
  const cpp=`
#define F(value) value
#include <algorithm>
#include <cassert>
#include <cstdint>
#include <cstring>
#include <fstream>
#include <map>
#include <memory>
#include <new>
#include <string>
#include <vector>
#include "game_descriptor42.h"
#include "team_setup43.h"
using namespace lasergame;using std::min;
struct Print{virtual ~Print(){};virtual size_t write(uint8_t)=0;virtual size_t write(const uint8_t*,size_t)=0;};
struct Node{std::vector<uint8_t> bytes;};
size_t biggestWrite=0,writes=0;bool failWrite=false;
struct File{std::shared_ptr<Node> node;size_t at=0;explicit operator bool()const{return bool(node);}size_t size()const{return node?node->bytes.size():0;}void close(){node.reset();at=0;}bool seek(size_t offset){if(!node||offset>size())return false;at=offset;return true;}
 size_t read(uint8_t* out,size_t count){if(!node)return 0;count=min(count,size()-at);memcpy(out,node->bytes.data()+at,count);at+=count;return count;}
 size_t write(const uint8_t* data,size_t count){if(!node)return 0;++writes;biggestWrite=std::max(biggestWrite,count);if(failWrite&&count)count--;node->bytes.insert(node->bytes.end(),data,data+count);at+=count;return count;}
};
struct FSInfo{size_t totalBytes=100000,usedBytes=0;};
struct FS{std::map<std::string,std::shared_ptr<Node>> files;bool failRename=false;
 bool info(FSInfo& out){out.usedBytes=0;for(const auto& entry:files)out.usedBytes+=entry.second->bytes.size();return true;}
 File open(const char* path,const char* mode){const std::string key(path);if(mode[0]=='w')files[key]=std::make_shared<Node>();File f;auto i=files.find(key);if(i!=files.end())f.node=i->second;return f;}
 bool rename(const char* from,const char* to){if(failRename||!files.count(from))return false;files[to]=files[from];files.erase(from);return true;}
}LittleFS;
struct{size_t heap=30000;size_t getFreeHeap()const{return heap;}}ESP;
struct Device{bool hasStatus=true;uint32_t status=1u<<13;};struct Fleet{Device d;const Device* find(const Mac&)const{return &d;}};
std::vector<uint8_t> base;
struct Context{
 ArenaSettings arena;GameDescriptor42 descriptor42;Fleet fleet;struct{bool mounted=true;bool busy()const{return false;}}cache;
 void* pendingHttpWrite=nullptr;void* pendingBlobRequest=nullptr;bool httpWriteRunning=false;bool relayBusy()const{return false;}
 ${block('  class ResultPrint42:')};
 ${fields}
 void setResultError43(const char* value){resultError42=value;}
 ${block('  void releaseResult42()')}
 ${block('  static bool validResult42(')}
 size_t monitorCapacity()const{return base.size();}
 bool writeMonitor(Print& out,const ArenaSettings* profile,const GameDescriptor42* descriptor,const uint8_t*,uint16_t)const{
   std::vector<uint8_t> b=base;uint8_t encoded[248];profile->encode(encoded);memcpy(b.data()+b.size()-252,encoded,248);profileWrite32(b.data()+144,profile->rulesRevision());profileWrite32(b.data()+152,uint32_t(descriptor->id));profileWrite32(b.data()+156,uint32_t(descriptor->id>>32));profileWrite16(b.data()+20,descriptor->match);profileWrite16(b.data()+160,descriptor->participants);b[142]=descriptor->mode;b[143]=3;b[148]=3;b[151]=(b[151]&~uint8_t(3))|1|(descriptor->allTeams?2:0);profileWrite32(b.data()+b.size()-4,profileCrc41(b.data(),b.size()-4));return out.write(b.data(),b.size())==b.size();
 }
 ${block('  void captureResult42(')}
 ${block('  void serviceResult42(')}
};
void configure(Context& c,uint64_t id){c.descriptor42.id=id;c.descriptor42.match=7;c.descriptor42.participants=3;c.descriptor42.mode=0;c.descriptor42.ended=true;c.descriptor42.allTeams=true;}
int main(int argc,char** argv){assert(argc==2);std::ifstream input(argv[1]);std::string hex,part;while(input>>part)hex+=part;for(size_t i=0;i<hex.size();i+=2)base.push_back(std::stoul(hex.substr(i,2),nullptr,16));
 Context legacy;configure(legacy,0x0900000001000001ULL);legacy.descriptor42.allTeams=false;legacy.captureResult42(1000);assert(!legacy.resultPending42&&writes==0);
 Context c;configure(c,0x0900000001000001ULL);c.captureResult42(1000);assert(c.resultPending42);assert(c.arena.setPlayerName(1,"CHANGED"));c.serviceResult42(2999);assert(writes==0);
 for(uint32_t now=3000;c.resultPending42&&now<3100;++now)c.serviceResult42(now);assert(!c.resultPending42&&writes==10&&biggestWrite<=512);File committed=LittleFS.open("/lg-result.bin","r");assert(Context::validResult42(committed));auto saved=committed.node->bytes;
 ArenaSettings profile;assert(profile.decode(saved.data()+saved.size()-252,248));assert(!strcmp(profile.playerName(1),"MICHAEL"));c.captureResult42(5000);c.serviceResult42(9000);assert(writes==10);
 Context reboot;configure(reboot,0x0900000001000001ULL);reboot.serviceResult42(10000);assert(writes==10&&!reboot.resultPending42);
 Context unavailable;configure(unavailable,0x0900000001000002ULL);unavailable.cache.mounted=false;unavailable.captureResult42(1000);unavailable.serviceResult42(3000);assert(!unavailable.resultPending42&&writes==10&&LittleFS.files["/lg-result.bin"]->bytes==saved);
 Context interrupted;configure(interrupted,0x0900000001000002ULL);interrupted.captureResult42(1000);failWrite=true;interrupted.serviceResult42(3000);failWrite=false;assert(!interrupted.resultPending42&&LittleFS.files["/lg-result.bin"]->bytes==saved);
 Context renameFailure;configure(renameFailure,0x0900000001000003ULL);renameFailure.captureResult42(1000);LittleFS.failRename=true;for(uint32_t now=3000;renameFailure.resultPending42&&now<3100;++now)renameFailure.serviceResult42(now);LittleFS.failRename=false;assert(!renameFailure.resultPending42&&LittleFS.files["/lg-result.bin"]->bytes==saved);
}
`;
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-Ilib/LaserGame','-o','.build/test_result_cache','-'],{input:cpp});execFileSync('.build/test_result_cache',[fixture]);
});
