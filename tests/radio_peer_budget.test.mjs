import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
test('actual TX cache stays bounded across 40 devices, retains busy peers and recovers lost SDK callbacks',()=>{
  const s=readFileSync('lib/LaserGame/radio.h','utf8'),start=s.indexOf('  bool send('),end=s.indexOf('  void flush(',start);assert.ok(start>=0&&end>start);
  const method=s.slice(start,end);mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_radio_peer_budget','-'],{input:`
#include <cassert>
#include <set>
#include <string>
#include "protocol.h"
#include "radio_reports.h"
using namespace lasergame;
#define ESP_NOW_ROLE_COMBO 3
uint32_t now=100;uint32_t millis(){return now;}std::set<std::string> registered;size_t peak=0;
std::string key(uint8_t* p){return std::string(reinterpret_cast<char*>(p),6);}bool esp_now_is_peer_exist(uint8_t* p){return registered.count(key(p));}
int esp_now_add_peer(uint8_t* p,int,uint8_t,void*,int){registered.insert(key(p));if(registered.size()>peak)peak=registered.size();return 0;}
int esp_now_del_peer(uint8_t* p){registered.erase(key(p));return 0;}int esp_now_send(uint8_t*,uint8_t*,size_t){return 0;}
struct Radio{static constexpr uint8_t kTxPeerCache=6,kTxPerPeer=4;bool ready=true;uint8_t channel=11;uint32_t sendClock=0,sendErrors=0,queued=0;Mac peers[6];uint32_t used[6]={},txAt[6]={};uint8_t inFlight[6]={};uint8_t broadcastBytes[6]={255,255,255,255,255,255};
 ${method}
 void complete(const Mac& mac){for(uint8_t i=0;i<6;i++)if(peers[i]==mac&&inFlight[i]){--inFlight[i];break;}}
};
Mac target(uint8_t id){Mac m=gunMac(1);m.bytes[4]=0x50;m.bytes[5]=id;return m;}
int main(){Radio r;Packet p(MainClaim,9);for(uint8_t i=1;i<=40;i++){assert(r.send(target(i),p));r.complete(target(i));now++;assert(14000-400*registered.size()>=11600);}assert(peak<=6&&registered.size()==6);
 registered.clear();r=Radio();for(uint8_t i=1;i<=6;i++)assert(r.send(target(i),p));assert(!r.send(target(7),p)&&registered.size()==6);r.complete(target(1));assert(r.send(target(7),p));
 now+=1500;assert(r.send(target(8),p));assert(registered.size()<=6); // Missing SDK callbacks do not permanently lock cache admission.
 registered.clear();r=Radio();for(int i=0;i<4;i++)assert(r.send(target(1),p));
 assert(!r.send(target(1),p));r.complete(target(1));assert(r.send(target(1),p));
 now+=1500;assert(r.send(target(1),p)); // A lost callback cannot pin the per-peer queue either.
 registered.clear();r=Radio();now=UINT32_MAX-100;
 for(int i=0;i<4;i++)assert(r.send(target(1),p));now=100;assert(!r.send(target(1),p));
 now=1400;assert(r.send(target(1),p)); // Expiry remains unsigned/wrap-safe.
}
`});execFileSync('.build/test_radio_peer_budget');
});
