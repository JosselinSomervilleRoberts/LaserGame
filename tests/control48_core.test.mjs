import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
test('LGC4 preserves21-byte scope/148-byte bound, validates15-player FFA and rejects old mutations',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_control48_core','-'],{input:`
#include <cassert>
#include "control_wire.h"
#include "game_validation.h"
using namespace lasergame;
int main(){
  uint8_t bytes[148],payload[17];payload[0]=255;payload[1]=127;for(uint8_t i=0;i<kPlayers;++i)payload[i+2]=i;
  const auto size=encodeControl48(bytes,sizeof(bytes),0x89abcdefu,FreeForAll43,0,10,payload,sizeof(payload),15,42);
  assert(size==42&&bytes[3]==4&&bytes[16]==15&&controlRead32(bytes+17)==42);ControlView41 view;
  assert(decodeControl48(bytes,size,view)&&view.size==17&&view.expectedMain==15&&view.expectedMainTerm==42);
  assert(!decodeControl43(bytes,size,view));uint16_t mask=0;assert(validFfa43(view.payload,view.size,mask)&&mask==0x7fff);
  payload[1]=128;assert(!encodeControl48(bytes,sizeof(bytes),1,FreeForAll43,0,10,payload,17,15,42));
  payload[1]=127;payload[16]=0;assert(!encodeControl48(bytes,sizeof(bytes),1,FreeForAll43,0,10,payload,17,15,42));
  payload[16]=16;assert(!encodeControl48(bytes,sizeof(bytes),1,FreeForAll43,0,10,payload,17,15,42));
  payload[16]=15;assert(encodeControl48(bytes,sizeof(bytes),1,FreeForAll43,0,10,payload,17,15,42));
  const uint8_t team=15;const auto teamSize=encodeControl48(bytes,sizeof(bytes),7,AssignTeam41,15,10,&team,1,15,42);
  assert(teamSize==26&&decodeControl48(bytes,teamSize,view)&&view.target==15&&view.payload[0]==15);
  assert(!encodeControl48(bytes,sizeof(bytes),7,AssignTeam41,0,10,&team,1,15,42));
  assert(!encodeControl48(bytes,sizeof(bytes),7,AssignTeam41,16,10,&team,1,15,42));
  const uint8_t badTeam=16;assert(!encodeControl48(bytes,sizeof(bytes),7,AssignTeam41,15,10,&badTeam,1,15,42));
  const auto oldSize=encodeControl43(bytes,sizeof(bytes),7,AssignTeam41,9,10,&team,1,9,42);
  assert(oldSize==26&&decodeControl43(bytes,oldSize,view)&&!decodeControl48(bytes,oldSize,view));
  bytes[3]=4;controlWrite32(bytes+oldSize-4,controlCrc41(bytes,oldSize-4));
  assert(decodeControl48(bytes,oldSize,view));bytes[16]=0;controlWrite32(bytes+oldSize-4,controlCrc41(bytes,oldSize-4));
  assert(!decodeControl48(bytes,oldSize,view));bytes[16]=16;controlWrite32(bytes+oldSize-4,controlCrc41(bytes,oldSize-4));
  assert(!decodeControl48(bytes,oldSize,view));
  for(uint8_t version=1;version<4;++version){uint8_t old[148];const uint8_t sound=1;size_t n;
    if(version==1)n=encodeControl41(old,sizeof(old),8,TestSound41,1,0,&sound,1);
    else if(version==2)n=encodeControl42(old,sizeof(old),8,TestSound41,1,0,&sound,1);
    else n=encodeControl43(old,sizeof(old),8,TestSound41,1,0,&sound,1,9,42);
    assert(n&&!decodeControl48(old,n,view));}
  uint8_t ack[20];encodeAck48(ack,0x89abcdefu,202,AckOk41,123);assert(ack[3]==4&&controlRead32(ack+4)==0x89abcdefu&&controlRead32(ack+16)==controlCrc41(ack,16));
  encodeAck43(ack,7,200,AckOk41,9);assert(ack[3]==3&&controlRead32(ack+16)==controlCrc41(ack,16));
  TeamSetup43 setup;uint8_t desired[kPlayers];for(uint8_t i=0;i<kPlayers;++i)desired[i]=i;
  const uint32_t start=UINT32_MAX-100;assert(setup.begin(15,42,10,0x89abcdefu,0x7fff,desired,123,start));
  for(uint8_t slot=0;slot<kPlayers;++slot){Mac receiver;Packet packet;const auto now=start+slot*100;
    assert(setup.next(now,15,42,10,receiver,packet)&&receiver==gunMac(slot+1)&&(packet.value&15)==slot);
    auto bad=Packet(TeamAck43,(123u<<8)|128|slot);bad.term=43;assert(!setup.acknowledge(receiver,bad,now));
    bad.term=42;bad.inSession(1);assert(!setup.acknowledge(receiver,bad,now));bad.inSession(0);
    assert(setup.acknowledge(receiver,bad,now));}
  assert(!setup.state.busy&&!setup.state.failed&&!setup.state.mask);
  assert(setup.begin(15,42,10,9,0x7fff,desired,124,100));Mac receiver;Packet packet;
  assert(setup.next(100,15,42,10,receiver,packet));assert(!setup.next(20100,15,42,10,receiver,packet)&&setup.state.failed&&!setup.state.busy);
  assert(setup.begin(15,42,10,10,1,desired,125,20200));assert(setup.next(20200,15,42,10,receiver,packet));
  Packet busy(TeamAck43,(125u<<8)|128|(4u<<4));busy.term=42;assert(setup.acknowledge(gunMac(1),busy,20201)&&setup.state.failed);
  SetupState43 state;state.known=state.busy=true;state.mask=0x7fff;state.requestId=0x89abcdefu;
  const auto report=state.report48(42);assert(report.size()==16&&validReport47(report));SetupState43 decoded;
  assert(decoded.decode48(report,100)&&decoded.mask==0x7fff&&decoded.requestId==0x89abcdefu&&decoded.busy);
  auto badReport=report;badReport.packet.value|=1u<<20;assert(!decoded.decode48(badReport,101));
  badReport=report;profileWrite32(badReport.extra,0);assert(!decoded.decode48(badReport,101));
  state.busy=false;state.failed=true;state.errorCode=3;assert(decoded.decode48(state.report48(42),102)&&decoded.failed&&decoded.errorCode==3);
  state.failed=false;state.errorCode=0;state.mask=0;assert(decoded.decode48(state.report48(42),103)&&!decoded.busy&&!decoded.failed);
  SetupState43 legacy;legacy.known=legacy.busy=true;legacy.mask=511;legacy.requestId=0x89abcdefu;
  assert(decoded.decode(legacy.packet(42),104)&&decoded.mask==511&&decoded.requestId==0x89abcdefu);
  for(uint8_t t=0;t<kTeams;++t){Packet assignment(TeamAssign43,(1u<<8)|128|t);assert(validControl(gunMac(15),gunMac(15),assignment));}
  assert(!validControl(Mac(),Mac(),Packet(TeamAssign43,(1u<<8)|128)));
  assert(!validControl(gunMac(15),gunMac(15),Packet(TeamAssign43,(1u<<8)|128|16)));
}
`});execFileSync('.build/test_control48_core');
  assert.match(readFileSync('gun/runtime43.h','utf8'),/gunStatusTeam48\(d->status\)/);
  assert.match(readFileSync('gun/runtime43.h','utf8'),/uint32_t\(status\) << 4/);
});
