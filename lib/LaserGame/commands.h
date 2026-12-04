#pragma once
#include "protocol.h"
#include "radio_reports.h"

namespace lasergame {
struct Command {
  Mac to;
  Packet packet;
  uint8_t remaining = 0;
  uint8_t authority = 0;
  bool announceMain = false;
  uint32_t lastSend = 0;
  bool resyncMetadata()const{return packet.idMessage==MainClaim&&validPlayer(authority)&&packet.value==authority&&packet.term;}
};
struct CommandQueue {
  // Nine fixed gun slots plus the selected probe, claim and update targets.
  static constexpr uint8_t kCapacity=kPlayers+3;
  Command items[kCapacity];
  bool pendingFor(const Mac& mac)const{for(const auto& e:items)if(e.remaining&&e.to==mac)return true;return false;}
  bool canAddDevice(const Mac& mac)const{if(pendingFor(mac))return false;if(isGun(mac))return true;if(!isTarget(mac))return false;for(uint8_t i=kPlayers;i<kCapacity;++i)if(!items[i].remaining)return true;return false;}
  bool metadataRepairReady(const Mac& mac,uint32_t now)const{
    if(!canAddDevice(mac))return false;
    for(const auto& entry:items)if(entry.to==mac&&entry.resyncMetadata()&&!elapsed(now,entry.lastSend,5000))return false;
    return true;
  }
  void cancel(const Mac& mac,uint8_t message,uint32_t value,uint32_t term){
    for(auto& e:items)if(e.remaining&&e.to==mac&&e.packet.idMessage==message&&e.packet.value==value&&e.packet.term==term)e.remaining=0;
  }
  bool add(uint8_t player, const Packet& packet, uint32_t now, uint8_t authority=0) {
    if (player < 1 || player > kPlayers || items[player - 1].remaining) return false;
    auto& entry = items[player - 1];
    entry.to = gunMac(player); entry.packet = packet; entry.remaining = 3; entry.lastSend = now - 250;
    entry.authority=authority;
    entry.announceMain=packet.idMessage==RelayUpdate||entry.resyncMetadata();
    return true;
  }
  bool addDevice(const Mac& mac, const Packet& packet, uint32_t now, uint8_t authority=0) {
    if (isGun(mac)) return add(mac.bytes[5], packet, now,authority);
    if (!isTarget(mac)) return false;
    for (int i = kPlayers; i < kCapacity; ++i) if (items[i].to == mac && items[i].remaining) return false;
    for (int i = kPlayers; i < kCapacity; ++i) if (!items[i].remaining) {
      auto& entry = items[i];
      entry.to = mac; entry.packet = packet; entry.remaining = 3; entry.lastSend = now - 250;
      entry.authority=authority;
      entry.announceMain=packet.idMessage==RelayUpdate||entry.resyncMetadata();
      return true;
    }
    return false;
  }
  void cancelStale(uint8_t main,uint32_t term) {
    for(auto& entry:items)if(entry.remaining&&(entry.authority!=main||entry.packet.term!=term))entry.remaining=0;
  }
  bool next(uint32_t now, Outgoing& outgoing) {
    for (auto& entry : items) if (entry.remaining && elapsed(now, entry.lastSend, entry.packet.idMessage==RelayUpdate?125:250)) {
      // Updates announce Main before pulling. Explicit reconciliation also
      // asks for fresh metadata, even when the receiver already knows Main.
      // Reuse this phase: three paced pairs, one send per loop, no extra slot.
      if(entry.announceMain) {
        outgoing={entry.to,Packet(MainClaim,entry.authority)};
        outgoing.packet.term=entry.packet.term;
        if(entry.resyncMetadata())outgoing.packet.inSession(entry.packet.session());
        entry.announceMain=false;
      } else {
        outgoing = {entry.to, entry.resyncMetadata()?Packet(kMetadataRequest,0):entry.packet};
        --entry.remaining;entry.announceMain=entry.packet.idMessage==RelayUpdate||entry.resyncMetadata();
      }
      entry.lastSend = now;
      return true; // One send per loop, not a broadcast burst.
    }
    return false;
  }
};
} // namespace lasergame
