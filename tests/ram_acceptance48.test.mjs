import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

test('deferred HTTP field snapshots occupy no idle RAM and survive allocation failure and reentrant disconnect',()=>{
  const source=readFileSync('lib/LaserGame/console.h','utf8');
  function method(marker){const start=source.indexOf(marker);assert.ok(start>=0,marker);let depth=0;
    for(let end=source.indexOf('{',start);end<source.length;end++){if(source[end]==='{')depth++;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}assert.fail(marker);}
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_ram_http48','-'],{input:`
#include <cassert>
#include <cstring>
#include <string>
#include <vector>
#include <memory>
#include <functional>
#include <new>
#include <utility>
#include "local_api.h"
#define F(value) value
using String=std::string;
struct FormFields:lasergame::FormFields{
  static int live;FormFields(){++live;}FormFields(const FormFields& other):lasergame::FormFields(other){++live;}~FormFields(){--live;}
};int FormFields::live=0;
struct ApiResult{uint16_t status;String body;};
struct DeferredApiResponse{static int live;bool ready=false;uint16_t status=0;String body;
  DeferredApiResponse(){++live;}~DeferredApiResponse(){--live;}void complete(uint16_t code,const String& text){ready=true;status=code;body=text;}
};int DeferredApiResponse::live=0;
bool failFields=false,failResponse=false;
void* operator new(size_t bytes,const std::nothrow_t&)noexcept{
  if((failFields&&bytes==sizeof(FormFields))||(failResponse&&bytes==sizeof(DeferredApiResponse)))return nullptr;
  try{return ::operator new(bytes);}catch(...){return nullptr;}
}
struct Header{String text="1";String value()const{return text;}};
struct Param{String key,val;bool post=true,file=false;Param(const char* k,const char* v):key(k),val(v){}const String& name()const{return key;}const String& value()const{return val;}bool isPost()const{return post;}bool isFile()const{return file;}};
struct AsyncWebServerRequest{
  bool auth=true,intent=true;size_t length=100;Header header;std::vector<Param> fields;int status=0;String error;
  DeferredApiResponse* response=nullptr;std::function<void()> disconnectFn;
  ~AsyncWebServerRequest(){disconnect();}
  bool hasHeader(const char*)const{return intent;}Header* getHeader(const char*){return &header;}size_t contentLength()const{return length;}
  size_t params()const{return fields.size();}Param* getParam(size_t index){return &fields[index];}
  void onDisconnect(std::function<void()> callback){disconnectFn=callback;}
  void send(int code,const char*,const char* text){assert(!response);status=code;error=text;}
  void send(DeferredApiResponse* value){assert(value&&!response);response=value;}
  void disconnect(){if(disconnectFn){auto callback=disconnectFn;disconnectFn=nullptr;callback();}delete response;response=nullptr;}
};
struct{uint32_t heap=30000;uint32_t getFreeHeap()const{return heap;}}ESP;
struct Context{
  DeferredApiResponse* pendingHttpWrite=nullptr;std::unique_ptr<FormFields> pendingHttpFields;
  uint8_t pendingHttpRoute=0;bool httpWriteRunning=false;AsyncWebServerRequest* pendingBlobRequest=nullptr;
  unsigned writes=0;uint16_t outcome=202;String captured;std::function<void()> duringWrite;
  bool privateAuthorize(AsyncWebServerRequest* request){if(request->auth)return true;request->send(401,"","Denied");return false;}
  ApiResult apiError(uint16_t status,const char* text){return {status,text};}
  ApiResult apply(const FormFields& fields){++writes;assert(httpWriteRunning);assert(pendingHttpRoute==6?!pendingHttpFields:pendingHttpFields.get()==&fields);const char* id=fields.get("id");
    const char* digest=fields.get("md5");if(duringWrite)duringWrite();assert(pendingHttpRoute==6?!pendingHttpFields:pendingHttpFields.get()==&fields);captured=id?id:"";if(digest)assert(strlen(digest)==32);return {outcome,"committed"};}
  ApiResult homeAction(const FormFields& fields){return apply(fields);}
  ApiResult imageAction(const FormFields& fields){return apply(fields);}ApiResult chunkAction(const FormFields& fields){return apply(fields);}
  ApiResult reconcileAction(const FormFields& fields){return apply(fields);}ApiResult cancelRelayAction(const char*){++writes;return {outcome,"committed"};}
  ApiResult dispatchAction(const char* kind,const char* id,bool,const char* digest,const char* size){
    assert(kind&&!strcmp(kind,"gun")&&id&&!strcmp(id,"15")&&digest&&strlen(digest)==32&&size&&!strcmp(size,"4096"));
    ++writes;assert(!pendingHttpFields&&httpWriteRunning&&FormFields::live==1);if(duringWrite)duringWrite();
    assert(!pendingHttpFields&&!strcmp(id,"15")&&strlen(digest)==32);captured=id;return {outcome,"committed"};}
  ApiResult blobAction(){++writes;assert(!pendingHttpFields);return {outcome,"blob"};}
  ${method('void serviceHttpWrites()')}
  ${method('void httpImage(')}
};
static_assert(sizeof(FormFields)==sizeof(lasergame::FormFields),"Instrumentation changed field storage");
static_assert(sizeof(std::unique_ptr<FormFields>)==sizeof(void*),"Idle field owner contains inline payload");
void fill(AsyncWebServerRequest& r){r.fields={{"kind","gun"},{"id","15"},{"md5","0123456789abcdef0123456789abcdef"},{"size","4096"},{"recovery","1"}};}
int main(){
  {Context c;assert(!c.pendingHttpFields&&!c.pendingHttpWrite);}
  {Context c;AsyncWebServerRequest r;fill(r);r.auth=false;c.httpImage(&r,2);assert(r.status==401&&!c.pendingHttpFields&&!c.writes);}
  {Context c;AsyncWebServerRequest r;fill(r);r.length=257;c.httpImage(&r,2);assert(r.status==400&&!c.pendingHttpFields&&!c.writes);}
  {Context c;AsyncWebServerRequest r;fill(r);r.fields.push_back({"sixth","x"});c.httpImage(&r,2);assert(r.status==400&&!c.pendingHttpFields);}
  {Context c;AsyncWebServerRequest r;fill(r);ESP.heap=6512+sizeof(FormFields)+sizeof(DeferredApiResponse)-1;c.httpImage(&r,2);assert(r.status==503&&!c.pendingHttpFields&&!c.pendingHttpWrite&&!c.writes);ESP.heap=30000;}
  for(unsigned which=0;which<2;++which){Context c;AsyncWebServerRequest r;fill(r);failFields=which==0;failResponse=which==1;c.httpImage(&r,2);
    assert(r.status==503&&!c.pendingHttpFields&&!c.pendingHttpWrite&&!c.writes&&FormFields::live==0&&DeferredApiResponse::live==0);failFields=failResponse=false;}
  {Context c;AsyncWebServerRequest a,b;fill(a);fill(b);c.httpImage(&a,2);assert(a.response&&!a.response->ready&&c.pendingHttpFields&&FormFields::live==1);
    c.httpImage(&b,2);assert(b.status==503&&FormFields::live==1);a.fields[1].val="1";c.serviceHttpWrites();
    assert(c.writes==1&&c.captured=="15"&&a.response->ready&&a.response->status==202&&!c.pendingHttpFields&&!c.pendingHttpWrite&&!c.httpWriteRunning&&FormFields::live==0);c.serviceHttpWrites();assert(c.writes==1);}
  {Context c;AsyncWebServerRequest a;fill(a);c.httpImage(&a,2);a.disconnect();assert(!c.pendingHttpWrite&&!c.pendingHttpFields&&FormFields::live==0);c.serviceHttpWrites();assert(!c.writes);}
  {Context c;AsyncWebServerRequest a,b;fill(a);fill(b);c.httpImage(&a,2);
    c.duringWrite=[&](){a.disconnect();assert(!c.pendingHttpWrite&&c.httpWriteRunning&&!c.pendingHttpFields&&FormFields::live==1);c.httpImage(&b,2);assert(b.status==503&&!c.pendingHttpFields);};
    c.serviceHttpWrites();assert(c.writes==1&&c.captured=="15"&&!c.pendingHttpFields&&!c.httpWriteRunning&&FormFields::live==0&&DeferredApiResponse::live==0);}
  for(uint16_t status:{uint16_t(200),uint16_t(409),uint16_t(503)}){Context c;AsyncWebServerRequest a;fill(a);c.outcome=status;c.httpImage(&a,0);c.serviceHttpWrites();
    assert(a.response->status==status&&!c.pendingHttpFields&&!c.pendingHttpWrite&&c.writes==1);}
  {Context c;AsyncWebServerRequest a;c.pendingHttpRoute=3;c.pendingBlobRequest=&a;c.pendingHttpWrite=new(std::nothrow) DeferredApiResponse();a.response=c.pendingHttpWrite;
    c.serviceHttpWrites();assert(c.writes==1&&a.response->ready&&!c.pendingHttpFields&&!c.pendingHttpWrite&&!c.pendingBlobRequest);}
  {Context c;AsyncWebServerRequest a;c.pendingHttpRoute=0;c.pendingHttpWrite=new(std::nothrow) DeferredApiResponse();a.response=c.pendingHttpWrite;
    c.serviceHttpWrites();assert(!c.writes&&a.response->status==503&&!c.pendingHttpFields&&!c.pendingHttpWrite);}
  assert(FormFields::live==0&&DeferredApiResponse::live==0);
}
`});execFileSync('.build/test_ram_http48');
});
