import {test} from 'node:test';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
function compile(name,source){mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/'+name,'-'],{input:source});execFileSync('.build/'+name);}
const cache=readFileSync('lib/LaserGame/home_cache.h','utf8').replace(/^#include <EEPROM.h>\n/m,'').replace(/^#include "storage_commit.h"\n/m,'').replace('#pragma once','');
const routes=readFileSync('lib/LaserGame/network_routes.h','utf8').replace(/^#include .*\n/gm,'').replace('#pragma once','');
const common=`
#define LASERGAME_HOME_SSID "home"
#define LASERGAME_HOME_PASSWORD "test-only"
#define LASERGAME_PASSWORD "test-password"
#define LASERGAME_WIFI_PASSWORD "test-wifi-key"
#include <cassert>
#include <cstring>
#include <string>
#include "game_profile.h"
#include "main_role.h"
using namespace lasergame;
int writes=0,commits=0;bool succeed=true;
struct{uint8_t data[768]={};uint8_t read(size_t i){return data[i];}void write(size_t i,uint8_t v){data[i]=v;writes++;}}EEPROM;
namespace lasergame{bool commitStorage(){commits++;return succeed;}}
${cache}
`;
test('home cache is board-journalled routing metadata: unchanged connections never write and unknown data is preserved',()=>compile('home_cache46',common+`
int main(){memset(EEPROM.data,0x55,768);memset(EEPROM.data+32,255,16);uint8_t mac[6]={0xa4,0xcf,0x12,1,2,3},loaded[6],channel=0;
 assert(saveHomeCache46(mac,11,"home")&&commits==1);for(size_t i=0;i<768;i++)if(i<32||i>=48)assert(EEPROM.data[i]==0x55);
 assert(loadHomeCache46(loaded,channel,"home")&&channel==11&&!memcmp(loaded,mac,6));assert(!loadHomeCache46(loaded,channel,"other"));
 for(int i=0;i<1000;i++)assert(saveHomeCache46(mac,11,"home"));assert(commits==1&&writes==16);
 assert(saveHomeCache46(mac,6,"other")&&commits==2);EEPROM.data[47]^=1;uint8_t before[16];memcpy(before,EEPROM.data+32,16);assert(!saveHomeCache46(mac,11,"home")&&!memcmp(before,EEPROM.data+32,16)&&commits==2);
 memset(EEPROM.data+32,255,16);succeed=false;assert(!saveHomeCache46(mac,11,"home"));for(size_t i=32;i<48;i++)assert(EEPROM.data[i]==255);
}
`));
test('actual network routes reconnect during a saved game only on its pinned channel and bound scan/join deadlines',()=>compile('network_routes46',common+`
struct String:std::string{using std::string::string;String(const std::string& s):std::string(s){}String(unsigned n):std::string(std::to_string(n)){}bool startsWith(const char* p)const{return compare(0,strlen(p),p)==0;}};
struct IP{uint8_t operator[](int i)const{return i==0?192:i==1?168:i==2?1:99;}String toString()const{return "192.168.1.99";}};
enum{WL_CONNECTED=3,WL_DISCONNECTED=6,WIFI_SCAN_RUNNING=-1};uint32_t tick=0;uint8_t physical=11;
uint32_t millis(){return tick;}uint8_t wifi_get_channel(){return physical;}void wifi_set_channel(uint8_t v){physical=v;}
struct WiFiMock{int connected=WL_DISCONNECTED,scanResult=WIFI_SCAN_RUNNING,scans=0,joins=0,disconnects=0;uint8_t joinedChannel=0;uint8_t bssid[6]={0xa4,0xcf,0x12,1,2,3};int status(){return connected;}IP localIP(){return{};}IP softAPIP(){return{};}
 uint8_t* BSSID(int=0){return bssid;}void disconnect(){connected=WL_DISCONNECTED;disconnects++;}void config(unsigned,unsigned,unsigned){}void setAutoReconnect(bool){}
 void begin(const char*,const char*,uint8_t c,uint8_t* m){assert(!memcmp(m,bssid,6));joinedChannel=c;joins++;}
 void scanNetworks(bool,bool){scans++;}int scanComplete(){return scanResult;}void scanDelete(){}String SSID(int){return "home";}uint8_t channel(int){return 11;}int RSSI(int){return -40;}
}WiFi;
struct{bool begin(const char*){return true;}void addService(const char*,const char*,int){}void update(){}}MDNS;
struct WiFiUDP{void begin(int){}int parsePacket(){return 0;}int read(char*,int){return 0;}IP remoteIP(){return{};}int remotePort(){return 0;}void beginPacket(IP,int){}void print(String){}void endPacket(){}};
namespace lasergame{struct Radio{uint8_t channel=11;int retunes=0;void tune(uint8_t c){if(c!=channel)retunes++;channel=physical=c;}};bool startAccessPoint(String,int,uint8_t){return true;}}
${routes}
int main(){MainRole role;role.id=3;role.generation=9;Radio radio;NetworkRoutes r;r.begin(3);r.service(radio,role,true);assert(WiFi.joins==0&&WiFi.scans==0);
 r.service(radio,role,false);assert(WiFi.scans==1&&r.scanning);tick=1000;WiFi.scanResult=1;r.service(radio,role,false);assert(WiFi.joins==1&&WiFi.joinedChannel==11&&!r.scanning);
 tick=1500;r.service(radio,role,false);assert(WiFi.scans==1);WiFi.connected=WL_CONNECTED;r.service(radio,role,true);assert(commits==1);
 NetworkRoutes reboot;reboot.begin(3);WiFi.connected=WL_DISCONNECTED;tick=1600;reboot.service(radio,role,true);assert(WiFi.joins==2&&WiFi.scans==1&&radio.retunes==0); // Cached active boot reconnects immediately.
 tick=16600;reboot.service(radio,role,true);assert(WiFi.joins==2&&WiFi.scans==1); // Failed join expires rather than retuning an active game.
 tick=21600;reboot.service(radio,role,true);assert(WiFi.joins==3&&WiFi.scans==1);
 NetworkRoutes mismatch;mismatch.begin(3);radio.channel=physical=6;tick=22000;mismatch.service(radio,role,true);assert(WiFi.joins==3&&physical==6&&WiFi.scans==1);
 NetworkRoutes stuck;stuck.begin(3);WiFi.scanResult=WIFI_SCAN_RUNNING;tick=24000;stuck.service(radio,role,false);assert(stuck.scanning);tick=32000;stuck.service(radio,role,false);assert(!stuck.scanning&&physical==6);
}
`));
