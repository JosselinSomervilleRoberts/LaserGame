#pragma once
#include <ESPAsyncWebServer.h>
#include <new>
#include "power_policy.h"

namespace lasergame {
// The pinned AsyncAbstractResponse discards offered bytes on a short/zero TCP
// write. A known-length image must retain them until the socket accepts them.
class RetainedResponse : public AsyncWebServerResponse {
 public:
  ~RetainedResponse() override { delete[] pending; }
  virtual size_t _fillBuffer(uint8_t*,size_t)=0;
  virtual void bodyAccepted(size_t) {}
  virtual void responseFailed() {}
  virtual const char* directData() const {return nullptr;}
  void _respond(AsyncWebServerRequest* request) override {
    if(!_sourceValid()||_chunked||!_sendContentLength){fail(request);return;}
    boundApiClient(request->client());
    // Prepare first body bytes before publishing a successful header. Receivers
    // peek the magic immediately; memory pressure must not leave only a header.
    if(_contentLength&&!directData()){
      if(ESP.getFreeHeap()<8080){fail(request);return;}
      pending=new(std::nothrow) uint8_t[1024];if(!pending){fail(request);return;}
      const size_t capacity=_contentLength<1024?_contentLength:1024;
      pendingSize=_fillBuffer(pending,capacity);
      if(!pendingSize||pendingSize>capacity||!_sourceValid()){fail(request);return;}
    }
    addHeader("Connection","close");_assembleHead(head,request->version());
    _headLength=head.length();_state=RESPONSE_HEADERS;lastProgress=millis();
    _ack(request,0,0);
  }
  size_t _ack(AsyncWebServerRequest* request,size_t length,uint32_t) override {
    if(_state==RESPONSE_END||_state==RESPONSE_FAILED)return 0;
    if(!_sourceValid()){fail(request);return 0;}
    const size_t outstanding=_writtenLength-_ackedLength;
    _ackedLength+=length<outstanding?length:outstanding;
    if(length)lastProgress=millis();
    if(uint32_t(millis()-lastProgress)>=15000){fail(request);return 0;}
    if(_state==RESPONSE_WAIT_ACK){if(_ackedLength==_writtenLength)_state=RESPONSE_END;return 0;}
    const size_t space=request->client()->space();if(!space)return 0;
    // Each write queues another TCP-owned copy. Reserving memory only when
    // allocating the retained buffer still allowed queued chunks to exhaust it.
    const uint32_t heap=ESP.getFreeHeap();if(heap<=6512)return 0;
    const size_t allowance=heap-6512;
    if(_state==RESPONSE_HEADERS){
      const size_t remaining=head.length()-headSent,available=space<allowance?space:allowance,offered=remaining<available?remaining:available;
      const size_t accepted=request->client()->write(head.c_str()+headSent,offered,ASYNC_WRITE_FLAG_COPY);
      if(accepted>offered){fail(request);return 0;}
      headSent+=accepted;_writtenLength+=accepted;if(accepted)lastProgress=millis();
      if(headSent==head.length()){
        head=String(); // All header bytes are TCP-owned copies now.
        _state=_contentLength?RESPONSE_CONTENT:RESPONSE_WAIT_ACK;
        if(_contentLength)return accepted+_ack(request,0,0); // Do not wait for a header-only ACK.
      }
      return accepted;
    }
    if(_state!=RESPONSE_CONTENT)return 0;
    if(const char* data=directData()){
      const size_t remaining=_contentLength-_sentLength,available=space<allowance?space:allowance,offered=remaining<available?remaining:available;
      const size_t accepted=request->client()->write(data+_sentLength,offered,ASYNC_WRITE_FLAG_COPY);
      if(accepted>offered){fail(request);return 0;}
      _sentLength+=accepted;_writtenLength+=accepted;if(accepted){lastProgress=millis();bodyAccepted(accepted);}
      if(_sentLength==_contentLength)finishBody();return accepted;
    }
    if(pendingAt==pendingSize){
      if(!pending){if(ESP.getFreeHeap()<8080)return 0;pending=new(std::nothrow) uint8_t[1024];if(!pending)return 0;}
      const size_t remaining=_contentLength-_sentLength,capacity=remaining<1024?remaining:1024;
      pendingAt=0;pendingSize=_fillBuffer(pending,capacity);
      if(!pendingSize||pendingSize>capacity||!_sourceValid()){fail(request);return 0;}
    }
    const uint32_t currentHeap=ESP.getFreeHeap();if(currentHeap<=6512)return 0;
    const size_t remaining=pendingSize-pendingAt,available=space<size_t(currentHeap-6512)?space:size_t(currentHeap-6512),offered=remaining<available?remaining:available;
    const size_t accepted=request->client()->write(reinterpret_cast<const char*>(pending+pendingAt),offered,ASYNC_WRITE_FLAG_COPY);
    if(accepted>offered){fail(request);return 0;}
    pendingAt+=accepted;_sentLength+=accepted;_writtenLength+=accepted;
    if(accepted){lastProgress=millis();bodyAccepted(accepted);}
    if(_sentLength==_contentLength)finishBody();
    return accepted;
  }
 private:
  String head;
  uint8_t* pending=nullptr;
  size_t headSent=0,pendingAt=0,pendingSize=0;
  uint32_t lastProgress=0;
  void finishBody(){
    _state=RESPONSE_WAIT_ACK;
    delete[] pending;pending=nullptr;
  }
  void fail(AsyncWebServerRequest* request){
    if(_state!=RESPONSE_FAILED){
      _state=RESPONSE_FAILED;
      delete[] pending;pending=nullptr;head=String();
      responseFailed();
    }
    request->client()->close();
  }
};
} // namespace lasergame
