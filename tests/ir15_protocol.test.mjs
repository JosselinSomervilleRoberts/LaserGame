import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
test('15 players and16 teams fit IR14 without aliasing0, changing CRC5 or weakening canonical/radio validation',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_ir15_protocol','-'],{input:`
#include <cassert>
#include "ir14.h"
#include "connection.h"
#include "hits.h"
#include "radio_reports.h"
using namespace lasergame;
int main(){
  static_assert(kPlayers==15&&kTeams==16,"15-player/16-team capacity changed");
  static_assert(sizeof(RadioReport47)==24&&kRadioExtraBytes47==12,"RX body grew");
  static_assert(Outbox::kCapacity==8,"TX queue grew");
  assert(!isGun(gunMac(0))&&isGun(gunMac(15))&&!isGun(gunMac(16)));
  unsigned accepted=0;for(uint16_t frame=0;frame<16384;++frame){Shot shot;
    if(!decodeIr14(frame,shot))continue;++accepted;assert(validPlayer48(shot.player));
    assert(encodeIr14(!shot.weapon,shot.player,shot.weapon?shot.team:shot.channel)==frame);
    const uint32_t canonical=encodeShot(shot.player,shot.weapon,shot.role,shot.team,shot.channel);
    assert((canonical>>30)==3);Shot decoded;assert(decodeShot(canonical,decoded));
    assert(decoded.player==shot.player&&decoded.team==shot.team&&decoded.channel==shot.channel);
  }assert(accepted==435);
  assert(!validIr14(encodeIr14(false,0,0))&&!validIr14(encodeIr14(false,16,0))&&!validIr14(encodeIr14(false,15,16)));
  assert(!validIr14(encodeIr14(true,0,1))&&!validIr14(encodeIr14(true,15,0))&&!validIr14(encodeIr14(true,15,14)));
  Shot empty;assert(!decodeIr14(0,empty));
  for(uint8_t player=1;player<=15;++player)for(uint8_t team=0;team<16;++team)for(uint8_t sequence=0;sequence<16;++sequence){
    const auto canonical=encodeShot(player,1,2,team,0,sequence);Shot shot;assert(canonical&&decodeShot(canonical,shot));
    assert(shot.player==player&&shot.team==team&&shot.role==2&&shot.sequence==sequence);
    for(uint8_t side=1;side<=2;++side){uint8_t decodedSide=0;assert(decodeHit(encodeHit(canonical,side,0),shot,decodedSide)&&decodedSide==side&&shot.player==player&&shot.team==team);}
    for(uint8_t bit=0;bit<32;++bit)assert(!decodeShot(canonical^(uint32_t(1)<<bit),shot));
  }
  assert(!encodeShot(0,1,1,0)&&!encodeShot(16,1,1,0)&&!encodeShot(15,1,1,16)&&!encodeShot(15,2,1,0));
  const uint32_t oldPayload=9u|(7u<<4)|(1u<<8)|(2u<<18);
  const uint32_t legacy=(oldPayload<<12)|(uint32_t(shotCrc8(oldPayload))<<4)|10;uint8_t side;
  assert(!decodeShot(legacy,empty)&&!decodeHit((legacy&0x3fffffffu)|(1u<<30),empty,side));
  for(uint8_t team=0;team<16;++team){const auto state=targetState(teamHue48(team),true,true,true,true,team,true,true);
    assert(state<=kTargetStateMask&&((state>>12)&15)==team&&(state&(1u<<16))&&(state&(1u<<17)));
    uint32_t word;assert(encodeTeamConfig41(team,teamHue48(team),true,true,word));uint8_t decodedTeam,hue;bool friendly,confirmed;
    assert(decodeTeamConfig41(word,decodedTeam,hue,friendly,confirmed)&&decodedTeam==team&&hue==teamHue48(team));
    const uint32_t status=teamHue48(team)|(0x1fu<<8)|(uint32_t(team)<<13)|(99u<<17)|(255u<<24);
    const auto kit=kitReport47(7,status,(99u<<8)|(8u<<16),599999,1,2,240,123,456,11,12,0xffffffffu);
    assert(validReport47(kit)&&kitStatus47(kit)==status&&kitBoot47(kit)==456&&kitToken47(kit)==123&&kitSequence47(kit)==0xffffffffu);
    assert(kitAction47(kit)==600000&&((kitData47(kit)>>16)&15)==15);
  }
}
`});execFileSync('.build/test_ir15_protocol');
});
test('IR capture and Wi-Fi servicing retain pinned timing, bounded queues and safe LED scheduling',()=>{
  const sender=readFileSync('lib/LaserGame/ir_sender.h','utf8'),receiver=readFileSync('lib/LaserGame/ir_receiver.h','utf8');
  const protocol=readFileSync('lib/LaserGame/protocol.h','utf8'),target=readFileSync('plastron/plastron.ino','utf8'),radio=readFileSync('lib/LaserGame/radio.h','utf8');
  assert.match(sender,/kIrCommandUs44 = 68000/);assert.match(sender,/kIrPulseUs44 = 560/);
  assert.match(sender,/22400/);assert.match(sender,/kIrBits44, 38, true, 0, 33/);
  assert.match(receiver,/capture\.overflow \|\| capture\.repeat \|\| !capture\.rawbuf/);
  assert.match(receiver,/decodeIr14\(value,candidate,repair\)/);assert.doesNotMatch(receiver,/decodeNEC\([^]*32/);
  assert.match(protocol,/kHeartbeatMs = 500/);assert.match(protocol,/kLobbyHeartbeatMs = 1000/);assert.match(protocol,/kTimeoutMs = 3000/);
  assert.match(radio,/Received inbox\[32\]/);assert.match(radio,/sizeof\(Received\)<=32/);
  assert.match(target,/FASTLED_ALLOW_INTERRUPTS 0/);assert.match(target,/kLedCount = 9/);
  assert.match(target,/targetLedFrameDue49\(now,lastLedUpdate,lastIrActivity\)/);
  const policy=readFileSync('lib/LaserGame/power_policy.h','utf8');
  assert.match(policy,/now-lastIr\)>=20/);assert.match(policy,/now-lastFrame\)>=50/);
  assert.match(target,/const bool unsafe =[^;]+1u << 17/);assert.match(target,/decodeIrCapture44\([^;]+1u << 16/);
  assert.match(readFileSync('lib/LaserGame/game_profile.h','utf8'),/kFireFloorMs42 = 80/);
  assert.match(readFileSync('lib/LaserGame/game_profile.h','utf8'),/fireIntervalMs = 120/);
});
