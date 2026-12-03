import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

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
  const root=fileURLToPath(new URL('../lib/LaserGame/',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-I'+root,'-o',binary,'-'],{input:fixture});
  execFileSync(binary);
}
const cache=readFileSync(new URL('../lib/LaserGame/image_cache.h',import.meta.url),'utf8');
const console=readFileSync(new URL('../lib/LaserGame/console.h',import.meta.url),'utf8');

test('actual binary cache validates bounds, ordered offsets and image magic before writing',()=>{
  compile('test_binary_cache',`
#include <cassert>
#define F(value) value
#include <cstdint>
#include <cstring>
#include <vector>
#include "local_api.h"
#include "power_policy.h"
using namespace lasergame;
struct File{int writes=0;bool broken=false;std::vector<uint8_t> bytes;size_t write(const uint8_t* p,size_t n){++writes;if(broken)return n-1;bytes.insert(bytes.end(),p,p+n);return n;}void close(){}};
struct Hash{std::vector<uint8_t> bytes;void add(const uint8_t* p,size_t n){bytes.insert(bytes.end(),p,p+n);}};
struct Cache{static constexpr size_t kMaxBinaryChunk=1024;bool receiving=true;uint32_t received=0,expected=4096;const char* error="";File file;Hash hash;
 bool fail(const char* why){error=why;receiving=false;return false;}
 ${block(cache,'bool chunk(')}
 ${block(cache,'bool chunkBytes(')}
};
int main(){
 uint8_t data[1025];memset(data,233,sizeof(data));
 {Cache c;assert(c.chunkBytes(0,data,1024));assert(c.received==1024&&c.file.writes==1&&c.hash.bytes.size()==1024);assert(c.chunkBytes(1024,data,3));assert(c.received==1027);assert(!c.chunkBytes(1024,data,3)&&c.file.writes==2);}
 {Cache c;assert(!c.chunkBytes(0,data,1025)&&c.file.writes==0);}
 {Cache c;assert(!c.chunkBytes(0,data,0)&&c.file.writes==0);}
 {Cache c;assert(!c.chunkBytes(0,nullptr,1)&&c.file.writes==0);}
 {Cache c;c.expected=10;assert(!c.chunkBytes(0,data,11)&&c.file.writes==0);}
 {Cache c;c.received=UINT32_MAX;c.expected=4096;assert(!c.chunkBytes(UINT32_MAX,data,1)&&c.file.writes==0);}
 {Cache c;data[0]=0;assert(!c.chunkBytes(0,data,1)&&c.file.writes==0);data[0]=233;}
 {Cache c;c.file.broken=true;assert(!c.chunkBytes(0,data,100)&&c.received==0&&c.hash.bytes.empty());}
 {Cache c;assert(c.chunk("0","e900"));assert(c.received==2&&c.file.bytes[0]==233&&c.file.bytes[1]==0);assert(c.chunk("2","abcd"));assert(c.received==4);}
 {Cache c;assert(!c.chunk("0","e9zz")&&c.file.writes==0);}
 {Cache c;assert(!c.chunk("4294967296","e9")&&c.file.writes==0);}
}
`);
});

test('actual blob handlers copy once, defer flash writes and cancel safely on disconnect',()=>{
  const methods=['bool blobHeaders(','void httpBlobBody(','void httpBlob(','ApiResult blobAction(','void serviceHttpWrites('].map(m=>block(console,m)).join('\n');
  const body=block(console,'void httpBlobBody(');
  assert.doesNotMatch(body,/file\.write|hash\.|EEPROM|malloc|new /);
  compile('test_blob_handlers',`
#include <cassert>
#define F(value) value
#include <cstdint>
#include <cstring>
#include <string>
#include <map>
#include <vector>
#include <functional>
#include <memory>
#include "local_api.h"
#include "power_policy.h"
using namespace lasergame;
#define LASERGAME_PASSWORD "test-password"
struct String:std::string{using std::string::string;String(const std::string& s):std::string(s){}String(uint32_t n):std::string(std::to_string(n)){}};
struct ApiResult{uint16_t status;String body;};
struct DeferredApiResponse{bool ready=false;uint16_t status=0;String body;void complete(uint16_t s,const String& b){ready=true;status=s;body=b;}};
struct Header{String text;String value(){return text;}};
struct AsyncWebServerRequest{
 struct Client{void setNoDelay(bool){}void setRxTimeout(uint32_t){}}socket;Client* client(){return &socket;}
 size_t length=1024;String type="application/octet-stream";bool auth=true,allowed=true;int status=0;
 std::map<std::string,Header> headers;std::function<void()> disconnectFn;DeferredApiResponse* response=nullptr;
 AsyncWebServerRequest(){headers["X-LaserGame-Control"].text="1";headers["X-LaserGame-Offset"].text="0";}
 ~AsyncWebServerRequest(){disconnect();}
 size_t contentLength(){return length;}String contentType(){return type;}
 bool hasHeader(const char* key){return headers.count(key);}Header* getHeader(const char* key){return &headers.at(key);}
 bool authenticate(const char*,const char*){return auth;}
 void onDisconnect(std::function<void()> fn){disconnectFn=fn;}
 void send(int code,const char*,const char*){status=code;}
 void send(DeferredApiResponse* value){response=value;}
 void disconnect(){if(disconnectFn){auto fn=disconnectFn;disconnectFn=nullptr;fn();}delete response;response=nullptr;}
};
struct ImageCache{static constexpr size_t kMaxBinaryChunk=1024;};
struct Cache{
 bool receiving=true;uint8_t workspace[1024]={};uint8_t* chunkWorkspace(){return workspace;}
 uint32_t received=0;int writes=0;const char* error="";std::vector<uint8_t> bytes;std::function<void()> onWrite;
 bool chunkBytes(uint32_t at,const uint8_t* data,size_t n){assert(at==received);++writes;if(onWrite)onWrite();bytes.assign(data,data+n);received+=n;return true;}
};
struct Context{
 bool teamSetup=false;int setupChecks=0;bool setupBusy43(){++setupChecks;return teamSetup;}
 DeferredApiResponse* pendingHttpWrite=nullptr;std::unique_ptr<FormFields> pendingHttpFields;uint8_t pendingHttpRoute=0;bool httpWriteRunning=false;
 AsyncWebServerRequest* pendingBlobRequest=nullptr;uint8_t* pendingBlobBytes=nullptr;uint32_t pendingBlobOffset=0;size_t pendingBlobSize=0,pendingBlobUsed=0;bool pendingBlobValid=false;
 uint8_t selfId=9;struct{uint8_t id=9;}role;struct{bool anyPlaying(uint32_t){return false;}}fleet;Cache cache;
 bool privateAuthorize(AsyncWebServerRequest* r){if(!r->auth||!r->allowed){r->send(r->auth?403:401,"","");return false;}return true;}
 bool relayBusy(){return false;}static uint32_t millis(){return 100;}
 ApiResult apiError(uint16_t s,const char* b){return {s,b};}
 ApiResult homeAction(const FormFields&){return {202,"{}"};}
 ApiResult imageAction(const FormFields&){return {200,"{}"};}ApiResult chunkAction(const FormFields&){return {200,"{}"};}ApiResult dispatchAction(const char*,const char*,bool,const char*,const char*){return {202,"{}"};}ApiResult reconcileAction(const FormFields&){return {200,"{}"};}ApiResult cancelRelayAction(const char*){return {200,"{}"};}
 ${methods}
};
int main(){
 uint8_t data[1024],other[1024];memset(data,233,sizeof(data));memset(other,7,sizeof(other));
 {Context c;AsyncWebServerRequest r;c.teamSetup=true;c.httpBlobBody(&r,data,1024,0,1024);c.httpBlob(&r);assert(r.status==409&&c.setupChecks==1&&!r.response&&c.cache.writes==0);c.serviceHttpWrites();assert(c.cache.writes==0);r.disconnect();assert(!c.pendingBlobRequest);}
 {Context c;AsyncWebServerRequest r;c.httpBlobBody(&r,data,300,0,1024);c.httpBlobBody(&r,data+300,724,300,1024);assert(c.cache.writes==0);c.httpBlob(&r);assert(r.response&&!r.response->ready&&c.cache.writes==0);c.serviceHttpWrites();assert(c.cache.writes==1&&c.cache.received==1024&&c.cache.bytes.front()==233);assert(r.response->ready&&r.response->status==200&&!c.pendingBlobRequest&&!c.pendingHttpWrite);c.serviceHttpWrites();assert(c.cache.writes==1);}
 {Context c;AsyncWebServerRequest r;c.httpBlobBody(&r,data,1024,0,1024);r.disconnect();c.serviceHttpWrites();assert(c.cache.writes==0&&!c.pendingBlobRequest);}
 {Context c;AsyncWebServerRequest r;c.httpBlobBody(&r,data,1024,0,1024);c.httpBlob(&r);r.disconnect();c.serviceHttpWrites();assert(c.cache.writes==0&&!c.pendingHttpWrite&&!c.pendingBlobRequest);}
 {Context c;AsyncWebServerRequest a,b;c.httpBlobBody(&a,data,1024,0,1024);c.httpBlobBody(&b,other,1024,0,1024);c.httpBlob(&b);assert(b.status==503&&c.pendingBlobBytes[0]==233);a.disconnect();c.httpBlobBody(&b,other,1024,0,1024);assert(c.pendingBlobRequest==&b);}
 {Context c;AsyncWebServerRequest a,b;c.httpBlobBody(&a,data,1024,0,1024);c.httpBlob(&a);c.cache.onWrite=[&](){a.disconnect();c.httpBlobBody(&b,other,1024,0,1024);assert(!c.pendingBlobRequest&&c.httpWriteRunning);};c.serviceHttpWrites();assert(c.cache.bytes.front()==233&&c.cache.writes==1&&!c.pendingHttpWrite&&!c.httpWriteRunning);}
 {Context c;AsyncWebServerRequest r;c.httpBlobBody(&r,data,512,0,1024);c.httpBlobBody(&r,data,512,0,1024);c.httpBlob(&r);assert(r.status==400&&c.cache.writes==0&&!c.pendingBlobRequest);}
 {Context c;AsyncWebServerRequest r;c.httpBlobBody(&r,data,512,0,1024);c.httpBlob(&r);assert(r.status==400&&!c.pendingBlobRequest);}
 {Context c;AsyncWebServerRequest r;r.auth=false;c.httpBlobBody(&r,data,1024,0,1024);c.httpBlob(&r);assert(r.status==401&&!c.pendingBlobRequest);}
 {Context c;AsyncWebServerRequest r;r.allowed=false;c.httpBlobBody(&r,data,1024,0,1024);c.httpBlob(&r);assert(r.status==403&&!c.pendingBlobRequest);}
 for(int invalid=0;invalid<4;++invalid){Context c;AsyncWebServerRequest r;if(invalid==0)r.length=1025;if(invalid==1)r.type="text/plain";if(invalid==2)r.headers["X-LaserGame-Control"].text="0";if(invalid==3)r.headers["X-LaserGame-Offset"].text="4294967296";c.httpBlobBody(&r,data,1024,0,r.length);c.httpBlob(&r);assert(r.status==400&&!c.pendingBlobRequest&&c.cache.writes==0);}
}
`);
  assert.match(console,/if\s*\(cache\.busy\(\)\)\s*return apiError\(503/);
  assert.match(console,/if\s*\(cache\.busy\(\)\)\s*\{\s*request->send\(503/);
  assert.match(console,/"\/api\/blob",\s*HTTP_POST/);
});
