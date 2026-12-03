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
test('running-image response reads only the requested sketch and fails closed on read errors',()=>{
 const code=readFileSync('lib/LaserGame/console.h','utf8'),start=code.indexOf('class RelayImageResponse'),end=code.indexOf('class Console',start),body=code.slice(start,end);
 compile('test_running_response',`
#include <cassert>
#include <cstdint>
#include <cstring>
#include <string>
#include <vector>
#include <algorithm>
using std::min;
struct AsyncAbstractResponse {int _code=0;std::string _contentType;size_t _contentLength=0;bool _sendContentLength=false,_chunked=false;virtual bool _sourceValid()const{return false;}virtual size_t _fillBuffer(uint8_t*,size_t){return 0;}};
struct RetainedResponse:AsyncAbstractResponse{virtual void bodyAccepted(size_t){}virtual void responseFailed(){}};
struct File{explicit operator bool()const{return false;}size_t read(uint8_t*,size_t){return 0;}void close(){}};
struct{std::vector<uint8_t> bytes=std::vector<uint8_t>(4096,42);bool broken=false;bool flashRead(uint32_t at,uint8_t* output,size_t size){assert(at+size<=bytes.size());if(broken)return false;memcpy(output,bytes.data()+at,size);return true;}}ESP;
${body}
int main(){uint32_t sent=0;RelayImageResponse r(4096,sent);uint8_t b[1500];assert(r._sourceValid());for(int i=0;i<4;i++){assert(r._fillBuffer(b,1500)==1024&&b[0]==42);assert(sent==uint32_t(i*1024));r.bodyAccepted(1024);}assert(sent==4096&&r._fillBuffer(b,1500)==0);
 uint32_t progress=0;RelayImageResponse bad(4096,progress);ESP.broken=true;assert(!bad._fillBuffer(b,500)&&!bad._sourceValid()&&progress==0);
 RelayImageResponse oversized(900001,progress);assert(!oversized._sourceValid());}
`);
});
test('image failure callbacks are token-bound and stale responses cannot update a replacement job',()=>{
 const code=readFileSync('lib/LaserGame/console.h','utf8'),start=code.indexOf('class RelayImageResponse'),end=code.indexOf('class Console',start),body=code.slice(start,end);
 compile('test_response_job',`
#include <cassert>
#include <cstdint>
#include <cstring>
#include <string>
#include <algorithm>
using std::min;
struct RetainedResponse{int _code=0;std::string _contentType;size_t _contentLength=0;bool _sendContentLength=false,_chunked=false;virtual bool _sourceValid()const{return false;}virtual size_t _fillBuffer(uint8_t*,size_t){return 0;}virtual void bodyAccepted(size_t){}virtual void responseFailed(){}};
struct File{explicit operator bool()const{return true;}size_t read(uint8_t* p,size_t n){memset(p,42,n);return n;}void close(){}};
struct{bool flashRead(uint32_t,uint8_t* p,size_t n){memset(p,42,n);return true;}}ESP;
${body}
struct Job{uint32_t token=7;unsigned failures=0;bool active=true;};
bool current(void* owner,uint32_t token){const auto& job=*static_cast<Job*>(owner);return job.active&&job.token==token;}
void fail(void* owner,uint32_t token){auto& job=*static_cast<Job*>(owner);if(current(owner,token)){++job.failures;job.active=false;}}
int main(){Job job;uint32_t sent=0;RelayImageResponse response(4096,sent);response.bindJob(&job,7,fail,current);
 assert(response._sourceValid());response.bodyAccepted(512);assert(sent==512);
 job.token=8;assert(!response._sourceValid());response.bodyAccepted(512);response.responseFailed();assert(sent==512&&!job.failures&&job.active);
 RelayImageResponse next(4096,sent);next.bindJob(&job,8,fail,current);assert(next._sourceValid());next.responseFailed();assert(job.failures==1&&!next._sourceValid());next.responseFailed();assert(job.failures==1);
}
`);
});
test('cached image streams release their file before final TCP acceptance across repeated devices',()=>{
 const code=readFileSync('lib/LaserGame/console.h','utf8'),start=code.indexOf('class RelayImageResponse'),end=code.indexOf('class Console',start),body=code.slice(start,end);
 compile('test_cached_response_release',`
#include <cassert>
#include <cstdint>
#include <cstring>
#include <string>
#include <memory>
#include <algorithm>
using std::min;
struct RetainedResponse{int _code=0;std::string _contentType;size_t _contentLength=0;bool _sendContentLength=false,_chunked=false;
 virtual bool _sourceValid()const{return false;}virtual size_t _fillBuffer(uint8_t*,size_t){return 0;}virtual void bodyAccepted(size_t){}virtual void responseFailed(){}};
struct File{
 struct Handle{static unsigned live;bool open=true;size_t at=0;Handle(){++live;}~Handle(){if(open)--live;}};
 std::shared_ptr<Handle> handle;File()=default;explicit File(bool open){if(open)handle=std::make_shared<Handle>();}
 explicit operator bool()const{return handle&&handle->open;}
 size_t read(uint8_t* bytes,size_t n){assert(bool(*this));n=min(n,size_t(4096)-handle->at);memset(bytes,42,n);handle->at+=n;return n;}
 void close(){if(handle&&handle->open){handle->open=false;--Handle::live;}handle.reset();}
};unsigned File::Handle::live=0;
struct{bool flashRead(uint32_t,uint8_t*,size_t){return false;}}ESP;
${body}
int main(){
 for(unsigned device=0;device<48;++device){uint32_t sent=0;RelayImageResponse response(File(true),4096,sent);uint8_t buffer[1024];
  assert(File::Handle::live==1&&response._sourceValid());
  for(unsigned chunk=0;chunk<4;++chunk){assert(response._fillBuffer(buffer,sizeof(buffer))==sizeof(buffer)&&buffer[0]==42);
   assert(sent==chunk*1024);if(chunk<3){assert(File::Handle::live==1);response.bodyAccepted(1024);}}
  assert(File::Handle::live==0&&response._sourceValid()&&sent==3072); // Last chunk has not been accepted yet.
  response.bodyAccepted(1024);assert(sent==4096&&File::Handle::live==0);
 }
 {uint32_t sent=0;RelayImageResponse failed(File(true),4096,sent);assert(File::Handle::live==1);failed.responseFailed();assert(File::Handle::live==0&&!failed._sourceValid());}
 assert(File::Handle::live==0);
}
`);
});
