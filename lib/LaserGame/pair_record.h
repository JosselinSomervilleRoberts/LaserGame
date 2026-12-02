#pragma once
#include "protocol.h"
namespace lasergame {
// Transition records only, not heartbeat timestamps. Gun uses EEPROM 18..23;
// targets use 32..55. Legacy identity, scores and the sibling map do not move.
inline uint8_t pairChecksum(const uint8_t* bytes, size_t size) {
  uint8_t crc = 0;
  for (size_t i=0;i<size;++i) {
    crc ^= bytes[i];
    for (uint8_t bit=0;bit<8;++bit) crc = crc & 0x80 ? uint8_t((crc<<1)^7) : uint8_t(crc<<1);
  }
  return crc;
}
inline void pairWrite32(uint8_t* bytes,uint32_t value) {
  for (uint8_t i=0;i<4;++i) bytes[i]=value>>(8*i);
}
inline uint32_t pairRead32(const uint8_t* bytes) {
  uint32_t value=0;for(uint8_t i=0;i<4;++i)value|=uint32_t(bytes[i])<<(8*i);return value;
}
inline bool pairRecordAbsent(const uint8_t* bytes,size_t size) {
  bool zero=true,erased=true;
  for(size_t i=0;i<size;++i){zero=zero&&bytes[i]==0;erased=erased&&bytes[i]==255;}
  return zero||erased;
}
inline void encodeGunCommit(uint32_t token,uint8_t (&bytes)[6]) {
  bytes[0]=0xc5;pairWrite32(bytes+1,token);bytes[5]=pairChecksum(bytes,5);
}
inline bool decodeGunCommit(const uint8_t* bytes,uint32_t& token) {
  if(bytes[0]!=0xc5||bytes[5]!=pairChecksum(bytes,5))return false;
  token=pairRead32(bytes+1);return true;
}
struct TargetPairRecord {
  uint8_t phase=0,gun=0,previousGun=0;
  bool previousAccepted=false;
  uint32_t token=0,previousState=0,proposedState=0;
};
inline void encodeTargetPair(const TargetPairRecord& record,uint8_t (&bytes)[24]) {
  memset(bytes,0,24);bytes[0]=0x50;bytes[1]=2;bytes[2]=record.phase;
  bytes[3]=record.gun;bytes[4]=record.previousGun;bytes[5]=record.previousAccepted;
  pairWrite32(bytes+6,record.token);pairWrite32(bytes+10,record.previousState);
  pairWrite32(bytes+14,record.proposedState);
  bytes[22]=pairChecksum(bytes,22);bytes[23]=bytes[22]^0xa7;
}
inline bool decodeTargetPair(const uint8_t* bytes,TargetPairRecord& record) {
  const bool legacy=bytes[1]==1;
  if(bytes[0]!=0x50||(bytes[1]!=1&&bytes[1]!=2)||bytes[2]>3||bytes[3]>(legacy?9:kPlayers)||bytes[4]>(legacy?9:kPlayers)||bytes[5]>1||
     bytes[22]!=pairChecksum(bytes,22)||bytes[23]!=(bytes[22]^0xa7))return false;
  for(uint8_t i=18;i<22;++i)if(bytes[i])return false;
  record.phase=bytes[2];record.gun=bytes[3];record.previousGun=bytes[4];record.previousAccepted=bytes[5];
  record.token=pairRead32(bytes+6);record.previousState=pairRead32(bytes+10);record.proposedState=pairRead32(bytes+14);
  if(record.previousState>(legacy?0x1ffffu:kTargetStateMask)||record.proposedState>(legacy?0x1ffffu:kTargetStateMask))return false;
  if(legacy){record.previousState=(record.previousState&0x7fffu)|((record.previousState&0x18000u)<<1);
    record.proposedState=(record.proposedState&0x7fffu)|((record.proposedState&0x18000u)<<1);}
  if(record.phase && (!record.gun||!record.token))return false;
  if(!record.phase && (record.gun||record.previousGun||record.previousAccepted||record.token||record.previousState||record.proposedState))return false;
  if(record.phase==3 && (record.previousGun||record.previousAccepted||record.previousState||record.proposedState))return false;
  return true;
}
}
