import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
function block(source,marker){const start=source.indexOf(marker);assert.ok(start>=0);let depth=0;for(let end=source.indexOf('{',start);end<source.length;++end){if(source[end]==='{')++depth;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}throw new Error(marker);}
test('reset packet fences preserve identity, reject stale/corrupt storage and deduplicate across reboot',()=>{
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_kit_controls49','-'],{input:`
#include <cassert>
#include <cstring>
#include <initializer_list>
#include "kit_control49.h"
#include "identity_guard.h"
using namespace lasergame;
int main(){
 uint8_t data[256];memset(data,0,sizeof(data));const auto self=kitControlMac49(2,5),sibling=kitControlMac49(2,6);
 memcpy(data,self.bytes,6);memcpy(data+6,sibling.bytes,6);data[24]=1;data[25]=64;
 IdentityGuard identity;assert(identity.arm(data));uint8_t original[256];memcpy(original,data,sizeof(data));
 TargetResetFence49 old;assert(old.decode(data+kTargetResetOffset49));
 Packet packet(kKitReset49,(99u<<8)|48);packet.term=12;packet.inSession(kKitResetScope49);assert(kitResetShape49(packet));
 bool duplicate=true;assert(old.check(4,packet,duplicate)==AckOk41&&!duplicate);
 TargetResetFence49 next;next.generation=12;next.ticket=99;next.main=4;next.hue=48;next.encode(data+kTargetResetOffset49);
 assert(identity.matches(data)&&data[25]==64&&!memcmp(data,original,kTargetResetOffset49)&&!memcmp(data+76,original+76,180));
 TargetResetFence49 rebooted;assert(rebooted.decode(data+kTargetResetOffset49));assert(rebooted.check(4,packet,duplicate)==AckOk41&&duplicate);
 uint8_t badHue[kTargetResetBytes49];memcpy(badHue,data+kTargetResetOffset49,sizeof(badHue));badHue[13]=49;controlWrite32(badHue+16,controlCrc41(badHue,16));TargetResetFence49 invalidHue;assert(!invalidHue.decode(badHue));
 Packet stale=packet;stale.value=(98u<<8)|48;assert(rebooted.check(4,stale,duplicate)==AckConflict41&&!duplicate);
 stale=packet;stale.term=11;assert(rebooted.check(4,stale,duplicate)==AckConflict41);
 stale=packet;stale.value=(99u<<8)|64;assert(rebooted.check(4,stale,duplicate)==AckConflict41);
 stale=packet;stale.term=13;assert(rebooted.check(3,stale,duplicate)==AckOk41&&!duplicate);
 stale=packet;stale.value=(1u<<8)|32;assert(rebooted.check(8,stale,duplicate)==AckOk41&&!duplicate);assert(rebooted.check(3,stale,duplicate)==AckConflict41);
 for(uint8_t code=0;code<=AckUpgrade41;++code){const auto ack=kitResetAck49(packet,AckCode41(code));assert(ack.value==packet.value&&ack.term==packet.term&&ack.session()==code&&ack.idMessage==kKitResetAck49);}
 uint8_t bytes[57],payload[]={2,254,240};assert(encodeControl48(bytes,sizeof(bytes),1,ResetDevice49,0,0,payload,3,4,12)==28);
 payload[1]=255;assert(!encodeControl48(bytes,sizeof(bytes),1,ResetDevice49,0,0,payload,3,4,12));payload[1]=5;payload[2]=49;assert(!encodeControl48(bytes,sizeof(bytes),1,ResetDevice49,0,0,payload,3,4,12));
 assert(encodeControl48(bytes,sizeof(bytes),1,SelectMain49,15,0,nullptr,0,4,12)==25);assert(!encodeControl43(bytes,sizeof(bytes),1,SelectMain49,9,0,nullptr,0,4,12));
 ArenaSettings arena;GameDescriptor42 terminal;terminal.id=(uint64_t(4)<<56)|(uint64_t(12)<<24)|5;terminal.match=7;terminal.participants=31;terminal.ended=true;
 const auto unknownProof=mainHandoffProof49(GameDescriptor42(),arena),knownProof=mainHandoffProof49(terminal,arena);assert(!(unknownProof&0x80000000u)&&(knownProof&0x80000000u));
 auto invalid=terminal;invalid.participants=0;assert(mainHandoffProof49(invalid,arena)==unknownProof);
 assert(mainHandoffProofMatches49(unknownProof,GameDescriptor42(),arena)&&mainHandoffProofMatches49(unknownProof,terminal,arena)&&mainHandoffProofMatches49(knownProof,terminal,arena));
 auto different=terminal;different.id++;assert(mainHandoffProofMatches49(unknownProof,different,arena)&&!mainHandoffProofMatches49(knownProof,different,arena));
 different.ended=false;assert(!mainHandoffProofMatches49(unknownProof,different,arena)&&!mainHandoffProofMatches49(knownProof,different,arena));
 ArenaSettings changed=arena;assert(changed.setPlayerName(1,"CHANGE"));assert(!mainHandoffProofMatches49(unknownProof,terminal,changed)&&!mainHandoffProofMatches49(knownProof,terminal,changed));
 for(size_t i=0;i<kTargetResetBytes49;++i){uint8_t corrupted[kTargetResetBytes49];memcpy(corrupted,data+kTargetResetOffset49,sizeof(corrupted));corrupted[i]^=1;TargetResetFence49 invalid;assert(!invalid.decode(corrupted));}
 memset(data+kTargetResetOffset49,255,kTargetResetBytes49);assert(old.decode(data+kTargetResetOffset49));data[60]=17;assert(!old.decode(data+kTargetResetOffset49));
}
`});execFileSync('.build/test_kit_controls49');
  const target=readFileSync('plastron/plastron.ino','utf8'),gun=readFileSync('gun/runtime41.h','utf8');
  const reset=target.slice(target.indexOf('if(event.packet.idMessage==lasergame::kKitReset49)'),target.indexOf('if(event.packet.idMessage==lasergame::BuildProbe)'));
  assert.doesNotMatch(reset,/EEPROM\.write\(25|connection\.baseHue\s*=/);
  assert.doesNotMatch(reset,/savePairing\(\)/);assert.ok(reset.indexOf('commitStorage()')<reset.lastIndexOf('radio.send(event.from,lasergame::kitResetAck49'));
  assert.match(gun,/saveRole\(fieldConsole\.role\);if\(fieldConsole\.role\.dirty\)/);
});
test('actual gun reset commits role, receipt, pairing and idle checkpoint together without erasing identity/history',()=>{
  const runtime=readFileSync('gun/runtime41.h','utf8'),gun=readFileSync('gun/gun.ino','utf8');
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_gun_reset49','-'],{input:`
#include <cassert>
#include <cstring>
#include <array>
#include "kit_control49.h"
#include "connection.h"
#include "hits.h"
#include "runtime_state42.h"
#include "test_mode411.h"
#include "radio_reports.h"
#define F(value) value
#define LOW 0
using namespace lasergame;
uint32_t millis(){return 10000;}
struct {std::array<uint8_t,1152> data;void write(size_t i,uint8_t b){assert(i<data.size());data[i]=b;}uint8_t read(size_t i){return data[i];}uint8_t* getDataPtr(){return data.data();}size_t length(){return data.size();}}EEPROM;
std::array<uint8_t,1152> persisted;bool okay=true;int commits=0,flushes=0;
namespace lasergame{struct Guard{bool failed=false;};Guard& storageGuard(){static Guard guard;return guard;}bool commitStorage(){++commits;if(!okay){storageGuard().failed=true;return false;}MainRole role;TargetResetFence49 fence;assert(restoreMain(role,EEPROM.getDataPtr()+232)&&fence.decode(EEPROM.getDataPtr()+kGunResetOffset49));assert(role.id==fence.main&&role.generation==fence.generation);persisted=EEPROM.data;return true;}}
struct {ArenaSettings arena;MainRole role;LowPowerState410 power410;uint32_t powerExpected410=0;TestModeController411 test411;}fieldConsole;
GunConnection connection;HitReceiver hitReceiver;
struct {void flush(Outbox& out){assert(commits>0&&okay);++flushes;out.count=0;}}radio;
uint8_t addressCibleAvant[6]={},addressCibleArriere[6]={};Mac savedTargets[2];uint32_t savedCommitToken=100;
RuntimeState42 game42;bool started=false,vivant=false,invincible=true,munitions_illim=true,rapidFire=true,isReloading=true,equipeChosen=true,connectedCibleAvant=true,connectedCibleArriere=true,needRefreshAll=false,light_on=false;
int vie=0,munitions=0,respawnsRestants=0;uint8_t hue=96,weapon=0,teamId=0,munitionsMax[2]={40,40};constexpr uint8_t kAliveValue42=1,laser=14;
struct {void clear(){}}soundQueue41;TriggerGate42 triggerGate42;struct {void closeMenu(){}}display41;
void digitalWrite(uint8_t pin,uint8_t value){assert(pin==laser&&value==LOW);}void stopperPartie(){assert(false);}void error41(const char*,const char*,bool){assert(storageGuard().failed);}
int wakes=0;void gunPowerHardware410(){assert(commits&&okay);++wakes;connection.lowPower=fieldConsole.power410.on;}
${block(gun,'void deconnecter() {')}
${block(runtime,'bool resetGunState49(')}
uint32_t statusAfterReset(){${gun.slice(gun.indexOf('const uint32_t liveStatus ='),gun.indexOf(';',gun.indexOf('const uint32_t liveStatus ='))+1)}return liveStatus;}
void reset(){EEPROM.data.fill(0);const auto self=gunMac(4);memcpy(EEPROM.getDataPtr(),self.bytes,6);EEPROM.data[30]=4;
 MainRole old;old.id=8;old.generation=12;encodeMain(old,EEPROM.getDataPtr()+232);persisted=EEPROM.data;
 fieldConsole.role.id=4;fieldConsole.role.generation=13;fieldConsole.role.dirty=true;game42=RuntimeState42();game42.localRevision=10;game42.shots=1337;game42.shotsKnown=false;
 connection=GunConnection();connection.peers[0].mac=kitControlMac49(2,5);connection.peers[1].mac=kitControlMac49(2,6);connection.commitToken=100;
 savedTargets[0]=connection.peers[0].mac;savedTargets[1]=connection.peers[1].mac;storageGuard().failed=false;commits=flushes=wakes=0;okay=true;}
int main(){
 reset();const auto identity=persisted;assert(resetGunState49(48,100));assert(commits==1&&flushes==1&&!fieldConsole.role.dirty&&savedCommitToken==0&&!savedTargets[0].valid()&&!savedTargets[1].valid()&&!connection.ready());
 assert(hue==48&&vivant&&vie==1&&game42.alive&&!game42.disabled&&!game42.adminPaused&&!game42.globalPaused&&game42.shots==1337&&!game42.shotsKnown&&game42.localRevision==100&&!equipeChosen);
 assert(wakes==1&&light_on&&!fieldConsole.power410.on&&!fieldConsole.test411.mode.state.on());
 const auto live=statusAfterReset();assert(uint8_t(live)==teamHue48(teamId)&&hue!=teamHue48(teamId));
 assert(validReport47(kitReport47(0,live,40u<<8,0,0,0,0,0,123)));
 assert(!validReport47(kitReport47(0,(live&~255u)|hue,40u<<8,0,0,0,0,0,123)));
 assert(!memcmp(persisted.data(),identity.data(),6)&&persisted[30]==4);for(size_t i=201;i<229;++i)assert(persisted[i]==identity[i]);
 MainRole rebooted;TargetResetFence49 fence;assert(restoreMain(rebooted,persisted.data()+232)&&fence.decode(persisted.data()+kGunResetOffset49)&&rebooted.generation==13&&fence.generation==13);
 Packet duplicate(kKitReset49,(100u<<8)|48);duplicate.term=13;duplicate.inSession(kKitResetScope49);bool replay=false;assert(fence.check(4,duplicate,replay)==AckOk41&&replay);
 const auto stable=persisted;assert(!resetGunState49(48,100)&&commits==1&&persisted==stable);
 reset();const auto before=persisted;okay=false;assert(!resetGunState49(48,100)&&commits==1&&flushes==0&&fieldConsole.role.dirty&&persisted==before&&storageGuard().failed);
 assert(restoreMain(rebooted,persisted.data()+232)&&rebooted.generation==12&&fence.decode(persisted.data()+kGunResetOffset49)&&fence.generation==0);
 reset();EEPROM.data[kGunResetOffset49]=19;assert(!resetGunState49(48,100)&&commits==0);
}
`});execFileSync('.build/test_gun_reset49');
});
