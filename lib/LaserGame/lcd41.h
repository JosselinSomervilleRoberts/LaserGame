#pragma once
#include <stdio.h>

#include "display_state.h"

namespace lasergame {
enum class LcdBank41 : uint8_t { Icons, Progress };
struct LcdFrame41 {
  // These are 16 byte cells, not C strings: custom glyph zero is a valid displayed byte.
  char rows[2][17];
  LcdBank41 bank = LcdBank41::Icons;
  LcdFrame41() {
    memset(rows, ' ', sizeof(rows));
    rows[0][16] = rows[1][16] = 0;
  }
};
inline void lcdText41(char* line, const char* text, uint8_t width = 16, bool center = false) {
  const size_t length = text ? strlen(text) : 0;
  const size_t count = length < width ? length : width;
  const size_t offset = center ? (width - count) / 2 : 0;
  if (count) memcpy(line + offset, text, count);
}
inline uint8_t lcdProgress41(uint32_t done, uint32_t total) {
  return !total ? 0 : done >= total ? 80 : uint8_t(uint64_t(done) * 80 / total);
}
inline void lcdBar41(LcdFrame41& frame, const char* title, uint8_t units) {
  frame.bank = LcdBank41::Progress;
  lcdText41(frame.rows[0], title);
  for (uint8_t cell = 0; cell < 16; ++cell) {
    const uint8_t fill = units > cell * 5 ? uint8_t(units - cell * 5) : 0;
    frame.rows[1][cell] = fill ? char(fill > 5 ? 5 : fill) : ' ';
  }
}
inline const char* lcdMenuLabel41(MenuAction41 action) {
  switch (action) {
    case MenuAction41::Disconnect:
      return "Disconnect";
    case MenuAction41::BecomeMain:
      return "Become Main";
    case MenuAction41::Start:
      return "Start the game";
    case MenuAction41::Stop:
      return "Stop the game";
    case MenuAction41::Rules:
      return "Rules";
    case MenuAction41::Cheats:
      return "Cheats";
    case MenuAction41::Pause:
      return "Pause game";
    case MenuAction41::Resume:
      return "Resume game";
    default:
      return "Exit";
  }
}
inline void lcdScore41(int32_t score, char* output, size_t size, size_t available) {
  const int64_t magnitude = score < 0 ? -int64_t(score) : int64_t(score);
  snprintf(output, size, "%c%lld", score < 0 ? '-' : '+', static_cast<long long>(magnitude));
  if (strlen(output) > available)
    snprintf(output, size, "%c%lld%c", score < 0 ? '-' : '+',
             static_cast<long long>(magnitude / (magnitude >= 1000000 ? 1000000 : 1000)),
             magnitude >= 1000000 ? 'M' : 'k');
}
inline void lcdLives42(const DisplayView41& view, char (&output)[5]) {
  const uint32_t lives = uint32_t(view.respawns) + (view.alive ? 1 : 0);
  if (lives > 255)
    strcpy(output, "L?");
  else
    snprintf(output, sizeof(output), "L%u", unsigned(lives));
}
inline LcdFrame41 formatLcd41(DisplayState41& state, const DisplayView41& view, uint32_t now) {
  LcdFrame41 frame;
  char line[32] = {};
  const DisplayMode41 mode = state.mode(now, view);
  if (mode == DisplayMode41::Error) {
    lcdText41(frame.rows[0], state.errorCode);
    lcdText41(frame.rows[1], state.errorText);
    return frame;
  }
  if (mode == DisplayMode41::Transfer) {
    const uint8_t units = lcdProgress41(view.transferDone, view.transferTotal);
    snprintf(line, sizeof(line), "%.11s %3u%%", view.transferTitle, unsigned(units * 100 / 80));
    lcdBar41(frame, line, units);
    return frame;
  }
  if (mode == DisplayMode41::Hold) {
    lcdBar41(frame, "Menu", state.holdProgress(now));
    return frame;
  }
  if (mode == DisplayMode41::Reload && !view.paused && !view.disabled) {
    lcdBar41(
        frame, "",
        lcdProgress41(view.actionTotalMs > view.actionMs ? view.actionTotalMs - view.actionMs : 0,
                      view.actionTotalMs));
    if (view.livesMode) {
      char lives[5];
      lcdLives42(view, lives);
      snprintf(line, sizeof(line), "RELOAD %s", lives);
      lcdText41(frame.rows[0], line, 16, true);
    } else
      lcdText41(frame.rows[0], "RELOADING", 16, true);
    return frame;
  }
  if (mode == DisplayMode41::Boot) {
    snprintf(line, sizeof(line), "PLAYER %u  V4.2", unsigned(view.gun));
    lcdText41(frame.rows[0], line, 16, true);
    lcdText41(frame.rows[1], view.gun == view.main ? "Main Gun" : "Follow Gun", 16, true);
    return frame;
  }
  if (mode == DisplayMode41::Blocked) {
    lcdText41(frame.rows[0], "BLOCKED", 14);
    lcdText41(frame.rows[1], state.faultCode, 14);
  } else if (mode == DisplayMode41::Missing) {
    char front[4], back[4];
    if (view.frontId)
      snprintf(front, sizeof(front), "%u", unsigned(view.frontId));
    else
      strcpy(front, "--");
    if (view.backId)
      snprintf(back, sizeof(back), "%u", unsigned(view.backId));
    else
      strcpy(back, "--");
    snprintf(line, sizeof(line), "%s FRONT %s", view.front ? "CONN" : "DECO", front);
    lcdText41(frame.rows[0], line, 14);
    snprintf(line, sizeof(line), "%s BACK %s", view.back ? "CONN" : "DECO", back);
    lcdText41(frame.rows[1], line, 14);
  } else if (mode == DisplayMode41::Notice) {
    snprintf(line, sizeof(line), "%s %s",
             state.noticeKilled ? (state.noticeOutgoing ? "KILL" : "KILLED") : "HIT",
             state.noticeSide == 1 ? "FRONT" : "BACK");
    lcdText41(frame.rows[0], line, 14, true);
    if (state.noticeOutgoing && !state.noticeFriendly)
      snprintf(line, sizeof(line), "%.7s", view.otherName);
    else
      snprintf(line, sizeof(line), "%s %.7s", state.noticeFriendly ? "ALLY" : "BY", view.otherName);
    lcdText41(frame.rows[1], line, 14, true);
  } else if (mode == DisplayMode41::Menu) {
    if (state.menu == Menu41::Passcode) {
      lcdText41(frame.rows[0], "Become Main", 14);
      for (uint8_t i = 0; i < state.codeLength && i < 14; ++i) frame.rows[1][i] = '*';
      if (state.codeLength > 14) frame.rows[1][13] = '+';
    } else if (state.menu == Menu41::Main) {
      lcdText41(frame.rows[0],
                lcdMenuLabel41(DisplayState41::action(state.selection, view.gun == view.main)), 14);
      lcdText41(frame.rows[1], "<  TRIGGER  >", 14);
    } else if (state.menu == Menu41::Rules || state.menu == Menu41::RuleValue) {
      if (state.selection < DisplayState41::ruleCount) {
        const RuleField41 field = ruleField41(state.selection);
        lcdText41(frame.rows[0], field.name, 14);
        snprintf(line, sizeof(line), "%ld %s", static_cast<long>(state.rules[state.selection]),
                 field.unit);
        lcdText41(frame.rows[1], line, 14, state.menu == Menu41::RuleValue);
      } else {
        lcdText41(frame.rows[0],
                  state.selection == DisplayState41::ruleCount ? "Save rules" : "Back", 14);
        lcdText41(frame.rows[1], "<  TRIGGER  >", 14);
      }
    } else if (state.menu == Menu41::Cheats) {
      static const char* labels[] = {"Invincible", "Infinite ammo", "Rapid fire", "Apply cheats",
                                     "Back"};
      lcdText41(frame.rows[0], labels[state.selection < 5 ? state.selection : 4], 14);
      lcdText41(
          frame.rows[1],
          state.selection < 3 ? (state.cheats[state.selection] ? "ON" : "OFF") : "<  TRIGGER  >",
          14);
    }
  } else if (mode == DisplayMode41::Team) {
    lcdText41(frame.rows[0], state.teamTimedOut ? "CONFIRM TEAM" : "CHOOSE TEAM", 14, true);
    snprintf(line, sizeof(line), "< %.7s >", view.teamName);
    lcdText41(frame.rows[1], line, 14, true);
  } else if (view.playing && (view.paused || view.disabled)) {
    lcdText41(frame.rows[0], view.disabled ? "DISABLED" : "PAUSED BY ADMIN", 14);
    if (view.livesMode) {
      char lives[5];
      lcdLives42(view, lives);
      snprintf(line, sizeof(line), "%s %.7s", lives, view.name);
      lcdText41(frame.rows[1], line, 14);
    } else
      lcdText41(frame.rows[1], view.name, 14);
  } else if (mode == DisplayMode41::Ready) {
    lcdText41(frame.rows[0], "READY TO START", 14);
    snprintf(line, sizeof(line), "%.7s-%.6s", view.name, view.teamName);
    lcdText41(frame.rows[1], line, 14, true);
  } else {
    char score[16];
    lcdScore41(view.score, score, sizeof(score), 8);
    if (mode == DisplayMode41::Dead) {
      if (!view.respawns)
        snprintf(line, sizeof(line), "OUT %.7s", view.name);
      else
        snprintf(line, sizeof(line), "RESPAWN %lus",
                 static_cast<unsigned long>(view.actionMs / 1000 + (view.actionMs % 1000 != 0)));
      lcdText41(frame.rows[0], line, 14);
      if (view.livesMode) {
        char lives[5];
        lcdLives42(view, lives);
        snprintf(line, sizeof(line), "%s REMAIN", lives);
      } else
        snprintf(line, sizeof(line), "SCORE %s", score);
      lcdText41(frame.rows[1], line, 14);
    } else {
      char clock[6];
      const uint32_t seconds = view.remainingMs / 1000 + (view.remainingMs % 1000 != 0);
      if (!view.clockKnown)
        strcpy(clock, "--:--");
      else if (view.untimed)
        strcpy(clock, "FREE");
      else if (seconds / 3600 > 9)
        strcpy(clock, "??:??");
      else if (seconds / 60 > 99)
        snprintf(clock, sizeof(clock), "%uh%02u", unsigned(seconds / 3600),
                 unsigned(seconds / 60 % 60));
      else
        snprintf(clock, sizeof(clock), "%02u:%02u", unsigned(seconds / 60 % 100),
                 unsigned(seconds % 60));
      char lives[5];
      lcdLives42(view, lives);
      if (view.livesMode && view.untimed)
        snprintf(line, sizeof(line), "%s %.7s", lives, view.name);
      else
        snprintf(line, sizeof(line), "%s %.7s", clock, view.name);
      lcdText41(frame.rows[0], line, 14);
      if (view.livesMode && view.untimed)
        snprintf(line, sizeof(line), "A%u/%u", unsigned(view.ammo), unsigned(view.capacity));
      else if (view.livesMode)
        snprintf(line, sizeof(line), "%s %u/%u", lives, unsigned(view.ammo),
                 unsigned(view.capacity));
      else
        snprintf(line, sizeof(line), "%u/%u %s", unsigned(view.ammo), unsigned(view.capacity),
                 score);
      lcdText41(frame.rows[1], line, 14);
    }
  }
  frame.rows[0][14] = view.gun == view.main ? 0 : ' ';
  frame.rows[0][15] = view.home ? 1 : ' ';
  frame.rows[1][14] = view.ap ? 2 : ' ';
  frame.rows[1][15] = view.mainLink && view.gun != view.main ? 3 : ' ';
  return frame;
}
inline void lcdGlyph41(LcdBank41 bank, uint8_t index, uint8_t (&glyph)[8]) {
  // Progress and normal icons share the same eight CGRAM slots; reload the whole bank.
  static const uint8_t icons[8][8] = {{4, 21, 14, 31, 14, 21, 4, 0}, {4, 14, 21, 4, 10, 17, 4, 0},
                                      {4, 14, 21, 4, 14, 21, 17, 0}, {0, 27, 27, 4, 27, 27, 0, 0},
                                      {10, 31, 31, 14, 4, 0, 0, 0},  {14, 17, 21, 23, 17, 14, 0, 0},
                                      {4, 14, 31, 4, 4, 4, 0, 0},    {4, 4, 4, 31, 14, 4, 0, 0}};
  memset(glyph, 0, 8);
  if (bank == LcdBank41::Icons) {
    if (index < 8) memcpy(glyph, icons[index], 8);
  } else if (index >= 1 && index <= 5)
    for (uint8_t row = 2; row <= 5; ++row) glyph[row] = uint8_t(31 << (5 - index)) & 31;
}
class LcdDiff41 {
 public:
  // A bank change alters glyph meaning even when the cell's byte did not change.
  bool bankChanged(const LcdFrame41& frame) const { return !valid || previous.bank != frame.bank; }
  bool changed(const LcdFrame41& frame, uint8_t row, uint8_t column) const {
    return row < 2 && column < 16 &&
           (bankChanged(frame) || previous.rows[row][column] != frame.rows[row][column]);
  }
  void remember(const LcdFrame41& frame) {
    previous = frame;
    valid = true;
  }
  void invalidate() { valid = false; }

 private:
  bool valid = false;
  LcdFrame41 previous;
};
}  // namespace lasergame
