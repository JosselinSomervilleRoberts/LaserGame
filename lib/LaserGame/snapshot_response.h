#pragma once
#include <ESPAsyncWebServer.h>
#include <cstring>

namespace lasergame {
// Keep one checked, request-owned body until TCP releases the response. The
// pinned AsyncResponseStream consumes its String one byte at a time, shifting
// the remaining JSON on every read; a cursor makes each fill a single copy.
class SnapshotResponse : public AsyncAbstractResponse, public Print {
 public:
  explicit SnapshotResponse(size_t capacity,const char* contentType="application/json"): limit(capacity) {
    good=body.reserve(capacity);
    _code=200;_contentType=contentType;
    _contentLength=0;_sendContentLength=true;_chunked=false;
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
  size_t _fillBuffer(uint8_t* buffer,size_t capacity) override {
    if(!_sourceValid() || !buffer)return 0;
    const size_t remaining=_contentLength-cursor;
    const size_t count=remaining<capacity?remaining:capacity;
    if(count)memcpy(buffer,body.c_str()+cursor,count);
    cursor+=count;return count;
  }
 private:
  String body;
  const size_t limit;
  size_t cursor=0;
  bool good=false,sealed=false;
};
}
