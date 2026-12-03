import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

const source=readFileSync(new URL('../lib/LaserGame/console.h',import.meta.url),'utf8');
function block(marker){const start=source.indexOf(marker);assert.ok(start>=0);const brace=source.indexOf('{',start);let depth=0;
  for(let end=brace;end<source.length;++end){if(source[end]==='{')++depth;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}assert.fail('Unclosed function');}
test('actual home status handler budgets stalled copies and releases failed responses without weakening the reserve',()=>{
  mkdirSync('.build',{recursive:true});const out='.build/test_home_status_memory';
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-Ilib/LaserGame','-o',out,'-'],{input:`
#include <cassert>
#include <string>
#include <vector>
#include <new>
#include "local_api.h"
using namespace lasergame;
#define F(text) text
using String=std::string;
struct {uint32_t heap=18000;uint32_t getFreeHeap(){return heap;}} ESP;
struct SnapshotResponse{
 size_t capacity;bool good=true;static bool fail;
 explicit SnapshotResponse(size_t n):capacity(n){ESP.heap-=n+200;good=!fail;}
 ~SnapshotResponse(){ESP.heap+=capacity+200;}
 bool valid(){return good;}size_t write(const uint8_t*,size_t n){return n;}bool complete(){return good;}
};bool SnapshotResponse::fail=false;
struct Param{String text="123";String value(){return text;}};
struct AsyncWebServerRequest{
 bool auth=true,parameter=true;Param param;int status=0;SnapshotResponse* response=nullptr;
 ~AsyncWebServerRequest(){delete response;}
 bool hasParam(const char*){return parameter;}Param* getParam(const char*){return &param;}
 void send(int code,const char*,const char*){status=code;}void send(SnapshotResponse* r){response=r;status=200;}
};
struct Context{
 uint32_t httpReplies=0;size_t bodySize=300;
 bool privateAuthorize(AsyncWebServerRequest* r){if(!r->auth)r->status=401;return r->auth;}
 String homeSnapshot(uint32_t token){assert(token==123);return String(bodySize,'x');}
 ${block('void httpHomeStatus(')}
};
int main(){
 Context context;
 {std::vector<AsyncWebServerRequest> requests(48);unsigned accepted=0,rejected=0;
  for(auto& request:requests){context.httpHomeStatus(&request);if(request.status==200)++accepted;else{assert(request.status==503);++rejected;}assert(ESP.heap>=6000);}
  assert(accepted&&rejected&&context.httpReplies==accepted);
 }assert(ESP.heap==18000);
 {AsyncWebServerRequest request;request.auth=false;context.httpHomeStatus(&request);assert(request.status==401&&!request.response);}
 {AsyncWebServerRequest request;request.parameter=false;context.httpHomeStatus(&request);assert(request.status==400&&!request.response);}
 {AsyncWebServerRequest request;request.param.text="123abc";context.httpHomeStatus(&request);assert(request.status==400&&!request.response);}
 {AsyncWebServerRequest request;context.bodySize=513;context.httpHomeStatus(&request);assert(request.status==503&&!request.response);context.bodySize=300;}
 {AsyncWebServerRequest request;SnapshotResponse::fail=true;context.httpHomeStatus(&request);assert(request.status==503&&!request.response&&ESP.heap==18000);}
 assert(ESP.heap==18000);
}
`});execFileSync(out);
});
