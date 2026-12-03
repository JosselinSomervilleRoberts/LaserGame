#pragma once
#include "console.h"
#include <memory>
#include <new>
#include <utility>

namespace lasergame {
class SerialConsole {
 public:
  bool writing() const { return reply.length() || headerLength; }
  void service(Console& api) {
    if (!api.localEnabled) return;
    if (writing()) {
      const size_t room = size_t(Serial.availableForWrite());
      const char* data = headerLength ? storage.get() : reply.c_str();
      const size_t length = headerLength ? headerLength : reply.length();
      const size_t remaining = length - sent;
      const size_t count = remaining < room ? remaining : room;
      if (count) sent += Serial.write(reinterpret_cast<const uint8_t*>(data + sent), count);
      if (sent == length) {
        if (headerLength == 1) { headerLength = 0; storage.reset(); }
        else if (headerLength && reply.length()) headerLength = 0;
        else { reply = String(); storage[0] = '\n'; headerLength = 1; }
        sent = 0;
      }
      return;
    }
    if(localCommandId41) {
      CommandResult41 result;uint32_t request=0;
      if(api.takeLocalCommand41(result,request)) {
        headerLength=size_t(snprintf_P(storage.get(),kHeaderBytes,PSTR("LG1 response %lu %u "),static_cast<unsigned long>(localCommandId41),result.status));
        reply=String(F("{\"request\":"))+String(request)+F(",\"status\":")+String(result.status)+
          F(",\"code\":")+String(result.code)+F(",\"revision\":")+String(result.revision)+F("}");
        localCommandId41=0;return;
      }
      return; // The radio/API loop still services this bounded remote operation.
    }
    if (used && uint32_t(millis() - lastByte) >= 1000) { used = 0; discarding = true; storage.reset(); }
    // Bound both RX and TX work. No UART wait can starve game networking.
    for (uint8_t count = 0; count < 128 && Serial.available(); ++count) {
      // Leave the UART ring untouched on low heap/OOM. It already holds a full
      // request across an IR send; allocation is never a reason to replay one.
      if (!discarding && !storage) {
        if (ESP.getFreeHeap() < kLineBytes + 6512) return;
        storage.reset(new(std::nothrow) char[kLineBytes]);
        if (!storage) return;
      }
      const char c = char(Serial.read()); lastByte = millis();
      if (c == '\n') {
        if (!discarding && used) {
          storage[used] = 0;
          LocalRequest request;
          if (parseLocalRequest(storage.get(), request)) {
            if(!strcmp(request.method,"POST")&&!strcmp(request.path,"/api/command")&&
               !strcmp(request.password,LASERGAME_PASSWORD)) {
              uint8_t bytes[kCommandBufferBytes48];const size_t length=strlen(request.body);bool valid=length>=40&&length%2==0&&length<=sizeof(bytes)*2;
              for(size_t i=0;valid&&i<length;i+=2){const int high=hexDigit(request.body[i]),low=hexDigit(request.body[i+1]);
                if(high<0||low<0)valid=false;else bytes[i/2]=uint8_t(high*16+low);}
              ControlView41 command;
              if(valid&&decodeControl48(bytes,length/2,command)&&
                 (((command.operation==TestSound41||command.operation==EditSoundMap41||command.operation==EditVolume44)&&command.target!=api.selfId)||command.operation==ResetDevice49||command.operation==SelectMain49||command.operation==LowPower410||command.operation==TargetSetup411||command.operation==TestMode411)&&
                 api.beginLocalCommand41(bytes,length/2,millis())) {
                localCommandId41=request.id;used=0;discarding=false;break;
              }
            }
            ApiResult result = api.localRequest(request);
            headerLength = size_t(snprintf_P(storage.get(), kHeaderBytes, PSTR("LG1 response %lu %u "), static_cast<unsigned long>(request.id), result.status));
            reply = std::move(result.body);
          }
        }
        used = 0; discarding = false;
        if (writing()) break;
        storage.reset();
      } else if (c != '\r' && !discarding) {
        if (uint8_t(c) < 32 || uint8_t(c) >= 127 || used == kLineBytes - 1) { used = 0; discarding = true; storage.reset(); }
        else storage[used++] = c;
      }
    }
    if (!used && !writing() && !localCommandId41) storage.reset();
  }
 private:
  // Only an in-flight USB request owns this buffer. Parsed requests own their
  // copies; pending responses/remote commands reuse the line for their header.
  static constexpr size_t kLineBytes = 512, kHeaderBytes = 48;
  std::unique_ptr<char[]> storage;
  size_t headerLength = 0;
  size_t used = 0, sent = 0;
  uint32_t lastByte = 0;
  uint32_t localCommandId41=0;
  bool discarding = false;
  String reply;
};
} // namespace lasergame
