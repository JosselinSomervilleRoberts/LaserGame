#include "local_api.h"
#include "http_access.h"
#include "device_id.h"
#include "display_state.h"
#include "control_wire.h"
#include "game_profile.h"
#include <cassert>
#include <cstdio>
#include <string>
using namespace lasergame;
bool parse(const std::string& text) { char line[1024]; std::snprintf(line,sizeof(line),"%s",text.c_str()); LocalRequest request; return parseLocalRequest(line,request); }
int main() {
  DisplayState hold;
  assert(!hold.hold(true,100)); assert(hold.holdProgress(100)==0); assert(hold.holdProgress(1100)==26);
  assert(!hold.hold(true,3099)); assert(hold.hold(true,3100)); assert(hold.holdProgress(3100)==80);
  assert(!hold.hold(true,10000)); assert(!hold.hold(false,10001)); assert(hold.holdProgress(10001)==0);
  assert(!hold.hold(true,10002)); assert(!hold.hold(false,11000)); assert(!hold.holdActive);
  assert(!hold.hold(true,UINT32_MAX-999)); assert(hold.hold(true,2000));
  uint8_t deviceId=0;
  for(uint16_t id=1;id<=254;++id){assert(parseDeviceId(std::to_string(id).c_str(),deviceId)&&deviceId==id);}
  for(const char* invalid:{"", "0", "255", "01", "20x", "-1", " 1", "1000"})assert(!parseDeviceId(invalid,deviceId));
  assert(!parseDeviceId(nullptr,deviceId));
  assert(arenaClient(192,168,4,210)); assert(arenaClient(192,168,4,100));
  assert(!arenaClient(192,168,4,0)); assert(!arenaClient(192,168,4,1)); assert(!arenaClient(192,168,4,255));
  assert(!arenaClient(192,168,1,210)); assert(!arenaClient(8,8,8,8)); assert(!arenaClient(127,0,0,1));
  assert(parse("LG1 request 1 74657374 GET /api/devices -"));
  assert(parse("LG1 request 4294967295 74657374 POST /api/control player=5&action=stop"));
  for (const auto& text : {"LG1 request 0 74657374 GET /api/devices -", "LG1 request 4294967296 74657374 GET /api/devices -", "LG1 request 1 zz GET /api/devices -", "LG1 request 1 00 GET /api/devices -", "LG1 request 1 123 GET /api/devices -", "LG1 request 1 74 DELETE /api/devices -", "LG1 request 1 74 GET /api/devices - extra"}) assert(!parse(text));
  assert(!parse("LG1 request 1 " + std::string(128,'1') + " GET /api/devices -"));
  assert(!parse(std::string(600,'x')));
  FormFields form;
  assert(parseForm("player=5&action=lights%2Doff",form));
  assert(!strcmp(form.get("player"),"5"));
  assert(!strcmp(form.get("action"),"lights-off"));
  assert(!form.get("unknown"));
  for (const auto& text : {"", "player=1&player=2", "action=%", "action=%00", "action=%GG", "action=stop&", "action=", "a=1&b=2&c=3&d=4&e=5&f=6"}) { FormFields invalid; assert(!parseForm(text,invalid)); }
  FormFields pinned;assert(parseForm("kind=gun&id=2&md5=0123456789abcdef0123456789abcdef&size=4096&recovery=1",pinned));
  FormFields copied=pinned;assert(!strcmp(copied.get("md5"),"0123456789abcdef0123456789abcdef")&&!strcmp(copied.get("size"),"4096"));
  assert(sizeof(FormFields)<320); // One bounded pool, not five 193-byte value arrays.
  uint8_t bytes[148],rules[32];GameRules defaults;encodeRules(rules,defaults);ControlView command;
  size_t count=encodeControl43(bytes,sizeof(bytes),UINT32_MAX,SaveDefaults,0,7,rules,sizeof(rules),1,7);
  assert(count==57&&decodeControl43(bytes,count,command)&&command.request==UINT32_MAX&&command.expectedMain==1&&command.expectedMainTerm==7&&
         command.operation==SaveDefaults&&command.target==0&&command.expectedRevision==7);
  GameRules decodedRules;assert(decodeRules(command.payload,command.size,decodedRules)&&decodedRules.fireIntervalMs==120&&decodedRules.lives==255);
  assert(!decodeControl41(bytes,count,command));
  for(size_t length=0;length<=60;++length)if(length!=count)assert(!decodeControl43(bytes,length,command));
  bytes[16]^=1;assert(!decodeControl43(bytes,count,command));bytes[16]^=1;
  assert(!encodeControl43(bytes,sizeof(bytes),0,SaveDefaults,0,7,rules,sizeof(rules),1,7));
  assert(!encodeControl43(bytes,sizeof(bytes),1,SaveDefaults,1,7,rules,sizeof(rules),1,7));
  assert(!encodeControl43(bytes,56,1,SaveDefaults,0,7,rules,sizeof(rules),1,7));
  assert(encodeControl43(bytes,sizeof(bytes),1,ResetRules,0,7,nullptr,0,1,7)==25&&decodeControl43(bytes,25,command));
  assert(command.operation==ResetRules&&command.size==0);
  assert(!encodeControl43(bytes,sizeof(bytes),1,ResetRules,1,7,nullptr,0,1,7));
  assert(!encodeControl43(bytes,sizeof(bytes),1,ResetRules,0,7,rules,1,1,7));
  const uint8_t action[]={4,20,0}; // LGC2 action 4 is admin kill, not a return.
  count=encodeControl43(bytes,sizeof(bytes),2,PlayerAction,9,1,action,sizeof(action),1,7);
  assert(count==28&&decodeControl43(bytes,count,command)&&command.target==9&&command.payload[0]==4);
  count=encodeControl41(bytes,sizeof(bytes),2,PlayerAction,9,1,action,sizeof(action));
  assert(count==23&&!decodeControl43(bytes,count,command));
  for(uint8_t target:{uint8_t(0),uint8_t(10),uint8_t(255)})assert(!encodeControl43(bytes,sizeof(bytes),2,PlayerAction,target,1,action,sizeof(action),1,7));
  GameRules invalidRules=defaults;invalidRules.fireIntervalMs=79;assert(!invalidRules.valid());
  invalidRules=GameRules::preset(GameMode::Lives);assert(invalidRules.valid()&&!invalidRules.minutes&&invalidRules.lives==5);
  invalidRules.lives=0;assert(!invalidRules.valid());
  uint8_t ack[20];encodeAck43(ack,UINT32_MAX,202,AckOk,7);
  assert(!memcmp(ack,"LGA\3",4)&&controlRead32(ack+4)==UINT32_MAX&&controlRead32(ack+16)==controlCrc(ack,16));
  std::puts("USB framing and API form checks passed");
}
