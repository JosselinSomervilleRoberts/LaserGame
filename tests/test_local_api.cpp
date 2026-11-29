#include "local_api.h"
#include "http_access.h"
#include "update_mode.h"
#include <cassert>
#include <cstdio>
#include <string>
using namespace lasergame;
bool parse(const std::string& text) { char line[1024]; std::snprintf(line,sizeof(line),"%s",text.c_str()); LocalRequest request; return parseLocalRequest(line,request); }
int main() {
  bool addresses[256] = {};
  for (uint8_t slot=0;slot<32;++slot) { const uint8_t ip=maintenanceAddress(slot,false); assert(ip>=20&&ip<=51); assert(!addresses[ip]); addresses[ip]=true; }
  assert(maintenanceAddress(0,true)==1); assert(maintenanceAddress(32,false)==0);
  assert(maintenanceExpired(30000,0,0,false,false)); assert(!maintenanceExpired(29999,0,0,false,false));
  assert(maintenanceExpired(120000,119999,0,true,false)); assert(!maintenanceExpired(240000,0,0,false,true));
  assert(maintenanceExpired(29999,UINT32_MAX,UINT32_MAX,false,false));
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
  for (const auto& text : {"", "player=1&player=2", "action=%", "action=%00", "action=%GG", "action=stop&", "action=", "player=1&action=stop&x=1&y=2"}) { FormFields invalid; assert(!parseForm(text,invalid)); }
  std::puts("USB framing and API form checks passed");
}
