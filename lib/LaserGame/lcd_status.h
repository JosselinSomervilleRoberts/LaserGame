#pragma once
#include <stdint.h>
#include <stdio.h>
#include <string.h>
namespace lasergame {
struct LcdStatus {
  uint8_t gun=1,main=1,team=0,channel=1,ammo=0,health=1;
  uint16_t respawns=0,frontId=0,backId=0;
  bool playing=false,front=false,back=false,pairing=false,clockKnown=false;
  bool untimed=false,reloading=false,alive=true,showHome=false;
  uint32_t remainingMs=0,actionMs=0;
  int32_t score=0;
  const char* home="";
};
inline void padLcd(char* line) {
  const size_t length=strlen(line); for(size_t i=length;i<16;++i)line[i]=' ';line[16]=0;
}
inline void formatLcd(const LcdStatus& s,char (&lines)[2][17]) {
  const char gun=s.gun>=1&&s.gun<=9?char('0'+s.gun):'?';
  char team[3]={'T',s.team>=1&&s.team<=7?char('0'+s.team):'?',0};
  if(!s.team)strcpy(team,"FF");
  if (!s.playing) {
    char main[3]={'M',s.main==s.gun?'*':s.main>=1&&s.main<=9?char('0'+s.main):'?',0};
    snprintf(lines[0],17,"G%c %s F%cB%c 4.0",gun,main,s.front?'+':'-',s.back?'+':'-');
    if(s.showHome)snprintf(lines[1],17,"%.16s",s.home);
    else if(s.pairing)snprintf(lines[1],17,"Pairing kit...");
    else if(s.front&&s.back) {
      char channel[4];if(s.channel>=1&&s.channel<=13)snprintf(channel,sizeof(channel),"C%02u",unsigned(s.channel%100));else strcpy(channel,"C??");
      snprintf(lines[1],17,"%s %s Ready",team,channel);
    } else if(s.frontId||s.backId) {
      char front[5],back[5];
      if(s.frontId<=254)snprintf(front,sizeof(front),"F%u",unsigned(s.frontId%1000));else strcpy(front,"F?");
      if(s.backId<=254)snprintf(back,sizeof(back),"B%u",unsigned(s.backId%1000));else strcpy(back,"B?");
      snprintf(lines[1],17,"%s %s Link",front,back);
    } else snprintf(lines[1],17,"Aim + trigger");
  } else {
    char clock[6];
    const uint32_t seconds=s.remainingMs/1000+(s.remainingMs%1000!=0),minutes=seconds/60;
    if(!s.clockKnown)strcpy(clock,"Sync?");
    else if(s.untimed)strcpy(clock,"Free ");
    else if(s.remainingMs>255UL*60000)strcpy(clock,"?????");
    else if(minutes>99)snprintf(clock,sizeof(clock),"%uh%02um",unsigned(minutes/60%10),unsigned(minutes%60));
    else snprintf(clock,sizeof(clock),"%02u:%02u",unsigned(minutes%100),unsigned(seconds%60));
    snprintf(lines[0],17,"G%c %s %s F%cB%c",gun,team,clock,s.front?'+':'-',s.back?'+':'-');
    char action[4],health[3],respawns[5];const uint32_t delay=s.actionMs/1000+(s.actionMs%1000!=0);
    if(!s.alive&&!s.respawns)strcpy(action,"OUT");
    else if(s.reloading||!s.alive) {
      if(delay>99)snprintf(action,sizeof(action),"%c++",s.reloading?'L':'D');
      else {action[0]=s.reloading?'L':'D';action[1]=char('0'+delay/10%10);action[2]=char('0'+delay%10);action[3]=0;}
    } else if(s.ammo<=50)snprintf(action,sizeof(action),"A%02u",unsigned(s.ammo%100));else strcpy(action,"A??");
    health[0]='H';health[1]=s.health<=9?char('0'+s.health):'?';health[2]=0;
    if(s.respawns<=255)snprintf(respawns,sizeof(respawns),"R%u",unsigned(s.respawns%1000));else strcpy(respawns,"R?");
    snprintf(lines[1],17,"%s %s %s ",action,health,respawns);
    const size_t space=16-strlen(lines[1]);
    const int64_t magnitude=s.score<0?-int64_t(s.score):int64_t(s.score);
    char score[16];snprintf(score,sizeof(score),"%c%lld",s.score<0?'-':'+',static_cast<long long>(magnitude));
    if(strlen(score)>space) {
      const bool million=magnitude>=1000000;
      snprintf(score,sizeof(score),"%c%lld%c",s.score<0?'-':'+',static_cast<long long>(magnitude/(million?1000000:1000)),million?'M':'k');
    }
    if(strlen(score)>space)strcpy(score,"***");
    strncat(lines[1],score,space);
  }
  padLcd(lines[0]);padLcd(lines[1]);
}
}
