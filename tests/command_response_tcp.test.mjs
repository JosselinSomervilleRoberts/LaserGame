import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
test('actual binary command replies retain every header/body byte on stalled and partial TCP writes',()=>{
  const console=readFileSync('lib/LaserGame/console.h','utf8'),start=console.indexOf('  class CommandAckContent'),end=console.indexOf('  class CommandResponse',start),ack=console.slice(start,end);
  assert.match(ack,/public RetainedResponse/);assert.match(ack,/const char\* directData/);
  const retained=readFileSync('lib/LaserGame/retained_response.h','utf8').replace('#pragma once','').replace('#include <ESPAsyncWebServer.h>','');
  mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_command_response_tcp','-'],{input:`
#include <cassert>
#include <cstring>
#include <string>
#include <algorithm>
#include "command_forward.h"
using String=std::string;using std::min;using namespace lasergame;
struct CommandResult{uint16_t status;AckCode code;uint32_t revision;};
uint32_t now=0;uint32_t millis(){return now;}
struct{uint32_t heap=14000;uint32_t getFreeHeap(){return heap;}}ESP;
enum{RESPONSE_SETUP,RESPONSE_HEADERS,RESPONSE_CONTENT,RESPONSE_WAIT_ACK,RESPONSE_END,RESPONSE_FAILED};
#define ASYNC_WRITE_FLAG_COPY 1
struct Client{size_t limit=0;bool closed=false;uint32_t idle=0;std::string wire;
 void setNoDelay(bool){}void setRxTimeout(uint32_t value){idle=value;}size_t space(){return 4096;}
 size_t write(const char* bytes,size_t count,uint8_t flags){assert(flags==1&&count<=ESP.heap-6512);count=std::min(count,limit);wire.append(bytes,count);return count;}void close(){closed=true;}};
struct AsyncWebServerRequest{Client socket;Client* client(){return &socket;}uint8_t version(){return 1;}};
struct AsyncWebServerResponse{int _code=200,_state=RESPONSE_SETUP;String _contentType;size_t _contentLength=0,_headLength=0,_sentLength=0,_writtenLength=0,_ackedLength=0;bool _sendContentLength=true,_chunked=false;
 virtual ~AsyncWebServerResponse()=default;virtual bool _sourceValid()const{return true;}virtual void _respond(AsyncWebServerRequest*){}virtual size_t _ack(AsyncWebServerRequest*,size_t,uint32_t){return 0;}
 void addHeader(const char*,const char*){}void _assembleHead(String& out,uint8_t){out="HTTP/1.1 "+std::to_string(_code)+"\\r\\nContent-Length: "+std::to_string(_contentLength)+"\\r\\n\\r\\n";}};
${retained}
struct Context{${ack}};
int main(){
 for(uint16_t status:{uint16_t(200),uint16_t(202),uint16_t(409),uint16_t(504)}){
  Context::CommandAckContent response;assert(response.valid()&&!response._sourceValid());
  const uint32_t requestId=0xf0fffffe,revision=0x80000001;response.prepare(requestId,{status,AckOk,revision});
  uint8_t expected[20];encodeAck48(expected,requestId,status,AckOk,revision);assert(expected[9]<=1);
  AsyncWebServerRequest request;response._respond(&request);assert(request.socket.wire.empty()&&request.socket.idle==15);
  size_t acked=0;for(unsigned step=0;step<2000&&response._state!=RESPONSE_END;++step){
   now+=3;ESP.heap=step%13==0?6512:step%3==0?7000:14000;request.socket.limit=step%5==0?0:step%3==0?1:11;
   const size_t length=request.socket.wire.size()-acked;acked+=length;response._ack(&request,length,0);
  }
  const std::string head="HTTP/1.1 "+std::to_string(status)+"\\r\\nContent-Length: 20\\r\\n\\r\\n";
  assert(response._state==RESPONSE_END&&!request.socket.closed&&response._sentLength==20);
  assert(request.socket.wire==head+std::string(reinterpret_cast<const char*>(expected),20));
  assert(controlRead32(reinterpret_cast<const uint8_t*>(request.socket.wire.data()+head.size()+16))==controlCrc(expected,16));
 }
 ESP.heap=14000;Context::CommandAckContent timeout;timeout.prepare(123,{200,AckOk,1});AsyncWebServerRequest stalled;now=0;timeout._respond(&stalled);now=15000;timeout._ack(&stalled,0,0);assert(stalled.socket.closed&&timeout._state==RESPONSE_FAILED&&stalled.socket.wire.empty());
}
`});execFileSync('.build/test_command_response_tcp');
});
