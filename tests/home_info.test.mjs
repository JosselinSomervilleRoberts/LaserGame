import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

const source=readFileSync('lib/LaserGame/console.h','utf8');
function block(marker){const start=source.indexOf(marker);assert.ok(start>=0);let depth=0,quote='';
  for(let end=source.indexOf('{',start);end<source.length;++end){const c=source[end];if(quote){if(c==='\\'){++end;continue;}if(c===quote)quote='';continue;}if(c==='"'||c==="'"){quote=c;continue;}if(c==='{')++depth;if(c==='}'&&!--depth)return source.slice(start,end+1);}assert.fail(marker);}
test('Main update identity remains under512 bytes with full scope/image/RAM proof and no cache transport',()=>{
  mkdirSync('.build',{recursive:true});const path='.build/test_home_info';
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-Ilib/LaserGame','-o',path,'-'],{input:`
#include <cassert>
#include <iostream>
#include <string>
#include <type_traits>
#include "home_ota.h"
#include "main_role.h"
#define F(value) value
using namespace lasergame;
struct String:std::string{using std::string::string;String(const std::string& value):std::string(value){}template<class T,typename std::enable_if<std::is_integral<T>::value,int>::type=0>String(T value):std::string(std::to_string(value)){}};
struct {uint32_t getFreeHeap()const{return 65000;}uint32_t getMaxFreeBlockSize()const{return 64000;}}ESP;
uint32_t lastFlashResult(){return 0xffffff;}
struct Context{
 MainRole role;HomeOtaJobs homeJobs;uint8_t selfId=15;bool storageMounted=true,homeJournalValid=true,mainReady=true;
 String runningManifest()const{return String("{\\"size\\":900000,\\"md5\\":\\"0123456789abcdef0123456789abcdef\\"}");}
 size_t monitorCapacity()const{return 5910;}
 ${block('String updateInfo(')}
};
int main(){Context c;c.role.id=15;c.role.generation=UINT32_MAX;std::cout<<c.updateInfo()<<'\\n'<<c.updateInfo(true);}
`});
  const [normal,compat]=execFileSync(path,{encoding:'utf8'}).split('\n'),data=JSON.parse(normal),old=JSON.parse(compat);
  assert.ok(normal.length<=512&&compat.length<=512);assert.equal(data.mainPlayer,15);assert.equal(data.mainTerm,0xffffffff);assert.equal(data.lastFlashToken,0xffffff);
  assert.equal(data.homeOtaV1,true);assert.equal(data.storageReady,true);assert.equal(data.busy,false);assert.equal(data.device.id,15);
  assert.deepEqual(data.memory,{heap:65000,maxBlock:64000,monitorBytes:5910});assert.equal(data.runningImage.size,900000);
  assert.equal('cache' in data,false);assert.equal('relay' in data,false);assert.deepEqual(old.relay,{token:0,state:0,sent:0,bytes:0,error:''});
  assert.doesNotMatch(source,/ImageCache|RelayImageResponse|LittleFS\.format/);
});
