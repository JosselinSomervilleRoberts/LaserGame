import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

test('power revisions reject stale reports, preserve mode flags, and standalone target colors survive kit reports',()=>{
 mkdirSync('.build',{recursive:true});
 execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_device_tools411_fleet','-'],{input:`
#include <cassert>
#include <initializer_list>
#include "fleet.h"
using namespace lasergame;
int main(){
 Device d;d.setTestMode(true);d.setPowerTicket(50);d.setLowPower(false,false);
 assert(!d.observePower((49u<<8)|1)&&!d.lowPowerKnown()&&!d.lowPower()&&d.testMode());
 assert(d.observePower(50u<<8)&&d.lowPowerKnown()&&!d.lowPower());
 assert(!d.observePower((50u<<8)|1)&&d.observePower(50u<<8)); // Confirmed Off still fences an opposite duplicate.
 Device unknown;unknown.setPowerTicket(50);unknown.setLowPower(false,false);
 assert(unknown.observePower((50u<<8)|1)&&unknown.lowPowerKnown()&&unknown.lowPower()); // An unknown placeholder is not applied Off.
 assert(d.observePower((51u<<8)|1)&&d.lowPower()&&!d.observePower(50u<<8));
 assert(!d.observePower(51u<<8)&&d.observePower(52u<<8)&&!d.lowPower());
 d.setPowerTicket(0);d.setLowPower(true,false);assert(d.observePower(0)&&!d.lowPower()&&d.testMode());
 assert(!d.observePower(1)&&!d.observePower(2));
 Fleet f;ReportState scopes;Mac target=gunMac(3);target.bytes[4]=0x50;
 const uint32_t color=(160u<<24)|(1u<<15),status=32u|256u|1024u|2048u|(9u<<16)|color;
 f.receive(target,Packet(Telemetry,status),1000);auto* t=f.find(target);assert(t&&t->status==status);
 t->firmware=411;t->observePower(52u<<8);f.receive(target,Packet(Telemetry,status|(1u<<12)),1100);assert(t->lowPowerKnown()&&!t->lowPower());
 t->setPowerTicket(53);t->setLowPower(false,false);f.receive(target,Packet(Telemetry,status|(1u<<12)),1200);assert(!t->lowPower());
 t->observePower(53u<<8);t->setTestMode(true);f.receive(target,Packet(Capabilities,31),1300);assert(t->testMode()&&t->lowPowerKnown());
 const uint32_t gunStatus=teamHue(1)|256u|512u|2048u|(1u<<13)|(40u<<17);
 auto scope=kitScope(123,321,1,3,4);assert(f.receiveKitScope(gunMac(9),scope,scopes));
 auto kit=kitReport(0,gunStatus,40u<<8,0,3,4,32,123,321,0,0,2);
 const uint32_t at=t->lastSeen;assert(f.receiveKit(gunMac(9),kit,2000,scopes)&&t->lastSeen==at);
 t->setTestMode(false);kit=kitReport(0,gunStatus,40u<<8,0,3,4,32,123,321,0,0,3);
 assert(f.receiveKit(gunMac(9),kit,2100,scopes)&&(t->status&0xff008000u)==color);
 auto* g=f.find(gunMac(9));assert(g);g->setPowerTicket(99);g->setLowPower(true);g->setTestMode(true);
 const uint64_t bit=uint64_t(1)<<uint8_t(g-f.devices);f.testKnownMask|=bit;
 Fleet copied=f;auto* cg=copied.find(gunMac(9));assert(cg&&cg->powerTicket()==99&&cg->testMode()&&(copied.testKnownMask&bit));
 scope=kitScope(123,322,1,3,4);assert(f.receiveKitScope(gunMac(9),scope,scopes));assert(!g->powerTicket()&&!g->lowPowerKnown()&&!g->testMode()&&!(f.testKnownMask&bit));
 Fleet invalid;for(uint32_t value:{32u|(1u<<14),32u|(17u<<24)|(1u<<15),32u|(16u<<24),32u|(16u<<16)})invalid.receive(target,Packet(Telemetry,value),1);
 assert(!invalid.find(target));
}
`});execFileSync('.build/test_device_tools411_fleet');
 assert.ok(true);
});
