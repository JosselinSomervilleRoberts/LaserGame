#include "flash_audit.h"
#include <Arduino.h>
extern "C" {
#include <spi_flash.h>
SpiFlashOpResult __real_spi_flash_write(uint32_t,uint32_t*,uint32_t);
SpiFlashOpResult __real_spi_flash_erase_sector(uint16_t);
}
namespace {
constexpr uint32_t kStart=0x3fb000,kEnd=kStart+4096;
lasergame::FlashAuditEvent events[16];
volatile uint8_t head=0,tail=0,phase=0;
volatile uint32_t dropped=0;
void IRAM_ATTR record(uint8_t operation,uint32_t address,uint32_t size,uint32_t caller,uint8_t result) {
  const uint8_t next=(head+1)&15;
  if(next==tail){++dropped;return;}
  auto& event=events[head];event.address=address;event.size=size;event.caller=caller;
  event.operation=operation;event.phase=phase;event.result=result;head=next;
}
}
extern "C" SpiFlashOpResult IRAM_ATTR __wrap_spi_flash_write(uint32_t address,uint32_t* data,uint32_t size) {
  const auto result=__real_spi_flash_write(address,data,size);
  if(size && address<kEnd && (address>=kStart || size>kStart-address))
    record(2,address,size,uint32_t(reinterpret_cast<uintptr_t>(__builtin_return_address(0))),uint8_t(result));
  return result;
}
extern "C" SpiFlashOpResult IRAM_ATTR __wrap_spi_flash_erase_sector(uint16_t sector) {
  const auto result=__real_spi_flash_erase_sector(sector);
  if(sector==kStart/4096)
    record(1,uint32_t(sector)*4096,4096,uint32_t(reinterpret_cast<uintptr_t>(__builtin_return_address(0))),uint8_t(result));
  return result;
}
namespace lasergame {
void beginFlashAudit(){phase=1;}
bool popFlashAudit(FlashAuditEvent& event) {
  if(tail==head)return false;event=events[tail];tail=(tail+1)&15;return true;
}
uint32_t droppedFlashAudit(){return dropped;}
}
