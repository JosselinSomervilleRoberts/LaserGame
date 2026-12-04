#pragma once
#include <stdio.h>

#include "display_state.h"
#include "version.h"
#include "lcd_icons.h"
#include "power_policy.h"

namespace lasergame {
enum class LcdBank : uint8_t { Icons, Progress };
struct LcdFrame {
  // These are 16 byte cells, not C strings: custom glyph zero is a valid displayed byte.
  char rows[2][17];
  LcdBank bank = LcdBank::Icons;
  uint8_t spinnerPhase = 0;
  LcdFrame() {
    memset(rows, ' ', sizeof(rows));
    rows[0][16] = rows[1][16] = 0;
  }
};
inline void lcdText(char* line, const char* text, uint8_t width = 16, bool center = false) {
  const size_t length = text ? strlen(text) : 0;
  const size_t count = length < width ? length : width;
  const size_t offset = center ? (width - count) / 2 : 0;
  if (count) memcpy(line + offset, text, count);
}
inline void lcdLiteral(char* line,const char* source,uint8_t width=16,bool center=false){
  char text[17];displayLiteralCopy(text,sizeof(text),source);lcdText(line,text,width,center);
}
inline uint8_t lcdProgress(uint32_t done, uint32_t total) {
  return !total ? 0 : done >= total ? 80 : uint8_t(uint64_t(done) * 80 / total);
}
inline void lcdBar(LcdFrame& frame, const char* title, uint8_t units) {
  frame.bank = LcdBank::Progress;
  lcdText(frame.rows[0], title);
  for (uint8_t cell = 0; cell < 16; ++cell) {
    const uint8_t fill = units > cell * 5 ? uint8_t(units - cell * 5) : 0;
    frame.rows[1][cell] = fill ? char(fill > 5 ? 5 : fill) : ' ';
  }
}
inline LcdFrame formatWakeLcdFrame(const WakeHold& hold,uint32_t now){
  LcdFrame frame;
  if(hold.holding&&!hold.fired)lcdBar(frame,"Wake gun",hold.progress(now));
  else if(hold.fired){
    lcdLiteral(frame.rows[0],LASERGAME_DISPLAY_LITERAL("Wake failed"),16,true);
    lcdLiteral(frame.rows[1],LASERGAME_DISPLAY_LITERAL("Release / retry"),16,true);
  }
  return frame;
}
inline const char* lcdMenuLabel(MenuAction action) {
  switch (action) {
    case MenuAction::Disconnect:
      return LASERGAME_DISPLAY_LITERAL("Disconnect");
    case MenuAction::BecomeMain:
      return LASERGAME_DISPLAY_LITERAL("Become Main");
    case MenuAction::Start:
      return LASERGAME_DISPLAY_LITERAL("Start the game");
    case MenuAction::Stop:
      return LASERGAME_DISPLAY_LITERAL("Stop the game");
    case MenuAction::Rules:
      return LASERGAME_DISPLAY_LITERAL("Rules");
    case MenuAction::Cheats:
      return LASERGAME_DISPLAY_LITERAL("Cheats");
    case MenuAction::Pause:
      return LASERGAME_DISPLAY_LITERAL("Pause game");
    case MenuAction::Resume:
      return LASERGAME_DISPLAY_LITERAL("Resume game");
    case MenuAction::Volume:
      return LASERGAME_DISPLAY_LITERAL("Volume");
    default:
      return LASERGAME_DISPLAY_LITERAL("Exit");
  }
}
inline void lcdScore(int32_t score, char* output, size_t size, size_t available) {
  const int64_t magnitude = score < 0 ? -int64_t(score) : int64_t(score);
  snprintf(output, size, "%c%lld", score < 0 ? '-' : '+', static_cast<long long>(magnitude));
  if (strlen(output) > available)
    snprintf(output, size, "%c%lld%c", score < 0 ? '-' : '+',
             static_cast<long long>(magnitude / (magnitude >= 1000000 ? 1000000 : 1000)),
             magnitude >= 1000000 ? 'M' : 'k');
}
inline void lcdLives(const DisplayView& view, char (&output)[5]) {
  const uint32_t lives = uint32_t(view.respawns) + (view.alive ? 1 : 0);
  if (lives > 255)
    strcpy(output, "L?");
  else
    snprintf(output, sizeof(output), "L%u", unsigned(lives));
}
inline LcdFrame formatLcdFrame(DisplayState& state, const DisplayView& view, uint32_t now) {
  LcdFrame frame;
  char line[32] = {};
  const DisplayMode mode = state.mode(now, view);
  if (mode == DisplayMode::Error) {
    lcdText(frame.rows[0], state.errorCode);
    lcdText(frame.rows[1], state.errorText);
    return frame;
  }
  if (mode == DisplayMode::Transfer) {
    const uint8_t units = lcdProgress(view.transferDone, view.transferTotal);
    snprintf(line, sizeof(line), "%.11s %3u%%", view.transferTitle, unsigned(units * 100 / 80));
    lcdBar(frame, line, units);
    return frame;
  }
  if(mode==DisplayMode::Result){
    const char* title=state.result==RoundResult::Win?LASERGAME_DISPLAY_LITERAL("YOU WIN"):
      state.result==RoundResult::Lose?LASERGAME_DISPLAY_LITERAL("YOU LOSE"):
      state.result==RoundResult::Draw?LASERGAME_DISPLAY_LITERAL("DRAW"):LASERGAME_DISPLAY_LITERAL("GAME OVER");
    lcdLiteral(frame.rows[0],title,16,true);
    lcdLiteral(frame.rows[1],state.result==RoundResult::Pending?LASERGAME_DISPLAY_LITERAL("Checking result"):
      state.result==RoundResult::Unknown?LASERGAME_DISPLAY_LITERAL("Result unknown"):LASERGAME_DISPLAY_LITERAL("Round complete"),16,true);
    return frame;
  }
  if (mode == DisplayMode::Hold) {
    lcdBar(frame, state.holdAction == MenuHoldAction::Team ? "Choose team" : "Menu", state.holdProgress(now));
    return frame;
  }
  if (mode == DisplayMode::Reload && !view.paused && !view.disabled) {
    lcdBar(
        frame, "",
        lcdProgress(view.actionTotalMs > view.actionMs ? view.actionTotalMs - view.actionMs : 0,
                      view.actionTotalMs));
    if (view.livesMode) {
      char lives[5];
      lcdLives(view, lives);
      snprintf(line, sizeof(line), "RELOAD %s", lives);
      lcdText(frame.rows[0], line, 16, true);
    } else
      lcdText(frame.rows[0], "RELOADING", 16, true);
    return frame;
  }
  if (mode == DisplayMode::Boot) {
    snprintf(line, sizeof(line), "PLAYER %u  V%s", unsigned(view.gun), kFirmwareVersion);
    lcdText(frame.rows[0], line, 16, true);
    lcdText(frame.rows[1], view.gun == view.main ? "Main Gun" : "Follow Gun", 16, true);
    return frame;
  }
  if (mode == DisplayMode::Blocked) {
    lcdText(frame.rows[0], "BLOCKED", 14);
    lcdText(frame.rows[1], state.faultCode, 14);
  } else if (mode == DisplayMode::Missing) {
    char front[4], back[4];
    if (view.frontId)
      snprintf(front, sizeof(front), "%u", unsigned(view.frontId));
    else
      strcpy(front, "--");
    if (view.backId)
      snprintf(back, sizeof(back), "%u", unsigned(view.backId));
    else
      strcpy(back, "--");
    snprintf(line, sizeof(line), "%s FRONT %s", view.frontOnline ? (view.frontLowPower ? "STBY" : "CONN") : "DECO", front);
    lcdText(frame.rows[0], line, 14);
    snprintf(line, sizeof(line), "%s BACK  %s", view.backOnline ? (view.backLowPower ? "STBY" : "CONN") : "DECO", back);
    lcdText(frame.rows[1], line, 14);
  } else if (mode == DisplayMode::Notice) {
    snprintf(line, sizeof(line), "%s %s",
             state.noticeKilled ? (state.noticeOutgoing ? "KILL" : "KILLED") : "HIT",
             state.noticeSide == 1 ? "FRONT" : "BACK");
    lcdText(frame.rows[0], line, 14, true);
    if (state.noticeOutgoing && !state.noticeFriendly)
      snprintf(line, sizeof(line), "%.7s", view.otherName);
    else
      snprintf(line, sizeof(line), "%s %.7s", state.noticeFriendly ? "ALLY" : "BY", view.otherName);
    lcdText(frame.rows[1], line, 14, true);
  } else if (mode == DisplayMode::Menu) {
    if (state.menu == Menu41::Passcode) {
      lcdText(frame.rows[0], "Become Main", 14);
      for (uint8_t i = 0; i < state.codeLength && i < 14; ++i) frame.rows[1][i] = '*';
      if (state.codeLength > 14) frame.rows[1][13] = '+';
    } else if (state.menu == Menu41::Main) {
      lcdLiteral(frame.rows[0],
                lcdMenuLabel(DisplayState::action(state.selection, view.gun == view.main, view.gameActive, view.gamePaused, view.canPauseGame)), 14);
      lcdText(frame.rows[1], "<  TRIGGER  >", 14);
    } else if (state.menu == Menu41::Rules || state.menu == Menu41::RuleValue) {
      if (state.selection < DisplayState::ruleCount) {
        const RuleField field = ruleField(state.selection);
        displayLiteralCopy(line,sizeof(line),field.name);
        lcdText(frame.rows[0], line, 14);
        char unit[4];displayLiteralCopy(unit,sizeof(unit),field.unit);
        snprintf(line, sizeof(line), "%ld %s", static_cast<long>(state.rules[state.selection]),
                 unit);
        lcdText(frame.rows[1], line, 14, state.menu == Menu41::RuleValue);
      } else {
        lcdText(frame.rows[0],
                  state.selection == DisplayState::ruleCount ? "Save rules" : "Back", 14);
        lcdText(frame.rows[1], "<  TRIGGER  >", 14);
      }
    } else if (state.menu == Menu41::Volume) {
      snprintf(line, sizeof(line), "VOLUME %u/30", unsigned(state.volumeDraft));
      lcdText(frame.rows[0], line, 14, true);
      lcdText(frame.rows[1], state.volumeDraft ? "< TRIGGER SAVE >" : "MUTED - SAVE", 14, true);
    } else if (state.menu == Menu41::Cheats) {
      const char* label=state.selection==0?LASERGAME_DISPLAY_LITERAL("Invincible"):
        state.selection==1?LASERGAME_DISPLAY_LITERAL("Infinite ammo"):
        state.selection==2?LASERGAME_DISPLAY_LITERAL("Rapid fire"):
        state.selection==3?LASERGAME_DISPLAY_LITERAL("Apply cheats"):LASERGAME_DISPLAY_LITERAL("Back");
      lcdLiteral(frame.rows[0],label,14);
      lcdText(
          frame.rows[1],
          state.selection < 3 ? (state.cheats[state.selection] ? "ON" : "OFF") : "<  TRIGGER  >",
          14);
    }
  } else if (mode == DisplayMode::Team) {
    lcdText(frame.rows[0], state.teamTimedOut ? "CONFIRM TEAM" : "CHOOSE TEAM", 14, true);
    snprintf(line, sizeof(line), "< %.7s >", view.teamName);
    lcdText(frame.rows[1], line, 14, true);
  } else if (view.playing && (view.paused || view.disabled)) {
    lcdText(frame.rows[0], view.disabled ? "DISABLED" : "PAUSED BY ADMIN", 14);
    if (view.livesMode) {
      char lives[5];
      lcdLives(view, lives);
      snprintf(line, sizeof(line), "%s %.7s", lives, view.name);
      lcdText(frame.rows[1], line, 14);
    } else
      lcdText(frame.rows[1], view.name, 14);
  } else if (mode == DisplayMode::Ready) {
    snprintf(line,sizeof(line),view.readyPlayers<10?"%u player ready":"%u players rdy",unsigned(view.readyPlayers));
    lcdText(frame.rows[0],line,14);
    snprintf(line, sizeof(line), "%.7s-%.6s", view.name, view.teamName);
    lcdText(frame.rows[1], line, 14, true);
  } else {
    char score[16];
    lcdScore(view.score, score, sizeof(score), 8);
    if (mode == DisplayMode::Dead) {
      if (view.livesMode && !view.respawns)
        snprintf(line, sizeof(line), "OUT %.7s", view.name);
      else
        snprintf(line, sizeof(line), "RESPAWN %lus",
                 static_cast<unsigned long>(view.actionMs / 1000 + (view.actionMs % 1000 != 0)));
      lcdText(frame.rows[0], line, 14);
      if (view.livesMode) {
        char lives[5];
        lcdLives(view, lives);
        snprintf(line, sizeof(line), "%s REMAIN", lives);
      } else
        snprintf(line, sizeof(line), "SCORE %s", score);
      lcdText(frame.rows[1], line, 14);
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
      lcdLives(view, lives);
      if (view.livesMode && view.untimed)
        snprintf(line, sizeof(line), "%s %.7s", lives, view.name);
      else
        snprintf(line, sizeof(line), "%s %.7s", clock, view.name);
      lcdText(frame.rows[0], line, 14);
      if (view.livesMode && view.untimed)
        snprintf(line, sizeof(line), "A%u/%u", unsigned(view.ammo), unsigned(view.capacity));
      else if (view.livesMode)
        snprintf(line, sizeof(line), "%s %u/%u", lives, unsigned(view.ammo),
                 unsigned(view.capacity));
      else
        snprintf(line, sizeof(line), "%u/%u %s", unsigned(view.ammo), unsigned(view.capacity),
                 score);
      lcdText(frame.rows[1], line, 14);
    }
  }
  frame.rows[0][14] = view.gun == view.main ? 0 : view.mainLink ? 3 : 4;
  frame.rows[0][15] = view.home ? 1 : ' ';
  frame.rows[1][14] = view.gameActive ? 5 : 6;
  frame.rows[1][15] = view.ap ? 2 : ' ';
  frame.spinnerPhase = view.gameActive && !view.gamePaused ? uint8_t((now/250)%4) : 0;
  return frame;
}
inline void lcdGlyph(LcdBank bank, uint8_t index, uint8_t (&glyph)[8], uint8_t phase=0) {
  // Progress and normal icons share the same eight CGRAM slots; reload the whole bank.
  memset(glyph, 0, 8);
  if (bank == LcdBank::Icons) {
    const uint8_t* source=index==5?kLcdWheel[phase%4]:index<7?kLcdIcons[index]:nullptr;
    if(source){
#ifdef ARDUINO
      memcpy_P(glyph,source,8);
#else
      memcpy(glyph,source,8);
#endif
    }
  } else if (index >= 1 && index <= 5)
    for (uint8_t row = 2; row <= 5; ++row) glyph[row] = uint8_t(31 << (5 - index)) & 31;
}
class LcdDiff {
 public:
  // A bank change alters glyph meaning even when the cell's byte did not change.
  bool bankChanged(const LcdFrame& frame) const { return !valid || previous.bank != frame.bank; }
  bool spinnerChanged(const LcdFrame& frame) const { return frame.bank==LcdBank::Icons&&(!valid||previous.spinnerPhase!=frame.spinnerPhase); }
  bool changed(const LcdFrame& frame, uint8_t row, uint8_t column) const {
    return row < 2 && column < 16 &&
           (bankChanged(frame) || previous.rows[row][column] != frame.rows[row][column]);
  }
  void remember(const LcdFrame& frame) {
    previous = frame;
    valid = true;
  }
  void invalidate() { valid = false; }

 private:
  bool valid = false;
  LcdFrame previous;
};
}  // namespace lasergame
