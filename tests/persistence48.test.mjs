import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync} from 'node:fs';
import {validateEquipment} from '../scripts/sync-equipment.mjs';

test('15-player profiles/scores append typed records while preserving every legacy slot and nil zero',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_persistence48','-'],{input:`
#include <cassert>
#include <cstring>
#include "game_profile.h"
#include "score_ledger.h"
#include "pair_record.h"
using namespace lasergame;
int main(){
  static_assert(kPlayers==15&&kTeams==16,"Current arena capacity");
  static_assert(kProfileBytes48==392&&kProfileBytes42==248&&kProfileBytes41==212,"Explicit profile readers");
  static_assert(kGunEepromBytes48==1152&&kTargetEepromBytes41==256,"Configuration lengths");
  uint8_t data[1152];memset(data,255,sizeof(data));data[249]=13;
  ArenaSettings legacy;assert(legacy.setPlayerName(1,"CUSTOM1"));
  auto custom=*legacy.team(0);strcpy(custom.name,"CUSTOM");custom.rgb[0]=3;assert(legacy.setTeam(0,custom));
  assert(legacy.encodePersistent(data,768));uint8_t before[1152];memcpy(before,data,sizeof(data));
  ArenaSettings migrated;assert(migrated.decodePersistent(data,sizeof(data))&&!ArenaSettings::migrationDone48(data,sizeof(data)));
  assert(!strcmp(migrated.playerName(1),"CUSTOM1")&&!strcmp(migrated.team(0)->name,"CUSTOM"));
  assert(!strcmp(migrated.playerName(10),"GUN10")&&!migrated.playerName(0)&&!migrated.playerName(16));
  assert(migrated.setPlayerName(15,"LAST15"));auto high=*migrated.team(15);strcpy(high.name,"WHITE15");assert(migrated.setTeam(15,high));
  assert(migrated.encodePersistent(data,sizeof(data))&&data[249]==21&&ArenaSettings::migrationDone48(data,sizeof(data)));
  assert(!memcmp(data,before,249)&&!memcmp(data+250,before+250,10)); // Legacy identities/pairings/rules outside profile remain untouched.
  ArenaSettings restored;assert(restored.decodePersistent(data,sizeof(data)));
  assert(!strcmp(restored.playerName(15),"LAST15")&&!strcmp(restored.playerName(1),"CUSTOM1"));
  assert(!strcmp(restored.team(15)->name,"WHITE15")&&!strcmp(restored.team(0)->name,"CUSTOM"));
  assert(restored.encodePersistent(data,sizeof(data))&&data[249]==21); // No double FF migration.
  assert(!restored.encodePersistent(before,768)); // Legacy output cannot silently discard custom extra identities/teams.
  uint8_t wire[392],oldWire[248];restored.encode48(wire);restored.encode42(oldWire);
  ArenaSettings decoded;assert(decoded.decode48(wire,sizeof(wire))&&!strcmp(decoded.playerName(15),"LAST15"));
  assert(decoded.decode(oldWire,sizeof(oldWire))&&!strcmp(decoded.playerName(1),"CUSTOM1")&&!strcmp(decoded.playerName(15),"GUN15"));
  const auto saved=restored.data();uint8_t damaged[1152];memcpy(damaged,data,sizeof(data));damaged[900]^=1;
  assert(!restored.decodePersistent(damaged,sizeof(damaged))&&!memcmp(&restored.data(),&saved,sizeof(saved)));
  assert(!restored.encodePersistent(damaged,sizeof(damaged)));memcpy(damaged,before,sizeof(data));damaged[768]=7;
  assert(!restored.encodePersistent(damaged,sizeof(damaged))&&!ArenaSettings::persistentAbsent(damaged,sizeof(damaged)));
  memcpy(damaged,before,sizeof(data));damaged[249]=32;assert(!legacy.encodePersistent(damaged,sizeof(damaged))&&damaged[249]==32);

  memset(data,255,sizeof(data));Scores scores;scores.reset(17);scores.died(1,false);scores.died(15,true);scores.died(0,false);
  Packet credit(KillCredit,2);credit.inSession(17);assert(scores.receive(10,credit));
  assert(scores.valid()&&scores.deaths==3&&scores.givenEnemy[0]==1&&scores.givenFriendly[14]==1);
  assert(scores.encodePersistent(data,sizeof(data)));uint8_t legacyScores[78];scores.encodeLegacy(legacyScores);
  assert(!memcmp(data+101,legacyScores,78));Scores roundtrip;assert(roundtrip.decodePersistent(data,sizeof(data)));
  assert(roundtrip.givenFriendly[14]==1&&roundtrip.receivedEnemy[9]==2&&roundtrip.deaths==3);
  assert(!scores.encodePersistent(damaged,768)); // Never silently truncate a current extra player.
  memcpy(damaged,data,sizeof(data));damaged[950]^=1;assert(!roundtrip.decodePersistent(damaged,sizeof(damaged)));

  ScoreLedger ledger;ledger.reset(17);GameRules rules;assert(ledger.award(1,1,true,false,rules));
  assert(ledger.award(15,2,true,false,rules)&&ledger.death(1,rules));Packet earned(EarnedCredit,321);earned.inSession(17);earned.term=1|(15u<<16);
  assert(ledger.receive(10,15,earned)&&ledger.encodePersistent(data,sizeof(data)));
  uint8_t oldLedger[128];ledger.encode(oldLedger);assert(!memcmp(data+480,oldLedger,128));
  ScoreLedger savedLedger;assert(savedLedger.decodePersistent(data,sizeof(data))&&savedLedger.given(15).points==100&&savedLedger.receivedRevision(10)==1&&savedLedger.points()==271);
  memcpy(damaged,data,sizeof(data));damaged[1000]^=1;assert(!savedLedger.decodePersistent(damaged,sizeof(damaged)));
  assert(!ledger.encodePersistent(damaged,768));
  for(size_t i=1076;i<1152;++i)assert(data[i]==255); // Tail is reserved, never formatted.

  TargetPairRecord pair;pair.phase=1;pair.gun=15;pair.token=55;pair.proposedState=targetState(240,true,false,false,true,15,true,true);
  uint8_t record[24];encodeTargetPair(pair,record);TargetPairRecord decodedPair;assert(record[1]==2&&decodeTargetPair(record,decodedPair)&&decodedPair.gun==15&&decodedPair.proposedState==pair.proposedState);
  pair.gun=9;pair.proposedState=64|(1u<<15)|(1u<<16);encodeTargetPair(pair,record);record[1]=1;record[22]=pairChecksum(record,22);record[23]=record[22]^0xa7;
  assert(decodeTargetPair(record,decodedPair)&&decodedPair.gun==9&&decodedPair.proposedState==(64|(1u<<16)|(1u<<17)));
  ShotDedup shots;assert(shots.first(15,0,UINT32_MAX-100)&&!shots.first(15,0,100)&&shots.first(15,0,499)&&!shots.first(0,0,500));
}
`});execFileSync('.build/test_persistence48');
});

test('equipment accepts one through fifteen without renumbering the configured roster or making zero real',()=>{
  assert.equal(validateEquipment({version:1,guns:[{id:15,name:'LAST15'}]}).guns[0].id,15);
  for(const id of [0,16])assert.throws(()=>validateEquipment({version:1,guns:[{id,name:'INVALID'}]}),{code:'INVALID_EQUIPMENT_CONFIG'});
});
