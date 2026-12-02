import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const source=readFileSync('lib/LaserGame/image_cache.h','utf8');
function block(marker){const start=source.indexOf(marker);let depth=0;assert.ok(start>=0);for(let end=source.indexOf('{',start);end<source.length;end++){if(source[end]==='{')depth++;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}assert.fail();}
test('cache replacement retains old verified images on interrupted copy and never pairs new bytes with old metadata',()=>{
  mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-o','.build/test_cache_replacement','-'],{input:`
#include <cassert>
#include <cstdint>
#include <cstring>
#include <map>
#include <vector>
#include <string>
#define F(value) value
struct String:std::string{using std::string::string;String(const std::string& value):std::string(value){}bool equalsIgnoreCase(const char* text)const{return *this==text;}};
std::map<std::string,std::vector<uint8_t>> files;bool badMeta=false,badRemove=false,badImageRename=false,badMetaRename=false;
struct File{std::string path;explicit operator bool()const{return files.count(path);}size_t write(const uint8_t* data,size_t size){if(badMeta&&path=="/lg-upload.meta.tmp")return size-1;files[path].assign(data,data+size);return size;}void close(){}};
struct FSInfo{uint32_t totalBytes=2000000,usedBytes=10000;};
struct{bool info(FSInfo&){return true;}bool exists(const String& path){return files.count(path);}bool remove(const String& path){if(badRemove&&path=="/lg-gun.bin.meta")return false;files.erase(path);return true;}
 File open(const String& path,const char*){files[path]={};return {path};}
 bool rename(const String& from,const String& to){if((badImageRename&&from=="/lg-upload.tmp")||(badMetaRename&&from=="/lg-upload.meta.tmp"))return false;files[to]=files[from];files.erase(from);return true;}}LittleFS;
struct ImageMeta{uint32_t bytes=0;char md5[33]={};};
struct Cache{bool receiving=false,initializing=false,cancelled=false,mounted=true;uint32_t received=4096,expected=4096;char role[8]="gun",digest[33]="bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";const char* error="";File file;
 struct{void reset(){}}scratch;
 struct{void begin(){}void calculate(){}String toString(){return String("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");}}hash;
 static String path(const char* kind){return String("/lg-")+kind+".bin";}
 bool fail(const char* text){error=text;receiving=false;return false;}
 ${block('bool openUpload(')}
 ${block('bool finish(')}
 ${block('void cancel(')}
};
void reset(){files.clear();files["/lg-gun.bin"]={1,2,3};files["/lg-gun.bin.meta"]={4,5,6};badMeta=badRemove=badImageRename=badMetaRename=false;}
int main(){reset();Cache c;assert(c.openUpload());assert(files["/lg-gun.bin"]==std::vector<uint8_t>({1,2,3})&&files["/lg-gun.bin.meta"]==std::vector<uint8_t>({4,5,6}));c.cancel();assert(files.count("/lg-gun.bin.meta")&&!files.count("/lg-upload.tmp"));
 for(int failure=0;failure<4;failure++){reset();Cache x;assert(x.openUpload());files["/lg-upload.tmp"]={7,8,9};badMeta=failure==0;badRemove=failure==1;badImageRename=failure==2;badMetaRename=failure==3;assert(!x.finish());if(failure<2){assert(files["/lg-gun.bin"]==std::vector<uint8_t>({1,2,3})&&files["/lg-gun.bin.meta"]==std::vector<uint8_t>({4,5,6}));}else assert(!files.count("/lg-gun.bin.meta"));}
 reset();Cache good;assert(good.openUpload());files["/lg-upload.tmp"]={7,8,9};assert(good.finish());assert(files["/lg-gun.bin"]==std::vector<uint8_t>({7,8,9}));assert(files["/lg-gun.bin.meta"].size()==sizeof(ImageMeta));assert(!files.count("/lg-upload.meta.tmp"));}
`});execFileSync('.build/test_cache_replacement');
});
