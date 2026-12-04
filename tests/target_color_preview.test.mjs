import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
function block(source,marker){const start=source.indexOf(marker);assert.ok(start>=0,marker);let depth=0;for(let end=source.indexOf('{',start);end<source.length;++end){if(source[end]==='{')++depth;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}assert.fail(marker);}
test('target preview is owner/token/boot ordered, RAM-only, lobby-scoped and expires without waking',()=>{
  mkdirSync('.build',{recursive:true});
  const binary='.build/test_target_preview_features';
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o',binary,'-'],{input:`
#include <cassert>
#include "target_color_preview.h"
#include "led_palette.h"
using namespace lasergame;
int main(){
 TargetColorPreview preview;RadioReport reply,parsed;uint8_t bytes[24];
 const Mac owner=gunMac(9);const uint32_t token=0xff003355,boot=44;
 preview.scope(owner,token,boot,true,true);
 auto set=colorPreviewReport(kColorPreview,ColorPreviewSet,65534,token,0xff0080,boot);
 set.bytes(bytes);assert(decodeReport(bytes,16,parsed));for(size_t n=0;n<=24;++n)if(n!=16)assert(!decodeReport(bytes,n,parsed));
 assert(preview.accept(owner,set,0x123456,UINT32_MAX-1000,reply)&&preview.active(UINT32_MAX-1000)&&preview.value()==0xff0080);
 assert(reply.packet.idMessage==kColorPreviewReply&&validReport(reply)&&reply.packet.value==set.packet.value);
 assert(!preview.accept(gunMac(8),set,0,0,reply));auto bad=set;bad.packet.term^=1;assert(!preview.accept(owner,bad,0,0,reply));
 bad=set;profileWrite32(bad.extra,43);assert(!preview.accept(owner,bad,0,0,reply));
 bad=set;bad.packet.value^=1;assert(!preview.accept(owner,bad,0,0,reply));
 assert(preview.accept(owner,set,0,1000,reply)&&preview.active(1000));
 assert(!preview.active(1999)); // Exact duplicate did not renew the three-second wrap-safe lease.
 assert(preview.accept(owner,set,0,2000,reply)&&!preview.active(2000)); // Delayed duplicate cannot restart it.
 auto clear=colorPreviewReport(kColorPreview,ColorPreviewClear,65535,token,0,boot);
 assert(preview.accept(owner,clear,0,2100,reply)&&!preview.active(2100));
 assert(!preview.accept(owner,set,0,2101,reply));
 auto query=colorPreviewReport(kColorPreview,ColorPreviewQuery,1,token,0,boot);
 assert(preview.accept(owner,query,0x654321,2200,reply)&&reply.packet.value==0x03654321&&!preview.active(2200));
 set.packet.inSession(2);assert(preview.accept(owner,set,0,2300,reply)&&preview.active(2300));
 preview.clear();assert(!preview.active(2301));assert(preview.accept(owner,set,0,2302,reply)&&!preview.active(2302));
 preview.scope(owner,token,boot,true,false);set.packet.inSession(3);
 assert(!preview.accept(owner,set,0,2400,reply)&&!preview.active(2400));
 query.packet.inSession(4);assert(preview.accept(owner,query,0x777777,2500,reply)&&reply.packet.value==0x03777777&&!preview.active(2500));
 preview.scope(owner,token,boot,false,true);assert(!preview.accept(owner,query,0,2600,reply));
 preview.scope(owner,token,boot,true,true);assert(!preview.accept(owner,set,0,2700,reply)); // Disconnect retains sequence fence.
 preview.scope(owner,token,45,true,true);set.packet.inSession(5);assert(!preview.accept(owner,set,0,2800,reply));
 profileWrite32(set.extra,45);assert(preview.accept(owner,set,0,2900,reply));
 bad=set;bad.packet.value=0x04000000;assert(!validReport(bad));bad=query;bad.packet.value|=1;assert(!validReport(bad));
 for(uint8_t i=0;i<16;++i){const uint32_t rgb=ledTeamColor(i);assert(ledTeamName(i)&&((rgb>>16)==255||((rgb>>8)&255)==255||(rgb&255)==255));}
 assert(!ledTeamName(16)&&!ledTeamColor(16));
}
`});
  execFileSync(binary);
  const target=readFileSync('plastron/plastron.ino','utf8');
  const start=target.indexOf('if(event.packet.idMessage==lasergame::kColorPreview)');
  const end=target.indexOf('if(event.packet.idMessage==lasergame::kColorReport)',start);
  assert.ok(start>=0&&end>start);
  assert.doesNotMatch(target.slice(start,end),/EEPROM|commitStorage|enableIR|persist/);
  assert.match(target,/targetPreview\.clear\(\);radio\.sendReport\(event\.from,ack\)/);
  assert.match(target,/networkRoutes\.service\(\s*radio, mainRole,\s*lowPowerState\.on \|\| connection\.pending/);
  const radio=readFileSync('lib/LaserGame/radio.h','utf8');
  assert.match(radio,/idMessage==kColorAck\|\|report\.packet\.idMessage==kColorPreviewReply\?!isTarget/);
});
test('actual target report integration fences preview after owner reboot until a matching KitScope arrives',()=>{
  const target=readFileSync('plastron/plastron.ino','utf8');
  const at=target.indexOf('targetPreview.scope(',target.indexOf('void showLeds('));
  const renderScope=target.slice(at,target.indexOf(';',at)+1);
  const observations=block(target,'if(lasergame::isGun(event.from)&&(event.packet.idMessage==lasergame::kKitReport');
  const request=block(target,'if(event.packet.idMessage==lasergame::kColorPreview)');
  mkdirSync('.build',{recursive:true});const binary='.build/test_target_preview_boot_integration';
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o',binary,'-'],{input:`
#include <cassert>
#include "report_delivery.h"
#include "target_color_preview.h"
#include "test_mode.h"
using namespace lasergame;
struct Link{Mac gun=gunMac(3),sibling;uint32_t preparedToken=123,state=(1u<<8)|(1u<<9)|(1u<<11);uint8_t position=1,transactionPhase=3;bool online=true,paired=true,pending=false;}connection;
const uint8_t selfId=19;uint32_t ownerScopeBoot=7,reportingPeers[kPlayers]={};bool reportingMainKnown=true;
struct{uint8_t id=3;}mainRole;struct{void kit(uint8_t,uint32_t){}}mainLease410;
MetadataDelivery<5> metadataDelivery;ReportDiscovery reportDiscovery;TestModeRuntime testController;TargetColorPreview targetPreview;
struct{void mark(uint8_t,uint32_t){}}reports;struct{bool on=false;}lowPowerState;
uint32_t targetCurrentRgb(){return 0x123456;}
struct{unsigned acks=0;void sendReport(const Mac&,const RadioReport&){++acks;}}radio;
void syncPreview(){${renderScope}}
void receive(const RadioReport& report,uint32_t now){struct{Mac from;Packet packet;uint8_t extra[12];}event;
 event.from=connection.gun;event.packet=report.packet;memcpy(event.extra,report.extra,12);
 for(int once=0;once<1;++once){${observations}\n${request}}
}
int main(){
 uint8_t sibling[6]={0x32,0x32,0x32,0x32,0x50,20};connection.sibling=Mac(sibling);
 metadataDelivery.reconnect(3,100,7);syncPreview();
 auto oldSet=colorPreviewReport(kColorPreview,ColorPreviewSet,1,123,0xff00aa,7);
 receive(oldSet,100);assert(radio.acks==1&&targetPreview.active(100));
 auto newerKit=kitReport(0,teamHue(0)|256|512,99u<<8,0,19,20,16,123,8,0,0,2);
 assert(validReport(newerKit));receive(newerKit,150);assert(metadataDelivery.observerBoot(3)==8&&ownerScopeBoot==7);
 syncPreview();assert(!targetPreview.active(150));
 receive(oldSet,200);assert(radio.acks==1&&!targetPreview.active(200));
 auto newSet=colorPreviewReport(kColorPreview,ColorPreviewSet,2,123,0x00ffff,8);
 receive(newSet,250);assert(radio.acks==1&&!targetPreview.active(250)); // New boot alone lacks full current pairing scope.
 auto wrongScope=kitScope(123,8,3,20,19);receive(wrongScope,300);assert(ownerScopeBoot==7);
 auto currentScope=kitScope(123,8,3,19,20);receive(currentScope,350);assert(ownerScopeBoot==8);
 receive(newSet,400);assert(radio.acks==2&&targetPreview.active(400)&&targetPreview.value()==0x00ffff);
 receive(oldSet,450);assert(radio.acks==2&&targetPreview.value()==0x00ffff);
}
`});execFileSync(binary);
});
