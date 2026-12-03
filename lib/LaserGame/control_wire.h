#pragma once
#include <stddef.h>
#include <stdint.h>
#include <string.h>
#include "protocol.h"
namespace lasergame {
constexpr size_t kControlHeaderBytes = 16, kControlPayloadBytes = 128, kControlMaxBytes = 148;
// Current operations carry at most one 32-byte rule/defaults record. Keep the
// legacy wire limit independent; active command storage needs exactly 21+32+4.
constexpr size_t kCommandBufferBytes=57;
constexpr const char* kControlMime = "application/vnd.lasergame.control";
constexpr const char* kAckMime = "application/vnd.lasergame.ack";
// LGC1: request at 4, opcode/target at 8, size at 10, expected revision at 12,
// payload at 16, then CRC32. LGA1 is a separate 20-byte request-bound reply.
enum ControlOp : uint8_t {
  RenamePlayer = 1,
  AssignTeam = 2,
  EditTeam = 3,
  EditRules = 4,
  AdjustClock = 5,
  PlayerAction = 6,
  EditCheats = 7,
  MatchAction = 8,
  TestSound = 9,
  EditSoundMap = 10,
  SaveDefaults = 11,
  ResetRules = 12,
  FreeForAll = 13,
  EditVolume = 14,
  ResetDevice = 15,
  SelectMain = 16,
  LowPower = 17,
  TargetSetup = 18,
  TestMode = 19
};
enum AckCode : uint16_t {
  AckOk = 0,
  AckInvalid = 1,
  AckConflict = 2,
  AckNotMain = 3,
  AckBusy = 4,
  AckStorage = 5,
  AckTimeout = 6,
  AckUnavailable = 7,
  AckUpgrade = 8
};
inline uint16_t controlRead16(const uint8_t* bytes) {
  return uint16_t(bytes[0]) | (uint16_t(bytes[1]) << 8);
}
inline uint32_t controlRead32(const uint8_t* bytes) {
  return uint32_t(bytes[0]) | (uint32_t(bytes[1]) << 8) | (uint32_t(bytes[2]) << 16) |
         (uint32_t(bytes[3]) << 24);
}
inline void controlWrite16(uint8_t* bytes, uint16_t value) {
  bytes[0] = uint8_t(value);
  bytes[1] = uint8_t(value >> 8);
}
inline void controlWrite32(uint8_t* bytes, uint32_t value) {
  for (uint8_t i = 0; i < 4; ++i) bytes[i] = uint8_t(value >> (8 * i));
}
inline uint32_t controlCrc(const uint8_t* bytes, size_t size) {
  uint32_t crc = UINT32_MAX;
  for (size_t i = 0; i < size; ++i) {
    crc ^= bytes[i];
    for (uint8_t bit = 0; bit < 8; ++bit) crc = (crc >> 1) ^ (crc & 1 ? 0xedb88320u : 0);
  }
  return ~crc;
}
struct ControlView {
  // The decoded view borrows the caller's frame; keep that storage alive until
  // the validated command is copied or executed by the serviced loop.
  uint32_t request = 0, expectedRevision = 0;
  uint8_t operation = 0, target = 0;
  uint8_t expectedMain = 0;
  uint32_t expectedMainTerm = 0;
  const uint8_t* payload = nullptr;
  size_t size = 0;
};
inline bool controlShape41(uint8_t operation, uint8_t target, size_t size) {
  const bool player = target >= 1 && target <= 9;
  switch (operation) {
    case RenamePlayer:
      return player && size == 8;
    case AssignTeam:
      return player && size == 1;
    case EditTeam:
      return target <= 7 && size == 12;
    case EditRules:
      return !target && size == 32;
    case AdjustClock:
      return !target && size == 4;
    case PlayerAction:
      return player && size == 3;
    case EditCheats:
      return player && size == 1;
    case MatchAction:
      return !target && size == 3;
    case TestSound:
      return player && size == 1;
    case EditSoundMap:
      return player && size == 29;
    default:
      return false;
  }
}
inline bool decodeControl41(const uint8_t* bytes, size_t size, ControlView& output) {
  if (!bytes || size < 20 || size > kControlMaxBytes || memcmp(bytes, "LGC\1", 4)) return false;
  const size_t payload = controlRead16(bytes + 10);
  if (payload > kControlPayloadBytes || size != kControlHeaderBytes + payload + 4 ||
      !controlRead32(bytes + 4) || !controlShape41(bytes[8], bytes[9], payload) ||
      controlRead32(bytes + size - 4) != controlCrc(bytes, size - 4))
    return false;
  output.request = controlRead32(bytes + 4);
  output.operation = bytes[8];
  output.target = bytes[9];
  output.expectedRevision = controlRead32(bytes + 12);
  output.payload = bytes + 16;
  output.size = payload;
  return true;
}
inline size_t encodeControl41(uint8_t* bytes, size_t capacity, uint32_t request, uint8_t operation,
                              uint8_t target, uint32_t expected, const uint8_t* payload,
                              size_t size) {
  if (!bytes || !request || !controlShape41(operation, target, size) || (size && !payload) ||
      capacity < 20 + size)
    return 0;
  memcpy(bytes, "LGC\1", 4);
  controlWrite32(bytes + 4, request);
  bytes[8] = operation;
  bytes[9] = target;
  controlWrite16(bytes + 10, uint16_t(size));
  controlWrite32(bytes + 12, expected);
  if (size) memcpy(bytes + 16, payload, size);
  controlWrite32(bytes + 16 + size, controlCrc(bytes, 16 + size));
  return size + 20;
}
inline void encodeAck41(uint8_t (&bytes)[20], uint32_t request, uint16_t status, AckCode code,
                        uint32_t revision) {
  memcpy(bytes, "LGA\1", 4);
  controlWrite32(bytes + 4, request);
  controlWrite16(bytes + 8, status);
  controlWrite16(bytes + 10, uint16_t(code));
  controlWrite32(bytes + 12, revision);
  controlWrite32(bytes + 16, controlCrc(bytes, 16));
}
inline bool controlShape42(uint8_t operation, uint8_t target, size_t size) {
  if (operation == SaveDefaults) return !target && size == 32;
  if (operation == ResetRules) return !target && !size;
  return controlShape41(operation, target, size);
}
inline bool decodeControl42(const uint8_t* bytes, size_t size, ControlView& output) {
  if (!bytes || size < 20 || size > 148 || memcmp(bytes, "LGC\2", 4)) return false;
  const size_t length = controlRead16(bytes + 10);
  if (length > 128 || size != 20 + length || !controlRead32(bytes + 4) ||
      !controlShape42(bytes[8], bytes[9], length) ||
      controlRead32(bytes + size - 4) != controlCrc(bytes, size - 4))
    return false;
  output.request = controlRead32(bytes + 4);
  output.operation = bytes[8];
  output.target = bytes[9];
  output.expectedRevision = controlRead32(bytes + 12);
  output.payload = bytes + 16;
  output.size = length;
  return true;
}
inline size_t encodeControl42(uint8_t* bytes, size_t capacity, uint32_t request, uint8_t operation,
                              uint8_t target, uint32_t revision, const uint8_t* payload,
                              size_t size) {
  if (!bytes || !request || !controlShape42(operation, target, size) || (size && !payload) ||
      capacity < size + 20)
    return 0;
  memcpy(bytes, "LGC\2", 4);
  controlWrite32(bytes + 4, request);
  bytes[8] = operation;
  bytes[9] = target;
  controlWrite16(bytes + 10, size);
  controlWrite32(bytes + 12, revision);
  if (size) {
    memcpy(bytes + 16, payload, size);
  }
  controlWrite32(bytes + 16 + size, controlCrc(bytes, 16 + size));
  return size + 20;
}
inline void encodeAck42(uint8_t (&bytes)[20], uint32_t request, uint16_t status, AckCode code,
                        uint32_t revision) {
  encodeAck41(bytes, request, status, code, revision);
  bytes[3] = 2;
  controlWrite32(bytes + 16, controlCrc(bytes, 16));
}
inline bool controlShape43(uint8_t operation, uint8_t target, size_t size) {
  if (operation == MatchAction && !target && size == 5) return true;
  if (operation == EditVolume) return target >= 1 && target <= 9 && size == 1;
  return operation == FreeForAll ? !target && size == 11
                                   : controlShape42(operation, target, size);
}
inline bool controlShape48(uint8_t operation,uint8_t target,size_t size){
  const bool player=validPlayer(target);
  switch(operation){
    case RenamePlayer:return player&&size==8;
    case AssignTeam:case EditCheats:case TestSound:case EditVolume:return player&&size==1;
    case EditTeam:return target<kTeams&&size==12;
    case EditRules:case SaveDefaults:return !target&&size==32;
    case AdjustClock:return !target&&size==4;
    case PlayerAction:return player&&size==3;
    case MatchAction:return !target&&(size==3||size==5);
    case EditSoundMap:return player&&size==29;
    case ResetRules:return !target&&!size;
    case FreeForAll:return !target&&size==size_t(kPlayers)+2;
    case ResetDevice:return !target&&size==3;
    case SelectMain:return player&&!size;
    case LowPower:return !target&&(size==1||size==3);
    case TargetSetup:return !target&&size==2;
    case TestMode:return !target&&size==1;
    default:return false;
  }
}
inline bool controlValues(uint8_t operation,const uint8_t* payload,size_t size){
  if(operation==LowPower)return payload&&(size==1?payload[0]<=1:
    size==3&&payload[2]<=1&&((payload[0]==1||payload[0]==3)?validPlayer(payload[1]):payload[0]==2&&payload[1]&&payload[1]!=255));
  if(operation==TargetSetup)return payload&&payload[0]&&payload[0]!=255&&payload[1]%16==0;
  if(operation==TestMode)return payload&&payload[0]<=1;
  if(operation==ResetDevice)return payload&&payload[2]%16==0&&(payload[0]==1?validPlayer(payload[1]):payload[0]==2&&payload[1]&&payload[1]!=255);
  if(operation==AssignTeam)return payload&&payload[0]<kTeams;
  if(operation==FreeForAll)return payload&&validTeamAssignments(controlRead16(payload),payload+2,true);
  return true;
}
// Current v4 and historical v3 share their bounded header, not their capacities.
inline bool decodeScopedControl(const uint8_t* bytes,size_t size,ControlView& output,uint8_t version){
  if (!bytes || size < 25 || size > 148 || memcmp(bytes,"LGC",3) || bytes[3]!=version || (version!=3&&version!=4)) return false;
  const size_t length = controlRead16(bytes + 10);
  if (length > 123 || size != 25 + length || !controlRead32(bytes + 4) || bytes[16] < 1 ||
      bytes[16] > (version==4?kPlayers:9) || !controlRead32(bytes + 17) ||
      !(version==4?controlShape48(bytes[8],bytes[9],length):controlShape43(bytes[8],bytes[9],length)) ||
      (version==4&&!controlValues(bytes[8],bytes+21,length)) ||
      controlRead32(bytes + size - 4) != controlCrc(bytes, size - 4))
    return false;
  output.request = controlRead32(bytes + 4);
  output.operation = bytes[8];
  output.target = bytes[9];
  output.expectedRevision = controlRead32(bytes + 12);
  output.expectedMain = bytes[16];
  output.expectedMainTerm = controlRead32(bytes + 17);
  output.payload = bytes + 21;
  output.size = length;
  return true;
}
inline bool decodeControl43(const uint8_t* bytes,size_t size,ControlView& output){return decodeScopedControl(bytes,size,output,3);}
inline bool decodeControl48(const uint8_t* bytes,size_t size,ControlView& output){return decodeScopedControl(bytes,size,output,4);}
inline size_t encodeScopedControl(uint8_t* bytes, size_t capacity, uint32_t request, uint8_t operation,
                              uint8_t target, uint32_t revision, const uint8_t* payload,
                              size_t size, uint8_t main, uint32_t term,uint8_t version) {
  if (!bytes || !request || main < 1 || main > (version==4?kPlayers:9) || !term || size > 123 ||
      (version!=3&&version!=4)||
      !(version==4?controlShape48(operation,target,size):controlShape43(operation,target,size)) || (size && !payload) || capacity < size + 25)
    return 0;
  if(version==4&&!controlValues(operation,payload,size))return 0;
  memcpy(bytes, "LGC", 3);bytes[3]=version;
  controlWrite32(bytes + 4, request);
  bytes[8] = operation;
  bytes[9] = target;
  controlWrite16(bytes + 10, size);
  controlWrite32(bytes + 12, revision);
  bytes[16] = main;
  controlWrite32(bytes + 17, term);
  if (size) memcpy(bytes + 21, payload, size);
  controlWrite32(bytes + 21 + size, controlCrc(bytes, 21 + size));
  return size + 25;
}
inline size_t encodeControl43(uint8_t* bytes,size_t capacity,uint32_t request,uint8_t operation,
                              uint8_t target,uint32_t revision,const uint8_t* payload,size_t size,uint8_t main,uint32_t term){
  return encodeScopedControl(bytes,capacity,request,operation,target,revision,payload,size,main,term,3);
}
inline size_t encodeControl48(uint8_t* bytes,size_t capacity,uint32_t request,uint8_t operation,
                              uint8_t target,uint32_t revision,const uint8_t* payload,size_t size,uint8_t main,uint32_t term){
  return encodeScopedControl(bytes,capacity,request,operation,target,revision,payload,size,main,term,4);
}
inline void encodeAck43(uint8_t (&bytes)[20], uint32_t request, uint16_t status, AckCode code,
                        uint32_t revision) {
  encodeAck41(bytes, request, status, code, revision);
  bytes[3] = 3;
  controlWrite32(bytes + 16, controlCrc(bytes, 16));
}
inline void encodeAck48(uint8_t (&bytes)[20],uint32_t request,uint16_t status,AckCode code,uint32_t revision){
  encodeAck41(bytes,request,status,code,revision);bytes[3]=4;
  controlWrite32(bytes+16,controlCrc(bytes,16));
}
}  // namespace lasergame
