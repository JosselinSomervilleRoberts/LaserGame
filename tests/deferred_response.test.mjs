import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('deferred HTTP replies wait for loop commit and preserve the real status',()=>{
  const response=readFileSync(new URL('../lib/LaserGame/deferred_response.h',import.meta.url),'utf8')
    .replace('#pragma once','').replace('#include <ESPAsyncWebServer.h>','').replace('#include "snapshot_response.h"','');
  const fixture=`
#include <cassert>
#include <cstdint>
#include <string>
#include <new>
using String=std::string;
struct Client{bool closed=false;void close(){closed=true;}};
struct AsyncWebServerRequest { int headers=0,status=0;String body;Client socket;Client* client(){return &socket;} };
struct{uint32_t heap=30000;uint32_t getFreeHeap(){return heap;}}ESP;
struct AsyncWebServerResponse {
  virtual ~AsyncWebServerResponse()=default;
  virtual bool _sourceValid() const {return false;}
  virtual bool _started() const {return false;}
  virtual bool _finished() const {return false;}
  virtual bool _failed() const {return false;}
  virtual void _respond(AsyncWebServerRequest*){}
  virtual size_t _ack(AsyncWebServerRequest*,size_t,uint32_t){return 0;}
};
int live=0;
namespace lasergame{
void boundApiClient(Client*){}
struct SnapshotResponse:AsyncWebServerResponse {
  int status=200;String body;bool finished=false;
  SnapshotResponse(size_t,const char*){++live;}
  ~SnapshotResponse(){--live;}
  bool valid()const{return true;}bool complete(){return true;}void setCode(int code){status=code;}
  size_t write(const uint8_t* bytes,size_t n){body.append(reinterpret_cast<const char*>(bytes),n);return n;}
  void _respond(AsyncWebServerRequest* r) override {++r->headers;r->status=status;r->body=body;}
  size_t _ack(AsyncWebServerRequest*,size_t bytes,uint32_t) override {finished=bytes>0;return bytes;}
  bool _finished() const override {return finished;}
};
}
${response}
int main(){
  for(int status:{200,409,503}){
    AsyncWebServerRequest request;
    {
      lasergame::DeferredApiResponse deferred;
      assert(deferred._sourceValid());deferred._respond(&request);
      for(int poll=0;poll<10;++poll)deferred._ack(&request,0,0);
      assert(request.headers==0&&!deferred._started()&&!deferred._finished());
      deferred.complete(status,"committed");
      assert(request.headers==1&&request.status==status&&request.body=="committed");
      deferred._respond(&request);assert(request.headers==1);
      deferred.complete(200,"duplicate");assert(live==1&&request.headers==1&&request.status==status);
      assert(deferred._ack(&request,12,0)==12&&deferred._finished());
    }
    assert(live==0);
  }
  {lasergame::DeferredApiResponse abandoned;}assert(live==0);
  {AsyncWebServerRequest request;lasergame::DeferredApiResponse low;low._respond(&request);ESP.heap=6512;
   low.complete(200,"committed");assert(request.socket.closed&&low._failed()&&live==0&&request.headers==0);}
}
`;
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});
  const binary=fileURLToPath(new URL('../.build/test_deferred_response',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-o',binary,'-'],{input:fixture});
  execFileSync(binary);
  const source=readFileSync(new URL('../lib/LaserGame/console.h',import.meta.url),'utf8');
  assert.match(source,/request->send\(response\)/);
  assert.match(source,/pendingHttpWrite\s*==\s*response\)\s*pendingHttpWrite\s*=\s*nullptr/);
  assert.match(source,/if\s*\(pendingHttpWrite\s*==\s*response\)\s*response->complete/);
});
