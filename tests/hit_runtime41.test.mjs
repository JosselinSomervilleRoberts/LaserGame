import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

function block(source,marker){const start=source.indexOf(marker);assert.ok(start>=0,marker);let depth=0;for(let end=source.indexOf('{',start);end<source.length;++end){if(source[end]==='{')++depth;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}assert.fail('Unclosed '+marker);}
test('actual lethal hit path deduplicates both targets and never confirms failed persistence',()=>{
  const source=readFileSync(new URL('../gun/gun.ino',import.meta.url),'utf8');
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});const binary=fileURLToPath(new URL('../.build/test_hit_runtime41',import.meta.url));
  const headers=fileURLToPath(new URL('../lib/LaserGame/',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-I'+headers,'-o',binary,'-'],{input:String.raw`
#define F(value) value
#include <cassert>
#include <cmath>
#include <cstring>
#include <vector>
#include "connection.h"
#include "hits.h"
#include "score_ledger.h"
#include "report_delivery.h"
#include "fleet.h"
#include "sound_events.h"
#include "runtime_state42.h"
#include "game_descriptor42.h"
using namespace lasergame;
namespace lasergame{struct Guard{bool failed=false;};Guard& storageGuard(){static Guard guard;return guard;}}
uint32_t now41=1000;uint32_t millis(){return now41;}const uint32_t TIME_IMMUNE=200;
bool started=true,vivant=true,invincible=false,r_friendlyFire=true,isImmune=false;
uint8_t player=1,teamId=0;float vie=9;uint32_t timeStartedBeingImmune=0,timeLastBeingSemiShot=0;
bool tue=false,tueurAllie=false,afficherTue=false;uint8_t tueur=0,cibleTueur=0;uint32_t timeStartedAffichageTue=0,dureeAffichageTue=0;int respawnsRestants=2;
int commits=0,sounds=0,notices=0,errors=0;bool commitOkay=true;
namespace lasergame{bool commitStorage(){++commits;if(!commitOkay)storageGuard().failed=true;return commitOkay;}}
struct{uint8_t bytes[256]={};void write(size_t index,uint8_t value){bytes[index]=value;}}EEPROM;
struct{bool writing()const{return false;}}usbConsole;
struct{void println(const char*){}}Serial;
struct{ArenaSettings arena;GameDescriptor42 descriptor42;Fleet fleet;}fieldConsole;
struct Radio{std::vector<Packet> packets;void send(const Mac&,const Packet& packet){packets.push_back(packet);}void sendReport(const Mac&,const RadioReport47& report){packets.push_back(report.packet);}}radio;
CreditDelivery47 creditDelivery47;
GunConnection connection;HitReceiver hitReceiver;ShotDedup shotDedup41;ScoreLedger scoreLedger41;Scores scores;Packet myData;
uint16_t noticeRevision41[9]={};
RuntimeState42 game42;TriggerGate42 triggerGate42;bool isReloading=false,needRefreshScore=false,needRefreshAll=false;uint32_t timeDeath=0;int munitions=40;
SoundEvents41 soundQueue41;
struct Received{Mac from;Packet packet;uint8_t extra[12]={};Received()=default;Received(const Mac& m,const Packet& p):from(m),packet(p){}};
void persistScores(){}void error41(const char*,const char*,bool=false){++errors;}
void queueSound41(SoundEvent41,uint32_t=0){++sounds;}
void combatNotice41(bool,bool,uint8_t,uint8_t,bool){++notices;}
void sendParametersCibles(){}
${block(source,'void mourir(')}
${block(source,'void estTouche(')}
void receive(const Received& event){myData=event.packet;if(false){}${block(source,'else if (myData.idMessage == 10)')}}
void receiveUnsafe(const Received& event){myData=event.packet;if(false){}${block(source,'else if (myData.idMessage == lasergame::UnsafeHit46)')}}
void receiveNotice(const Received& event){myData=event.packet;if(false){}${block(source,'else if (myData.idMessage == lasergame::AcceptedNotice)')}}
Mac target(uint8_t id){Mac mac=gunMac(id);mac.bytes[4]=0x50;return mac;}
void reset(){connection=GunConnection();connection.restore(0,target(17));connection.restore(1,target(18));connection.restoreCommitToken(123);for(auto& peer:connection.peers)peer.online=peer.validated=peer.committed=true;fieldConsole.descriptor42=GameDescriptor42();fieldConsole.descriptor42.participants=3;scoreLedger41.reset(5);scores.reset(5);hitReceiver=HitReceiver();shotDedup41.reset();radio.packets.clear();vie=9;started=vivant=true;isImmune=invincible=false;commits=sounds=notices=errors=0;commitOkay=true;storageGuard().failed=false;}
void shoot(uint8_t seq,uint8_t side,uint8_t transport){Packet packet(Hit,encodeHit(encodeShot(2,1,1,0,0,seq),side,0));packet.term=transport;packet.inSession(5);receive({target(side==1?17:18),packet});}
int count(uint8_t id){int n=0;for(const auto& packet:radio.packets)if(packet.idMessage==id)++n;return n;}
int main(){
  reset();shoot(0,1,1);assert(vie==0&&!vivant&&commits==1&&count(kCreditReport47)==1&&count(AcceptedNotice)==1&&scores.deaths==1&&scoreLedger41.points()==-50);
  vivant=true;vie=1;now41+=600;shoot(0,1,2);assert(vie==0&&commits==2&&!isImmune);vivant=true;vie=1;now41+=1;shoot(0,2,1);assert(vie==1&&commits==2&&count(AcceptedNotice)==2); // Same IR shot on rear is not another death.
  now41+=1;shoot(0,1,1);assert(vie==1&&commits==2); // Reordered transport duplicate.
  reset();isImmune=true;timeStartedBeingImmune=1000;now41=1199;shoot(0,1,1);assert(vie==9&&commits==0);
  now41=1200;shoot(0,1,1);assert(vie==9&&commits==0); // Protected transport retry remains ignored.
  shoot(0,1,2);assert(vie==0&&!vivant&&!isImmune&&commits==1); // Fresh shot at exact immunity boundary is lethal.
  reset();game42.adminPaused=true;now41=3000;shoot(0,1,1);assert(commits==0);
  game42.adminPaused=false;now41=3100;shoot(0,1,1);assert(commits==0);shoot(0,1,2);assert(commits==1);
  reset();now41=4000;shoot(1,1,1);assert(commits==0);shoot(0,1,2);assert(commits==1); // No legacy IR sequence window in 4.7.
  reset();commitOkay=false;now41=5000;shoot(0,1,1);assert(storageGuard().failed&&errors==1&&sounds==0&&notices==0&&count(HitAck)==1&&count(EarnedCredit)==0&&count(AcceptedNotice)==0);
  reset();Packet credit(EarnedCredit,100);credit.term=(1u<<16)|5;credit.inSession(5);assert(scoreLedger41.receive(2,1,credit));
  AcceptedNoticeValue notice;notice.shooter=1;notice.victim=2;notice.position=1;notice.sequence=1;notice.revision=4;Packet report;assert(encodeAcceptedNotice(notice,5,report));receiveNotice({gunMac(2),report});assert(sounds==0&&notices==0);
  notice.revision=5;assert(encodeAcceptedNotice(notice,5,report));receiveNotice({gunMac(2),report});receiveNotice({gunMac(2),report});assert(sounds==1&&notices==1);
  reset();now41=10000;GameRules unsafeRules=GameRules::preset(GameMode42::Lives);unsafeRules.flags|=128;assert(fieldConsole.arena.setRules(unsafeRules));
  fieldConsole.descriptor42.id=0x0100000001000001ULL;fieldConsole.descriptor42.match=5;fieldConsole.descriptor42.mode=1;game42.begin(5,unsafeRules,now41);
  Packet unsafe(UnsafeHit46,1);unsafe.inSession(4);unsafe.term=7;receiveUnsafe({target(17),unsafe});assert(scores.deaths==0&&radio.packets.empty());
  unsafe.inSession(5);receiveUnsafe({target(19),unsafe});assert(scores.deaths==0&&radio.packets.empty());
  receiveUnsafe({target(17),unsafe});assert(scores.deaths==1&&!vivant&&game42.budget==4&&scores.credit(1)==0&&scores.valid());
  assert(count(HitAck)==1&&radio.packets[0].session()==5&&count(EarnedCredit)==0&&count(AcceptedNotice)==0);
  game42.revive(unsafeRules,now41+1);vivant=true;receiveUnsafe({target(17),unsafe});assert(scores.deaths==1); // Duplicate does not consume another life.
  unsafe.term=8;unsafe.value=3;receiveUnsafe({target(17),unsafe});assert(scores.deaths==1);
  unsafe.value=1;invincible=true;receiveUnsafe({target(17),unsafe});assert(scores.deaths==1);
  invincible=false;GameRules strict=unsafeRules;strict.flags&=127;assert(fieldConsole.arena.setRules(strict));receiveUnsafe({target(17),unsafe});assert(scores.deaths==1);
}
`});
  execFileSync(binary);
});
