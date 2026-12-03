#pragma once
#include <ESPAsyncWebServer.h>
#include "snapshot_response.h"

namespace lasergame {
// Install a response before returning from the TCP callback, but send neither
// headers nor a success code until the serviced loop has committed the write.
// The request owns this object; disconnecting also cancels an unstarted write.
class DeferredApiResponse : public AsyncWebServerResponse {
 public:
  explicit DeferredApiResponse(const char* type="application/json"):contentType(type){}
  ~DeferredApiResponse() override { delete result; }
  void complete(uint16_t status,const String& body) {
    if(result||failed)return;
    if(ESP.getFreeHeap()<body.length()+6512){failed=true;if(owner)owner->client()->close();return;}
    result=new(std::nothrow) SnapshotResponse(body.length(),contentType);
    if(!result||!result->valid()||result->write(reinterpret_cast<const uint8_t*>(body.c_str()),body.length())!=body.length()||!result->complete()){
      delete result;result=nullptr;failed=true;
      if(owner)owner->client()->close();
      return;
    }
    result->setCode(status);
    if(owner)_respond(owner);
  }
  bool _sourceValid() const override { return true; }
  bool _started() const override { return started; }
  bool _finished() const override { return failed || (started && result->_finished()); }
  bool _failed() const override { return failed || (started && result->_failed()); }
  void _respond(AsyncWebServerRequest* request) override {
    owner=request;
    boundApiClient(request->client());
    if(failed){request->client()->close();return;}
    if(result && !started) { started=true;result->_respond(request); }
  }
  size_t _ack(AsyncWebServerRequest* request,size_t length,uint32_t time) override {
    if(!started) { _respond(request);return 0; }
    return result->_ack(request,length,time);
  }
 private:
  SnapshotResponse* result=nullptr;
  AsyncWebServerRequest* owner=nullptr;
  bool started=false,failed=false;
  const char* contentType;
};
}
