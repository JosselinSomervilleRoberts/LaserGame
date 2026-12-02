import {test} from 'node:test';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
test('TCP wrapper copies queued data and does not repeat it when tcp_output fails after enqueue',()=>{
  const source=readFileSync('lib/LaserGame/tcp_write_copy.cpp','utf8').replace('#include <ESPAsyncTCP.h>','');
  mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-o','.build/test_tcp_copy','-'],{input:`
#include <cassert>
#include <cstddef>
#include <cstdint>
#include <string>
#include <algorithm>
#define ASYNC_WRITE_FLAG_COPY 1
struct AsyncClient{std::string queued;size_t limit=3;unsigned sends=0;size_t add(const char* p,size_t n,uint8_t flags){assert(flags&1);n=std::min(n,limit);queued.append(p,n);return n;}bool send(){++sends;return false;}};
${source}
int main(){AsyncClient client;char bytes[]="abcdef";assert(__wrap__ZN11AsyncClient5writeEPKcjh(&client,bytes,6,0)==3);bytes[0]='X';assert(client.queued=="abc"&&client.sends==1);assert(__wrap__ZN11AsyncClient5writeEPKcjh(&client,bytes+3,3,0)==3);assert(client.queued=="abcdef"&&client.sends==2);client.limit=0;assert(__wrap__ZN11AsyncClient5writeEPKcjh(&client,bytes,6,0)==0&&client.sends==2);}
`});execFileSync('.build/test_tcp_copy');
});
test('image response retains headers/body on zero and partial TCP writes, counts accepted bytes and times out safely',()=>{
  const source=readFileSync('lib/LaserGame/retained_response.h','utf8').replace('#pragma once','').replace('#include <ESPAsyncWebServer.h>','').replace(' private:\n  String head;',' public:\n  String head;');
  mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_retained_response','-'],{input:`
#include <cassert>
#include <stdint.h>
#include <cstring>
#include <string>
#include <algorithm>
using String=std::string;
uint32_t now=0;uint32_t millis(){return now;}
struct{uint32_t heap=14000;uint32_t getFreeHeap(){return heap;}}ESP;
enum{RESPONSE_SETUP,RESPONSE_HEADERS,RESPONSE_CONTENT,RESPONSE_WAIT_ACK,RESPONSE_END,RESPONSE_FAILED};
#define ASYNC_WRITE_FLAG_COPY 1
struct Client{size_t limit=0;uint32_t idle=0;bool closed=false,noDelay=false;std::string wire;void setNoDelay(bool v){noDelay=v;}void setRxTimeout(uint32_t v){idle=v;}size_t space(){return 4096;}size_t write(const char* p,size_t n,uint8_t flags){assert(flags==1);assert(n<=ESP.getFreeHeap()-6512);n=std::min(n,limit);wire.append(p,n);return n;}void close(){closed=true;}};
struct AsyncWebServerRequest{Client socket;Client* client(){return &socket;}uint8_t version(){return 1;}};
struct AsyncWebServerResponse{int _code=200,_state=RESPONSE_SETUP;String _contentType;size_t _contentLength=0,_headLength=0,_sentLength=0,_writtenLength=0,_ackedLength=0;bool _sendContentLength=true,_chunked=false;
 virtual ~AsyncWebServerResponse(){}virtual bool _sourceValid()const{return true;}virtual void _respond(AsyncWebServerRequest*){}virtual size_t _ack(AsyncWebServerRequest*,size_t,uint32_t){return 0;}
 void addHeader(const char*,const char*){}void _assembleHead(String& out,uint8_t){out="HTTP/1.1 200 OK\\r\\nContent-Length: "+std::to_string(_contentLength)+"\\r\\n\\r\\n";}
};
${source}
struct Response:lasergame::RetainedResponse{std::string body=std::string(5000,'x');size_t read=0,accepted=0,failures=0;bool valid=true;Response(){_contentLength=body.size();}
 bool _sourceValid()const override{return valid;}size_t _fillBuffer(uint8_t* out,size_t n)override{n=std::min(n,body.size()-read);memcpy(out,body.data()+read,n);read+=n;return n;}void bodyAccepted(size_t n)override{accepted+=n;}
 void responseFailed()override{++failures;}
};
int main(){Response response;AsyncWebServerRequest request;response._respond(&request);assert(request.socket.wire.empty()&&response.read==1024&&request.socket.noDelay&&request.socket.idle==15);
 size_t acked=0;for(size_t step=0;step<5000&&response._state!=RESPONSE_END;step++){now++;request.socket.limit=step%5==0?0:step%3==0?7:411;const size_t newAck=request.socket.wire.size()-acked;acked+=newAck;response._ack(&request,newAck,0);assert(response.accepted==response._sentLength);}
 const std::string header="HTTP/1.1 200 OK\\r\\nContent-Length: 5000\\r\\n\\r\\n";
 assert(response._state==RESPONSE_END&&request.socket.wire==header+response.body&&response.accepted==5000&&response.read==5000&&response.pending==nullptr&&response.head.empty());
 Response awaiting;AsyncWebServerRequest waiting;waiting.socket.limit=9999;awaiting._respond(&waiting);
 assert(awaiting.pending&&awaiting.head.empty());
 while(awaiting._sentLength<5000)awaiting._ack(&waiting,0,0);
 assert(awaiting._state==RESPONSE_WAIT_ACK&&!awaiting.pending&&awaiting._ackedLength==0&&waiting.socket.wire==header+awaiting.body);
 awaiting._ack(&waiting,awaiting._writtenLength,0);assert(awaiting._state==RESPONSE_END&&!awaiting.pending);
 // Real role sizes and the upload ceiling, with changing heap, stalled writes
 // and delayed ACKs. Every output must be byte-identical, never duplicated.
 for(size_t size:{size_t(4096),size_t(402304),size_t(593952),size_t(900000)}){
  Response large;large.body.resize(size);large._contentLength=size;AsyncWebServerRequest socket;now=0;large._respond(&socket);
  for(size_t step=0;step<20000&&large._sentLength<size;step++){
   now+=3;ESP.heap=step%7==0?6512:step%3==0?8080:14000;
   socket.socket.limit=step%5==0?0:step%3==0?7:4096;
   large._ack(&socket,step%11==0?large._writtenLength-large._ackedLength:0,0);
  }
  assert(large._sentLength==size&&large.accepted==size&&large.read==size&&!large.pending&&large.head.empty()&&!socket.socket.closed);
  const auto expected="HTTP/1.1 200 OK\\r\\nContent-Length: "+std::to_string(size)+"\\r\\n\\r\\n"+large.body;
  assert(socket.socket.wire==expected);ESP.heap=14000;
  large._ack(&socket,large._writtenLength-large._ackedLength,0);assert(large._state==RESPONSE_END);
 }
 Response blocked;AsyncWebServerRequest second;second.socket.limit=9999;now=0;ESP.heap=7000;blocked._respond(&second);assert(second.socket.closed&&second.socket.wire.empty()&&!blocked.read&&blocked.failures==1);ESP.heap=14000;
 Response immediate;AsyncWebServerRequest fourth;fourth.socket.limit=9999;immediate._respond(&fourth);assert(immediate.accepted==1024&&fourth.socket.wire==header+immediate.body.substr(0,1024));
 const auto accepted=immediate.accepted;ESP.heap=6512;immediate._ack(&fourth,0,0);assert(immediate.accepted==accepted);ESP.heap=14000;
 struct Direct:Response{const char* directData()const override{return body.c_str();}}direct;AsyncWebServerRequest fifth;fifth.socket.limit=9999;ESP.heap=8000;direct._respond(&fifth);assert(!direct.read&&direct.accepted>0&&!fifth.socket.closed);ESP.heap=14000;
 Response timeout;AsyncWebServerRequest third;now=0;timeout._respond(&third);now=15000;timeout._ack(&third,0,0);assert(third.socket.closed&&timeout._state==RESPONSE_FAILED&&timeout.failures==1);timeout._ack(&third,0,0);assert(timeout.failures==1);
}`});execFileSync('.build/test_retained_response');
});
