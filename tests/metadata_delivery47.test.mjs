import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync} from 'node:fs';
import {FleetUpdater} from '../scripts/fleet-updater.mjs';
test('metadata ACKs bind exact bytes, boot and recipient; retries stop and new peers re-arm only missing delivery',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_metadata_delivery47','-'],{input:`
#include <cassert>
#include "report_delivery.h"
using namespace lasergame;
int main(){
  MetadataDelivery47<2> delivery;RadioReport47 report;report.packet=Packet(Firmware,407);
  const uint32_t start=UINT32_MAX-100;delivery.scope(3,start);
  delivery.reconnect(1,start,456);delivery.reconnect(2,start,456);
  assert(delivery.next(0,report,start));auto ack=metadataAck47(report,123,456);
  assert(!delivery.acknowledge(gunMac(3),ack,123));assert(!delivery.acknowledge(gunMac(1),ack,124));
  auto bad=ack;bad.packet.value^=1;assert(!delivery.acknowledge(gunMac(1),bad,123));
  assert(delivery.acknowledge(gunMac(1),ack,123));assert(!delivery.next(0,report,start+249));
  assert(delivery.next(0,report,start+250));assert(delivery.acknowledge(gunMac(2),ack,123));
  for(uint32_t age=500;age<60000;age+=250)assert(!delivery.next(0,report,start+age));
  delivery.scope(7,100000);delivery.reconnect(3,100000,456);assert(delivery.next(0,report,100000));assert(delivery.acknowledge(gunMac(3),ack,123));
  assert(!delivery.next(0,report,100250));delivery.reconnect(2,100500,789);
  assert(delivery.next(0,report,100500));assert(!delivery.acknowledge(gunMac(2),ack,123));
  auto fresh=metadataAck47(report,123,789);assert(delivery.acknowledge(gunMac(2),fresh,123));
  report.packet.value=408;assert(delivery.next(0,report,100501));assert(!delivery.acknowledge(gunMac(1),ack,123));
  unsigned attempts=1;for(uint32_t age=250;age<6750;age+=250)if(delivery.next(0,report,100501+age))++attempts;
  assert(attempts==8);assert(delivery.next(0,report,107251)); // A lost ACK cannot leave this slot stopped forever.
  delivery.reconnect(1,200000);assert(delivery.next(0,report,200000));
  delivery.scope(0,200001);assert(!delivery.next(0,report,200250));
  MetadataDelivery47<1> alone;assert(alone.next(0,report,0));assert(!alone.next(0,report,60000));
}
`});execFileSync('.build/test_metadata_delivery47');
});
test('scoped telemetry decoder bootstraps only a selected Main, including an older same-version 407 build',async()=>{
  for(const supported of [false,true]){
    const devices=[{kind:'gun',id:9},{kind:'target',id:3}].map(d=>({...d,online:true,protocol:5,playing:false,firmwareCode:407,updateReady:true,sharedUpdateReady:true,controlReady:true}));
    const updater=new FleetUpdater({image:kind=>({path:kind,firmwareCode:407,buildIdentity:true,scopedTelemetryV1:true}),read:()=>Buffer.alloc(4096,233)});
    updater.snapshot=async()=>({hostPlayer:9,mainPlayer:9,mainTerm:10,devices});
    updater.readRelay=async()=>({mainPlayer:9,mainTerm:10,buildIdentity:true,targetBuildIdentity:true,relayFirstBody:true,fleetMemoryV2:true,relayFailureReport:true,runtimeMemoryV3:true,efficientReportsV1:true,scopedTelemetryV1:supported});
    updater.selectedBuilds=async()=>({builds:[]});updater.run=async()=>{updater.job.state='complete';};
    const input={confirmed:true,password:'test-password',keys:['target:3']};
    if(!supported){await assert.rejects(updater.start(input),{code:'BUILD_IDENTITY_REQUIRED'});assert.equal(updater.active(),false);}
    await updater.start({...input,keys:['target:3','gun:9']});assert.equal(updater.status().bootstrapMain,!supported);
    assert.deepEqual(updater.status().devices.map(d=>d.kind+':'+d.id),supported?['target:3','gun:9']:['gun:9','target:3']);
  }
});
