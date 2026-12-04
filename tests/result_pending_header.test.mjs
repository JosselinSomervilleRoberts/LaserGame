import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createServer} from 'node:http';
import {requestHost} from '../scripts/real-source.mjs';
import {MONITOR_MIME,decodeMonitor} from '../scripts/monitor-wire.mjs';
import {crc32} from '../web/control-wire.mjs';

test('result-pending header is emitted only by the ready current Main after its immutable monitor body completes',()=>{
  const source=readFileSync('lib/LaserGame/console.h','utf8');
  const start=source.indexOf('    if(selfId==role.id&&mainOwnershipReady&&mainReady)'),end=source.indexOf('    response->addHeader("Cache-Control"',start);
  assert.ok(start>=0&&end>start);
  const handler=source.slice(source.indexOf('  void httpMonitor('),source.indexOf('  bool writeMonitor('));
  assert.ok(handler.indexOf('response->complete()')<handler.indexOf('X-LaserGame-Result-Pending'));
  assert.equal(source.match(/X-LaserGame-Result-Pending/g).length,1); // Stored result/JSON frames have no live header.
  mkdirSync('.build',{recursive:true});
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-o','.build/test_result_pending_header','-'],{input:`
#include <cassert>
#include <cstring>
#include <string>
struct Output {unsigned count=0;std::string value;void addHeader(const char* name,const char* text){assert(!strcmp(name,"X-LaserGame-Result-Pending"));++count;value=text;}};
struct Context {unsigned selfId=3;struct{unsigned id=3;}role;bool mainOwnershipReady=true,mainReady=true,resultPending=false;Output output;
  bool resultsSettling()const{return resultPending;}
  void publish(){auto* response=&output;${source.slice(start,end)}}
};
int main(){for(unsigned scenario=0;scenario<5;++scenario){Context c;c.resultPending=scenario==1;
  if(scenario==2)c.selfId=1;if(scenario==3)c.mainOwnershipReady=false;if(scenario==4)c.mainReady=false;
  c.publish();assert(c.output.count==(scenario<2?1u:0u));if(scenario<2)assert(c.output.value==(scenario==1?"1":"0"));
}}
`});execFileSync('.build/test_result_pending_header');
});

test('only a matching ready live monitor can turn the HTTP result header into authoritative JSON proof',async t=>{
  const original=Buffer.from(readFileSync('tests/fixtures/monitor-v5-48-score-fresh-ended.hex','utf8').trim(),'hex');
  let bytes=original,header='1',posts=0;
  const server=createServer((request,response)=>{
    if(request.method!=='GET')++posts;
    response.writeHead(200,{'Content-Type':MONITOR_MIME,...(header===null?{}:{'X-LaserGame-Result-Pending':header})});response.end(bytes);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{server.closeAllConnections();return new Promise(resolve=>server.close(resolve));});
  const config={origin:'http://127.0.0.1:'+server.address().port};
  for(const value of ['1','0',null,'true','1, 0']){header=value;bytes=original;
    const data=JSON.parse((await requestHost(config,'/api/devices')).text);
    assert.equal(data.resultPending,value==='1'?true:value==='0'?false:undefined);
    assert.deepEqual(bytes,original); // No packed flag/layout mutation is needed.
  }
  const seal=frame=>{frame.writeUInt32LE(crc32(frame.subarray(0,-4)),frame.length-4);return frame;};
  header='1';bytes=Buffer.from(original);bytes[8]=bytes[9]===1?2:1;seal(bytes);
  await assert.rejects(requestHost(config,'/api/devices'),{code:'SOURCE_CHANGED'});
  assert.equal(JSON.parse((await requestHost({origin:config.origin},'/api/devices')).text).resultPending,undefined);
  bytes=Buffer.from(original);bytes.writeUInt16LE(bytes.readUInt16LE(12)&~1,12);seal(bytes);
  assert.equal(JSON.parse((await requestHost(config,'/api/devices')).text).resultPending,undefined);
  bytes=original;assert.equal(JSON.parse((await requestHost(config,'/api/result')).text).resultPending,undefined);
  assert.equal(decodeMonitor(original).resultPending,undefined);assert.equal(posts,0);
});
