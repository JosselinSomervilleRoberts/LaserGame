#pragma once
#include <stdint.h>
namespace lasergame {
struct FlashAuditEvent {
  uint32_t address=0,size=0,caller=0;
  uint8_t operation=0,phase=0,result=0;
};
void beginFlashAudit();
bool popFlashAudit(FlashAuditEvent& event);
uint32_t droppedFlashAudit();
}
