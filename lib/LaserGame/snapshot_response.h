#pragma once
#include <ESPAsyncWebServer.h>
#include <cstring>
#include "retained_response.h"

namespace lasergame {
// Keep one checked, request-owned body until TCP has copied every byte. The
// pinned AsyncResponseStream consumes its String one byte at a time, shifting
// the remaining JSON on every read; a cursor makes each fill a single copy.
class SnapshotResponse : public RetainedResponse, public Print {
 public:
  explicit SnapshotResponse(size_t capacity,const char* contentType="application/json"): limit(capacity) {
    const bool large=capacity>512;
    good=(!large||!largeCount())&&body.reserve(capacity);
    if(good&&large){++largeCount();leased=true;}
    _code=200;_contentType=contentType;
    _contentLength=0;_sendContentLength=true;_chunked=false;
  }
  ~SnapshotResponse() override {if(leased)--largeCount();}
  static bool largeBusy(){return largeCount()!=0;}
  void bodyAccepted(size_t)override{
    // Never release offered-but-unaccepted bytes. Once all bytes have been
    // copied into TCP, only the socket/lease must wait for ACK/disconnect.
    if(_sentLength==_contentLength){body=String();cursor=_contentLength;}
  }
  void responseFailed()override{
    // TCP owns copies; release failed snapshots without waiting for FIN/GC.
    body=String();good=false;sealed=false;
    if(leased){--largeCount();leased=false;}
  }
  bool valid() const { return good; }
  bool complete() {
    if(!good || _started())return false;
    _contentLength=body.length();sealed=true;return true;
  }
  size_t write(const uint8_t* data,size_t length) override {
    if(!good || sealed || _started())return 0;
    if(length>limit-body.length() || (length && !data) ||
       (length && !body.concat(reinterpret_cast<const char*>(data),length))) {
      good=false;return 0;
    }
    return length;
  }
  size_t write(uint8_t data) override { return write(&data,1); }
  using Print::write;
  bool _sourceValid() const override { return good && sealed; }
  const char* directData() const override {return body.c_str();}
  size_t _fillBuffer(uint8_t* buffer,size_t capacity) override {
    if(!_sourceValid() || !buffer)return 0;
    const size_t remaining=_contentLength-cursor;
    const size_t count=remaining<capacity?remaining:capacity;
    if(count)memcpy(buffer,body.c_str()+cursor,count);
    cursor+=count;return count;
  }
 private:
  static uint8_t& largeCount(){static uint8_t count=0;return count;}
  bool leased=false;
  String body;
  const size_t limit;
  size_t cursor=0;
  bool good=false,sealed=false;
};
}
