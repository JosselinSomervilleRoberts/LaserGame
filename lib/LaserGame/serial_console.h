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
    if (used && uint32_t(millis() - lastByte) >= 1000) { used = 0; discarding = true; }
    // Bound both RX and TX work. No UART wait can starve game networking.
    for (uint8_t count = 0; count < 128 && Serial.available(); ++count) {
      const char c = char(Serial.read()); lastByte = millis();
      if (c == '\n') {
        if (!discarding && used) {
          line[used] = 0;
          LocalRequest request;
          if (parseLocalRequest(line, request)) {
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
  bool discarding = false;
  String reply;
};
} // namespace lasergame
