#pragma once
#include "protocol.h"

namespace lasergame {
struct GunPeer {
  Mac mac;
  bool paired = false;
  bool online = false;
  uint32_t lastSeen = 0, lastPing = 0, lastRetry = 0, challenge = 0, challengeStarted = 0;
};

class GunConnection {
 public:
  GunPeer peers[2];
  Mac expectedBack;
  Outbox out;
  uint32_t state = targetState(0, false, true, false, true);
  uint32_t pairingStarted = 0;
  bool pairing = false;
  uint8_t pairHue = 0;

  void restore(uint8_t slot, const Mac& mac) {
    if (slot < 2 && isTarget(mac)) { peers[slot].mac = mac; peers[slot].paired = true; }
  }
  void unpair() {
    for (auto& peer : peers) {
      out.send(peer.mac, Unpair, 0);
      peer = GunPeer();
    }
    expectedBack = Mac();
    pairing = false;
  }
  bool ready() const { return peers[0].online && peers[1].online; }
  int slot(const Mac& mac) const {
    for (int i = 0; i < 2; ++i) if (peers[i].mac.valid() && peers[i].mac == mac) return i;
    return -1;
  }
  void ping(GunPeer& peer, uint32_t now) {
    // Keep one challenge outstanding so delayed replies aren't invalidated.
    if (!peer.challenge || elapsed(now, peer.challengeStarted, kTimeoutMs)) {
      peer.challenge = now ? now : 1;
      peer.challengeStarted = now;
    }
    out.send(peer.mac, Ping, peer.challenge);
    out.send(peer.mac, State, state);
    peer.lastPing = now;
  }
  void receive(const Mac& from, const Packet& packet, uint32_t now) {
    if (!isTarget(from)) return;
    int index = slot(from);
    if (index < 0 && (packet.idMessage == Reconnect || packet.idMessage == ProbeReply)) {
      // Heal a lost explicit unpair: a target still remembering us must forget.
      out.send(from, Unpair, 0);
      return;
    }
    if (packet.idMessage == JoinFront || packet.idMessage == JoinBack) {
      if ((packet.value & 0xffff0000) || (uint8_t(packet.value) % 32)) return;
      const bool front = packet.idMessage == JoinFront;
      const uint8_t sibling = (packet.value >> 8) & 255;
      if (front && index < 0) {
        if (peers[0].mac.valid() || peers[1].mac.valid() || !sibling || sibling == 255 || sibling == from.bytes[5]) return;
        peers[0].mac = from;
        expectedBack = from;
        expectedBack.bytes[5] = sibling;
        pairHue = uint8_t(packet.value);
        pairing = true;
        pairingStarted = now;
        index = 0;
      } else if (!front && index < 0) {
        if (!peers[0].paired || from != expectedBack ||
            sibling != peers[0].mac.bytes[5] || uint8_t(packet.value) != pairHue) return;
        peers[1].mac = from;
        index = 1;
      }
      if (index != (front ? 0 : 1)) return;
      if (front && sibling && sibling != 255 && sibling != from.bytes[5]) {
        expectedBack = from;
        expectedBack.bytes[5] = sibling;
        pairHue = uint8_t(packet.value);
      }
      out.send(from, Accept, 1);
      ping(peers[index], now);
    } else if (index >= 0 && (packet.idMessage == Reconnect || packet.idMessage == ProbeReply)) {
      if (!peers[index].paired) return;
      if (index == 0 && packet.value <= 0xffff && !(uint8_t(packet.value) % 32)) {
        const uint8_t sibling = (packet.value >> 8) & 255;
        if (sibling && sibling != 255 && sibling != from.bytes[5]) {
          expectedBack = from;
          expectedBack.bytes[5] = sibling;
          pairHue = uint8_t(packet.value);
        }
      }
      out.send(from, Accept, 1);
      ping(peers[index], now);
    } else if (index >= 0 && packet.idMessage == Pong) {
      auto& peer = peers[index];
      if (!peer.challenge || packet.value != peer.challenge || elapsed(now, peer.challengeStarted, kTimeoutMs)) return;
      peer.lastSeen = now;
      peer.online = true;
      peer.paired = true;
      peer.challenge = 0;
      if (peers[0].paired && peers[1].paired) pairing = false;
    }
  }
  void tick(uint32_t now) {
    if (pairing && elapsed(now, pairingStarted, kPairingMs)) {
      // Keep confirmed identities; forget unconfirmed candidates, not the pair.
      for (auto& peer : peers) if (!peer.paired) peer = GunPeer();
      pairing = false;
    }
    for (auto& peer : peers) {
      if (!peer.mac.valid()) continue;
      if (peer.online && elapsed(now, peer.lastSeen, kTimeoutMs)) {
        peer.online = false;
        peer.challenge = 0;
      }
      if (elapsed(now, peer.lastPing, kHeartbeatMs)) ping(peer, now);
      if (!peer.online && elapsed(now, peer.lastRetry, kRetryMs)) {
        out.send(peer.mac, peer.paired ? Probe : Accept, peer.paired ? 0 : 1);
        peer.lastRetry = now;
      }
    }
  }
};

class TargetConnection {
 public:
  Mac gun, sibling;
  Outbox out;
  uint8_t position = 1, baseHue = 0;
  bool paired = false, online = false, pending = false, accepted = false;
  uint32_t lastSeen = 0, lastRetry = 0, pairingStarted = 0, lastInvite = 0;
  uint32_t state = targetState(0, false, true, false, true);

  void restore(const Mac& mac) { if (isGun(mac)) { gun = mac; paired = true; } }
  void unpair() {
    gun = Mac();
    paired = online = pending = accepted = false;
    state = targetState(baseHue, false, true, false, true);
  }
  void beginPair(const Mac& mac, uint32_t now) {
    if (paired || pending || !isGun(mac) || !isTarget(sibling)) return;
    gun = mac;
    pending = true;
    pairingStarted = now;
    request();
    lastRetry = now;
  }
  void request() {
    out.send(gun, paired ? Reconnect : (position == 1 ? JoinFront : JoinBack),
             baseHue | (uint32_t(sibling.bytes[5]) << 8));
  }
  void receive(const Mac& from, const Packet& packet, uint32_t now) {
    if (packet.idMessage == InviteBack) {
      if (position == 2 && from == sibling && packet.value >= 1 && packet.value <= kPlayers)
        beginPair(gunMac(uint8_t(packet.value)), now);
      return;
    }
    if (!gun.valid() || from != gun) return;
    switch (packet.idMessage) {
      case Accept:
        if (!(pending || paired)) break;
        if (packet.value == 1) accepted = true;
        else if (packet.value == 2 && !paired) unpair();
        break;
      case Ping:
        if (!accepted || !packet.value) break;
        online = paired = true;
        pending = false;
        lastSeen = now;
        out.send(gun, Pong, packet.value);
        break;
      case Probe:
        if (paired) out.send(gun, ProbeReply, baseHue | (uint32_t(sibling.bytes[5]) << 8));
        break;
      case State:
        if (accepted && packet.value <= 0xfff && !(uint8_t(packet.value) % 32)) state = packet.value;
        break;
      case Unpair: unpair(); break;
      default: break;
    }
  }
  void tick(uint32_t now) {
    if (online && elapsed(now, lastSeen, kTimeoutMs)) online = false;
    if (pending && elapsed(now, pairingStarted, kPairingMs)) unpair();
    if ((paired || pending) && !online && elapsed(now, lastRetry, kRetryMs)) {
      request();
      lastRetry = now;
    }
    // Repeat the handoff, including after either target reboots.
    if (position == 1 && paired && elapsed(now, lastInvite, kRetryMs)) {
      out.send(sibling, InviteBack, gun.bytes[5]);
      lastInvite = now;
    }
  }
};
} // namespace lasergame
