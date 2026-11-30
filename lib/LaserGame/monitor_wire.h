#pragma once
#include <stddef.h>
#include <stdint.h>

namespace lasergame {
constexpr uint8_t kMonitorMagic[4] = {'L', 'G', 'M', 1};
constexpr size_t kMonitorHeaderBytes = 136, kMonitorDeviceBytes = 56, kMonitorEventBytes = 21;
constexpr size_t kMonitorDevices = 40, kMonitorEvents = 20, kMonitorErrorBytes = 127;
constexpr size_t kMonitorMaxBytes = kMonitorHeaderBytes + kMonitorDevices * kMonitorDeviceBytes +
                                    kMonitorEvents * kMonitorEventBytes + 2 * kMonitorErrorBytes;
constexpr const char* kMonitorMime = "application/vnd.lasergame.monitor";
// These are LGM1 dimensions. LGM2 supplies its larger limit through the writer
// template parameter; both versions use explicit little-endian append helpers.
enum MonitorHeaderFlag : uint16_t {
  MonitorMainReady = 1,
  MonitorHomeConnected = 2,
  MonitorHttpEnabled = 4,
  MonitorDhcp = 8
};
enum MonitorDeviceFlag : uint16_t {
  MonitorOnline = 1,
  MonitorStatusFresh = 2,
  MonitorDiagnosticsFresh = 4,
  MonitorResourcesFresh = 8,
  MonitorUptimeFresh = 16,
  MonitorScoreKnown = 32,
  MonitorScoreFresh = 64,
  MonitorClockFresh = 128,
  MonitorRulesKnown = 256,
  MonitorRulesFresh = 512,
  MonitorControlReady = 1024,
  MonitorUpdateReady = 2048,
  MonitorSharedReady = 4096,
  MonitorFriendlyFire = 8192,
  MonitorStatusKnown = 16384
};
inline size_t monitorSize(size_t devices, size_t events, size_t relayError, size_t cacheError) {
  if (devices > kMonitorDevices || events > kMonitorEvents || relayError > kMonitorErrorBytes ||
      cacheError > kMonitorErrorBytes)
    return 0;
  return kMonitorHeaderBytes + devices * kMonitorDeviceBytes + events * kMonitorEventBytes +
         relayError + cacheError;
}
inline bool monitorErrorLength(const char* text, uint8_t& length) {
  length = 0;
  if (!text) return false;
  while (length <= kMonitorErrorBytes && text[length]) ++length;
  if (length > kMonitorErrorBytes) return false;
  const auto* bytes = reinterpret_cast<const uint8_t*>(text);
  for (size_t index = 0; index < length;) {
    const uint8_t first = bytes[index++];
    if (first < 128) continue;
    const uint8_t extra = first >= 0xc2 && first <= 0xdf   ? 1
                          : first >= 0xe0 && first <= 0xef ? 2
                          : first >= 0xf0 && first <= 0xf4 ? 3
                                                           : 0;
    if (!extra || extra > length - index) return false;
    const uint8_t second = bytes[index];
    if ((first == 0xe0 && second < 0xa0) || (first == 0xed && second > 0x9f) ||
        (first == 0xf0 && second < 0x90) || (first == 0xf4 && second > 0x8f))
      return false;
    for (uint8_t part = 0; part < extra; ++part)
      if ((bytes[index++] & 0xc0) != 0x80) return false;
  }
  return true;
}
// The sink owns its buffer. Every append is checked before advancing; a short
// sink write poisons this frame so the caller cannot publish a partial reply.
template <class Sink, size_t Maximum = kMonitorMaxBytes>
class MonitorWriter {
 public:
  MonitorWriter(Sink& output, size_t capacity)
      : sink(output), limit(capacity), good(capacity <= Maximum) {}
  bool raw(const uint8_t* data, size_t length) {
    if (!good) return false;
    if (length > limit - used || (length && !data) ||
        (length && sink.write(data, length) != length)) {
      good = false;
      return false;
    }
    for (size_t i = 0; i < length; ++i) {
      crcState ^= data[i];
      for (uint8_t bit = 0; bit < 8; ++bit)
        crcState = (crcState >> 1) ^ ((crcState & 1) ? 0xedb88320u : 0);
    }
    used += length;
    return true;
  }
  bool u8(uint8_t value) { return raw(&value, 1); }
  bool u16(uint16_t value) {
    const uint8_t bytes[] = {uint8_t(value), uint8_t(value >> 8)};
    return raw(bytes, sizeof(bytes));
  }
  bool u32(uint32_t value) {
    const uint8_t bytes[] = {uint8_t(value), uint8_t(value >> 8), uint8_t(value >> 16),
                             uint8_t(value >> 24)};
    return raw(bytes, sizeof(bytes));
  }
  bool i32(int32_t value) { return u32(uint32_t(value)); }
  size_t size() const { return used; }
  uint32_t checksum() const { return ~crcState; }
  bool complete() const { return good && used == limit; }

 private:
  Sink& sink;
  const size_t limit;
  size_t used = 0;
  uint32_t crcState = UINT32_MAX;
  bool good;
};
}  // namespace lasergame
