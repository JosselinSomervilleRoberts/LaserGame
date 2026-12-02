import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const gun=readFileSync(new URL('../gun/gun.ino',import.meta.url),'utf8');
const consoleSource=readFileSync(new URL('../lib/LaserGame/console.h',import.meta.url),'utf8');
const receiver=readFileSync(new URL('../lib/LaserGame/relay_receiver.h',import.meta.url),'utf8');
function block(source,marker){
  const start=source.indexOf(marker);assert.ok(start>=0,marker);
  const brace=source.indexOf('{',start);let depth=0;
  for(let end=brace;end<source.length;++end){if(source[end]==='{')++depth;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}
  assert.fail('Unclosed '+marker);
}
function compile(name,fixture){
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});
  const binary=fileURLToPath(new URL('../.build/'+name,import.meta.url));
  const headers=fileURLToPath(new URL('../lib/LaserGame/',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-I'+headers,'-o',binary,'-'],{input:fixture});
  execFileSync(binary);
}

test('actual gun recovery makes one safe network attempt, preserves its kit and requires fresh target confirmation',()=>{
  const recovery=block(gun,'bool serviceReceiverUpdate(');
  compile('test_gun_receiver_recovery',`
#define F(value) value
#include <cassert>
#include <cstdio>
#include <cstring>
#include <string>
#include "connection.h"
using namespace lasergame;
namespace lasergame{struct Guard{bool failed=false;};Guard& storageGuard(){static Guard guard;return guard;}}
uint32_t millis(){return 10000;}void delay(int ms){assert(ms==1);}
void OnDataRecv(uint8_t*,uint8_t*,uint8_t){}
struct Radio{
  bool ready=false,success=true;int attempts=0;Mac identity;
  bool begin(const Mac& self,decltype(&OnDataRecv) callback){assert(callback==&OnDataRecv);++attempts;identity=self;ready=success;return success;}
}radio;
struct Console{
  bool success=true,enabled=false;int attempts=0,ends=0;Mac identity;
  bool resume(const Mac& self){++attempts;identity=self;enabled=success;return success;}void end(){++ends;enabled=false;}
}fieldConsole;
struct Receiver{bool active=false,failed=true,recoverable=true,committed=false;uint32_t token=0x112233;int calls=0;void service(){++calls;}}relayReceiver;
struct{void println(const char*){}}Serial;
std::string errorCode,errorText;bool unsafeError=false;int errorCalls=0,displayCalls=0;
void error41(const char* code,const char* text,bool unsafe=false){errorCode=code;errorText=text;unsafeError=unsafe;++errorCalls;}
void serviceDisplay41(){++displayCalls;}
uint8_t addressSelf[6]={0x32,0x32,0x32,0x32,0x32,7};
struct{int reads=0;const uint8_t* getConstDataPtr(){++reads;return addressSelf;}}EEPROM;
GunConnection connection;
bool connectedCibleAvant=true,connectedCibleArriere=true,needRefreshAll=false;
${recovery}
Mac target(uint8_t id){Mac mac=gunMac(id);mac.bytes[4]=0x50;return mac;}
int main(){
  const Mac front=target(17),back=target(18);const uint32_t savedToken=0x123456;
  const uint8_t originalIdentity[]={0x32,0x32,0x32,0x32,0x32,7};
  for(int scenario=0;scenario<6;++scenario){
    relayReceiver.active=false;assert(!serviceReceiverUpdate());
    relayReceiver=Receiver();relayReceiver.active=true;radio=Radio();fieldConsole=Console();storageGuard().failed=false;EEPROM.reads=0;errorCalls=displayCalls=0;unsafeError=false;
    connection=GunConnection();connection.restore(0,front);connection.restore(1,back);connection.restoreCommitToken(savedToken);connection.expectedBack=back;connection.state=0x5555;
    connection.pairHue=64;connection.pairRevision=9;
    for(auto& peer:connection.peers){peer.online=peer.validated=peer.prepared=peer.commitReady=peer.committed=true;peer.challenge=123;peer.challengeStarted=9000;}
    assert(connection.ready());connectedCibleAvant=connectedCibleArriere=true;needRefreshAll=false;
    if(scenario==1)radio.success=false;
    if(scenario==2)fieldConsole.success=false;
    if(scenario==3)relayReceiver.committed=true;
    if(scenario==4)storageGuard().failed=true;
    if(scenario==5)relayReceiver.recoverable=false;
    for(int loop=0;loop<4;++loop)serviceReceiverUpdate();
    assert(!memcmp(addressSelf,originalIdentity,6));assert(relayReceiver.token==0x112233);
    assert(connection.commitToken==savedToken&&connection.cacheCommitted&&connection.expectedBack==back&&connection.state==0x5555&&connection.pairHue==64&&connection.pairRevision==9);
    assert(connection.peers[0].mac==front&&connection.peers[1].mac==back);
    for(const auto& peer:connection.peers)assert(peer.paired&&peer.validated);
    if(scenario<3){
      assert(radio.attempts==1&&fieldConsole.attempts==(scenario==1?0:1)&&!relayReceiver.recoverable&&EEPROM.reads==1);
      assert(!connection.ready()&&!connectedCibleAvant&&!connectedCibleArriere);
      for(const auto& peer:connection.peers)assert(!peer.online&&!peer.prepared&&!peer.commitReady&&!peer.committed&&!peer.challenge&&!peer.challengeStarted);
      if(scenario==0){assert(!relayReceiver.active&&radio.ready&&fieldConsole.enabled&&needRefreshAll&&errorCode=="Update failed"&&errorText=="Old code restored"&&!unsafeError&&errorCalls==1&&displayCalls==1);}
      else{assert(relayReceiver.active&&!radio.ready&&!fieldConsole.enabled&&fieldConsole.ends==1&&errorCode=="Update failed"&&unsafeError&&errorCalls==1&&displayCalls==4);}
    }else{
      assert(relayReceiver.active&&radio.attempts==0&&fieldConsole.attempts==0&&fieldConsole.ends==0&&EEPROM.reads==0);
      assert(connection.ready()); // Unsafe firmware stays latched, never returns to gameplay.
      assert(unsafeError&&errorCalls==1&&displayCalls==4);
    }
    if(scenario==0){
      connection.receive(front,Packet(Pong,123),10000);assert(!connection.peers[0].online);
      Packet stale(PairCommit,6);stale.term=savedToken;connection.receive(front,stale,10000);assert(!connection.ready());
      connection.tick(10000);const uint32_t frontChallenge=connection.peers[0].challenge,backChallenge=connection.peers[1].challenge;
      assert(frontChallenge&&backChallenge&&frontChallenge!=123);
      Packet frontPong(Pong,frontChallenge);frontPong.term=connection.state|kPingStateMarker;frontPong.inSession(connection.match);
      Packet backPong(Pong,backChallenge);backPong.term=connection.state|kPingStateMarker;backPong.inSession(connection.match);
      connection.receive(front,frontPong,10001);assert(!connection.ready());
      connection.receive(back,backPong,10001);assert(!connection.ready());
      connection.receive(front,stale,10002);connection.receive(back,stale,10002);assert(!connection.ready());
      Packet prepared(PairCommit,2);prepared.term=savedToken;connection.receive(front,prepared,10003);connection.receive(back,prepared,10003);
      connection.receive(front,stale,10004);assert(!connection.ready());connection.receive(back,stale,10004);assert(connection.ready());
    }
  }
}
`);
  assert.doesNotMatch(recovery,/EEPROM\.(write|put|commit|begin)|ESP\.restart|Update\.|recordFlashResult|\.unpair\(|\.beginLocal\(|fieldConsole\.begin\(/);
  const receiverGuard=block(block(gun,'void loop('),'if (serviceReceiverUpdate())');
  assert.match(receiverGuard,/triggerGate42\.block\(\)/);
  assert.match(receiverGuard,/return;/);
  assert.doesNotMatch(receiverGuard,/verifierConnexion|\bshoot\(|startReload/);
});

test('actual Console resume validates the AP and reuses registered routes without resetting configuration',()=>{
  compile('test_console_resume',`
#define LASERGAME_PASSWORD "test-password"
#define LASERGAME_WIFI_PASSWORD "test-password"
#include <cassert>
#include <cstring>
#include "protocol.h"
using namespace lasergame;
const int WIFI_AP_STA=3;
uint32_t os_random(){return 42;}
struct IPAddress{uint8_t bytes[4];IPAddress(uint8_t a,uint8_t b,uint8_t c,uint8_t d):bytes{a,b,c,d}{}bool operator!=(const IPAddress& other)const{return memcmp(bytes,other.bytes,4)!=0;}};
struct Dhcp{bool running=true;bool isRunning()const{return running;}};
struct {int mode=WIFI_AP_STA;Dhcp dhcp;IPAddress ip{192,168,4,1};int getMode()const{return mode;}const Dhcp& softAPDhcpServer()const{return dhcp;}IPAddress softAPIP()const{return ip;}}WiFi;
struct Context{
  bool enabled=false,localEnabled=false,routesRegistered=true;uint8_t selfId=0;Mac host;
  uint16_t buildNonce=0;
  int resultReleases=0;bool resultPending=true;uint32_t committedResult=0x123456;
  void releaseResult42(){++resultReleases;resultPending=false;}
  struct{int begins=0,ends=0,registered=12;int* releases=nullptr;bool* pending=nullptr;
    void begin(){++begins;}
    void end(){assert(releases&&pending&&!*pending&&*releases==ends+1);++ends;}
  }server;
  Context(){server.releases=&resultReleases;server.pending=&resultPending;}
  ${block(consoleSource,'void beginLocal(')}
  ${block(consoleSource,'void end(')}
  ${block(consoleSource,'bool resume(')}
};
int main(){
  Context context;assert(context.resume(gunMac(7)));assert(context.enabled&&context.localEnabled&&context.selfId==7&&context.host==gunMac(7)&&context.server.begins==1&&context.server.registered==12);
  assert(context.resultReleases==0&&context.resultPending);
  context.end();assert(!context.enabled&&!context.localEnabled&&context.routesRegistered&&context.server.registered==12);
  assert(context.resultReleases==1&&!context.resultPending&&context.committedResult==0x123456);
  assert(context.resume(gunMac(7))&&context.server.begins==2&&context.server.registered==12);
  assert(context.resultReleases==1&&context.committedResult==0x123456);
  context.end();assert(context.resultReleases==2&&context.server.ends==2&&context.committedResult==0x123456);
  for(int failure=0;failure<5;++failure){
    Context invalid;WiFi.mode=WIFI_AP_STA;WiFi.dhcp.running=true;WiFi.ip=IPAddress(192,168,4,1);Mac self=gunMac(7);
    if(failure==0)invalid.routesRegistered=false;
    if(failure==1)WiFi.mode=1;
    if(failure==2)WiFi.dhcp.running=false;
    if(failure==3)WiFi.ip=IPAddress(192,168,1,1);
    if(failure==4)self.bytes[4]=0x50;
    assert(!invalid.resume(self)&&!invalid.enabled&&!invalid.localEnabled&&invalid.server.begins==0&&invalid.selfId==0);
    assert(invalid.resultReleases==0&&invalid.resultPending&&invalid.committedResult==0x123456);
  }
}
`);
  const resume=block(consoleSource,'bool resume(');
  assert.doesNotMatch(resume,/server\.on|cache\.begin|EEPROM|\.claim\(/);
  const end=block(consoleSource,'void end(');
  assert.ok(end.indexOf('releaseResult42()')<end.indexOf('server.end()'));
  assert.doesNotMatch(end,/EEPROM|LittleFS|\.format\(|\.claim\(|\.unpair\(/);
});

test('actual receiver failure reports keep the exact job token and stop after three paced reports',()=>{
  compile('test_gun_failure_reports',`
#include <cassert>
#include <initializer_list>
#include "protocol.h"
using namespace lasergame;
struct Reporter{bool failed=true;uint8_t failureReports=3;uint32_t lastFailureReport=0,token=0x123456;int32_t failureCode=-200;
${block(receiver,'bool nextFailureReport(')}
};
int main(){
  Reporter reporter;Packet packet;assert(!reporter.nextFailureReport(249,packet));
  for(uint32_t now:{250u,500u,750u}){assert(reporter.nextFailureReport(now,packet));assert(packet.idMessage==FlashFailure&&packet.value==0x123456&&packet.term==uint32_t(-200)&&packet.reserved[0]==5);assert(!reporter.nextFailureReport(now+1,packet));}
  assert(!reporter.nextFailureReport(1000,packet));
  Reporter wrap;wrap.lastFailureReport=UINT32_MAX-99;assert(!wrap.nextFailureReport(149,packet));assert(wrap.nextFailureReport(150,packet));
  Reporter healthy;healthy.failed=false;assert(!healthy.nextFailureReport(1000,packet));
}
`);
  const verifier=block(gun,'void verifierConnexion(');
  assert.ok(verifier.indexOf('if (!radio.ready) return')<verifier.indexOf('nextFailureReport'));
  assert.equal((verifier.match(/nextFailureReport\(/g)??[]).length,1);
  assert.match(verifier,/radio\.send\(lasergame::gunMac\(fieldConsole\.role\.id\),\s*failureReport\)/);
});
