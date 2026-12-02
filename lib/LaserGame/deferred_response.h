#pragma once
#include <ESPAsyncWebServer.h>

namespace lasergame {
// Install a response before returning from the TCP callback, but send neither
// headers nor a success code until the serviced loop has committed the write.
// The request owns this object; disconnecting also cancels an unstarted write.
class DeferredApiResponse : public AsyncWebServerResponse {
 public:
  explicit DeferredApiResponse(const char* type="application/json"):contentType(type){}
  ~DeferredApiResponse() override { delete result; }
  void complete(uint16_t status,const String& body) {
    result=new AsyncBasicResponse(status,contentType,body);
    if(owner)_respond(owner);
  }
  bool _sourceValid() const override { return true; }
  bool _started() const override { return started; }
  bool _finished() const override { return started && result->_finished(); }
  bool _failed() const override { return started && result->_failed(); }
  void _respond(AsyncWebServerRequest* request) override {
    owner=request;
    if(result && !started) { started=true;result->_respond(request); }
  }
  size_t _ack(AsyncWebServerRequest* request,size_t length,uint32_t time) override {
    if(!started) { _respond(request);return 0; }
    return result->_ack(request,length,time);
  }
 private:
  AsyncBasicResponse* result=nullptr;
  AsyncWebServerRequest* owner=nullptr;
  bool started=false;
  const char* contentType;
};
}
