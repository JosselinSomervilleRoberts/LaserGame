import {test} from 'node:test';
import {mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

test('fresh stale follower leases yield only to mature newer lobby Main claims', () => {
  mkdirSync('.build', {recursive: true});
  execFileSync(process.env.CXX ?? 'c++', ['-x', 'c++', '-std=c++11', '-Wall', '-Wextra', '-Werror',
    '-pedantic', '-fsanitize=undefined', '-Ilib/LaserGame', '-o', '.build/test_communication_main_recovery', '-'], {input: String.raw`
#include <cassert>
#include "main_lease.h"
#include "commands.h"
using namespace lasergame;
Packet claim(uint8_t id,uint32_t generation,uint16_t session=kMainLeaseTag|kMainMature){
  Packet packet(MainClaim,id);packet.term=generation;packet.inSession(session);return packet;
}
MainRole initial(){MainRole role;role.id=9;role.generation=45;return role;}
void seed(MainLease& lease,MainRole& role,bool hold=false){
  lease.begin(role,0);
  assert(lease.claim(gunMac(9),claim(9,45,kMainLeaseTag|kMainMature|(hold?kMainFrozen:0)),0,role,100,false)==MainLease::None);
  for(uint32_t now=1000;now<=60000;now+=1000)lease.kit(9,now);
  assert(lease.fresh(60000)&&lease.incumbent(60000)==9);
}
int main(){
  {
    auto role=initial();role.id=3;role.generation=46;MainLease lease;lease.begin(role,0);lease.committed(3,role,0);
    assert(!(lease.session(3,role,60000,false)&kMainExplicit));
    role.explicitClaim=true;assert(lease.tick(3,role,60000,true)==MainLease::None&&role.explicitClaim);
    assert(lease.tick(3,role,60001,false)==MainLease::Activate&&role.id==3&&role.generation==46&&!role.dirty&&!role.explicitClaim);
    assert((lease.session(3,role,60001,false)&(kMainMature|kMainExplicit))==(kMainMature|kMainExplicit));
    assert(!(lease.session(3,role,62001,false)&kMainExplicit));
    // An explicit current-Main reaffirmation is a real +1 claim for a target
    // still held on old Main9/gen45; it never raises our own generation.
    auto old=initial();MainLease follower;seed(follower,old,true);
    assert(follower.claim(gunMac(3),claim(3,46,lease.session(3,role,60001,false)),0,old,60001,false)==MainLease::Follow);
    assert(old.id==3&&old.generation==46);
  }
  {
    auto role=initial();MainLease lease;seed(lease,role);
    assert(lease.claim(gunMac(3),claim(3,46),0,role,60001,false)==MainLease::Follow);
    assert(role.id==3&&role.generation==46&&role.dirty);
    role.dirty=false;lease.committed(0,role,60001);
    assert(lease.incumbent(60001)==3&&!lease.selfReady(0,role));
    // Delayed claims/kit traffic from old Main9 cannot restore its authority.
    assert(lease.claim(gunMac(9),claim(9,45),0,role,60002,false)==MainLease::None);
    lease.kit(9,69999);assert(!lease.fresh(70001));
    assert(role.id==3&&role.generation==46);
  }
  for(unsigned kind=0;kind<8;++kind){
    auto role=initial();MainLease lease;seed(lease,role,kind==5);
    auto packet=claim(kind==3?15:3,kind==2?44:kind==3?45:46);
    Mac from=gunMac(packet.value);
    bool frozen=kind==4;
    if(kind==0)packet.inSession(0);            // Untagged.
    if(kind==1)packet.inSession(kMainLeaseTag);// Tagged but immature.
    if(kind==6)from=gunMac(9);                // Forwarded, not self-originated.
    if(kind==7)packet.reserved[0]=4;          // Wrong wire version.
    assert(lease.claim(from,packet,0,role,60001,frozen)==MainLease::None);
    assert(role.id==9&&role.generation==45&&!role.dirty);
  }
  {
    auto role=initial();MainLease lease;seed(lease,role,true);
    assert(lease.held(60001));
    // Retain the existing explicit one-generation lobby handoff exception.
    assert(lease.claim(gunMac(3),claim(3,46,kMainLeaseTag|kMainMature|kMainExplicit),0,role,60001,false)==MainLease::Follow);
  }
  {
    auto role=initial();MainLease lease;seed(lease,role,true);
    assert(lease.claim(gunMac(3),claim(3,46,kMainLeaseTag|kMainMature|kMainExplicit),0,role,60001,true)==MainLease::None);
    assert(role.id==9&&role.generation==45);
  }
  {
    auto role=initial();MainLease lease;seed(lease,role);
    // Same-owner renewal remains accepted even without a maturity tag.
    assert(lease.claim(gunMac(9),claim(9,46,0),0,role,60001,false)==MainLease::Follow);
    assert(role.id==9&&role.generation==46);
  }
  {
    auto role=initial();MainLease lease;lease.begin(role,0);lease.committed(9,role,100);
    // Established Main competition is unchanged: reject mature lower/equal
    // losing claims; an immature higher counter asks this Main to renew.
    assert(lease.claim(gunMac(3),claim(3,44),9,role,3000,false)==MainLease::None);
    assert(lease.claim(gunMac(3),claim(3,45),9,role,3001,false)==MainLease::None);
    assert(lease.claim(gunMac(3),claim(3,46,kMainLeaseTag),9,role,3002,false)==MainLease::Renew);
    assert(role.id==9&&role.generation==47);
  }
  {
    CommandQueue queue;Outgoing out;Mac target;target.bytes[0]=target.bytes[1]=target.bytes[2]=target.bytes[3]=50;target.bytes[4]=80;target.bytes[5]=1;
    const auto mature=claim(3,46);
    assert(queue.addDevice(target,mature,100,3));
    for(uint32_t now=100;now<=1350;now+=250){
      assert(queue.next(now,out));
      if(out.packet.idMessage==MainClaim)assert(out.packet.session()==mature.session()&&out.packet.term==46&&out.packet.value==3);
      else assert(out.packet.idMessage==kMetadataRequest&&!out.packet.session()&&!out.packet.term&&!out.packet.value);
    }
    assert(!queue.next(1600,out));
    Packet update(RelayUpdate,123);update.term=46;update.inSession(kRelayStoppedAssertion);
    assert(queue.addDevice(target,update,2000,3)&&queue.next(2000,out));
    assert(out.packet.idMessage==MainClaim&&!out.packet.session()&&out.packet.term==46);
    assert(queue.next(2125,out)&&out.packet.idMessage==RelayUpdate&&out.packet.session()==kRelayStoppedAssertion);
  }
}
`});
  execFileSync('.build/test_communication_main_recovery');
});
