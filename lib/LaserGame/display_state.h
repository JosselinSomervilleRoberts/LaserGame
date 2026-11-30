#pragma once
#include <stdint.h>
#include <string.h>

namespace lasergame {
enum class Menu41 : uint8_t { Closed, Main, Passcode, Rules, RuleValue, Cheats, Team };
enum class DisplayMode41 : uint8_t {
  Error,
  Transfer,
  Blocked,
  Hold,
  Menu,
  Missing,
  Notice,
  Reload,
  Boot,
  Team,
  Ready,
  Live,
  Dead
};
enum class MenuAction41 : uint8_t {
  None,
  Disconnect,
  BecomeMain,
  Start,
  Stop,
  Rules,
  Cheats,
  Pause,
  Resume,
  Exit
};
struct RuleField41 {
  const char* name;
  int32_t minimum, maximum, step;
  const char* unit;
};
inline RuleField41 ruleField41(uint8_t field) {
  switch (field) {
    case 0:
      return {"Respawn", 0, 600000, 1000, "ms"};
    case 1:
      return {"Reload", 100, 60000, 100, "ms"};
    case 2:
      return {"Shot interval", 120, 5000, 20, "ms"};
    case 3:
      return {"Magazine", 1, 99, 1, ""};
    case 4:
      return {"Mode", 0, 1, 1, ""};
    case 5:
      return {"Lives / respawns", 0, 255, 1, ""};
    case 6:
      return {"Unlimited ammo", 0, 1, 1, ""};
    case 7:
      return {"Round duration", 0, 255, 1, "min"};
    case 8:
      return {"Target lights", 0, 1, 1, ""};
    case 9:
      return {"Friendly fire", 0, 1, 1, ""};
    case 10:
      return {"Death front", -32768, 32767, 10, "pts"};
    case 11:
      return {"Death back", -32768, 32767, 10, "pts"};
    case 12:
      return {"Kill front", -32768, 32767, 10, "pts"};
    case 13:
      return {"Kill back", -32768, 32767, 10, "pts"};
    case 14:
      return {"Hold to fire", 0, 1, 1, ""};
    case 15:
      return {"Shot sound off", 0, 1, 1, ""};
    case 16:
      return {"Confirm off", 0, 1, 1, ""};
    default:
      return {"", 0, 0, 0, ""};
  }
}
struct DisplayView41 {
  uint8_t gun = 1, main = 1, team = 0, frontId = 0, backId = 0, ammo = 0, capacity = 40;
  uint16_t respawns = 0;
  const char* name = "PLAYER";
  const char* teamName = "PINK";
  const char* otherName = "UNKNOWN";
  bool front = false, back = false;
  bool playing = false, alive = true, clockKnown = false, untimed = false, reloading = false,
       livesMode = false;
  bool home = false, ap = false, mainLink = false, transfer = false, paused = false,
       disabled = false;
  uint32_t remainingMs = 0, actionMs = 0, actionTotalMs = 0, transferDone = 0, transferTotal = 0;
  const char* transferTitle = "Updating";
  int32_t score = 0;
};
// Main-loop presentation state. Rule/team drafts never change persisted game settings.
class DisplayState41 {
 public:
  static const uint8_t ruleCount = 17;
  Menu41 menu = Menu41::Closed;
  uint8_t selection = 0, teamDraft = 0, codeLength = 0;
  uint8_t teamSaved = 0;
  uint8_t code[16] = {};
  int32_t rules[ruleCount] = {};
  int32_t ruleBeforeEdit = 0;
  bool cheats[3] = {}, teamRequired = false, teamTimedOut = false;
  bool holdActive = false, holdFired = false, unsafeFault = false;
  bool noticeOutgoing = false, noticeKilled = false, noticeFriendly = false;
  uint8_t noticeSide = 0, noticeOther = 0;
  char errorCode[17] = {}, errorText[17] = {};
  char faultCode[17] = {}, faultText[17] = {};
  void boot(uint32_t now) {
    bootActive = true;
    bootAt = now;
  }
  bool error(const char* title, const char* text, uint32_t now, bool unsafe = false) {
    // Dismissing an overlay must not clear the unsafe fault or replace its original label.
    if (unsafe && unsafeFault && !strncmp(faultCode, title ? title : "", 16) &&
        !strncmp(faultText, text ? text : "", 16))
      return false;
    if (errorActive && !strncmp(errorCode, title ? title : "", 16) &&
        !strncmp(errorText, text ? text : "", 16) && !unsafe)
      return false;
    if (unsafe) {
      copy(faultCode, title);
      copy(faultText, text);
      unsafeFault = true;
    }
    copy(errorCode, title);
    copy(errorText, text);
    errorActive = true;
    errorAt = now;
    closeMenu();
    holdActive = holdFired = false;
    return true;
  }
  void clearFault() {
    unsafeFault = false;
    errorActive = false;
    errorCode[0] = errorText[0] = faultCode[0] = faultText[0] = 0;
  }
  void notice(bool outgoing, bool killed, uint8_t side, uint8_t other, bool friendly,
              uint32_t now) {
    if ((side != 1 && side != 2) || other < 1 || other > 9) return;
    noticeOutgoing = outgoing;
    noticeKilled = killed;
    noticeSide = side;
    noticeOther = other;
    noticeFriendly = friendly;
    noticeAt = now;
    noticeActive = true;
  }
  bool hold(bool pressed, uint32_t now) {
    if (!pressed) {
      holdActive = holdFired = false;
      return false;
    }
    if (!holdActive) {
      holdActive = true;
      holdAt = now;
    }
    if (!holdFired && uint32_t(now - holdAt) >= 3000) {
      holdFired = true;
      return true;
    }
    return false;
  }
  uint8_t holdProgress(uint32_t now) const {
    const uint32_t age = uint32_t(now - holdAt);
    return !holdActive ? 0 : holdFired || age >= 3000 ? 80 : uint8_t(age * 80 / 3000);
  }
  void openMenu(uint32_t now) {
    menu = Menu41::Main;
    selection = 0;
    codeLength = 0;
    touch(now);
  }
  void openPasscode(uint32_t now) {
    menu = Menu41::Passcode;
    codeLength = 0;
    memset(code, 0, sizeof(code));
    touch(now);
    passcodeAt = now;
  }
  void requestTeam(uint8_t saved, uint32_t now) {
    teamRequired = true;
    teamTimedOut = false;
    teamDraft = teamSaved = saved <= 7 ? saved : 0;
    menu = Menu41::Team;
    selection = teamDraft;
    touch(now);
  }
  void confirmTeam() {
    teamRequired = teamTimedOut = false;
    closeMenu();
  }
  bool openRules(const int32_t* values, uint32_t now) {
    if (!values) return false;
    for (uint8_t i = 0; i < ruleCount; ++i)
      if (values[i] < ruleField41(i).minimum || values[i] > ruleField41(i).maximum) return false;
    memcpy(rules, values, sizeof(rules));
    menu = Menu41::Rules;
    selection = 0;
    touch(now);
    return true;
  }
  void beginRuleEdit(uint32_t now) {
    if (selection < ruleCount) {
      ruleBeforeEdit = rules[selection];
      menu = Menu41::RuleValue;
      touch(now);
    }
  }
  void finishRuleEdit(bool keep, uint32_t now) {
    if (selection < ruleCount && !keep) rules[selection] = ruleBeforeEdit;
    menu = Menu41::Rules;
    touch(now);
  }
  void openCheats(bool invincible, bool unlimited, bool rapid, uint32_t now) {
    cheats[0] = invincible;
    cheats[1] = unlimited;
    cheats[2] = rapid;
    menu = Menu41::Cheats;
    selection = 0;
    touch(now);
  }
  void closeMenu() {
    menu = Menu41::Closed;
    selection = 0;
    codeLength = 0;
    memset(code, 0, sizeof(code));
  }
  void touch(uint32_t now) { lastInput = now; }
  bool appendCode(uint8_t value, uint32_t now) {
    if (menu != Menu41::Passcode || codeLength >= sizeof(code) ||
        (value != 0 && value != 2 && value != 3))
      return false;
    code[codeLength++] = value;
    touch(now);
    return true;
  }
  bool matches(const uint8_t* expected, size_t length) const {
    return expected && length == codeLength && length <= sizeof(code) &&
           !memcmp(code, expected, length);
  }
  static uint8_t menuCount(bool main) { return main ? 8 : 3; }
  static MenuAction41 action(uint8_t item, bool main) {
    if (!main)
      return item == 0   ? MenuAction41::Disconnect
             : item == 1 ? MenuAction41::BecomeMain
                         : MenuAction41::Exit;
    switch (item) {
      case 0:
        return MenuAction41::Disconnect;
      case 1:
        return MenuAction41::Start;
      case 2:
        return MenuAction41::Stop;
      case 3:
        return MenuAction41::Rules;
      case 4:
        return MenuAction41::Cheats;
      case 5:
        return MenuAction41::Pause;
      case 6:
        return MenuAction41::Resume;
      default:
        return MenuAction41::Exit;
    }
  }
  void browse(int8_t direction, uint8_t count, uint32_t now) {
    if (!count) return;
    selection = uint8_t((int(selection) + count + (direction > 0 ? 1 : -1)) % count);
    if (menu == Menu41::Team) teamDraft = selection;
    touch(now);
  }
  void editRule(int8_t direction, uint32_t now) {
    if (menu != Menu41::RuleValue || selection >= ruleCount) return;
    const RuleField41 field = ruleField41(selection);
    int32_t next = rules[selection] + (direction > 0 ? field.step : -field.step);
    rules[selection] = next < field.minimum   ? field.minimum
                       : next > field.maximum ? field.maximum
                                              : next;
    touch(now);
  }
  void tick(uint32_t now) {
    if (errorActive && uint32_t(now - errorAt) >= 5000) errorActive = false;
    if (noticeActive && uint32_t(now - noticeAt) >= 3000) noticeActive = false;
    if (bootActive && uint32_t(now - bootAt) >= 2000) bootActive = false;
    if (menu != Menu41::Closed &&
        (uint32_t(now - lastInput) >= 30000 ||
         (menu == Menu41::Passcode && uint32_t(now - passcodeAt) >= 30000))) {
      if (menu == Menu41::Team) {
        teamTimedOut = true;
        teamDraft = teamSaved;
      }
      closeMenu();
    }
  }
  bool blocksActions(uint32_t now) {
    tick(now);
    return unsafeFault || errorActive || holdActive || menu != Menu41::Closed || bootActive ||
           teamRequired;
  }
  DisplayMode41 mode(uint32_t now, const DisplayView41& view) {
    tick(now);
    if (errorActive) return DisplayMode41::Error;
    if (unsafeFault) return DisplayMode41::Blocked;
    if (view.transfer) return DisplayMode41::Transfer;
    if (holdActive) return DisplayMode41::Hold;
    if (menu != Menu41::Closed && menu != Menu41::Team) return DisplayMode41::Menu;
    // Let the two-second identity splash show while the saved kit initially reconnects.
    if ((!view.front || !view.back) && !bootActive) return DisplayMode41::Missing;
    if (noticeActive) return DisplayMode41::Notice;
    if (view.playing && view.alive && view.reloading) return DisplayMode41::Reload;
    if (bootActive) return DisplayMode41::Boot;
    if (menu == Menu41::Team || teamRequired) return DisplayMode41::Team;
    if (!view.playing) return DisplayMode41::Ready;
    return view.alive ? DisplayMode41::Live : DisplayMode41::Dead;
  }

 private:
  bool errorActive = false, noticeActive = false, bootActive = false;
  uint32_t errorAt = 0, noticeAt = 0, bootAt = 0, holdAt = 0, lastInput = 0, passcodeAt = 0;
  static void copy(char* output, const char* text) {
    strncpy(output, text ? text : "", 16);
    output[16] = 0;
  }
};
}  // namespace lasergame
