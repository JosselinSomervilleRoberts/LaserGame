#pragma once
#include <stdint.h>
#include <string.h>

namespace lasergame {
enum class SoundEvent41 : uint8_t {
  Shot,
  Empty,
  Reload,
  HitConfirmed,
  FriendlyConfirmed,
  Damage,
  Death,
  Respawn,
  Out,
  Start,
  Stop,
  Error,
  Win,
  Lose,
  Count
};
struct SoundPolicy41 {
  uint8_t track, priority;
  uint16_t expiryMs, protectMs;
};
inline SoundPolicy41 soundPolicy41(SoundEvent41 event) {
  switch (event) {
    case SoundEvent41::Shot:
      return {1, 1, 180, 0};
    case SoundEvent41::Empty:
      return {4, 1, 250, 80};
    case SoundEvent41::Reload:
      return {7, 2, 300, 200};
    case SoundEvent41::HitConfirmed:
      return {10, 3, 500, 300};
    case SoundEvent41::FriendlyConfirmed:
      return {11, 3, 500, 300};
    case SoundEvent41::Damage:
      return {12, 4, 500, 180};
    case SoundEvent41::Death:
      return {13, 5, 1000, 500};
    case SoundEvent41::Respawn:
      return {14, 4, 700, 300};
    case SoundEvent41::Out:
      return {28, 5, 1000, 500};
    case SoundEvent41::Start:
      return {18, 5, 1000, 600};
    case SoundEvent41::Stop:
      return {19, 5, 1000, 600};
    case SoundEvent41::Error:
      return {4, 5, 1000, 250};
    case SoundEvent41::Win:
      return {20, 6, 2000, 1500}; // Existing documented SD power-up cue.
    case SoundEvent41::Lose:
      return {21, 6, 2000, 1500}; // Existing documented SD power-down cue.
    default:
      return {0, 0, 0, 0};
  }
}
inline bool soundEnabled42(SoundEvent41 event, bool disableShootingSound,
                           bool disableKillConfirmationSound) {
  if (event == SoundEvent41::Shot) return !disableShootingSound;
  if (event == SoundEvent41::HitConfirmed || event == SoundEvent41::FriendlyConfirmed)
    return !disableKillConfirmationSound;
  return soundPolicy41(event).track != 0;
}
class SoundTracks41 {
 public:
  bool valid = false, filenames = false;
  uint8_t tracks[28] = {};
  static bool permutation(const uint8_t* values, size_t count = 28) {
    if (!values || count != 28) return false;
    bool seen[29] = {};
    for (size_t i = 0; i < 28; ++i) {
      if (values[i] < 1 || values[i] > 28 || seen[values[i]]) return false;
      seen[values[i]] = true;
    }
    return true;
  }
  bool load(const uint8_t* values, size_t count = 28) {
    // Preserve a complete legacy FAT-order permutation; never mix it with fallback indices.
    filenames = false;
    valid = permutation(values, count);
    if (valid)
      memcpy(tracks, values, 28);
    else
      memset(tracks, 0, 28);
    return valid;
  }
  bool replace(const uint8_t* values, size_t count = 28) {
    if (!permutation(values, count)) return false;
    memcpy(tracks, values, 28);
    valid = true;
    filenames = false;
    return true;
  }
  bool filenameMode(bool explicitlyPrepared) {
    if (!explicitlyPrepared) return false;
    filenames = true;
    return true;
  }
  bool ready() const { return filenames || valid; }
  uint8_t index(SoundEvent41 event) const {
    const uint8_t logical = soundPolicy41(event).track;
    return ready() && logical >= 1 && logical <= 28 ? filenames ? logical : tracks[logical - 1] : 0;
  }
};
struct SoundCommand41 {
  SoundEvent41 event = SoundEvent41::Shot;
  uint8_t index = 0;
  bool filename = false;
  uint32_t key = 0;
};
// Accepted events enter from the main loop. Expiry and coalescing bound the UART backlog.
class SoundEvents41 {
 public:
  static const uint8_t capacity = 8;
  static const uint16_t commandSpacingMs = 60;
  uint32_t dropped = 0;
  uint8_t size() const { return count; }
  bool enqueue(SoundEvent41 event, uint32_t now, uint32_t key = 0) {
    const SoundPolicy41 policy = soundPolicy41(event);
    if (!policy.track) return false;
    expire(now);
    if (key) {
      // This short guard permits legitimate four-bit shot-sequence reuse after 600 ms.
      for (uint8_t i = 0; i < count; ++i)
        if (entries[i].event == event && entries[i].key == key) return false;
      for (const auto& played : history)
        if (played.valid && played.event == event && played.key == key &&
            uint32_t(now - played.at) < 600)
          return false;
    }
    if (event == SoundEvent41::Shot || event == SoundEvent41::Empty ||
        event == SoundEvent41::Reload) {
      for (uint8_t i = 0; i < count; ++i)
        if (entries[i].event == event) {
          entries[i] = {event, now, key};
          return true;
        }
    }
    if (count == capacity) {
      uint8_t weakest = 0;
      for (uint8_t i = 1; i < count; ++i)
        if (soundPolicy41(entries[i].event).priority <
            soundPolicy41(entries[weakest].event).priority)
          weakest = i;
      if (soundPolicy41(entries[weakest].event).priority >= policy.priority) {
        ++dropped;
        return false;
      }
      remove(weakest);
      ++dropped;
    }
    entries[count++] = {event, now, key};
    return true;
  }
  void cancel(SoundEvent41 event) {
    for (uint8_t i = 0; i < count;)
      if (entries[i].event == event)
        remove(i);
      else
        ++i;
    if (playing && current == event) playing = false;
  }
  void clear() {
    count = 0;
    playing = false;
  }
  bool next(uint32_t now, const SoundTracks41& tracks, SoundCommand41& command) {
    expire(now);
    if (!tracks.ready()) {
      dropped += count;
      count = 0;
      return false;
    }
    if (!count || (sent && uint32_t(now - lastCommand) < commandSpacingMs)) return false;
    uint8_t best = 0;
    for (uint8_t i = 1; i < count; ++i)
      if (soundPolicy41(entries[i].event).priority > soundPolicy41(entries[best].event).priority)
        best = i;
    const Entry entry = entries[best];
    const SoundPolicy41 policy = soundPolicy41(entry.event);
    if (playing && uint32_t(now - lastCommand) < soundPolicy41(current).protectMs &&
        policy.priority < soundPolicy41(current).priority)
      return false;
    command.event = entry.event;
    command.index = tracks.index(entry.event);
    command.filename = tracks.filenames;
    command.key = entry.key;
    remove(best);
    current = entry.event;
    lastCommand = now;
    playing = sent = true;
    if (entry.key) {
      history[historyHead] = {true, entry.event, entry.key, now};
      historyHead = (historyHead + 1) % capacity;
    }
    return command.index != 0;
  }

 private:
  struct Entry {
    SoundEvent41 event;
    uint32_t at, key;
  };
  struct Played {
    bool valid;
    SoundEvent41 event;
    uint32_t key, at;
    Played(bool known = false, SoundEvent41 sound = SoundEvent41::Shot, uint32_t token = 0,
           uint32_t time = 0)
        : valid(known), event(sound), key(token), at(time) {}
  };
  Entry entries[capacity];
  Played history[capacity];
  uint8_t count = 0, historyHead = 0;
  bool sent = false, playing = false;
  SoundEvent41 current = SoundEvent41::Shot;
  uint32_t lastCommand = 0;
  void remove(uint8_t index) {
    for (uint8_t i = index + 1; i < count; ++i) entries[i - 1] = entries[i];
    --count;
  }
  void expire(uint32_t now) {
    for (uint8_t i = 0; i < count;)
      if (uint32_t(now - entries[i].at) >= soundPolicy41(entries[i].event).expiryMs) {
        remove(i);
        ++dropped;
      } else
        ++i;
  }
};
}  // namespace lasergame
