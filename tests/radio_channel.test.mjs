import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
test('actual tune restores the physical channel after scanning without flash or peer churn',()=>{
  const source=readFileSync(new URL('../lib/LaserGame/radio.h',import.meta.url),'utf8');
  const begin=source.indexOf('  void tune(uint8_t next) {'),end=source.indexOf('\n private:',begin);
  assert.ok(begin>=0&&end>begin);
  const fixture=`
#include <cassert>
#include <cstdint>
#include "protocol.h"
using namespace lasergame;
uint8_t physical=6;uint32_t clockNow=75;int sets=0,deletes=0,writes=0,commits=0;
uint8_t wifi_get_channel(){return physical;}
void wifi_set_channel(uint8_t next){physical=next;++sets;}
uint32_t millis(){return clockNow;}
void esp_now_del_peer(uint8_t*){++deletes;}
struct {uint8_t stored=11;uint8_t read(int){return stored;}void write(int,uint8_t value){stored=value;++writes;}void commit(){++commits;}} EEPROM;
namespace lasergame{bool commitStorage(){EEPROM.commit();return true;}}
struct Radio {bool ready=true;uint8_t channel=11,head=7,tail=5;uint32_t tunedAt=0;Mac peers[16];uint8_t inFlight[6]={};const uint8_t broadcastBytes[6]={255,255,255,255,255,255};
${source.slice(begin,end)}
};
int main(){
  Radio radio;radio.peers[0]=gunMac(5);
  radio.tune(0);radio.tune(14);assert(sets==0&&radio.channel==11);
  radio.tune(11);assert(physical==11&&sets==1&&radio.tunedAt==75);
  assert(deletes==0&&writes==0&&commits==0&&radio.peers[0]==gunMac(5));
  assert(radio.head==7&&radio.tail==5); // A scan restoring the same channel keeps valid queued work.
  clockNow=80;radio.tune(11);assert(sets==1&&radio.tunedAt==75);
  radio.tune(6);assert(physical==6&&radio.channel==6&&deletes==2&&writes==1&&commits==1);
  assert(!radio.peers[0].valid());
  assert(radio.head==0&&radio.tail==0); // Actual channel migration fences old application echoes.
  physical=1;clockNow=90;radio.tune(6);assert(physical==6&&radio.tunedAt==90&&writes==1&&deletes==2);
}
`;
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});
  const binary=fileURLToPath(new URL('../.build/test_radio_channel',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o',binary,'-'],{input:fixture});
  execFileSync(binary);
  const routes=readFileSync(new URL('../lib/LaserGame/network_routes.h',import.meta.url),'utf8');
  assert.match(routes,/else radio\.tune\(radio\.channel\);\s*WiFi\.scanDelete\(\)/);
});
