import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,mkdirSync} from 'node:fs';
function compile(name,source){mkdirSync('.build',{recursive:true});execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-Ilib/LaserGame','-o','.build/'+name,'-'],{input:source});return execFileSync('.build/'+name,{encoding:'utf8'});}
test('build replies are nonce-bound, expire, survive wrap and never refresh presence',()=>{
  compile('test_build_identity',`
#include <cassert>
#include "fleet.h"
using namespace lasergame;
int main(){
 assert(firmwareFingerprint("0123456789abcdef0123456789abcdef")==0xefcdab8967452301ULL);
 assert(!firmwareFingerprint("bad")&&!firmwareFingerprint("0123456789abcdef0123456789abcdeg"));
 Fleet f;Mac gun=gunMac(3);f.receive(gun,Packet(Telemetry,0),1000);f.receive(gun,Packet(Firmware,403),1000);
 auto& b=f.builds[2];b.pending=true;b.nonce=7;b.firmware=403;b.probeAt=1000;
 Packet reply(BuildIdentity,0x67452301);reply.term=0xefcdab89;reply.inSession(6);f.receive(gun,reply,1100);assert(!b.fingerprint);
 reply.inSession(7);f.receive(gun,reply,1100);assert(b.fingerprint==0xefcdab8967452301ULL&&!b.pending&&f.find(gun)->lastSeen==1000);
 const uint32_t first=b.at;f.receive(gun,reply,1200);assert(b.at==first);
 f.receive(gun,Packet(Uptime,100),1300);f.receive(gun,Packet(Uptime,1),1400);assert(!b.fingerprint&&!b.pending);
 b.pending=true;b.nonce=8;b.probeAt=1400;b.firmware=403;reply.inSession(7);f.receive(gun,reply,1500);assert(!b.fingerprint);
 reply.inSession(8);f.receive(gun,reply,4400);assert(!b.fingerprint); // Exact deadline is expired.
 f.receive(gun,Packet(Telemetry,0),UINT32_MAX-100);b.pending=true;b.nonce=9;b.probeAt=UINT32_MAX-100;b.firmware=403;reply.inSession(9);f.receive(gun,reply,100);assert(b.fingerprint);
 f.receive(gun,Packet(Firmware,404),200);assert(!b.fingerprint&&!b.pending);
 }
`);
});
