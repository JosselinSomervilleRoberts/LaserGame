#pragma once
#include "game_profile.h"
#include "scoring.h"

namespace lasergame {
struct EarnedCreditValue {
  int32_t points = 0;
  uint16_t revision = 0;
};
// Revisions, not the sign/value of totals, establish freshness. Changing a rule
// never recalculates money already earned under an earlier rule revision.
class ScoreLedger {
 public:
  void reset(uint16_t match);
  uint16_t match() const { return round; }
  int32_t points() const;
  bool overflowed() const { return overflow; }
  bool award(uint8_t shooter, uint8_t position, bool killing, bool friendly,
             const GameRules& rules);
  bool death(uint8_t position, const GameRules& rules);
  bool credit(uint8_t shooter, Packet& packet) const;
  bool receive(uint8_t victim, uint8_t player, const Packet& packet);
  EarnedCreditValue given(uint8_t shooter) const;
  int32_t receivedPoints(uint8_t victim)const{return victim>=1&&victim<=kPlayers?received[victim-1]:0;}
  uint32_t observationRevision()const{
    uint32_t total=0;for(uint8_t i=0;i<kPlayers;++i)total+=awardedRevision[i]+uint32_t(receivedRevisions[i]);return total;
  }
  uint16_t receivedRevision(uint8_t victim) const {
    return victim >= 1 && victim <= kPlayers ? receivedRevisions[victim - 1] : 0;
  }
  bool importLegacy(const Scores& scores);
  void encode(uint8_t (&bytes)[128]) const;
  bool decode(const uint8_t* bytes, size_t size);
  bool encodePersistent(uint8_t* eeprom, size_t size) const;
  bool decodePersistent(const uint8_t* eeprom, size_t size);
  static bool persistentAbsent(const uint8_t* eeprom, size_t size);

 private:
  int32_t awarded[kPlayers] = {}, received[kPlayers] = {}, penalty = 0;
  uint16_t awardedRevision[kPlayers] = {}, receivedRevisions[kPlayers] = {}, round = 0;
  bool overflow = false;
  bool decodeLegacy(const uint8_t* bytes,size_t size,bool checkTotal);
};
class ShotDedup {
 public:
  bool first(uint8_t shooter, uint8_t sequence, uint32_t now);
  void reset();

 private:
  uint32_t last[kPlayers]={};
  uint16_t seen=0;
};
struct AcceptedNoticeValue {
  uint8_t shooter = 0, victim = 0, position = 0, sequence = 0;
  bool killing = false, friendly = false;
  uint16_t revision = 0;
};
bool encodeAcceptedNotice(const AcceptedNoticeValue& value, uint16_t match, Packet& packet);
bool decodeAcceptedNotice(const Mac& from, const Packet& packet, uint16_t match,
                          AcceptedNoticeValue& value);
inline bool scoreFits41(int64_t value) { return value >= INT32_MIN && value <= INT32_MAX; }
inline int64_t ledgerTotal41(int32_t penalty, const int32_t* values) {
  int64_t total = penalty;
  for (uint8_t i = 0; i < kPlayers; ++i) total += values[i];
  return total;
}
inline void ScoreLedger::reset(uint16_t match) {
  *this = ScoreLedger();
  round = match;
}
inline int32_t ScoreLedger::points() const {
  const int64_t total = ledgerTotal41(penalty, received);
  return total < INT32_MIN ? INT32_MIN : total > INT32_MAX ? INT32_MAX : int32_t(total);
}
inline bool ScoreLedger::award(uint8_t shooter, uint8_t position, bool killing, bool friendly,
                               const GameRules& rules) {
  // Killing replaces the hit price. Only this new event uses current rules;
  // earlier signed awards remain in the cumulative ledger unchanged.
  if (!round || shooter < 1 || shooter > kPlayers || (position != 1 && position != 2) ||
      !rules.valid())
    return false;
  const uint8_t index = shooter - 1;
  (void)killing;
  const int32_t delta = friendly ? -50 : position == 1 ? rules.killFront : rules.killBack;
  const int64_t total = int64_t(awarded[index]) + delta;
  if (awardedRevision[index] == UINT16_MAX || !scoreFits41(total)) {
    overflow = true;
    return false;
  }
  awarded[index] = int32_t(total);
  ++awardedRevision[index];
  return true;
}
inline bool ScoreLedger::death(uint8_t position, const GameRules& rules) {
  if (!round) return false;
  if ((position != 1 && position != 2) || !rules.valid()) return false;
  const int32_t delta = position == 1 ? rules.deathFront : rules.deathBack;
  const int64_t next = int64_t(penalty) + delta, total = ledgerTotal41(penalty, received) + delta;
  if (!scoreFits41(next) || !scoreFits41(total)) {
    overflow = true;
    return false;
  }
  penalty = int32_t(next);
  return true;
}
inline EarnedCreditValue ScoreLedger::given(uint8_t shooter) const {
  EarnedCreditValue value;
  if (shooter >= 1 && shooter <= kPlayers) {
    value.points = awarded[shooter - 1];
    value.revision = awardedRevision[shooter - 1];
  }
  return value;
}
inline bool ScoreLedger::credit(uint8_t shooter, Packet& packet) const {
  if (!round || shooter < 1 || shooter > kPlayers || !awardedRevision[shooter - 1]) return false;
  packet = Packet(EarnedCredit, uint32_t(awarded[shooter - 1]));
  packet.term = (uint32_t(shooter) << 16) | awardedRevision[shooter - 1];
  packet.inSession(round);
  return true;
}
inline bool ScoreLedger::receive(uint8_t victim, uint8_t player, const Packet& packet) {
  if (!round || victim < 1 || victim > kPlayers || player < 1 || player > kPlayers ||
      packet.idMessage != EarnedCredit || packet.reserved[0] != kProtocolVersion ||
      packet.session() != round || (packet.term >> 24) || uint8_t(packet.term >> 16) != player)
    return false;
  const uint16_t revision = packet.term;
  const uint8_t index = victim - 1;
  if (!revision || revision <= receivedRevisions[index]) return false;
  const int32_t value = int32_t(packet.value);
  if (!scoreFits41(ledgerTotal41(penalty, received) - received[index] + value)) {
    overflow = true;
    return false;
  }
  received[index] = value;
  receivedRevisions[index] = revision;
  return true;
}
inline bool ScoreLedger::importLegacy(const Scores& scores) {
  if (!scores.valid()) return false;
  ScoreLedger next;
  next.round = scores.match;
  next.penalty = -50 * int32_t(scores.enemyDeaths);
  for (uint8_t i = 0; i < kPlayers; ++i) {
    next.awarded[i] = 100 * int32_t(scores.givenEnemy[i]) - 50 * int32_t(scores.givenFriendly[i]);
    next.received[i] =
        100 * int32_t(scores.receivedEnemy[i]) - 50 * int32_t(scores.receivedFriendly[i]);
    next.awardedRevision[i] = scores.givenEnemy[i] || scores.givenFriendly[i] ? 1 : 0;
    next.receivedRevisions[i] = scores.receivedEnemy[i] || scores.receivedFriendly[i] ? 1 : 0;
  }
  if (!scoreFits41(ledgerTotal41(next.penalty, next.received))) return false;
  *this = next;
  return true;
}
inline void ScoreLedger::encode(uint8_t (&bytes)[128]) const {
  // SLG1: 12-byte header, two nine-player i32 totals, two u16 revision tables,
  // CRC32 at 120 and four zero bytes. Never write the C++ object representation.
  memset(bytes, 0, 128);
  memcpy(bytes, "SLG1", 4);
  bytes[4] = 1;
  bytes[5] = overflow;
  profileWrite16(bytes + 6, round);
  profileWrite32(bytes + 8, uint32_t(penalty));
  for (uint8_t i = 0; i < 9; ++i) {
    profileWrite32(bytes + 12 + i * 4, uint32_t(awarded[i]));
    profileWrite32(bytes + 48 + i * 4, uint32_t(received[i]));
    profileWrite16(bytes + 84 + i * 2, awardedRevision[i]);
    profileWrite16(bytes + 102 + i * 2, receivedRevisions[i]);
  }
  profileWrite32(bytes + 120, profileCrc41(bytes, 120));
}
inline bool ScoreLedger::decode(const uint8_t* bytes, size_t size) {
  return decodeLegacy(bytes,size,true);
}
inline bool ScoreLedger::decodeLegacy(const uint8_t* bytes,size_t size,bool checkTotal){
  if (!bytes || size != 128 || memcmp(bytes, "SLG1", 4) || bytes[4] != 1 || bytes[5] > 1 ||
      profileRead32(bytes + 124) || profileRead32(bytes + 120) != profileCrc41(bytes, 120))
    return false;
  ScoreLedger next;
  next.round = profileRead16(bytes + 6);
  next.penalty = int32_t(profileRead32(bytes + 8));
  next.overflow = bytes[5];
  for (uint8_t i = 0; i < 9; ++i) {
    next.awarded[i] = int32_t(profileRead32(bytes + 12 + i * 4));
    next.received[i] = int32_t(profileRead32(bytes + 48 + i * 4));
    next.awardedRevision[i] = profileRead16(bytes + 84 + i * 2);
    next.receivedRevisions[i] = profileRead16(bytes + 102 + i * 2);
    if ((!next.awardedRevision[i] && next.awarded[i]) ||
        (!next.receivedRevisions[i] && next.received[i]) ||
        (!next.round && (next.awardedRevision[i] || next.receivedRevisions[i])))
      return false;
  }
  if ((!next.round && (next.penalty || next.overflow)) ||
      (checkTotal&&!scoreFits41(ledgerTotal41(next.penalty, next.received))))
    return false;
  *this = next;
  return true;
}
inline bool ScoreLedger::encodePersistent(uint8_t* eeprom, size_t size) const {
  if (!eeprom || size < 608) return false;
  const bool extended=size>=kLedgerExtensionOffset48+kLedgerExtensionBytes48;
  if(!extended)for(uint8_t i=9;i<kPlayers;++i)if(awarded[i]||received[i]||awardedRevision[i]||receivedRevisions[i])return false;
  if(extended){const auto* prior=eeprom+kLedgerExtensionOffset48;
    if(!extensionAbsent48(prior,kLedgerExtensionBytes48)&&
       (memcmp(prior,"SL48",4)||prior[6]!=1||prior[7]||profileRead32(prior+84)!=profileCrc41(prior,84)||
        profileRead32(prior+80)!=profileCrc41(eeprom+480,128)))return false;}
  uint8_t bytes[128];
  encode(bytes);
  memcpy(eeprom + 480, bytes, 128);
  if(extended){auto* extra=eeprom+kLedgerExtensionOffset48;memcpy(extra,"SL48",4);profileWrite16(extra+4,round);extra[6]=1;extra[7]=0;
    for(uint8_t i=0;i<6;++i){profileWrite32(extra+8+i*4,uint32_t(awarded[9+i]));profileWrite32(extra+32+i*4,uint32_t(received[9+i]));
      profileWrite16(extra+56+i*2,awardedRevision[9+i]);profileWrite16(extra+68+i*2,receivedRevisions[9+i]);}
    profileWrite32(extra+80,profileCrc41(eeprom+480,128));profileWrite32(extra+84,profileCrc41(extra,84));}
  return true;
}
inline bool ScoreLedger::decodePersistent(const uint8_t* eeprom, size_t size) {
  if(!eeprom||size<608)return false;
  const bool extended=size>=kLedgerExtensionOffset48+kLedgerExtensionBytes48;
  const auto* extra=extended?eeprom+kLedgerExtensionOffset48:nullptr;
  const bool present=extended&&!extensionAbsent48(extra,kLedgerExtensionBytes48);
  ScoreLedger next;if(!next.decodeLegacy(eeprom+480,128,!present))return false;
  if(present){
    if(memcmp(extra,"SL48",4)||extra[6]!=1||extra[7]||profileRead16(extra+4)!=next.round||
       profileRead32(extra+80)!=profileCrc41(eeprom+480,128)||profileRead32(extra+84)!=profileCrc41(extra,84))return false;
    for(uint8_t i=0;i<6;++i){next.awarded[9+i]=int32_t(profileRead32(extra+8+i*4));next.received[9+i]=int32_t(profileRead32(extra+32+i*4));
      next.awardedRevision[9+i]=profileRead16(extra+56+i*2);next.receivedRevisions[9+i]=profileRead16(extra+68+i*2);
      if((!next.awardedRevision[9+i]&&next.awarded[9+i])||(!next.receivedRevisions[9+i]&&next.received[9+i])||
         (!next.round&&(next.awardedRevision[9+i]||next.receivedRevisions[9+i])))return false;}
    if(!scoreFits41(ledgerTotal41(next.penalty,next.received)))return false;
  }
  *this=next;return true;
}
inline bool ScoreLedger::persistentAbsent(const uint8_t* eeprom, size_t size) {
  if (!eeprom || size < 608) return false;
  if(size>=kLedgerExtensionOffset48+kLedgerExtensionBytes48&&
     !extensionAbsent48(eeprom+kLedgerExtensionOffset48,kLedgerExtensionBytes48))return false;
  bool zero = true, erased = true;
  for (size_t i = 480; i < 608; ++i) {
    zero = zero && !eeprom[i];
    erased = erased && eeprom[i] == 255;
  }
  return zero || erased;
}
inline void ShotDedup::reset() { *this = ShotDedup(); }
inline bool ShotDedup::first(uint8_t shooter, uint8_t sequence, uint32_t now) {
  // Current IR14 shots have no sequence; radio delivery has its own separate
  // counter. One wrap-safe same-shooter timestamp replaces legacy 16-slot windows.
  if(shooter<1||shooter>kPlayers||sequence)return false;
  const uint8_t index=shooter-1;const uint16_t bit=uint16_t(1)<<index;
  if((seen&bit)&&!elapsed(now,last[index],600))return false;
  seen|=bit;last[index]=now;
  return true;
}
inline bool encodeAcceptedNotice(const AcceptedNoticeValue& notice, uint16_t match,
                                 Packet& packet) {
  if (!match || notice.shooter < 1 || notice.shooter > kPlayers || notice.victim < 1 ||
      notice.victim > kPlayers || (notice.position != 1 && notice.position != 2) || notice.sequence > 15 ||
      !notice.revision)
    return false;
  packet = Packet(AcceptedNotice,
                  notice.shooter | (uint32_t(notice.victim) << 4) |
                      (uint32_t(notice.position == 2) << 8) | (uint32_t(notice.killing) << 9) |
                      (uint32_t(notice.friendly) << 10) | (uint32_t(notice.sequence) << 11));
  packet.term = notice.revision;
  packet.inSession(match);
  return true;
}
inline bool decodeAcceptedNotice(const Mac& from, const Packet& packet, uint16_t match,
                                 AcceptedNoticeValue& notice) {
  if (!match || packet.idMessage != AcceptedNotice || packet.reserved[0] != kProtocolVersion ||
      packet.session() != match || (packet.value >> 15) || !packet.term || packet.term > UINT16_MAX)
    return false;
  AcceptedNoticeValue next;
  next.shooter = packet.value & 15;
  next.victim = (packet.value >> 4) & 15;
  next.position = packet.value & (1 << 8) ? 2 : 1;
  next.killing = packet.value & (1 << 9);
  next.friendly = packet.value & (1 << 10);
  next.sequence = (packet.value >> 11) & 15;
  next.revision = packet.term;
  if (next.shooter < 1 || next.shooter > kPlayers || next.victim < 1 || next.victim > kPlayers ||
      from != gunMac(next.victim))
    return false;
  notice = next;
  return true;
}
}  // namespace lasergame
