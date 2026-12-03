#pragma once
#include "radio_reports.h"
#include "local_api.h"

namespace lasergame {
inline bool homeOtaFields(const FormFields& fields){
  if(fields.get("action"))return fields.count==2&&fields.get("token")&&!strcmp(fields.get("action"),"cancel");
  return fields.count==5&&fields.get("kind")&&fields.get("id")&&fields.get("token")&&fields.get("job")&&fields.get("scope");
}
// OTA-only: no larger radio record, steady polling, credentials or gameplay fields.
struct HomeOtaJob {
  RadioReport47 image;
  Mac device;
  uint32_t at=0,lastSend=0;
  uint8_t state=0,attempts=0;
  bool announce=true;
  bool busy()const{return state==1||state==2;}
};
struct HomeOtaJobs {
  static constexpr uint8_t kCapacity=3;
  HomeOtaJob jobs[kCapacity];
  bool dirty=false;uint8_t nextSlot=0;uint32_t sentAt=0;
  bool busy()const{for(const auto& job:jobs)if(job.busy())return true;return false;}
  HomeOtaJob* find(uint32_t token){for(auto& job:jobs)if(job.state&&job.image.packet.value==token)return &job;return nullptr;}
  bool add(const Mac& device,const RadioReport47& image,uint32_t now){
    if((!isGun(device)&&!isTarget(device))||!validReport47(image)||image.packet.idMessage!=kHomeOta||find(image.packet.value))return false;
    for(const auto& job:jobs)if(job.busy()&&job.device==device)return false;
    HomeOtaJob* slot=nullptr;
    for(uint8_t offset=0;offset<kCapacity;++offset){
      const uint8_t index=(nextSlot+offset)%kCapacity;
      if(!jobs[index].busy()){slot=&jobs[index];nextSlot=(index+1)%kCapacity;break;}
    }
    if(!slot)return false;
    // A quick reboot during admission must not replace this wave's proof when
    // another terminal slot remains, including equal timestamps and clock wrap.
    *slot=HomeOtaJob();slot->device=device;slot->image=image;slot->at=now;
    slot->lastSend=now-250;slot->state=1;dirty=true;return true;
  }
  void recovered(HomeOtaJob& job,uint16_t firmware,uint32_t token,bool fresh){
    if(job.busy()&&fresh&&firmware==profileRead16(job.image.extra+8)&&token==job.image.packet.value){job.state=5;dirty=true;}
  }
  void fail(HomeOtaJob& job){if(job.busy()){job.state=4;dirty=true;}}
  bool cancel(uint32_t token){auto* job=find(token);if(!job||!job->busy()||job->attempts)return false;job->state=4;dirty=true;return true;}
  HomeOtaJob* next(uint32_t now){
    if(sentAt&&!elapsed(now,sentAt,25))return nullptr;
    for(auto& job:jobs)if(job.busy()){
      if(elapsed(now,job.at,180000)){fail(job);continue;}
      if(job.attempts<3&&elapsed(now,job.lastSend,job.announce?250:125)){job.lastSend=sentAt=now;return &job;}
    }
    return nullptr;
  }
  void interrupted(){for(auto& job:jobs)if(job.busy())job.state=4;dirty=false;} // Never replay a rebooted dispatch.
};
inline bool parseHomeOtaSpec(const char* text,RadioReport47& image){
  // Exact decimal octets, port, size, role release: no arbitrary URL/redirect.
  if(!text||strlen(text)>80)return false;
  uint32_t values[7]={};uint8_t field=0;bool digit=false;
  for(const char* p=text;;++p){
    if(*p>='0'&&*p<='9'){
      if(values[field]>(UINT32_MAX-uint32_t(*p-'0'))/10)return false;
      values[field]=values[field]*10+uint32_t(*p-'0');digit=true;
    }else if(!*p||*p==','){
      if(!digit)return false;if(!*p){if(field!=6)return false;break;}
      if(++field>=7)return false;digit=false;
    }else return false;
  }
  for(uint8_t i=0;i<4;++i){if(values[i]>255)return false;image.extra[i]=uint8_t(values[i]);}
  if(values[4]>65535||values[6]>65535)return false;
  image.packet.inSession(uint16_t(values[4]));profileWrite32(image.extra+4,values[5]);
  profileWrite16(image.extra+8,uint16_t(values[6]));profileWrite16(image.extra+10,kRelayStoppedAssertion);
  return validReport47(image);
}
}
