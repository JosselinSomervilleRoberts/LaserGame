#pragma once
#include "console.h"
#include <utility>

namespace lasergame {
class SerialConsole {
 public:
  bool writing() const { return reply.length() || headerLength; }
  void service(Console& api) {
    if (!api.localEnabled) return;
    if (writing()) {
      const size_t room = size_t(Serial.availableForWrite());
      const char* data = headerLength ? header : reply.c_str();
      const size_t length = headerLength ? headerLength : reply.length();
      const size_t remaining = length - sent;
      const size_t count = remaining < room ? remaining : room;
      if (count) sent += Serial.write(reinterpret_cast<const uint8_t*>(data + sent), count);
      if (sent == length) {
        if (headerLength) headerLength = 0;
        else { reply = String(); header[0] = '\n'; headerLength = 1; }
        sent = 0;
      }
      return;
    }
    if(localCommandId41) {
      CommandResult41 result;uint32_t request=0;
      if(api.takeLocalCommand41(result,request)) {
        headerLength=size_t(snprintf(header,sizeof(header),"LG1 response %lu %u ",static_cast<unsigned long>(localCommandId41),result.status));
        reply=String("{\"request\":")+String(request)+",\"status\":"+String(result.status)+
          ",\"code\":"+String(result.code)+",\"revision\":"+String(result.revision)+"}";
        localCommandId41=0;return;
      }
      return; // The radio/API loop still services this bounded remote operation.
    }
    if (used && uint32_t(millis() - lastByte) >= 1000) { used = 0; discarding = true; }
    // Bound both RX and TX work. No UART wait can starve game networking.
    for (uint8_t count = 0; count < 128 && Serial.available(); ++count) {
      const char c = char(Serial.read()); lastByte = millis();
      if (c == '\n') {
        if (!discarding && used) {
          line[used] = 0;
          LocalRequest request;
          if (parseLocalRequest(line, request)) {
            if(!strcmp(request.method,"POST")&&!strcmp(request.path,"/api/command")&&
               !strcmp(request.password,LASERGAME_PASSWORD)) {
              uint8_t bytes[kControlMaxBytes41];const size_t length=strlen(request.body);bool valid=length>=40&&length%2==0&&length<=sizeof(bytes)*2;
              for(size_t i=0;valid&&i<length;i+=2){const int high=hexDigit(request.body[i]),low=hexDigit(request.body[i+1]);
                if(high<0||low<0)valid=false;else bytes[i/2]=uint8_t(high*16+low);}
              ControlView41 command;
              if(valid&&decodeControl43(bytes,length/2,command)&&
                 (command.operation==TestSound41||command.operation==EditSoundMap41)&&command.target!=api.selfId&&
                 api.beginLocalCommand41(bytes,length/2,millis())) {
                localCommandId41=request.id;used=0;discarding=false;break;
              }
            }
            ApiResult result = api.localRequest(request);
            headerLength = size_t(snprintf(header, sizeof(header), "LG1 response %lu %u ", static_cast<unsigned long>(request.id), result.status));
            reply = std::move(result.body);
          }
        }
        used = 0; discarding = false;
        if (writing()) break;
      } else if (c != '\r' && !discarding) {
        if (uint8_t(c) < 32 || uint8_t(c) >= 127 || used == sizeof(line) - 1) { used = 0; discarding = true; }
        else line[used++] = c;
      }
    }
  }
 private:
  char line[512] = {};
  char header[48] = {};
  size_t headerLength = 0;
  size_t used = 0, sent = 0;
  uint32_t lastByte = 0;
  uint32_t localCommandId41=0;
  bool discarding = false;
  String reply;
};
} // namespace lasergame
