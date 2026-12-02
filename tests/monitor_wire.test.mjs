import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('actual monitor wire writer bounds every little-endian append and rejects invalid error text',()=>{
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});
  const binary=fileURLToPath(new URL('../.build/test_monitor_wire',import.meta.url));
  const headers=fileURLToPath(new URL('../lib/LaserGame/',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-I'+headers,'-o',binary,'-'],{input:String.raw`
#include <cassert>
#include <cstring>
#include <string>
#include <vector>
#include <limits>
#include <iostream>
#include "monitor_wire.h"
#include "fleet.h"
using namespace lasergame;
struct Sink {
  std::vector<uint8_t> data;bool shortWrite=false;int calls=0;
  size_t write(const uint8_t* bytes,size_t size){++calls;const size_t written=shortWrite?size-1:size;data.insert(data.end(),bytes,bytes+written);return written;}
};
int main(){
  static_assert(kMonitorMaxBytes==3050,"Frame bound changed");
  assert(kMonitorMagic[0]=='L'&&kMonitorMagic[1]=='G'&&kMonitorMagic[2]=='M'&&kMonitorMagic[3]==1);
  assert(monitorSize(32,20,127,127)==2602&&monitorSize(0,0,0,0)==136);
  assert(monitorSize(40,20,127,127)==3050);
  for(size_t invalid:{size_t(41),std::numeric_limits<size_t>::max()})assert(!monitorSize(invalid,0,0,0));
  assert(!monitorSize(0,21,0,0)&&!monitorSize(0,0,128,0)&&!monitorSize(0,0,0,128));
  {Sink sink;MonitorWriter<Sink> writer(sink,11);assert(writer.u8(255)&&writer.u16(0x1234)&&writer.u32(0x89abcdef)&&writer.i32(INT32_MIN)&&writer.complete());assert((sink.data==std::vector<uint8_t>{255,0x34,0x12,0xef,0xcd,0xab,0x89,0,0,0,0x80}));assert(!writer.u8(0)&&!writer.complete()&&writer.size()==11);}
  {Sink sink;MonitorWriter<Sink> writer(sink,2);assert(!writer.u32(1)&&sink.calls==0&&writer.size()==0&&!writer.complete());assert(!writer.u8(1)&&sink.calls==0);}
  {Sink sink;sink.shortWrite=true;MonitorWriter<Sink> writer(sink,4);assert(!writer.u32(1)&&writer.size()==0&&!writer.complete()&&sink.calls==1);assert(!writer.u8(0)&&sink.calls==1);}
  {Sink sink;MonitorWriter<Sink> writer(sink,4);assert(!writer.raw(nullptr,1)&&sink.calls==0&&!writer.complete());}
  {Sink sink;MonitorWriter<Sink> writer(sink,0);assert(writer.raw(nullptr,0)&&writer.complete()&&sink.calls==0);}
  {Sink sink;MonitorWriter<Sink> writer(sink,3051);assert(!writer.u8(0)&&sink.calls==0&&!writer.complete());}
  {Sink sink;MonitorWriter<Sink> writer(sink,3050);uint8_t byte=0;assert(!writer.raw(&byte,std::numeric_limits<size_t>::max())&&sink.calls==0);}
  {
    Fleet fleet;static_assert(Fleet::kCapacity==48,"Registry bound changed");
    for(uint8_t id=1;id<=15;++id)fleet.receive(gunMac(id),Packet(Telemetry,0),100);
    for(uint8_t id=1;id<=33;++id){Mac target=gunMac(id);target.bytes[4]=0x50;fleet.receive(target,Packet(Telemetry,0),100);}
    assert(fleet.dropped==0);for(const auto& device:fleet.devices)assert(device.seen);
    Mac extra=gunMac(34);extra.bytes[4]=0x50;fleet.receive(extra,Packet(Telemetry,0),100);assert(fleet.dropped==1&&!fleet.find(extra));
    fleet.receive(gunMac(9),Packet(Telemetry,7),200);assert(fleet.dropped==1&&fleet.find(gunMac(9))->status==7);
    fleet.receive(gunMac(16),Packet(Telemetry,0),200);assert(fleet.dropped==1&&!fleet.find(gunMac(16)));
    std::cout<<"Device bytes: "<<sizeof(Device)<<"; added registry bytes: "<<8*sizeof(Device)<<"\n";
  }
  uint8_t length=0;
  for(const char* text:{"","ASCII","caf\xc3\xa9","\xe2\x82\xac","\xf0\x9f\x94\xb5"})assert(monitorErrorLength(text,length)&&length==strlen(text));
  std::string maximum(127,'x'),oversized(128,'x');assert(monitorErrorLength(maximum.c_str(),length)&&length==127);assert(!monitorErrorLength(oversized.c_str(),length));
  for(const char* text:{"\xc0\xaf","\x80","\xe0\x80\x80","\xed\xa0\x80","\xf0\x80\x80\x80","\xf4\x90\x80\x80","\xc2","\xe2\x82","\xf0\x9f\x94","\xc2x"})assert(!monitorErrorLength(text,length));
  assert(!monitorErrorLength(nullptr,length));
}
`});
  execFileSync(binary);
  const source=readFileSync(new URL('../lib/LaserGame/monitor_wire.h',import.meta.url),'utf8');
  assert.doesNotMatch(source,/Arduino|EEPROM|malloc|new /);
});
