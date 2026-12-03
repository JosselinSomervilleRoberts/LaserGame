import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
test('actual 4.8 start gate rejects either old target or an old participant/Main without blocking configuration',()=>{
  const source=readFileSync('lib/LaserGame/console.h','utf8'),start=source.indexOf('bool readyToStart41(');assert.ok(start>=0);
  let depth=0,end=source.indexOf('{',start);for(;end<source.length;end++){if(source[end]==='{')depth++;if(source[end]==='}'&&!--depth)break;}
  const method=source.slice(start,end+1);mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_ir44_readiness','-'],{input:`
#include <cassert>
#include <initializer_list>
#include "fleet.h"
#include "main_role.h"
#include "game_profile.h"
#include "settings_wire.h"
#include "kit_control49.h"
using namespace lasergame;
struct Context { bool profileReady41=true;Fleet fleet;ReportState47 reporting47;MainRole role;ArenaSettings arena;LowPowerState410 power410;uint64_t powerPending410=0;bool testStartReady411(uint8_t,uint32_t)const{return true;}${source.slice(source.indexOf('bool powerStartReady410('),source.indexOf('bool commandHandoff49('))}${method} };
int main(){Context c;c.role.id=1;uint32_t now=10000;
 c.fleet.receive(gunMac(1),Packet(Telemetry,0x300),now);auto* gun=c.fleet.find(gunMac(1));
 gun->firmware=kFirmwareCode;gun->setLowPower(false);gun->gun().hasRules=gun->gun().hasRuleMode=true;gun->gun().hasAction=true;gun->gun().actionAt=now;gun->gun().actionFlags=ActionTeamConfirmed41;
 gun->gun().adminRevision=gun->gun().globalRevision=1;
 gun->gun().namesRevision=c.arena.namesRevision();gun->gun().teamsRevision=c.arena.teamsRevision();gun->gun().rulesRevision=c.arena.rulesRevision();gun->gun().defaultsRevision=c.arena.defaultsRevision();
 Mac front=gunMac(1);front.bytes[4]=0x50;Mac back=front;back.bytes[5]=2;
 c.fleet.receive(front,Packet(Telemetry,(1u<<16)|(1u<<8)|(1u<<11)),now);
 c.fleet.receive(back,Packet(Telemetry,(1u<<16)|(1u<<8)|(1u<<9)|(1u<<11)),now);
 c.reporting47.kitTargets47[0][0]=1;c.reporting47.kitTargets47[0][1]=2;c.fleet.find(front)->setLowPower(false);c.fleet.find(back)->setLowPower(false);
 c.fleet.find(front)->firmware=c.fleet.find(back)->firmware=kFirmwareCode;assert(c.readyToStart41(1,now));
 // A gun-only release does not require unchanged targets to share its label.
 c.fleet.find(front)->firmware=c.fleet.find(back)->firmware=kMinimumTargetFirmware;assert(c.readyToStart41(1,now));
 gun->firmware=kMinimumGunFirmware;assert(c.readyToStart41(1,now));gun->firmware=kGunFirmwareCode;
 c.fleet.find(front)->firmware=c.fleet.find(back)->firmware=kFirmwareCode;
 for(auto mac:{front,back,gunMac(1)})for(auto old:{403,407,408,409}){auto* d=c.fleet.find(mac);d->firmware=old;assert(!c.readyToStart41(1,now));d->firmware=kFirmwareCode;assert(c.readyToStart41(1,now));}
 for(auto mac:{front,back,gunMac(1)}){auto* d=c.fleet.find(mac);d->setLowPower(true);assert(!c.readyToStart41(1,now));d->setLowPower(false,false);assert(!c.readyToStart41(1,now));d->setLowPower(false);assert(c.readyToStart41(1,now));}
 c.power410.on=true;assert(!c.readyToStart41(1,now));c.power410.on=false;c.powerPending410=1;assert(!c.readyToStart41(1,now));c.powerPending410=0;
 c.fleet.find(back)->status&=~(1u<<11);assert(!c.readyToStart41(1,now));c.fleet.find(back)->status|=1u<<11;
 assert(!c.readyToStart41(1,now+4000));assert(c.arena.rulesRevision()==1&&c.arena.namesRevision()==1);
 gun->firmware=kFirmwareCode;gun->gun().hasRuleMode=false;assert(!c.readyToStart41(1,now));gun->gun().hasRules=gun->gun().hasRuleMode=true;
 assert(c.readyToStart41(1,now));gun->gun().livesMode=true;assert(!c.readyToStart41(1,now));
 gun->gun().livesMode=false;gun->gun().adminRevision=0;assert(!c.readyToStart41(1,now));
}`});execFileSync('.build/test_ir44_readiness');
});
