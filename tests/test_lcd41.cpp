#include "lcd41.h"
#include <cassert>
#include <cstdio>
#include <string>
using namespace lasergame;
std::string text(const LcdFrame41& frame,uint8_t row,uint8_t length=14) {return std::string(frame.rows[row],length);}
int main() {
  DisplayView41 view;view.gun=5;view.main=5;view.name="TOBY";view.teamName="BLUE";
  DisplayState41 state;state.boot(100);assert(state.mode(100,view)==DisplayMode41::Boot);assert(state.blocksActions(100));
  LcdFrame41 frame=formatLcd41(state,view,100);assert(text(frame,0,16)==" PLAYER 5  V4.1 ");assert(text(frame,1,16)=="    Main Gun    ");
  assert(state.mode(2099,view)==DisplayMode41::Boot);assert(state.mode(2100,view)==DisplayMode41::Missing);
  assert(!state.blocksActions(2100));view.frontId=18;view.backId=19;
  frame=formatLcd41(state,view,2100);assert(text(frame,0)=="DECO FRONT 18 ");assert(text(frame,1)=="DECO BACK 19  ");
  view.front=true;frame=formatLcd41(state,view,2100);assert(text(frame,0)=="CONN FRONT 18 ");assert(text(frame,1)=="DECO BACK 19  ");
  view.front=false;view.frontId=view.backId=0;frame=formatLcd41(state,view,2100);assert(text(frame,0)=="DECO FRONT -- ");assert(text(frame,1)=="DECO BACK --  ");
  view.frontId=18;view.backId=19;
  view.front=view.back=true;view.home=view.ap=view.mainLink=true;
  frame=formatLcd41(state,view,2100);assert(text(frame,0)=="READY TO START");assert(text(frame,1).find("TOBY-BLUE")!=std::string::npos);
  assert(frame.rows[0][14]==0 && frame.rows[0][15]==1 && frame.rows[1][14]==2 && frame.rows[1][15]==' ');
  view.main=9;frame=formatLcd41(state,view,2100);assert(frame.rows[0][14]==' ' && frame.rows[1][15]==3);
  view.playing=true;view.remainingMs=1200000;view.clockKnown=true;view.ammo=40;view.capacity=40;view.score=-100;
  frame=formatLcd41(state,view,2100);assert(text(frame,0)=="20:00 TOBY    ");assert(text(frame,1)=="40/40 -100    ");
  view.score=INT32_MIN;frame=formatLcd41(state,view,2100);assert(text(frame,1).find("-2147M")!=std::string::npos);
  view.clockKnown=false;frame=formatLcd41(state,view,2100);assert(text(frame,0).find("--:--")==0);
  state.notice(true,true,2,7,false,2200);view.otherName="KEVIN";frame=formatLcd41(state,view,2200);
  assert(text(frame,0).find("KILL BACK")!=std::string::npos);assert(text(frame,1).find("KEVIN")!=std::string::npos);assert(text(frame,1).find("ON ")==std::string::npos);
  view.reloading=true;view.actionMs=1000;view.actionTotalMs=2000;
  assert(state.mode(5199,view)==DisplayMode41::Notice);assert(state.mode(5200,view)==DisplayMode41::Reload);
  frame=formatLcd41(state,view,5200);assert(frame.bank==LcdBank41::Progress);for(uint8_t cell=0;cell<8;++cell)assert(frame.rows[1][cell]==5);
  assert(text(frame,0,16)=="   RELOADING    ");
  for(uint8_t cell=8;cell<16;++cell)assert(frame.rows[1][cell]==' ');
  view.alive=false;view.respawns=2;assert(state.mode(5200,view)==DisplayMode41::Dead);frame=formatLcd41(state,view,5200);assert(text(frame,0).find("RESPAWN 1s")==0);
  view.respawns=0;frame=formatLcd41(state,view,5200);assert(text(frame,0).find("OUT TOBY")==0);view.alive=true;view.reloading=false;
  DisplayState41 priorities;priorities.boot(0);priorities.openMenu(0);priorities.notice(false,true,1,1,false,0);
  view.transfer=true;assert(priorities.mode(0,view)==DisplayMode41::Transfer);priorities.error("Control error","No reply",0);
  assert(priorities.mode(4999,view)==DisplayMode41::Error);priorities.error("Control error","No reply",4999);assert(priorities.mode(5000,view)==DisplayMode41::Transfer);
  view.transfer=false;assert(priorities.mode(5000,view)==DisplayMode41::Live);assert(!priorities.blocksActions(5000));
  priorities.error("Storage error","Check config",6000,true);assert(priorities.mode(10999,view)==DisplayMode41::Error);
  assert(priorities.mode(11000,view)==DisplayMode41::Blocked);assert(priorities.blocksActions(11000));priorities.error("Storage error","Check config",11000,true);
  assert(priorities.mode(11000,view)==DisplayMode41::Blocked);priorities.clearFault();assert(priorities.mode(11000,view)==DisplayMode41::Live);
  DisplayState41 unsafe;unsafe.error("Storage error","Check config",0,true);view.transfer=true;
  assert(unsafe.mode(5000,view)==DisplayMode41::Blocked&&unsafe.blocksActions(5000));
  unsafe.error("Network error","No reply",5001);assert(unsafe.mode(5001,view)==DisplayMode41::Error);
  assert(!strcmp(unsafe.faultCode,"Storage error")&&!strcmp(unsafe.faultText,"Check config"));
  assert(unsafe.mode(10001,view)==DisplayMode41::Blocked);frame=formatLcd41(unsafe,view,10001);assert(text(frame,1).find("Storage error")==0);
  assert(!unsafe.error("Storage error","Check config",10002,true)&&unsafe.mode(10002,view)==DisplayMode41::Blocked);
  unsafe.clearFault();assert(unsafe.mode(10002,view)==DisplayMode41::Transfer);view.transfer=false;
  DisplayState41 menu;assert(!menu.hold(true,UINT32_MAX-1000));assert(menu.holdProgress(UINT32_MAX)==26);
  assert(!menu.hold(true,1998));assert(menu.hold(true,1999));assert(menu.holdProgress(1999)==80);assert(!menu.hold(true,6000));
  menu.openMenu(1999);assert(menu.mode(1999,view)==DisplayMode41::Hold);assert(!menu.hold(false,2000));assert(menu.mode(2000,view)==DisplayMode41::Menu);
  menu.tick(31998);assert(menu.menu==Menu41::Main);menu.tick(31999);assert(menu.menu==Menu41::Closed);
  const uint8_t code[]={2,2,2,3,0,3,2,0,3,3,2};menu.openPasscode(100);
  for(uint8_t value:code)assert(menu.appendCode(value,101));assert(menu.matches(code,sizeof(code)));
  menu.touch(30099);menu.tick(30100);assert(menu.menu==Menu41::Closed && menu.codeLength==0);for(uint8_t value:menu.code)assert(value==0);
  menu.requestTeam(3,0);menu.browse(1,8,1);assert(menu.teamDraft==4);menu.tick(30001);assert(menu.teamTimedOut && menu.teamRequired && menu.teamDraft==3);
  menu.confirmTeam();assert(!menu.teamRequired);assert(DisplayState41::action(1,false)==MenuAction41::BecomeMain);
  assert(DisplayState41::action(1,true)==MenuAction41::Start);
  int32_t rules[]={8000,2000,100,40,1,3,255,20,1,1,0,0,100,100};assert(menu.openRules(rules,0));menu.selection=0;menu.beginRuleEdit(1);
  menu.editRule(1,2);assert(menu.rules[0]==9000 && rules[0]==8000);menu.finishRuleEdit(false,3);assert(menu.rules[0]==8000);
  menu.selection=3;menu.beginRuleEdit(4);for(int i=0;i<200;++i)menu.editRule(1,5);assert(menu.rules[3]==99);menu.finishRuleEdit(true,6);
  rules[0]=INT32_MIN;menu.closeMenu();assert(!menu.openRules(rules,7));assert(menu.menu==Menu41::Closed);
  assert(lcdProgress41(UINT32_MAX,UINT32_MAX)==80);assert(lcdProgress41(UINT32_MAX/2,UINT32_MAX)==39);assert(lcdProgress41(1,0)==0);
  LcdDiff41 diff;assert(diff.bankChanged(frame));diff.remember(frame);for(uint8_t row=0;row<2;++row)for(uint8_t col=0;col<16;++col)assert(!diff.changed(frame,row,col));
  LcdFrame41 progress;lcdBar41(progress,"Menu",40);assert(diff.bankChanged(progress));diff.remember(progress);assert(!diff.bankChanged(progress));
  uint8_t glyph[8];lcdGlyph41(LcdBank41::Progress,5,glyph);assert(glyph[2]==31);lcdGlyph41(LcdBank41::Icons,0,glyph);assert(glyph[0]==4 && glyph[3]==31);
  diff.remember(progress);frame=formatLcd41(state,view,6000);assert(diff.bankChanged(frame));diff.remember(frame);assert(!diff.bankChanged(frame));
  DisplayState41 wrap;wrap.error("Network error","Retry",UINT32_MAX-999);assert(wrap.mode(3999,view)==DisplayMode41::Error);assert(wrap.mode(4000,view)==DisplayMode41::Live);
  std::puts("LCD modes, overlays, menus, glyph banks and deadlines passed");
}
