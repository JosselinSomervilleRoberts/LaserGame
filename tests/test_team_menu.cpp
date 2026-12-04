#include "lcd.h"
#include "../gun/team_preview.h"
#include <cassert>
#include <cstdio>
#include <cstring>
using namespace lasergame;
static Mac targetMac(uint8_t id){const uint8_t bytes[]={0x32,0x32,0x32,0x32,0x50,id};return Mac(bytes);}

static void holdControls(){
  DisplayState display;DisplayView view;view.front=view.back=true;
  assert(display.menuHold(false,false,true,true,UINT32_MAX-999)==MenuHoldAction::None);
  assert(display.holdAction==MenuHoldAction::Team&&display.holdActive);
  auto frame=formatLcdFrame(display,view,499);
  assert(frame.bank==LcdBank::Progress&&!memcmp(frame.rows[0],"Choose team",11));
  assert(display.menuHold(false,false,true,true,1999)==MenuHoldAction::None);
  assert(display.menuHold(false,false,true,true,2000)==MenuHoldAction::Team);
  display.requestTeam(7,2000,true);
  // Holding the opening button cannot become the first browse press or another hold.
  assert(display.menuHold(false,false,true,false,9000)==MenuHoldAction::None);
  assert(display.holdActive&&display.holdFired&&display.selection==7);
  assert(display.menuHold(false,false,false,false,9001)==MenuHoldAction::None);
  assert(!display.holdActive&&!display.holdFired&&display.selection==7);
  assert(!display.teamApplied(true,7)); // Already-confirmed team must not close a reopened menu.
  display.browse(1,kTeams,9002);display.teamPending=true;
  assert(display.teamDraft==8&&!display.teamApplied(true,7));
  assert(display.teamApplied(true,8));display.confirmTeam();
  assert(!display.teamRequired&&!display.teamPending&&!display.teamReopened);
  display.requestTeam(3,10000,true);display.browse(-1,kTeams,10001);display.tick(40001);
  assert(display.menu==Menu41::Closed&&display.teamTimedOut&&display.teamDraft==3&&!display.teamPending);
  display.confirmTeam();
  // Existing chords win, and switching to one starts a fresh three-second bar.
  assert(display.menuHold(false,false,true,true,50000)==MenuHoldAction::None);
  assert(display.menuHold(true,false,true,true,52000)==MenuHoldAction::None);
  assert(display.holdAction==MenuHoldAction::Main&&display.holdProgress(52000)==0);
  assert(display.menuHold(true,false,true,true,54999)==MenuHoldAction::None);
  assert(display.menuHold(true,false,true,true,55000)==MenuHoldAction::Main);
  display.menuHold(false,false,false,false,55001);
  assert(display.menuHold(true,true,false,true,60000)==MenuHoldAction::None);
  assert(display.menuHold(true,true,false,true,63000)==MenuHoldAction::Main);
  display.menuHold(false,false,false,false,63001);
  assert(display.menuHold(false,false,true,true,70000)==MenuHoldAction::None);
  assert(display.menuHold(false,false,true,false,72000)==MenuHoldAction::None);
  assert(!display.holdActive); // Lost kit/game transition cancels an unfinished hold.
  assert(display.menuHold(false,false,true,false,75000)==MenuHoldAction::None&&!display.holdActive);
  assert(display.menuHold(true,true,true,true,76000)==MenuHoldAction::None&&!display.holdActive);
}

static void previews(){
  ArenaSettings arena;
  assert(nearestLedTeam(arena,arena.team(5)->color(),0)==5);
  assert(nearestLedTeam(arena,0x787800,6)==4); // Dim idle yellow is YELLOW, not ORANGE.
  assert(nearestLedTeam(arena,0x787878,0)==15); // Dim white stays WHITE.
  assert(nearestLedTeam(arena,0,7)==7); // No chroma: retain the current selection.
  TeamRecord custom=*arena.team(8);custom.rgb[0]=0x12;custom.rgb[1]=0x34;custom.rgb[2]=0x56;
  assert(arena.setTeam(8,custom)&&nearestLedTeam(arena,0x123456,3)==8);
  TeamRecord duplicate=*arena.team(5);assert(arena.setTeam(9,duplicate));
  assert(nearestLedTeam(arena,duplicate.color(),9)==9); // Retain current identity on equal colours.
  GunTeamPreview gun;Mac targets[2]={targetMac(1),targetMac(2)},destination;
  const Mac owner=gunMac(4);const uint32_t token=0x12345678,boot=0x99887766;
  RadioReport request,reply;uint32_t current;
  TargetColorPreview target;target.scope(owner,token,boot,true,true);
  gun.begin(targets,token,boot,100);
  assert(gun.running()&&gun.querying()&&gun.matches(targets,token,boot));
  assert(!gun.matches(targets,token+1,boot)&&!gun.queryExpired(849)&&gun.queryExpired(850));
  assert(gun.next(100,destination,request)&&destination==targets[0]);
  assert(request.size()==16&&colorPreviewOperation(request)==ColorPreviewQuery&&!(request.packet.value&0xffffff));
  assert(target.accept(owner,request,0x008080,100,reply));
  assert(!gun.acknowledge(targetMac(3),reply));
  auto stale=reply;profileWrite32(stale.extra,boot+1);assert(!gun.acknowledge(targets[0],stale));
  assert(gun.acknowledge(targets[0],reply)&&gun.takeCurrent(current)&&current==0x008080);
  assert(!gun.takeCurrent(current));
  const auto oldQuery=reply;
  gun.set(0xff0000,125);
  assert(!gun.acknowledge(targets[0],oldQuery)); // Late query cannot undo browsing.
  assert(gun.next(125,destination,request)&&colorPreviewOperation(request)==ColorPreviewSet);
  if(destination==targets[1]){
    auto secondReply=request;secondReply.packet.idMessage=kColorPreviewReply;
    assert(gun.acknowledge(targets[1],secondReply));
    assert(gun.next(150,destination,request)&&destination==targets[0]);
  }
  const auto firstSet=request;
  assert(target.accept(owner,request,0x008080,150,reply));
  assert(target.active(150)&&target.value()==0xff0000);
  assert(gun.acknowledge(targets[0],reply));
  assert(!gun.next(174,destination,request)); // Neither duplicate nor unpaced send.
  gun.set(0xff0000,1124);assert(!gun.next(1124,destination,request));
  gun.set(0xff0000,1125);assert(gun.next(1125,destination,request));
  if(destination==targets[1])assert(gun.next(1150,destination,request)&&destination==targets[0]);
  assert(request.packet.session()!=firstSet.packet.session());
  assert(target.accept(owner,request,0x008080,1150,reply)&&target.active(4149));
  assert(!target.active(4150)); // A lost gun cannot keep a draft lit.
  gun.close(4200);assert(!gun.running()&&!gun.querying());
  assert(gun.next(4200,destination,request)&&colorPreviewOperation(request)==ColorPreviewClear);
  if(destination==targets[1])assert(gun.next(4225,destination,request)&&destination==targets[0]);
  assert(target.accept(owner,request,0x008080,4225,reply)&&!target.active(4225));
  assert(gun.acknowledge(targets[0],reply));
  assert(!target.accept(owner,firstSet,0x008080,4226,reply)); // Clear fences delayed previews.
  assert(!gun.acknowledge(targets[0],oldQuery)&&!gun.takeCurrent(current));
  assert(!gun.next(5200,destination,request)&&!gun.next(100000,destination,request));
  // Unanswered frames stop after three copies per target; no endless retry storm.
  gun.begin(targets,token,boot,200000);unsigned sends=0;
  for(uint32_t now=200000;now<201000;now+=25)if(gun.next(now,destination,request))++sends;
  assert(sends==6);
  gun.close(201000);sends=0;
  for(uint32_t now=201000;now<202100;now+=25)if(gun.next(now,destination,request))++sends;
  assert(sends==6&&!gun.running());
  // Changing pairing/boot rejects all receipts from the prior menu scope.
  gun.begin(targets,token+1,boot,203000);
  assert(!gun.acknowledge(targets[0],oldQuery));
  gun.close(203001);
  Mac noTargets[2];gun.begin(noTargets,token,boot,UINT32_MAX-100);
  assert(!gun.next(UINT32_MAX-100,destination,request));
  assert(gun.queryExpired(649));
  std::printf("Preview workspace: %zu bytes\n",sizeof(GunTeamPreview));
}
int main(){holdControls();previews();std::puts("Team hold, current-colour preview, bounded retry and cancellation tests passed");}
