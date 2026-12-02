import {test} from 'node:test';
import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
test('packed reports reject malformed frames, keep stats ordered, and ACK only the current RGB/credit scope',()=>{
 const gun=readFileSync('gun/gun.ino','utf8');assert.match(gun,/previousOnline\[slot\]&&!connection\.peers\[slot\]\.online\)\{?colorDelivery47\.disconnect\(slot\)/);
 mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_report_delivery47','-'],{input:`
#include <cassert>
#include "report_delivery.h"
#include "fleet.h"
using namespace lasergame;
Mac target(uint8_t id){Mac m=gunMac(1);m.bytes[4]=0x50;m.bytes[5]=id;return m;}
int main(){
 Fleet updateOnly;updateOnly.receive(gunMac(4),Packet(Telemetry,0),100);Packet cap(Capabilities,14);cap.inSession(9);cap.term=11;
 updateOnly.receive(gunMac(4),cap,100);updateOnly.receive(gunMac(4),Packet(Firmware,406),100);
 assert(updateOnly.find(gunMac(4))->firmware==406&&(updateOnly.find(gunMac(4))->capabilities&8)); // Old boards remain discoverable for OTA, not gameplay fallback.
 auto stats=statsReport47(7,-50,2,3,400,401,true,1000);uint8_t bytes[24];stats.bytes(bytes);RadioReport47 parsed;
 assert(decodeReport47(bytes,24,parsed));for(size_t n=0;n<30;n++)if(n!=24)assert(!decodeReport47(bytes,n,parsed));
 bytes[1]=4;assert(!decodeReport47(bytes,24,parsed));stats.bytes(bytes);bytes[19]|=128;assert(!decodeReport47(bytes,24,parsed));
 Fleet f;f.receive(gunMac(2),Packet(Telemetry,0).inSession(7),100);
 assert(f.receiveStats47(gunMac(2),stats,100)&&f.find(gunMac(2))->gun().shots==400&&f.find(gunMac(2))->gun().kills==2);
 assert(f.receiveStats47(gunMac(2),stats,200));auto older=stats;profileWrite32(older.extra+8,999);assert(!f.receiveStats47(gunMac(2),older,300));
 auto conflict=stats;conflict.packet.value=100;assert(!f.receiveStats47(gunMac(2),conflict,300));
 auto unknown=stats;profileWrite32(unknown.extra+4,401);profileWrite32(unknown.extra+8,1001);assert(f.receiveStats47(gunMac(2),unknown,301)&&!f.find(gunMac(2))->gun().shotsKnown);
 assert(!f.receiveStats47(gunMac(2),stats,302));assert(!f.receiveStats47(target(2),stats,302));
 ColorDelivery47 color;ColorReceipt47 receipt;receipt.scope(gunMac(1),0xff000007,true);RadioReport47 request,ack;
 assert(color.next(0,target(2),0xff0000,0xff000007,123,UINT32_MAX-100,request));
 assert(receipt.accept(gunMac(1),request,ack)&&receipt.value()==0xff0000);
 assert(!color.acknowledge(target(3),ack));assert(color.next(0,target(2),0xff0000,0xff000007,123,49,request)); // Lost ACK, wrap-safe retry.
 assert(color.acknowledge(target(2),ack));for(uint32_t now=100;now<60000;now+=100)assert(!color.next(0,target(2),0xff0000,0xff000007,123,now,request));
 auto stale=ack;assert(color.next(0,target(2),0x00ff00,0xff000007,123,60000,request));assert(!color.acknowledge(target(2),stale));
 assert(receipt.accept(gunMac(1),request,ack));assert(!receipt.accept(gunMac(1),stale,ack));
 color.disconnect(0);receipt.scope(gunMac(1),0xff000007,false);assert(!receipt.accept(gunMac(1),request,ack));receipt.scope(gunMac(1),0xff000007,true);
 assert(color.next(0,target(2),0x00ff00,0xff000007,124,60100,request));assert(receipt.accept(gunMac(1),request,ack)&&color.acknowledge(target(2),ack));
 Scores victim,shooter;ScoreLedger given,received;GameRules rules;victim.reset(7);shooter.reset(7);given.reset(7);received.reset(7);
 victim.died(1,false);assert(given.award(1,1,true,false,rules));const auto value=given.given(1);
 CreditDelivery47 delivery;RadioReport47 credit;assert(delivery.next(7,1,victim.credit(1),value.points,value.revision,0,credit));
 auto result=applyCredit47(gunMac(2),1,credit,shooter,received);assert(result==CreditResult47::Changed&&shooter.kills()==1&&received.points()==100);
 assert(applyCredit47(gunMac(2),1,credit,shooter,received)==CreditResult47::Duplicate);
 auto confirmation=creditAck47(2,credit);assert(!delivery.acknowledge(gunMac(3),confirmation,2,credit));assert(delivery.acknowledge(gunMac(1),confirmation,2,credit));
 for(uint32_t now=150;now<60000;now+=150)assert(!delivery.next(7,1,victim.credit(1),value.points,value.revision,now,credit));
 delivery.disconnect(1);assert(delivery.next(7,1,victim.credit(1),value.points,value.revision,60000,credit));assert(applyCredit47(gunMac(2),1,credit,shooter,received)==CreditResult47::Duplicate);
 auto bad=credit;bad.packet.term=101;assert(applyCredit47(gunMac(2),1,bad,shooter,received)==CreditResult47::Invalid&&received.points()==100);
 bad=credit;profileWrite32(bad.extra,value.revision|(uint32_t(16)<<16));assert(!validReport47(bad));
}
`});execFileSync('.build/test_report_delivery47');
});
test('combined credit ACK follows persistence, duplicates do not write again and failed commits cannot ACK',()=>{
 const source=readFileSync('gun/gun.ino','utf8'),start=source.indexOf('if(myData.idMessage==lasergame::kCreditReport47)');
 let depth=0,end=source.indexOf('{',start);for(;end<source.length;end++){if(source[end]==='{')depth++;if(source[end]==='}'&&!--depth){end++;break;}}
 mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_credit_persist47','-'],{input:`
#include <cassert>
#include "report_delivery.h"
using namespace lasergame;
namespace lasergame{struct Guard{bool failed=false;};Guard& storageGuard(){static Guard g;return g;}bool commitOkay=true;unsigned commits=0;bool commitStorage(){++commits;if(!commitOkay)storageGuard().failed=true;return commitOkay;}}
struct Received{Mac from;Packet packet;uint8_t extra[12]={};};
Scores scores;ScoreLedger scoreLedger41;Packet myData;uint8_t player=1;bool needRefreshScore=false;unsigned writes=0,errors=0;
struct{GameDescriptor42 descriptor42;}fieldConsole;
void persistScores(){++writes;}void error41(const char*,const char*,bool){++errors;}
#define F(value) value
struct{unsigned acks=0;void send(const Mac&,const Packet& p){assert(p.idMessage==kCreditAck47);++acks;}}radio;
void receive(const Received& event){myData=event.packet;${source.slice(start,end)}}
int main(){auto report=creditReport47(7,1,1,100,1);Received event;event.from=gunMac(2);event.packet=report.packet;memcpy(event.extra,report.extra,sizeof(event.extra));
 auto& d=fieldConsole.descriptor42;d.id=(1ull<<56)|(3ull<<24)|1;d.match=7;d.participants=3;
 scores.reset(7);scoreLedger41.reset(7);
 d.participants=1;receive(event);assert(!writes&&!commits&&!radio.acks);d.participants=2;receive(event);assert(!writes&&!commits&&!radio.acks);
 d.participants=3;d.match=8;receive(event);assert(!writes&&!commits&&!radio.acks);d.match=7;
 receive(event);assert(writes==1&&commits==1&&radio.acks==1&&scores.kills()==1&&scoreLedger41.points()==100);
 d.ended=true;receive(event);assert(writes==1&&commits==1&&radio.acks==2); // Old terminal credits still settle after a lobby mode change.
 scores.reset(7);scoreLedger41.reset(7);commitOkay=false;receive(event);assert(commits==2&&radio.acks==2&&errors==1&&storageGuard().failed);receive(event);assert(radio.acks==2);
}
`});execFileSync('.build/test_credit_persist47');
});
test('credits never chase another match or spam the lobby; final settlement is bounded and warnings occur once per revision',()=>{
 const gun=readFileSync('gun/gun.ino','utf8');assert.match(gun,/creditDelivery47\.maySend\(started,scores\.match,now\)/);
 assert.match(gun,/creditScope49\(fieldConsole\.descriptor42/);assert.match(gun,/takeFailures\(\)&&started/);
 mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_credit_scope49','-'],{input:`
#include <cassert>
#include <initializer_list>
#include "report_delivery.h"
using namespace lasergame;
int main(){
 GameDescriptor42 d;d.id=(1ull<<56)|(3ull<<24)|1;d.match=7;d.participants=0x4001;
 assert(creditScope49(d,1,15,7,7,true));assert(!creditScope49(d,1,15,7,8,true));
 assert(!creditScope49(d,1,2,7,7,true)&&!creditScope49(d,0,15,7,7,true));
 assert(!creditScope49(d,1,16,7,7,true)&&!creditScope49(d,1,15,7,7,false));
 for(uint8_t mode=0;mode<2;++mode){d.mode=mode;assert(creditScope49(d,1,15,7,7,true));}
 for(uint32_t at:{100u,UINT32_MAX-1000u}){CreditDelivery47 c;
   assert(!c.maySend(false,7,at));assert(c.maySend(true,7,at));
   assert(c.maySend(false,7,at+11999));assert(!c.maySend(false,7,at+12000));
   assert(!c.maySend(false,8,at+12001));assert(c.maySend(true,8,at+12002));
   c.reset();assert(!c.maySend(false,8,at+12003));
 }
 CreditDelivery47 c;RadioReport47 out;unsigned warnings=0;
 for(uint32_t now=0;now<24000;now+=150){c.next(7,15,1,100,1,now,out);if(c.takeFailures())warnings++;}
 assert(warnings==1);assert(c.next(7,15,2,200,2,24000,out));
 for(uint32_t now=24150;now<28000;now+=150){c.next(7,15,2,200,2,now,out);if(c.takeFailures())warnings++;}
 assert(warnings==2);
}
`});execFileSync('.build/test_credit_scope49');
});
test('settled-credit proofs are monotonic at one event revision and do not declare a winner while final credits are pending',()=>{
 mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_credit_settlement49','-'],{input:`
#include <cassert>
#include "report_delivery.h"
#include "game_validation.h"
using namespace lasergame;
int main(){
 CreditDelivery47 c;ScoreLedger ledger;GameRules rules;ledger.reset(7);assert(ledger.award(1,1,true,false,rules));
 assert(c.pending(ledger,2));assert(!c.maySend(false,7,1000)&&c.pending(ledger,2));c.maySend(true,7,1000);assert(c.pending(ledger,2));RadioReport47 report;
 assert(c.next(7,1,1,100,1,1000,report));assert(c.acknowledge(gunMac(1),creditAck47(2,report),2,report));assert(!c.pending(ledger,2));
 assert(!c.maySend(false,7,13000)&&!c.pending(ledger,2));c.reset();assert(c.pending(ledger,2)); // Reboot loses receipt proof, not the ledger.
 Fleet f;f.receive(gunMac(2),Packet(Telemetry,0).inSession(7),1000);
 auto pending=statsReport47(7,0,0,1,0,1,true,8,true);assert(f.receiveStats47(gunMac(2),pending,1000));
 assert(f.creditPending49(7,2));auto settled=pending;profileWrite32(settled.extra+4,profileRead32(settled.extra+4)&~0x2000000u);
 assert(f.receiveStats47(gunMac(2),settled,1001)&&!f.creditPending49(7,2));
 assert(f.receiveStats47(gunMac(2),pending,1002)&&!f.creditPending49(7,2)); // Old pending cannot undo durable settlement.
 profileWrite32(pending.extra+8,9);assert(f.receiveStats47(gunMac(2),pending,1003)&&f.creditPending49(7,2));
 assert(!f.receiveStats47(gunMac(2),settled,1004)&&f.creditPending49(7,2)); // Old settled cannot hide a new event.
 assert(!f.creditPending49(8,2)&&!f.creditPending49(7,1));
}
`});execFileSync('.build/test_credit_settlement49');
});
