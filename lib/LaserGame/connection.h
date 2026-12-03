#pragma once
#include "protocol.h"
#include "power_policy.h"
#include "pair_record.h"

namespace lasergame {
struct GunPeer {
  Mac mac;
  bool paired = false;
  bool online = false;
  bool validated = false;
  bool committed = false;
  bool prepared = false, commitReady = false;
  bool stateEchoed=false,lowPower=false;uint8_t pingAttempts=0;
  uint32_t lastSeen = 0, lastPing = 0, lastRetry = 0, challenge = 0, challengeStarted = 0;
};

class GunConnection {
 public:
  GunPeer peers[2];
  Mac expectedBack;
  Outbox out;
  uint32_t state = targetState(0, false, true, false, true);
  uint16_t match = 0;
  uint32_t pairingStarted = 0;
  bool pairing = false;
  uint8_t pairHue = 0;
  uint32_t pairRevision = 0, requestedAt = 0;
  bool pairRequested = false, replacementPending = false;
  uint32_t commitToken = 0;
  uint32_t previousCommitToken = 0;
  bool cacheCommitted = false;
  bool lowPower=false;
  Mac previousPair[2];
  uint8_t previousHue = 0;
  void requestPairing(uint32_t now) {
    if (lowPower || (state & (1 << 10))) return;
    pairRequested = true; requestedAt = now;
  }

  void restore(uint8_t slot, const Mac& mac) {
    if (slot < 2 && isTarget(mac)) { peers[slot].mac = mac; peers[slot].paired = true;
      cacheCommitted=peers[0].mac.valid()&&peers[1].mac.valid(); }
  }
  void restoreCommitToken(uint32_t token) {
    commitToken=token;cacheCommitted=peers[0].mac.valid()&&peers[1].mac.valid();
  }
  void unpair() {
    for (auto& peer : peers) {
      out.send(peer.mac, Unpair, 0);
      peer = GunPeer();
    }
    expectedBack = Mac();
    pairing = false;
    for (auto& old : previousPair) { if (old.valid()) out.send(old, Unpair, 0); old = Mac(); }
    pairRequested = replacementPending = false;
    commitToken = 0;
    previousCommitToken = 0;
    cacheCommitted = false;
  }
  bool linked() const { return peers[0].online && peers[1].online && peers[0].validated && peers[1].validated; }
  bool finalized() const { return cacheCommitted && !pairing && linked() && peers[0].committed && peers[1].committed; }
  bool ready() const { return finalized() && !lowPower && !peers[0].lowPower && !peers[1].lowPower; }
  void commit(const Mac& to, uint8_t phase) {
    const uint8_t before = out.count;
    out.send(to, PairCommit, phase);
    if (out.count != before) out.items[before].packet.term = commitToken;
  }
  void requestCommit(uint32_t now) {
    if (!linked()) return;
    if (!commitToken) commitToken = now ? now : 1;
    const bool prepared=peers[0].prepared&&peers[1].prepared;
    const uint8_t phase=prepared?(cacheCommitted?5:3):1;
    commit(peers[0].mac,phase);commit(peers[1].mac,phase);
  }
  int slot(const Mac& mac) const {
    for (int i = 0; i < 2; ++i) if (peers[i].mac.valid() && peers[i].mac == mac) return i;
    return -1;
  }
  void ping(GunPeer& peer, uint32_t now) {
    // Keep one challenge outstanding so delayed replies aren't invalidated.
    if (!peer.challenge || elapsed(now, peer.challengeStarted, lowPower?kLowPowerTimeout410:kTimeoutMs)) {
      peer.challenge = now ? now : 1;
      peer.challengeStarted = now;
      peer.pingAttempts=0;
    }
    const uint8_t before=out.count;out.send(peer.mac,Ping,peer.challenge);
    if(out.count>before){out.items[before].packet.term=state|kPingStateMarker;out.items[before].packet.inSession(match);++peer.pingAttempts;}
    // Finalization repeats only until the application's exact phase-6 ACKs.
    if (!finalized()&&linked()) requestCommit(now);
    peer.lastPing = now;
  }
  void receive(const Mac& from, const Packet& packet, uint32_t now) {
    if(lowPower&&(packet.idMessage==JoinFront||packet.idMessage==JoinBack))return;
    if (!isTarget(from) || packet.reserved[0] != kProtocolVersion) return;
    int index = slot(from);
    if (replacementPending && index < 0 && (from == previousPair[0] || from == previousPair[1])) return;
    if (index < 0 && (packet.idMessage == Reconnect || packet.idMessage == ProbeReply)) {
      // Heal a lost explicit unpair: a target still remembering us must forget.
      out.send(from, Unpair, 0);
      return;
    }
    if (packet.idMessage == JoinFront || packet.idMessage == JoinBack) {
      if ((packet.value & 0xffff0000) || (uint8_t(packet.value) % 16)) return;
      const bool front = packet.idMessage == JoinFront;
      const uint8_t sibling = (packet.value >> 8) & 255;
      if (front && (!sibling || sibling == 255 || sibling == from.bytes[5])) return;
      if (front && index == 0 && peers[1].mac.valid() && sibling != peers[1].mac.bytes[5]) {
        if (!pairRequested || elapsed(now, requestedAt, kPairingMs) || pairing) return;
        index = -1;
      }
      if (front && index < 0) {
        if (!pairRequested || elapsed(now,requestedAt,kPairingMs) || (state&(1<<10))) {
          out.send(from,Accept,2); return;
        }
        if (peers[0].mac.valid() || peers[1].mac.valid()) {
          if (!pairRequested || elapsed(now, requestedAt, kPairingMs) || pairing || (state & (1 << 10))) return;
          previousPair[0] = peers[0].mac; previousPair[1] = peers[1].mac; previousHue = pairHue;
          previousCommitToken = commitToken;
          replacementPending = true;
          peers[0] = GunPeer(); peers[1] = GunPeer();
        }
        peers[0].mac = from;
        expectedBack = from;
        expectedBack.bytes[5] = sibling;
        pairHue = uint8_t(packet.value);
        pairing = true;
        pairingStarted = now;
        commitToken = 0;
        cacheCommitted = false;
        index = 0;
      } else if (!front && index < 0) {
        if (!peers[0].paired || from != expectedBack ||
            sibling != peers[0].mac.bytes[5] || uint8_t(packet.value) != pairHue) return;
        peers[1].mac = from;
        index = 1;
      }
      if (index != (front ? 0 : 1)) return;
      if (!front && (!peers[0].paired || from != expectedBack || sibling != peers[0].mac.bytes[5] || uint8_t(packet.value) != pairHue)) return;
      peers[index].validated = true;
      if (front && sibling && sibling != 255 && sibling != from.bytes[5]) {
        expectedBack = from;
        expectedBack.bytes[5] = sibling;
        pairHue = uint8_t(packet.value);
      }
      out.send(from, Accept, 1);
      ping(peers[index], now);
    } else if (index >= 0 && (packet.idMessage == Reconnect || packet.idMessage == ProbeReply)) {
      if (!peers[index].paired) return;
      if (packet.value > 0xffff || uint8_t(packet.value) % 16) return;
      if (index == 1 && (!expectedBack.valid() || !peers[0].validated ||
          from != expectedBack || uint8_t(packet.value >> 8) != peers[0].mac.bytes[5] || uint8_t(packet.value) != pairHue)) return;
      if (index == 0 && packet.value <= 0xffff && !(uint8_t(packet.value) % 16)) {
        const uint8_t sibling = (packet.value >> 8) & 255;
        if (!sibling || sibling == 255 || sibling == from.bytes[5] ||
            (peers[1].mac.valid() && sibling != peers[1].mac.bytes[5])) return;
        expectedBack = from;
        expectedBack.bytes[5] = sibling;
        pairHue = uint8_t(packet.value);
      }
      peers[index].validated = true;
      if(packet.idMessage==Reconnect&&peers[index].committed){
        // A rebooted target must re-confirm persisted finalization; heartbeat
        // traffic alone is never proof. Duplicate retries cannot clear progress.
        auto& peer=peers[index];peer.online=false;
        peer.prepared=peer.commitReady=peer.committed=false;peer.challenge=0;
        peer.stateEchoed=false;
      }
      out.send(from, Accept, 1);
      ping(peers[index], now);
    } else if (index >= 0 && packet.idMessage == Pong) {
      auto& peer = peers[index];
      if (!peer.validated || !peer.challenge || packet.value != peer.challenge || elapsed(now, peer.challengeStarted, lowPower?kLowPowerTimeout410:kTimeoutMs)) return;
      if(!(packet.term&kPingStateMarker)||(packet.term&~(kPingStateMarker|kTargetStateMask)))return;
      if(packet.session()!=match)return;
      peer.lowPower=packet.term&kLowPowerStateBit410;
      const bool piggy=packet.term&kPingStateMarker;
      const bool echoed=piggy&&(packet.term&kTargetStateMask&~kLowPowerStateBit410)==(state&~kLowPowerStateBit410);
      peer.stateEchoed=echoed;
      const bool firstFront = index == 0 && !peer.paired;
      peer.lastSeen = now;
      peer.online = true;
      peer.paired = true;
      if(echoed){peer.challenge=0;peer.pingAttempts=0;}
      if (firstFront) {
        if (!peers[1].mac.valid() && expectedBack.valid()) peers[1].mac = expectedBack;
      }
      if (!finalized()) requestCommit(now);
    } else if (index >= 0 && packet.idMessage == PairCommit) {
      auto& peer = peers[index];
      if ((packet.value != 2 && packet.value != 4 && packet.value != 6) || !commitToken || packet.term != commitToken ||
          !peer.online || !peer.validated || elapsed(now, peer.lastSeen, kTimeoutMs)) return;
      bool changed=false;
      if(packet.value==2 && !peer.prepared) {peer.prepared=true;changed=true;}
      if(packet.value==4 && peer.prepared && !peer.commitReady) {peer.commitReady=true;changed=true;}
      if(packet.value==6 && cacheCommitted && peer.prepared && !peer.committed) {peer.committed=true;changed=true;}
      if(!changed)return; // Duplicate receipts do not create an echo/send storm.
      if (!linked()) return;
      if (!cacheCommitted && peers[0].commitReady && peers[1].commitReady) {
        cacheCommitted=true;
        for (auto& old : previousPair) { if (old.valid() && old != peers[0].mac && old != expectedBack) out.send(old, Unpair, 0); old = Mac(); }
        pairRequested = replacementPending = false;
        previousCommitToken=0;
        ++pairRevision;
      }
      if(cacheCommitted&&peers[0].committed&&peers[1].committed)pairing=false;
      if(!finalized())requestCommit(now);
    }
  }
  void tick(uint32_t now) {
    const uint32_t cadence=lowPower?kLowPowerHeartbeat410:state&(1u<<10)?kHeartbeatMs:kLobbyHeartbeatMs;
    const bool changed=!stateKnown||lastState!=state||lastStateMatch!=match;
    if(changed){stateKnown=true;lastState=state;lastStateMatch=match;for(auto& peer:peers){peer.stateEchoed=false;peer.lastPing=now-cadence;}}
    if (pairRequested && elapsed(now, requestedAt, kPairingMs)) pairRequested = false;
    if (pairing && !cacheCommitted && elapsed(now, pairingStarted, kPairingMs)) {
      // Keep confirmed identities; forget unconfirmed candidates, not the pair.
      for (auto& peer : peers) if (!peer.paired) peer = GunPeer();
      if (replacementPending) {
        for (auto& peer : peers) if (peer.mac.valid()) out.send(peer.mac, Unpair, 0);
        peers[0] = GunPeer(); peers[1] = GunPeer();
        restore(0,previousPair[0]); restore(1,previousPair[1]);
        expectedBack = previousPair[1]; pairHue = previousHue;
        previousPair[0] = previousPair[1] = Mac(); replacementPending = false;
      } else {
        for (auto& peer:peers) { out.send(peer.mac,Unpair,0); peer=GunPeer(); }
        expectedBack=Mac();
      }
      pairing = false;
      commitToken = previousCommitToken;
      previousCommitToken = 0;
      cacheCommitted=peers[0].mac.valid()&&peers[1].mac.valid();
    }
    for (auto& peer : peers) {
      if (!peer.mac.valid()) continue;
      if (peer.online && elapsed(now, peer.lastSeen, lowPower?kLowPowerTimeout410:kTimeoutMs)) {
        peer.online = false;
        peer.committed = false;
        peer.prepared = peer.commitReady = false;
        peer.challenge = 0;
      }
      const uint32_t interval=lowPower?cadence:peer.challenge?(peer.pingAttempts<4?kPingRepairMs:kHeartbeatMs):cadence;
      if(peer.validated&&elapsed(now,peer.lastPing,interval))ping(peer,now);
      if (!peer.online && elapsed(now, peer.lastRetry, lowPower?kLowPowerHeartbeat410:kRetryMs)) {
        out.send(peer.mac, peer.paired ? Probe : Accept, peer.paired ? 0 : 1);
        peer.lastRetry = now;
      }
    }
  }
 private:
  uint32_t lastState=0;uint16_t lastStateMatch=0;bool stateKnown=false;
};

class TargetConnection {
 public:
  Mac gun, sibling;
  Outbox out;
  uint8_t position = 1, baseHue = 0;
  bool paired = false, online = false, pending = false, accepted = false;
  bool lowPower=false,gunLowPower=false;
  uint32_t lastSeen = 0, lastRetry = 0, pairingStarted = 0, lastInvite = 0;
  uint32_t state = targetState(0, false, true, false, true);
  uint16_t match = 0;
  Mac previousGun;
  uint32_t previousState = 0;
  bool previousAccepted = false;
  uint32_t preparedToken = 0;
  uint32_t proposedState = 0;
  uint8_t transactionPhase = 0;
  bool reservedForRound() const {return (state | (pending?proposedState:0))&(1<<10);}
  bool readyToPair(uint32_t now) const {
    if (lowPower || reservedForRound()) return false;
    if (pending) return preparedToken && elapsed(now,lastSeen,5000);
    return !paired || elapsed(now,lastSeen,5000);
  }
  void encodePairRecord(uint8_t (&bytes)[24]) const {
    TargetPairRecord record;
    if(preparedToken) {
      record.phase=transactionPhase;record.gun=gun.bytes[5];record.token=preparedToken;
      if(pending) {record.previousGun=isGun(previousGun)?previousGun.bytes[5]:kUnknownPlayer;record.previousAccepted=previousAccepted;
        record.previousState=previousState;record.proposedState=proposedState;}
    }
    encodeTargetPair(record,bytes);
  }
  bool restorePairRecord(const uint8_t* bytes,uint32_t now) {
    TargetPairRecord record;if(!decodeTargetPair(bytes,record))return false;
    if(!record.phase) {preparedToken=0;transactionPhase=0;previousGun=Mac();pending=online=accepted=false;return true;}
    gun=gunMac(record.gun);preparedToken=record.token;
    transactionPhase=record.phase;
    paired=record.phase==3;pending=record.phase==1||record.phase==2;online=accepted=false;
    previousGun=validPlayer48(record.previousGun)?gunMac(record.previousGun):Mac();previousAccepted=record.previousAccepted;
    previousState=record.previousState;
    if(pending) {proposedState=record.proposedState;state=proposedState&~uint32_t(1<<10);}
    else proposedState=state;
    lastSeen=pairingStarted=lastRetry=now;return true;
  }

  void restore(const Mac& mac) { if (isGun(mac)) { gun = mac; paired = true; } }
  void unpair() {
    gun = Mac();
    gunLowPower=false;
    paired = online = pending = accepted = false;
    state = targetState(baseHue, false, true, false, true);
    previousGun = Mac();
    preparedToken = 0;
    transactionPhase = 0;
  }
  void cancelPair() {
    if (!previousGun.valid()) { unpair(); return; }
    gun = previousGun; previousGun = Mac(); state = previousState;
    paired = true; online = pending = false; accepted = previousAccepted;
    preparedToken = 0;
    transactionPhase = 0;
  }
  void beginPair(const Mac& mac, uint32_t now, bool explicitRequest = false) {
    if (lowPower || !isGun(mac) || !isTarget(sibling) || (state & (1 << 10))) return;
    if (pending) {
      if(!explicitRequest || !readyToPair(now))return;
      cancelPair();
    }
    if (paired && !explicitRequest) return;
    if (paired && gun != mac && !readyToPair(now)) return;
    previousGun = paired ? gun : Mac(); previousState = state; previousAccepted = accepted;
    gun = mac;
    gunLowPower=false;
    paired = online = accepted = false;
    pending = true;
    pairingStarted = now;
    preparedToken = 0; transactionPhase = 0; proposedState = state;
    request();
    lastRetry = now;
  }
  void pairFromIr(const Mac& mac, uint32_t now) {
    if (!readyToPair(now) || !isGun(mac)) return;
    if (position == 1) beginPair(mac,now,true);
    else if (position == 2 && isTarget(sibling)) out.send(sibling,InviteBack,mac.bytes[5]|(uint32_t(kUnknownPlayer)<<8));
  }
  void request() {
    const uint8_t before=out.count;
    out.send(gun, paired ? Reconnect : (position == 1 ? JoinFront : JoinBack),
             baseHue | (uint32_t(sibling.bytes[5]) << 8));
    if(out.count!=before)out.items[before].packet.term=preparedToken;
  }
  void receive(const Mac& from, const Packet& packet, uint32_t now) {
    if (packet.reserved[0] != kProtocolVersion) return;
    if (packet.idMessage == InviteBack) {
      const uint8_t requestedId=packet.value&255,previousId=(packet.value>>8)&255;
      if (from == sibling && validPlayer48(requestedId) && (validPlayer48(previousId)||previousId==kUnknownPlayer) &&
          !(packet.value&0xffff0000) && packet.term<=kTargetStateMask &&
          (position==2 || (previousId==kUnknownPlayer && !packet.term))) {
        const Mac requested = gunMac(uint8_t(packet.value));
        beginPair(requested, now, position == 1 || ((paired || pending) && gun != requested));
        // The fixed front is the kit association source. This keeps rollback
        // owners identical if a new IR attempt interrupts one-side finalization.
        if(position==2 && pending && gun==requested && !preparedToken) {
          previousGun=validPlayer48(previousId)?gunMac(previousId):Mac();previousState=packet.term;previousAccepted=false;
        }
      }
      return;
    }
    if (!gun.valid() || from != gun) return;
    switch (packet.idMessage) {
      case Accept:
        if (!(pending || paired)) break;
        if (packet.value == 1) accepted = true;
        else if (packet.value == 2 && pending) cancelPair();
        break;
      case Ping:
        if (!accepted || !packet.value) break;
        if(!(packet.term&kPingStateMarker)||(packet.term&~(kPingStateMarker|kTargetStateMask)))break;
        gunLowPower=packet.term&kLowPowerStateBit410;
        match=packet.session();proposedState=(packet.term&kTargetStateMask&~kLowPowerStateBit410)|(lowPower?kLowPowerStateBit410:0);
        state=pending?proposedState&~uint32_t(1<<10):proposedState;
        online = true;
        if (!pending) paired = true;
        lastSeen = now;
        {const uint8_t before=out.count;out.send(gun,Pong,packet.value);
         if(out.count>before&&(packet.term&kPingStateMarker)){out.items[before].packet.term=proposedState|kPingStateMarker;out.items[before].packet.inSession(match);}}
        break;
      case PairCommit:
        if (!accepted || !online || !packet.term || elapsed(now,lastSeen,kTimeoutMs)) break;
        if (packet.value == 1) {
          if (pending && preparedToken && preparedToken != packet.term) break;
          preparedToken = packet.term;
          if(!transactionPhase)transactionPhase=pending?1:3;
          const uint8_t before = out.count;
          out.send(gun, PairCommit, 2);
          if (out.count != before) out.items[before].packet.term = preparedToken;
        } else if (packet.value == 3 && packet.term == preparedToken) {
          if(pending)transactionPhase=2;
          const uint8_t before=out.count;out.send(gun,PairCommit,4);
          if(out.count!=before)out.items[before].packet.term=preparedToken;
        } else if (packet.value == 5 && packet.term == preparedToken) {
          transactionPhase=3;paired = true; pending = false; previousGun = Mac(); state = proposedState;
          const uint8_t before=out.count;out.send(gun,PairCommit,6);
          if(out.count!=before)out.items[before].packet.term=preparedToken;
        }
        break;
      case Probe:
        if (paired) out.send(gun, ProbeReply, baseHue | (uint32_t(sibling.bytes[5]) << 8));
        break;
      case Unpair: if (pending) cancelPair(); else unpair(); break;
      default: break;
    }
  }
  void tick(uint32_t now) {
    if (online && elapsed(now, lastSeen, (lowPower||gunLowPower)?kLowPowerTimeout410:kTimeoutMs)) online = false;
    // A prepared transition is a promise to the coordinator. It must recover
    // through its saved token, an explicit rejection, or new deliberate IR;
    // a timeout alone cannot split a kit after one target finalized/rebooted.
    if (pending && !preparedToken && elapsed(now, pairingStarted, kPairingMs)) cancelPair();
    if ((paired || pending) && !online && elapsed(now, lastRetry, lowPower?kLowPowerHeartbeat410:kRetryMs)) {
      request();
      lastRetry = now;
    }
    // Repeat the handoff, including after either target reboots.
    if (!lowPower && position == 1 && !reservedForRound() && (paired || (pending && online)) &&
        elapsed(now,lastInvite,pending?kRetryMs:5000)) {
      const Mac owner=pending?previousGun:gun;
      const uint32_t oldState=pending?previousState:state;
      const uint8_t before=out.count;
      out.send(sibling, InviteBack, gun.bytes[5]|(uint32_t(isGun(owner)?owner.bytes[5]:kUnknownPlayer)<<8));
      if(out.count!=before)out.items[before].packet.term=oldState;
      lastInvite = now;
    }
  }
};
} // namespace lasergame
