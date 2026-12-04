#pragma once
#include <stdint.h>
#include <string.h>
#include "protocol.h"
#if defined(ESP8266) || defined(ARDUINO_ARCH_ESP8266)
#include <pgmspace.h>
#define LASERGAME_DISPLAY_LITERAL(value) PSTR(value)
#else
#define LASERGAME_DISPLAY_LITERAL(value) value
#endif

namespace lasergame {
inline void displayLiteralCopy(char* output,size_t size,const char* source){
  if(!size)return;
  if(!source){output[0]=0;return;}
#if defined(ESP8266) || defined(ARDUINO_ARCH_ESP8266)
  strncpy_P(output,source,size-1);
#else
  strncpy(output,source,size-1);
#endif
  output[size-1]=0;
}
enum class Menu41 : uint8_t { Closed, Main, Passcode, Rules, RuleValue, Cheats, Team, Volume };
enum class RoundResult:uint8_t { None, Pending, Win, Lose, Draw, Unknown };
enum class DisplayMode : uint8_t {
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
  Dead,
  Result
};
enum class MenuAction : uint8_t {
  None,
  Disconnect,
  BecomeMain,
  Start,
  Stop,
  Rules,
  Cheats,
  Pause,
  Resume,
  Volume,
  Exit
};
enum class MenuHoldAction : uint8_t { None, Main, Team };
struct RuleField {
  const char* name;
  int32_t minimum, maximum, step;
  const char* unit;
};
inline RuleField ruleField(uint8_t field) {
  switch (field) {
    case 0:
      return {LASERGAME_DISPLAY_LITERAL("Respawn"), 0, 600000, 1000, LASERGAME_DISPLAY_LITERAL("ms")};
    case 1:
      return {LASERGAME_DISPLAY_LITERAL("Reload"), 100, 60000, 100, LASERGAME_DISPLAY_LITERAL("ms")};
    case 2:
      return {LASERGAME_DISPLAY_LITERAL("Shot interval"), 80, 5000, 20, LASERGAME_DISPLAY_LITERAL("ms")};
    case 3:
      return {LASERGAME_DISPLAY_LITERAL("Magazine"), 1, 99, 1, LASERGAME_DISPLAY_LITERAL("")};
    case 4:
      return {LASERGAME_DISPLAY_LITERAL("Mode"), 0, 1, 1, LASERGAME_DISPLAY_LITERAL("")};
    case 5:
      return {LASERGAME_DISPLAY_LITERAL("Lives / respawns"), 0, 255, 1, LASERGAME_DISPLAY_LITERAL("")};
    case 6:
      return {LASERGAME_DISPLAY_LITERAL("Unlimited ammo"), 0, 1, 1, LASERGAME_DISPLAY_LITERAL("")};
    case 7:
      return {LASERGAME_DISPLAY_LITERAL("Round duration"), 0, 255, 1, LASERGAME_DISPLAY_LITERAL("min")};
    case 8:
      return {LASERGAME_DISPLAY_LITERAL("Target lights"), 0, 1, 1, LASERGAME_DISPLAY_LITERAL("")};
    case 9:
      return {LASERGAME_DISPLAY_LITERAL("Friendly fire"), 0, 1, 1, LASERGAME_DISPLAY_LITERAL("")};
    case 10:
      return {LASERGAME_DISPLAY_LITERAL("Death front"), -32768, 32767, 10, LASERGAME_DISPLAY_LITERAL("pts")};
    case 11:
      return {LASERGAME_DISPLAY_LITERAL("Death back"), -32768, 32767, 10, LASERGAME_DISPLAY_LITERAL("pts")};
    case 12:
      return {LASERGAME_DISPLAY_LITERAL("Kill front"), -32768, 32767, 10, LASERGAME_DISPLAY_LITERAL("pts")};
    case 13:
      return {LASERGAME_DISPLAY_LITERAL("Kill back"), -32768, 32767, 10, LASERGAME_DISPLAY_LITERAL("pts")};
    case 14:
      return {LASERGAME_DISPLAY_LITERAL("Hold to fire"), 0, 1, 1, LASERGAME_DISPLAY_LITERAL("")};
    case 15:
      return {LASERGAME_DISPLAY_LITERAL("Shot sound off"), 0, 1, 1, LASERGAME_DISPLAY_LITERAL("")};
    case 16:
      return {LASERGAME_DISPLAY_LITERAL("Confirm off"), 0, 1, 1, LASERGAME_DISPLAY_LITERAL("")};
    case 17:
      return {LASERGAME_DISPLAY_LITERAL("Unsafe IR"), 0, 1, 1, LASERGAME_DISPLAY_LITERAL("")};
    case 18:
      return {LASERGAME_DISPLAY_LITERAL("IR decoder"), 0, 3, 1, LASERGAME_DISPLAY_LITERAL("")};
    default:
      return {LASERGAME_DISPLAY_LITERAL(""), 0, 0, 0, LASERGAME_DISPLAY_LITERAL("")};
  }
}
struct DisplayView {
  uint8_t gun = 1, main = 1, team = 0, frontId = 0, backId = 0, ammo = 0, capacity = 40;
  uint8_t readyPlayers = 0;
  uint16_t respawns = 0;
  const char* name = "PLAYER";
  const char* teamName = "PINK";
  const char* otherName = "UNKNOWN";
  bool front = false, back = false;
  bool frontOnline = false, backOnline = false; // Link display is independent of final kit readiness.
  bool frontLowPower = false, backLowPower = false;
  bool playing = false, alive = true, clockKnown = false, untimed = false, reloading = false,
       livesMode = false;
  bool gameActive = false, gamePaused = false;
  bool canPauseGame = true;
  bool home = false, ap = false, mainLink = false, transfer = false, paused = false,
       disabled = false;
  uint32_t remainingMs = 0, actionMs = 0, actionTotalMs = 0, transferDone = 0, transferTotal = 0;
  const char* transferTitle = "Updating";
  int32_t score = 0;
};
// Main-loop presentation state. Rule/team drafts never change persisted game settings.
class DisplayState {
 public:
  static const uint8_t ruleCount = 19;
  Menu41 menu = Menu41::Closed;
  uint8_t selection = 0, teamDraft = 0, codeLength = 0, volumeDraft = 22;
  uint8_t teamSaved = 0;
  uint8_t code[16] = {};
  int32_t rules[ruleCount] = {};
  int32_t ruleBeforeEdit = 0;
  bool cheats[3] = {}, teamRequired = false, teamTimedOut = false;
  bool teamReopened = false, teamPending = false;
  bool holdActive = false, holdFired = false, unsafeFault = false;
  MenuHoldAction holdAction = MenuHoldAction::None;
  bool menuContextKnown=false,menuActive=false,menuPaused=false,menuCanPause=true;
  bool noticeOutgoing = false, noticeKilled = false, noticeFriendly = false;
  uint8_t noticeSide = 0, noticeOther = 0;
  char errorCode[17] = {}, errorText[17] = {};
  char faultCode[17] = {}, faultText[17] = {};
  RoundResult result=RoundResult::None;
  uint32_t resultAt=0;
  void beginResult(uint32_t now){result=RoundResult::Pending;resultAt=now;noticeActive=false;if(!unsafeFault)errorActive=false;closeMenu();}
  bool resolveResult(RoundResult value,uint32_t now){
    if(result!=RoundResult::Pending||value==RoundResult::None||value==RoundResult::Pending)return false;
    result=value;resultAt=now;return true;
  }
  void clearResult(){result=RoundResult::None;}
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
    if ((side != 1 && side != 2) || other > kPlayers || (outgoing && other < 1)) return;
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
  MenuHoldAction menuHold(bool blue, bool red, bool black, bool teamAvailable, uint32_t now) {
    // A completed hold consumes its buttons until release, even after opening a menu.
    if (holdFired && (blue || red || black)) return MenuHoldAction::None;
    const auto requested = blue && (red != black) ? MenuHoldAction::Main :
      teamAvailable && black && !blue && !red ? MenuHoldAction::Team : MenuHoldAction::None;
    if (requested != holdAction) hold(false, now); // Changing chord restarts its loading bar.
    holdAction = requested;
    return hold(requested != MenuHoldAction::None, now) ? requested : MenuHoldAction::None;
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
  void requestTeam(uint8_t saved, uint32_t now, bool reopened = false) {
    teamRequired = true;
    teamTimedOut = false;
    teamReopened = reopened;
    teamPending = false;
    teamDraft = teamSaved = saved < kTeams ? saved : 0;
    menu = Menu41::Team;
    selection = teamDraft;
    touch(now);
  }
  void confirmTeam() {
    teamRequired = teamTimedOut = false;
    teamReopened = teamPending = false;
    closeMenu();
  }
  bool teamApplied(bool confirmed, uint8_t applied) const {
    return confirmed && teamRequired && (!teamReopened || (teamPending && applied == teamDraft));
  }
  bool openRules(const int32_t* values, uint32_t now) {
    if (!values) return false;
    for (uint8_t i = 0; i < ruleCount; ++i)
      if (values[i] < ruleField(i).minimum || values[i] > ruleField(i).maximum) return false;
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
    menuContextKnown=false;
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
  void openVolume(uint8_t value, uint32_t now) {
    volumeDraft = value <= 30 ? value : 22;
    menu = Menu41::Volume;
    touch(now);
  }
  void editVolume(int8_t direction, uint32_t now) {
    if (menu != Menu41::Volume) return;
    if (direction > 0 && volumeDraft < 30) ++volumeDraft;
    if (direction < 0 && volumeDraft > 0) --volumeDraft;
    touch(now);
  }
  static uint8_t menuCount(bool main,bool active=false,bool canPause=true) { return main ? (active&&canPause?7:6) : 4; }
  static MenuAction action(uint8_t item,bool main,bool active=false,bool paused=false,bool canPause=true) {
    if(!main)return item==0?MenuAction::Disconnect:item==1?MenuAction::BecomeMain:item==2?MenuAction::Volume:MenuAction::Exit;
    if(item==0)return MenuAction::Disconnect;
    if(item==1)return active?MenuAction::Stop:MenuAction::Start;
    if(item==2)return MenuAction::Rules;
    if(item==3)return MenuAction::Cheats;
    if(active&&canPause&&item==4)return paused?MenuAction::Resume:MenuAction::Pause;
    if(item==(active&&canPause?5:4))return MenuAction::Volume;
    return MenuAction::Exit;
  }
  bool syncMainMenu(bool active,bool paused,bool canPause=true){
    if(menu!=Menu41::Main){menuContextKnown=false;return true;}
    if(menuContextKnown&&(menuActive!=active||menuPaused!=paused||menuCanPause!=canPause)){closeMenu();return false;}
    menuContextKnown=true;menuActive=active;menuPaused=paused;menuCanPause=canPause;return true;
  }
  bool ruleAvailable(uint8_t field,bool active) const {
    if(field>=ruleCount)return true;
    if(field==4)return !active;
    if(field==5||field==17)return rules[4]==1;
    if(field==7||(field>=10&&field<=13))return rules[4]==0;
    if(field==1||field==3)return !rules[6];
    if(field==9||field==16)return !rules[17]||rules[4]!=1;
    return true;
  }
  void browseRules(int8_t direction,bool active,uint32_t now){
    do{browse(direction,ruleCount+2,now);}while(!ruleAvailable(selection,active));
  }
  void browse(int8_t direction, uint8_t count, uint32_t now) {
    if (!count) return;
    selection = uint8_t((int(selection) + count + (direction > 0 ? 1 : -1)) % count);
    if (menu == Menu41::Team) teamDraft = selection;
    touch(now);
  }
  void editRule(int8_t direction, uint32_t now) {
    if (menu != Menu41::RuleValue || selection >= ruleCount) return;
    const RuleField field = ruleField(selection);
    int32_t next = rules[selection] + (direction > 0 ? field.step : -field.step);
    rules[selection] = next < field.minimum   ? field.minimum
                       : next > field.maximum ? field.maximum
                                              : next;
    touch(now);
  }
  void tick(uint32_t now) {
    if(result!=RoundResult::None&&result!=RoundResult::Pending&&elapsed(now,resultAt,10000))clearResult();
    if (errorActive && uint32_t(now - errorAt) >= 5000) errorActive = false;
    if (noticeActive && uint32_t(now - noticeAt) >= 3000) noticeActive = false;
    if (bootActive && uint32_t(now - bootAt) >= 2000) bootActive = false;
    if (menu != Menu41::Closed &&
        (uint32_t(now - lastInput) >= 30000 ||
         (menu == Menu41::Passcode && uint32_t(now - passcodeAt) >= 30000))) {
      if (menu == Menu41::Team) {
        teamTimedOut = true;
        teamDraft = teamSaved;
        teamPending = false;
      }
      closeMenu();
    }
  }
  bool blocksActions(uint32_t now) {
    tick(now);
    return unsafeFault || errorActive || holdActive || menu != Menu41::Closed || bootActive ||
           teamRequired;
  }
  DisplayMode mode(uint32_t now, const DisplayView& view) {
    tick(now);
    if (errorActive) return DisplayMode::Error;
    if (unsafeFault) return DisplayMode::Blocked;
    if (view.transfer) return DisplayMode::Transfer;
    if (holdActive) return DisplayMode::Hold;
    if (menu != Menu41::Closed && menu != Menu41::Team) return DisplayMode::Menu;
    if(result!=RoundResult::None&&!view.playing)return DisplayMode::Result;
    // Let the two-second identity splash show while the saved kit initially reconnects.
    if ((!view.front || !view.back || view.frontLowPower || view.backLowPower) && !bootActive) return DisplayMode::Missing;
    if (noticeActive) return DisplayMode::Notice;
    if (view.playing && view.alive && view.reloading) return DisplayMode::Reload;
    if (bootActive) return DisplayMode::Boot;
    if (menu == Menu41::Team || teamRequired) return DisplayMode::Team;
    if (!view.playing) return DisplayMode::Ready;
    return view.alive ? DisplayMode::Live : DisplayMode::Dead;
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
