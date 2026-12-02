import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {FleetUpdater} from '../scripts/fleet-updater.mjs';
const source=readFileSync('lib/LaserGame/console.h','utf8');
function block(marker){const start=source.indexOf(marker);let depth=0;assert.ok(start>=0);for(let end=source.indexOf('{',start);end<source.length;end++){if(source[end]==='{')depth++;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}assert.fail();}
test('authenticated update re-sync advances only above fresh claims, persists before send and preserves identity/state',()=>{
 mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-Ilib/LaserGame','-o','.build/test_update_sync','-'],{input:`
#include <cassert>
#include <string>
#include <type_traits>
#include "fleet.h"
#include "main_role.h"
#include "update_mode.h"
#include "commands.h"
#include "game_descriptor42.h"
using namespace lasergame;
#define F(value) value
struct String:std::string{using std::string::string;String(const std::string& v):std::string(v){}template<class T,typename std::enable_if<std::is_integral<T>::value,int>::type=0>String(T v):std::string(std::to_string(v)){}};
struct ApiResult{uint16_t status;String body;};struct ImageCache{static bool kindValid(const char* k){return !strcmp(k,"gun")||!strcmp(k,"target");}};
uint32_t millis(){return 10000;}bool failSave=false;int saves=0;uint32_t saved=0;void saveRole(MainRole& r){++saves;if(!failSave){r.dirty=false;saved=r.generation;}}
struct Context{Fleet fleet;ReportState47 reporting47;CommandQueue commands;uint8_t selfId=2;MainRole role;GameDescriptor42 descriptor42;bool(*mainChangeBlocked410)()=nullptr;bool busy=false,commandExecuting41=false;int sends=0;
 struct{bool running=false;bool active()const{return running;}}startJob44;
 struct{bool busy(){return false;}}cache;bool relayBusy(){return false;}bool setupBusy43(){return busy;}bool commandPending41(){return false;}
 ApiResult apiError(uint16_t s,const char* text){return {s,text};}
 bool queueDevice(const Mac& to,const Packet& p,uint32_t){assert(isTarget(to)&&p.idMessage==MainClaim&&p.value==2);if(role.generation!=7)assert(saved==role.generation);++sends;return true;}
 ${block('ApiResult reconcileAction(')}
};
Mac target(uint8_t id){Mac m=gunMac(id);m.bytes[4]=0x50;return m;}
Context make(uint32_t term=10){Context c;c.role.id=2;c.role.generation=7;c.fleet.receive(target(2),Packet(Telemetry,4u<<16),10000);auto* d=c.fleet.find(target(2));d->capabilities=14;d->capabilitiesAt=10000;d->mainPlayer=9;d->mainGeneration=term;return c;}
int main(){FormFields f;assert(parseForm("kind=target&id=2&main=2&term=7",f));
 auto pending=make();pending.startJob44.running=true;assert(pending.reconcileAction(f).status==409&&pending.sends==0&&saves==0);
 auto frozen=make();frozen.mainChangeBlocked410=[](){return true;};assert(frozen.reconcileAction(f).status==409&&frozen.role.generation==7&&frozen.sends==0&&saves==0);
 auto active=make();active.descriptor42.id=(2ull<<56)|(7ull<<24)|1;active.descriptor42.match=1;active.descriptor42.participants=2;assert(active.reconcileAction(f).status==409&&active.role.generation==7&&active.sends==0&&saves==0);
 auto full=make();for(uint8_t id=3;id<=5;++id)assert(full.commands.addDevice(target(id),Packet(BuildProbe,id),10000,2));
 assert(full.reconcileAction(f).status==409&&full.role.generation==7&&full.sends==0&&saves==0);
 Outgoing out;while(full.commands.next(10000,out)){}while(full.commands.next(10250,out)){}while(full.commands.next(10500,out)){}
 assert(full.reconcileAction(f).status==200&&full.role.generation==11&&full.sends==1&&saves==1);
 saves=0;
 auto c=make();c.fleet.receive(target(4),Packet(Telemetry,0),10000);auto* other=c.fleet.find(target(4));other->mainGeneration=12;other->capabilitiesAt=10000;const uint32_t state=c.fleet.find(target(2))->status;
 assert(c.reconcileAction(f).status==200&&c.role.id==2&&c.role.generation==13&&saves==1&&c.sends==1&&c.fleet.find(target(2))->status==state);
 auto behind=make(6);assert(behind.reconcileAction(f).status==200&&behind.role.generation==7&&saves==1&&behind.sends==1);
 auto stale=make();FormFields wrong;assert(parseForm("id=2&main=2&term=6",wrong));assert(stale.reconcileAction(wrong).status==409&&stale.sends==0);
 auto exhausted=make(UINT32_MAX);assert(exhausted.reconcileAction(f).status==409&&exhausted.role.generation==7);
 auto failed=make();failSave=true;assert(failed.reconcileAction(f).status==503&&failed.role.generation==7&&failed.sends==0);
 }
`});execFileSync('.build/test_update_sync');
});
test('explicit reconciliation re-arms acknowledged target metadata even when Main is already correct, without changing state or freshness',()=>{
 const target=readFileSync('plastron/plastron.ino','utf8'),start=target.indexOf('if(event.packet.idMessage==lasergame::kMetadataRequest47)');assert(start>=0);
 let depth=0,end=target.indexOf('{',start);for(;end<target.length;++end){if(target[end]==='{')++depth;if(target[end]==='}'&&!--depth){++end;break;}}
 const handler=target.slice(start,end);
 mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_reconcile_metadata410','-'],{input:`
#include <cassert>
#include "commands.h"
#include "main_role.h"
#include "fleet.h"
#include "report_delivery.h"
#include "report_schedule.h"
using namespace lasergame;
struct Received{Mac from;Packet packet;};MetadataDelivery47<6> metadataDelivery47;ReportSchedule<9> reports41;
uint32_t reportBoot47=456;unsigned health=0;void targetHealth47(uint32_t){++health;}
void receive(const Received& event,uint32_t now){for(uint8_t once=0;once<1;++once){${handler}}}
Mac target(){Mac m=gunMac(3);m.bytes[4]=0x50;return m;}
void exercise(uint32_t start){
 metadataDelivery47=MetadataDelivery47<6>();health=0;MainRole actual;actual.id=7;actual.generation=13;actual.dirty=false;
 Fleet fleet;fleet.receive(target(),Packet(Telemetry,32),start);Packet old(Capabilities,31);old.inSession(1);old.term=12;fleet.receive(target(),old,start);
 auto* observed=fleet.find(target());const uint32_t statusAt=observed->statusAt,status=observed->status;assert(!observed->readyForMain(7,13,start));
 metadataDelivery47.scope(1u<<6,start);metadataDelivery47.reconnect(7,start,111);
 RadioReport47 current;current.packet=Packet(Capabilities,31);current.packet.inSession(actual.id);current.packet.term=actual.generation;profileWrite32(current.extra,reportBoot47);
 assert(metadataDelivery47.next(0,current,start));assert(metadataDelivery47.acknowledge(gunMac(7),metadataAck47(current,reportBoot47,111),reportBoot47));assert(!metadataDelivery47.next(0,current,start+250));
 CommandQueue commands;Packet claim(MainClaim,7);claim.term=13;assert(commands.addDevice(target(),claim,start,7));
 unsigned claims=0,requests=0,reports=0;Outgoing out;
 for(uint32_t age=0;age<=1500;age+=50){if(!commands.next(start+age,out))continue;assert(out.to==target());
   if(out.packet.idMessage==MainClaim){assert(out.packet.term==13&&out.packet.value==7&&!actual.accept(7,13)&&!actual.dirty);++claims;}
   else{assert(out.packet.idMessage==kMetadataRequest47&&!out.packet.term&&!out.packet.value&&!out.packet.session());++requests;if(requests==1)continue; // Lose the first repair request.
     receive({gunMac(7),out.packet},start+age);assert(metadataDelivery47.next(0,current,start+age));fleet.receive(target(),current.packet,start+age);++reports;
     assert(metadataDelivery47.acknowledge(gunMac(7),metadataAck47(current,reportBoot47,111),reportBoot47));
   }
 }
 assert(claims==3&&requests==3&&reports==2&&health==2&&!commands.pendingFor(target())&&!commands.next(start+60000,out));
 assert(actual.id==7&&actual.generation==13&&!actual.dirty&&observed->mainPlayer==7&&observed->mainGeneration==13&&observed->statusAt==statusAt&&observed->status==status);
 assert(observed->readyForMain(7,13,start+2000)&&!observed->statusFresh(start+4000)); // Metadata cannot refresh status proof.
 assert(!metadataDelivery47.next(0,current,start+2000));Packet query(kMetadataRequest47,0);query.term=999;
 receive({gunMac(7),query},start+2200);assert(health==2&&!metadataDelivery47.next(0,current,start+2200));
 query.term=0;receive({target(),query},start+2300);assert(health==2&&!metadataDelivery47.next(0,current,start+2300));
 assert(commands.addDevice(target(),claim,start+2400,7));assert(commands.next(start+2400,out)&&out.packet.idMessage==MainClaim);
 commands.cancelStale(7,14);assert(!commands.next(start+2650,out)&&!commands.pendingFor(target()));
 static_assert(sizeof(Command)==28,"Reconciliation must not grow command RAM");
}
int main(){exercise(10000);exercise(UINT32_MAX-500);}
`});execFileSync('.build/test_reconcile_metadata410');
});
test('update preflight accepts only the owned re-sync generation and fresh receiver acknowledgement',async()=>{
 const board={kind:'target',id:2,controlReady:false};const original={hostPlayer:2,mainPlayer:2,mainTerm:7,devices:[board]};
 const u=new FleetUpdater({wait:async()=>{}});u.readRelay=async()=>({reconcileUpdates:true});let writes=0;
 u.post=async(path,fields)=>{assert.equal(path,'/api/reconcile');assert.equal(fields.term,7);writes++;return {hostPlayer:2,mainTerm:13};};
 u.snapshot=async()=>({...original,mainTerm:13,devices:[{...board,controlReady:true}]});
 const data=await u.synchronizeUpdates(original,['target:2'],'password');assert.equal(data.mainTerm,13);assert.equal(writes,1);
 u.snapshot=async()=>({...original,mainPlayer:3,mainTerm:13});await assert.rejects(u.synchronizeUpdates(original,['target:2'],'password'),e=>e.code==='SOURCE_CHANGED');
 u.readRelay=async()=>({});await assert.rejects(u.synchronizeUpdates(original,['target:2'],'password'),e=>e.code==='MAIN_SYNC_UPDATE_REQUIRED');
});
test('a fresh API Main does not reconcile itself over radio; other receivers and follower APIs still do',async()=>{
 const self={kind:'gun',id:2,controlReady:false},data={hostPlayer:2,mainPlayer:2,mainTerm:7,devices:[self]};
 const u=new FleetUpdater();u.readRelay=async()=>assert.fail('Self update has no radio reconciliation');
 assert.equal(await u.synchronizeUpdates(data,['gun:2'],'password'),data);assert.equal(self.controlReady,false);
 u.readRelay=async()=>({});
 await assert.rejects(u.synchronizeUpdates({...data,hostPlayer:3},['gun:2'],'password'),{code:'MAIN_SYNC_UPDATE_REQUIRED'});
 await assert.rejects(u.synchronizeUpdates({...data,devices:[{kind:'target',id:2,controlReady:false}]},['target:2'],'password'),{code:'MAIN_SYNC_UPDATE_REQUIRED'});
});
