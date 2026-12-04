#pragma once
#include <stddef.h>
#include <stdint.h>
#include <string.h>
#include <memory>
#include <new>

#include "identity_guard.h"

namespace lasergame {
constexpr uint32_t kConfigBankA = 0x3f8000, kConfigBankB = 0x3fa000, kConfigMirror = 0x3fb000;
constexpr size_t kConfigBytes = 256, kConfigMaxBytes = 1152, kConfigSectorBytes = 4096,
                 kConfigHeaderBytes = 32;
constexpr uint32_t kConfigOwned = 0x314e574f, kConfigComplete = 0x31544957;
// LGCF header: schema/kind/size at 4, factory 8, generation 12, payload CRC 16,
// header CRC 20, ownership 24, completion 28. Schema 1 implies 256 bytes;
// schema 2 stores an explicit length (768 legacy / 1152 current guns). Completion is programmed last.
inline uint32_t configRead32(const uint8_t* bytes) {
  uint32_t value = 0;
  for (uint8_t i = 0; i < 4; ++i) value |= uint32_t(bytes[i]) << (i * 8);
  return value;
}
inline void configWrite32(uint8_t* bytes, uint32_t value) {
  for (uint8_t i = 0; i < 4; ++i) bytes[i] = uint8_t(value >> (i * 8));
}
inline uint32_t configCrcUpdate(uint32_t crc, const uint8_t* bytes, size_t size) {
  for (size_t i = 0; i < size; ++i) {
    crc ^= bytes[i];
    for (uint8_t bit = 0; bit < 8; ++bit) crc = (crc >> 1) ^ (crc & 1 ? 0xedb88320u : 0);
  }
  return crc;
}
inline uint32_t configCrc(const uint8_t* bytes, size_t size) {
  return ~configCrcUpdate(UINT32_MAX, bytes, size);
}
inline uint8_t configKind(const uint8_t* bytes) {
  IdentityGuard identity;
  if (!identity.arm(bytes)) return 0;
  return isGun(Mac(bytes)) ? GunKind : bytes[24] == 1 ? FrontKind : BackKind;
}

// One bounded working payload; bank validation and comparisons use 256-byte
// chunks. Complete owned records claim both banks, never the legacy 0x3f9000.
template <class Flash>
class ConfigJournal {
 public:
  ConfigJournal(Flash& device, uint32_t chip) : flash(device), factory(chip) {}
  bool initialized() const { return ready; }
  bool mirrorRestored() const { return restored; }
  uint16_t payloadSize() const { return stored; }
  const char* error() const { return reason; }
  bool matches(const uint8_t* bytes, size_t available = kConfigBytes) const {
    return ready && bytes && available >= stored && identity.matches(bytes) &&
           configCrc(bytes, stored) == currentCrc;
  }
  bool begin(size_t wanted = kConfigBytes) {
    if (writing) return fail("Configuration commit already running");
    ready = restored = false;
    reason = "";
    identity = IdentityGuard();
    if (!factory || !sizeValid(wanted))
      return fail("Unsupported factory identity or configuration size");
    Record a, b;
    int selected = -1;
    if (!records(a, b, selected)) return false;
    alignas(4) uint8_t payload[kConfigMaxBytes];
    if (selected < 0) {
      // Without a complete owned record, even a partial first seed is unknown:
      // do not erase it or the still-valid legacy mirror automatically.
      if (!flash.read(kConfigMirror, payload, wanted)) return fail("Configuration read failed");
      if (!kindSize(configKind(payload), wanted)) return fail("No validated configuration to seed");
      if (!blank(kConfigBankA) || !blank(kConfigBankB))
        return fail("Unknown configuration banks; inspect through USB");
      if (!writeBank(kConfigBankA, payload, wanted, 1, false) || !readRecord(kConfigBankA, a) ||
          !a.valid)
        return fail("Initial configuration record did not verify");
      selected = 0;
    }
    const Record& active = selected == 0 ? a : b;
    if(!kindSize(active.header[5],wanted))return fail("Configuration role or size changed");
    if (active.size > wanted) return fail("Configuration downgrade is not supported");
    identity = active.identity;
    if (!mirrorIdentity() || !flash.read(bank(selected) + 32, payload, active.size))
      return fail("Configuration identity or read failed");
    bool same = false;
    if (!equal(kConfigMirror, payload, active.size, same)) return false;
    if (!same) {
      if (!writeMirror(payload, active.size)) return false;
      restored = true;
    }
    stored = active.size;
    currentCrc = configRead32(active.header + 16);
    ready = true;
    return true;
  }
  bool commit(const uint8_t* bytes, size_t size = kConfigBytes) {
    if (writing) return fail("Configuration commit already running");
    if (!ready || !bytes || size < stored || !kindSize(configKind(bytes), size) ||
        !identity.matches(bytes))
      return fail("Configuration identity or size changed");
    // Keep an immutable, aligned snapshot across flash-driver yields without
    // reserving the gun's 1152-byte payload on its 4-KiB application stack.
    std::unique_ptr<uint32_t[]> words(new (std::nothrow) uint32_t[size / 4]);
    if (!words) return fail("Configuration snapshot memory unavailable");
    uint8_t* const payload = reinterpret_cast<uint8_t*>(words.get());
    struct Writing {
      bool& active;
      explicit Writing(bool& value) : active(value) { active = true; }
      ~Writing() { active = false; }
    } transaction(writing);
    memcpy(payload, bytes, size);
    Record a, b;
    int selected = -1;
    if (!records(a, b, selected)) return false;
    if (selected < 0) return fail("No active configuration record");
    const Record& active = selected == 0 ? a : b;
    if (active.size > size || !identity.same(active.identity) || !mirrorIdentity())
      return fail("Journal or mirror identity changed");
    bool same = false;
    if (active.size == size && !equal(bank(selected) + 32, payload, size, same)) return false;
    if (!same) {
      const uint32_t generation = configRead32(active.header + 12);
      if (generation == UINT32_MAX) return fail("Configuration generation exhausted");
      // The previous active bank survives every erase/program step here.
      if (!writeBank(bank(1 - selected), payload, size, generation + 1, true)) return false;
    }
    if (!equal(kConfigMirror, payload, size, same)) return false;
    if (!same && !writeMirror(payload, size)) return false;
    stored = uint16_t(size);
    currentCrc = configCrc(payload, size);
    return true;
  }

 private:
  struct Record {
    alignas(4) uint8_t header[32];
    IdentityGuard identity;
    uint16_t size = 0;
    bool valid = false;
  };
  Flash& flash;
  const uint32_t factory;
  IdentityGuard identity;
  uint32_t currentCrc = 0;
  uint16_t stored = 0;
  bool ready = false, restored = false, writing = false;
  const char* reason = "";
  bool fail(const char* text) {
    reason = text;
    return false;
  }
  static uint32_t bank(int index) { return index ? kConfigBankB : kConfigBankA; }
  static bool sizeValid(size_t size) { return size == 256 || size == 768 || size == 1152; }
  static bool kindSize(uint8_t kind, size_t size) {
    return (kind == GunKind && sizeValid(size)) ||
           ((kind == FrontKind || kind == BackKind) && size == 256);
  }
  bool readRecord(uint32_t address, Record& record) {
    record.valid = false;
    if (!flash.read(address, record.header, 32)) return fail("Configuration bank read failed");
    const uint8_t* h = record.header;
    if (memcmp(h, "LGCF", 4) || !configRead32(h + 12) || configRead32(h + 20) != configCrc(h, 20) ||
        configRead32(h + 24) != kConfigOwned || configRead32(h + 28) != kConfigComplete)
      return true;
    if (h[4] != 1 && h[4] != 2) return fail("Unsupported owned configuration schema");
    const size_t size = h[4] == 1 ? 256 : size_t(h[6]) | (size_t(h[7]) << 8);
    if ((h[4] == 1 && (h[6] || h[7])) || !kindSize(h[5], size))
      return fail("Unsupported owned configuration layout");
    alignas(4) uint8_t chunk[256];
    uint32_t crc = UINT32_MAX;
    for (size_t offset = 0; offset < size; offset += 256) {
      const size_t count=size-offset<256?size-offset:256;
      if (!flash.read(address + 32 + offset, chunk, count))
        return fail("Configuration payload read failed");
      if (!offset && (configKind(chunk) != h[5] || !record.identity.arm(chunk))) return true;
      crc = configCrcUpdate(crc, chunk, count);
    }
    record.size = uint16_t(size);
    record.valid = ~crc == configRead32(h + 16);
    return true;
  }
  bool records(Record& a, Record& b, int& selected) {
    selected = -1;
    if (!readRecord(kConfigBankA, a) || !readRecord(kConfigBankB, b)) return false;
    if ((a.valid && configRead32(a.header + 8) != factory) ||
        (b.valid && configRead32(b.header + 8) != factory))
      return fail("Configuration bank belongs to another board");
    if (a.valid && b.valid) {
      if (!a.identity.same(b.identity)) return fail("Configuration bank identities conflict");
      if (configRead32(a.header + 12) == configRead32(b.header + 12)) {
        if (a.size != b.size || configRead32(a.header + 16) != configRead32(b.header + 16))
          return fail("Configuration generations conflict");
        alignas(4) uint8_t first[256], second[256];
        for (size_t offset = 0; offset < a.size; offset += 256) {
          const size_t count=a.size-offset<256?a.size-offset:256;
          if (!flash.read(kConfigBankA + 32 + offset, first, count) ||
              !flash.read(kConfigBankB + 32 + offset, second, count))
            return fail("Configuration comparison read failed");
          if (memcmp(first, second, count)) return fail("Configuration generations conflict");
        }
      }
    }
    if (a.valid) selected = 0;
    if (b.valid && (selected < 0 || configRead32(b.header + 12) > configRead32(a.header + 12)))
      selected = 1;
    return true;
  }
  bool blank(uint32_t address) {
    alignas(4) uint8_t bytes[256];
    for (size_t offset = 0; offset < 4096; offset += 256) {
      if (!flash.read(address + offset, bytes, 256)) return false;
      for (uint8_t byte : bytes)
        if (byte != 255) return false;
    }
    return true;
  }
  bool mirrorIdentity() {
    alignas(4) uint8_t bytes[256];
    if (!flash.read(kConfigMirror, bytes, 256)) return false;
    IdentityGuard primary;
    return !primary.arm(bytes) || identity.same(primary);
  }
  bool equal(uint32_t address, const uint8_t* payload, size_t size, bool& same) {
    same = true;
    alignas(4) uint8_t bytes[256];
    for (size_t offset = 0; offset < size; offset += 256) {
      const size_t count=size-offset<256?size-offset:256;
      if (!flash.read(address + offset, bytes, count))
        return fail("Configuration comparison read failed");
      if (memcmp(bytes, payload + offset, count)) same = false;
    }
    return true;
  }
  bool writeBank(uint32_t address, const uint8_t* payload, size_t size, uint32_t generation,
                 bool erase) {
    alignas(4) uint8_t header[32];
    memset(header, 255, 32);
    memcpy(header, "LGCF", 4);
    header[4] = size == 256 ? 1 : 2;
    header[5] = configKind(payload);
    header[6] = size == 256 ? 0 : uint8_t(size);
    header[7] = size == 256 ? 0 : uint8_t(size >> 8);
    configWrite32(header + 8, factory);
    configWrite32(header + 12, generation);
    configWrite32(header + 16, configCrc(payload, size));
    configWrite32(header + 20, configCrc(header, 20));
    configWrite32(header + 24, kConfigOwned);
    alignas(4) uint8_t marker[4];
    configWrite32(marker, kConfigComplete);
    if ((erase && !flash.erase(address)) || !flash.write(address, header, 28) ||
        !flash.write(address + 32, payload, size) || !flash.write(address + 28, marker, 4))
      return fail("Configuration bank write interrupted");
    Record verified;
    bool same = false;
    if (!readRecord(address, verified) || !verified.valid || verified.size != size ||
        configRead32(verified.header + 8) != factory ||
        configRead32(verified.header + 12) != generation ||
        !equal(address + 32, payload, size, same) || !same)
      return fail("Configuration bank verification failed");
    return true;
  }
  bool writeMirror(const uint8_t* payload, size_t size) {
    bool same = false;
    if (!flash.erase(kConfigMirror) || !flash.write(kConfigMirror, payload, size) ||
        !equal(kConfigMirror, payload, size, same) || !same)
      return fail("Configuration mirror interrupted; journal retained");
    return true;
  }
};
}  // namespace lasergame
