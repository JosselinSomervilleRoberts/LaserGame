#include "sound_events.h"
#include <cassert>
#include <cstdio>
using namespace lasergame;
int main() {
  for(uint8_t raw=0;raw<uint8_t(SoundEvent41::Count);++raw){const auto event=SoundEvent41(raw);
    assert(soundEnabled42(event,false,false));
    assert(soundEnabled42(event,true,false)==(event!=SoundEvent41::Shot));
    assert(soundEnabled42(event,false,true)==(event!=SoundEvent41::HitConfirmed&&event!=SoundEvent41::FriendlyConfirmed));
  }
  assert(soundEnabled42(SoundEvent41::Death,true,true)&&soundEnabled42(SoundEvent41::Reload,true,true)&&soundEnabled42(SoundEvent41::Error,true,true));
  assert(!soundEnabled42(SoundEvent41::Count,false,false)&&!soundEnabled42(SoundEvent41(255),false,false));
  uint8_t rotated[28];for(uint8_t i=0;i<28;++i)rotated[i]=(i+3)%28+1;
  SoundTracks41 tracks;assert(tracks.load(rotated));assert(tracks.index(SoundEvent41::Shot)==4);
  assert(tracks.index(SoundEvent41::Reload)==10);assert(tracks.index(SoundEvent41::Out)==3);
  uint8_t invalid[28];memcpy(invalid,rotated,28);invalid[7]=invalid[6];
  assert(!tracks.replace(invalid));assert(tracks.valid);assert(tracks.index(SoundEvent41::Reload)==10);
  SoundTracks41 broken;assert(!broken.load(invalid));assert(!broken.ready());assert(broken.index(SoundEvent41::Shot)==0);
  invalid[7]=255;assert(!SoundTracks41::permutation(invalid));assert(!SoundTracks41::permutation(rotated,27));
  assert(!tracks.filenameMode(false));assert(!tracks.filenames);assert(tracks.filenameMode(true));assert(tracks.index(SoundEvent41::Shot)==1);
  assert(tracks.replace(rotated));assert(!tracks.filenames);
  SoundEvents41 queue;SoundCommand41 command;
  assert(queue.enqueue(SoundEvent41::Shot,0));assert(queue.next(0,tracks,command));assert(command.event==SoundEvent41::Shot && command.index==4);
  assert(queue.enqueue(SoundEvent41::HitConfirmed,10,77));assert(!queue.next(59,tracks,command));
  assert(queue.next(60,tracks,command));assert(command.event==SoundEvent41::HitConfirmed && command.index==13);
  assert(!queue.enqueue(SoundEvent41::HitConfirmed,100,77));
  assert(queue.enqueue(SoundEvent41::Shot,70));assert(!queue.next(120,tracks,command));assert(!queue.next(360,tracks,command));
  assert(queue.enqueue(SoundEvent41::Shot,360));assert(queue.next(360,tracks,command));
  assert(queue.enqueue(SoundEvent41::Death,361));assert(!queue.next(419,tracks,command));assert(queue.next(420,tracks,command));
  assert(command.event==SoundEvent41::Death);
  assert(queue.enqueue(SoundEvent41::Shot,421));assert(!queue.next(480,tracks,command));assert(!queue.next(921,tracks,command));
  queue.clear();assert(queue.enqueue(SoundEvent41::Reload,1000));assert(queue.next(1000,tracks,command));
  assert(queue.enqueue(SoundEvent41::Shot,1001));queue.cancel(SoundEvent41::Reload);assert(queue.next(1060,tracks,command));assert(command.event==SoundEvent41::Shot);
  SoundEvents41 full;
  for(uint32_t key=1;key<=8;++key)assert(full.enqueue(SoundEvent41::Damage,0,key));
  assert(full.size()==8);assert(!full.enqueue(SoundEvent41::Shot,1));assert(full.enqueue(SoundEvent41::Out,1));
  assert(full.size()==8 && full.dropped==2);assert(full.next(1,tracks,command));assert(command.event==SoundEvent41::Out);
  assert(!full.next(1001,tracks,command));assert(full.size()==0);
  SoundEvents41 coalesced;
  assert(coalesced.enqueue(SoundEvent41::Shot,1));assert(coalesced.enqueue(SoundEvent41::Shot,2));assert(coalesced.size()==1);
  assert(coalesced.enqueue(SoundEvent41::Empty,2));assert(coalesced.enqueue(SoundEvent41::Empty,3));assert(coalesced.size()==2);
  assert(!coalesced.enqueue(SoundEvent41::Count,3));assert(!coalesced.next(3,broken,command));assert(coalesced.size()==0);
  SoundEvents41 wrap;
  assert(wrap.enqueue(SoundEvent41::Shot,UINT32_MAX-10));assert(wrap.next(UINT32_MAX-10,tracks,command));
  assert(wrap.enqueue(SoundEvent41::Shot,UINT32_MAX-9));assert(!wrap.next(40,tracks,command));assert(wrap.next(50,tracks,command));
  assert(wrap.enqueue(SoundEvent41::HitConfirmed,51,1));assert(wrap.next(110,tracks,command));
  assert(!wrap.enqueue(SoundEvent41::HitConfirmed,709,1));assert(wrap.enqueue(SoundEvent41::HitConfirmed,710,1));
  std::puts("Named audio queue, mapping, priority and rollover checks passed");
}
