#include "sound_events.h"
#include <cassert>
#include <cstdio>
using namespace lasergame;
int main() {
  for(uint8_t raw=0;raw<uint8_t(SoundEvent::Count);++raw){const auto event=SoundEvent(raw);
    assert(soundEnabled(event,false,false));
    assert(soundEnabled(event,true,false)==(event!=SoundEvent::Shot));
    assert(soundEnabled(event,false,true)==(event!=SoundEvent::HitConfirmed&&event!=SoundEvent::FriendlyConfirmed));
  }
  assert(soundEnabled(SoundEvent::Death,true,true)&&soundEnabled(SoundEvent::Reload,true,true)&&soundEnabled(SoundEvent::Error,true,true));
  assert(!soundEnabled(SoundEvent::Count,false,false)&&!soundEnabled(SoundEvent(255),false,false));
  uint8_t rotated[28];for(uint8_t i=0;i<28;++i)rotated[i]=(i+3)%28+1;
  SoundTracks tracks;assert(tracks.load(rotated));assert(tracks.index(SoundEvent::Shot)==4);
  assert(tracks.index(SoundEvent::Reload)==10);assert(tracks.index(SoundEvent::Out)==3);
  uint8_t invalid[28];memcpy(invalid,rotated,28);invalid[7]=invalid[6];
  assert(!tracks.replace(invalid));assert(tracks.valid);assert(tracks.index(SoundEvent::Reload)==10);
  SoundTracks broken;assert(!broken.load(invalid));assert(!broken.ready());assert(broken.index(SoundEvent::Shot)==0);
  invalid[7]=255;assert(!SoundTracks::permutation(invalid));assert(!SoundTracks::permutation(rotated,27));
  assert(!tracks.filenameMode(false));assert(!tracks.filenames);assert(tracks.filenameMode(true));assert(tracks.index(SoundEvent::Shot)==1);
  assert(tracks.replace(rotated));assert(!tracks.filenames);
  SoundEvents queue;SoundCommand command;
  assert(queue.enqueue(SoundEvent::Shot,0));assert(queue.next(0,tracks,command));assert(command.event==SoundEvent::Shot && command.index==4);
  assert(queue.enqueue(SoundEvent::HitConfirmed,10,77));assert(!queue.next(59,tracks,command));
  assert(queue.next(60,tracks,command));assert(command.event==SoundEvent::HitConfirmed && command.index==13);
  assert(!queue.enqueue(SoundEvent::HitConfirmed,100,77));
  assert(queue.enqueue(SoundEvent::Shot,70));assert(!queue.next(120,tracks,command));assert(!queue.next(360,tracks,command));
  assert(queue.enqueue(SoundEvent::Shot,360));assert(queue.next(360,tracks,command));
  assert(queue.enqueue(SoundEvent::Death,361));assert(!queue.next(419,tracks,command));assert(queue.next(420,tracks,command));
  assert(command.event==SoundEvent::Death);
  assert(queue.enqueue(SoundEvent::Shot,421));assert(!queue.next(480,tracks,command));assert(!queue.next(921,tracks,command));
  queue.clear();assert(queue.enqueue(SoundEvent::Reload,1000));assert(queue.next(1000,tracks,command));
  assert(queue.enqueue(SoundEvent::Shot,1001));queue.cancel(SoundEvent::Reload);assert(queue.next(1060,tracks,command));assert(command.event==SoundEvent::Shot);
  SoundEvents full;
  for(uint32_t key=1;key<=8;++key)assert(full.enqueue(SoundEvent::Damage,0,key));
  assert(full.size()==8);assert(!full.enqueue(SoundEvent::Shot,1));assert(full.enqueue(SoundEvent::Out,1));
  assert(full.size()==8 && full.dropped==2);assert(full.next(1,tracks,command));assert(command.event==SoundEvent::Out);
  assert(!full.next(1001,tracks,command));assert(full.size()==0);
  SoundEvents coalesced;
  assert(coalesced.enqueue(SoundEvent::Shot,1));assert(coalesced.enqueue(SoundEvent::Shot,2));assert(coalesced.size()==1);
  assert(coalesced.enqueue(SoundEvent::Empty,2));assert(coalesced.enqueue(SoundEvent::Empty,3));assert(coalesced.size()==2);
  assert(!coalesced.enqueue(SoundEvent::Count,3));assert(!coalesced.next(3,broken,command));assert(coalesced.size()==0);
  SoundEvents wrap;
  assert(wrap.enqueue(SoundEvent::Shot,UINT32_MAX-10));assert(wrap.next(UINT32_MAX-10,tracks,command));
  assert(wrap.enqueue(SoundEvent::Shot,UINT32_MAX-9));assert(!wrap.next(40,tracks,command));assert(wrap.next(50,tracks,command));
  assert(wrap.enqueue(SoundEvent::HitConfirmed,51,1));assert(wrap.next(110,tracks,command));
  assert(!wrap.enqueue(SoundEvent::HitConfirmed,709,1));assert(wrap.enqueue(SoundEvent::HitConfirmed,710,1));
  std::puts("Named audio queue, mapping, priority and rollover checks passed");
}
