#pragma once
#include "protocol.h"
namespace lasergame {
class ChangeReport {
 public:
  bool due(uint32_t value,uint32_t now) {
    if(seen&&(value==last||!elapsed(now,at,100)))return false;
    seen=true;last=value;at=now;return true;
  }
 private:
  bool seen=false;uint32_t last=0,at=0;
};
}
