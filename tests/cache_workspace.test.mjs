import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const source=readFileSync('lib/LaserGame/image_cache.h','utf8');
function block(marker){const start=source.indexOf(marker);assert.ok(start>=0);let depth=0;for(let end=source.indexOf('{',start);end<source.length;++end){if(source[end]==='{')depth++;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}assert.fail(marker);}
test('actual cache workspace allocates once in the loop and releases on success, abort and failures',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_cache_workspace','-'],{input:`
#define F(value) value
#include <cassert>
#include <cstring>
#include <memory>
#include <new>
#include <string>
#include "local_api.h"
using namespace lasergame;using __FlashStringHelper=char;
bool failAllocation=false;
void* operator new[](std::size_t bytes,const std::nothrow_t&)noexcept{if(failAllocation)return nullptr;try{return ::operator new[](bytes);}catch(...){return nullptr;}}
struct String:std::string{using std::string::string;String(const std::string& text):std::string(text){}bool equalsIgnoreCase(const char* value)const{return *this==value;}};
struct{uint32_t heap=14000;uint32_t getFreeHeap(){return heap;}}ESP;
struct File{explicit operator bool()const{return true;}size_t write(const uint8_t*,size_t size){return size;}void close(){}};
struct{File open(const char*,const char*){return {};}bool exists(const String&){return false;}bool remove(const String&){return true;}bool rename(const String&,const String&){return true;}}LittleFS;
struct ImageMeta{uint32_t bytes=0;char md5[33]={};};
struct Cache{static constexpr size_t kMaxBinaryChunk=1024;bool mounted=true,receiving=false,initializing=false,cancelled=false;uint32_t scanAt=0,received=0,expected=0;unsigned opens=0;char role[8]={},digest[33]={},error[80]={};File file;std::unique_ptr<uint8_t[]> scratch;
 struct{void calculate(){}String toString(){return String("0123456789abcdef0123456789abcdef");}}hash;
 bool openUpload(){++opens;receiving=true;return true;}void setError(const char* text){strncpy(error,text,sizeof(error)-1);}
 static bool kindValid(const char* value){return value&&(!strcmp(value,"gun")||!strcmp(value,"target"));}static String path(const char* kind){return String("/lg-")+kind+".bin";}
 ${block('bool start(').replace('uint32_t(&_FS_start)','0')}
 ${block('bool finish(')}
 ${block('void cancel(')}
 ${block('bool fail(')}
};
int main(){const char* md5="0123456789abcdef0123456789abcdef";
 {Cache c;assert(!c.scratch&&c.start("gun","4096",md5)&&c.scratch&&c.opens==1);auto* p=c.scratch.get();assert(!c.start("target","4096",md5)&&c.scratch.get()==p&&c.receiving);c.received=4096;assert(c.finish()&&!c.scratch&&!c.receiving);}
 {Cache c;assert(c.start("target","4096",md5));c.cancel();assert(!c.scratch&&!c.receiving&&!c.initializing);}
 {Cache c;assert(c.start("gun","4096",md5));assert(!c.finish()&&!c.scratch&&!c.receiving);}
 {Cache c;ESP.heap=9023;assert(!c.start("gun","4096",md5)&&!c.scratch&&!c.opens);ESP.heap=14000;}
 {Cache c;failAllocation=true;assert(!c.start("gun","4096",md5)&&!c.scratch&&!c.opens);failAllocation=false;}
 {Cache c;c.mounted=false;assert(c.start("gun","4096",md5)&&c.initializing&&c.scratch);c.fail("failed");assert(!c.initializing&&!c.scratch);}
}
`});
  execFileSync('.build/test_cache_workspace');
  assert.match(source,/scratch\.reset\(new\(std::nothrow\)/);
});
