import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
test('actual cancellation persists only the bound waiting job, never cancels flashing or another command',()=>{
  const s=readFileSync('lib/LaserGame/console.h','utf8'),at=s.indexOf('  ApiResult cancelRelayAction(');assert.ok(at>=0);let n=0,end=s.indexOf('{',at);for(;end<s.length;end++){if(s[end]==='{')n++;if(s[end]==='}'&&!--n)break;}const method=s.slice(at,end+1);
  mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o','.build/test_ota_cancel','-'],{input:`
#define F(x) x
#include <cassert>
#include <cstdlib>
#include <string>
#include <cstring>
#include "commands.h"
using namespace lasergame;
struct String:std::string{using std::string::string;};struct ApiResult{int status;String body;};
int writes=0;bool writable=true;uint32_t saved[3]={};struct File{explicit operator bool(){return writable;}size_t write(const uint8_t* p,size_t z){writes++;memcpy(saved,p,z);return z;}void close(){}};struct{File open(const char*,const char*){return {};}}LittleFS;
struct Context{uint8_t selfId=9,relayState=1;uint32_t relayToken=12345,relayTransferred=0;Mac relayDevice=gunMac(2);struct{uint8_t id=9;uint32_t generation=10;}role;CommandQueue commands;const char* error="";
 bool requestId(const char* p,uint32_t& v){if(!p)return false;v=std::strtoul(p,nullptr,10);return v!=0;}ApiResult apiError(int status,const char* text){return {status,String(text)};}void setRelayError43(const char* p){error=p;}
 ${method}
};
int main(){Context c;Packet relay(RelayUpdate,12345);relay.term=10;assert(c.commands.add(2,relay,1,9));Packet other(Game,0x182);other.term=10;assert(c.commands.add(3,other,1,9));
 assert(c.cancelRelayAction("12346").status==409&&writes==0);c.relayState=2;assert(c.cancelRelayAction("12345").status==409&&writes==0&&c.commands.items[1].remaining);c.relayState=1;
 writable=false;assert(c.cancelRelayAction("12345").status==503&&c.relayState==1);writable=true;
 assert(c.cancelRelayAction("12345").status==200&&c.relayState==4&&writes==1&&!c.commands.items[1].remaining&&c.commands.items[2].remaining);
 assert(saved[0]==12345&&saved[1]==10&&(saved[2]&0x80000000));assert(c.cancelRelayAction("12345").status==200&&writes==1);
 CommandQueue q;Packet probe(BuildProbe,55);probe.term=10;q.add(2,probe,1,9);q.cancel(gunMac(2),BuildProbe,54,10);assert(!q.canAddDevice(gunMac(2)));q.cancel(gunMac(2),BuildProbe,55,10);assert(q.canAddDevice(gunMac(2)));
}
`});execFileSync('.build/test_ota_cancel');
});
