import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

function block(source,marker){const start=source.indexOf(marker);assert.ok(start>=0,marker);let depth=0;for(let end=source.indexOf('{',start);end<source.length;++end){if(source[end]==='{')++depth;if(source[end]==='}'&&!--depth)return source.slice(start,end+1);}assert.fail('Unclosed '+marker);}
test('actual runtime settings/team/extension and packed commands persist before assignment and acknowledgement',()=>{
  const runtime=readFileSync(new URL('../gun/runtime_services.h',import.meta.url),'utf8'),gun=readFileSync(new URL('../gun/gun.ino',import.meta.url),'utf8');
  const setupRuntime=readFileSync(new URL('../gun/runtime_teams.h',import.meta.url),'utf8');
  const globals=runtime.slice(runtime.indexOf('lasergame::SettingsReceiver'),runtime.indexOf('const char* playerName41'));
  const methods=['bool saveArena(','bool setLocalTeam(','bool loadExtension(','void observeSettings(','bool reconcileRuleMode(','void serviceSettings(','bool setVolume(','lasergame::CommandResult handleArenaCommand(','lasergame::CommandResult handleCommand('].map(m=>block(runtime,m)).join('\n');
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});const binary=fileURLToPath(new URL('../.build/test_runtime41',import.meta.url));
  const headers=fileURLToPath(new URL('../lib/LaserGame/',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-I'+headers,'-o',binary,'-'],{input:String.raw`
#include <cassert>
#include <cstring>
#include <vector>
#include <algorithm>
#include "game_profile.h"
#include "score_ledger.h"
#include "settings_wire.h"
#include "main_role.h"
#include "fleet.h"
#include "sound_events.h"
#include "control_wire.h"
#include "kit_control.h"
#include "report_schedule.h"
#include "runtime_state.h"
#include "game_descriptor.h"
#include "team_setup.h"
#include "game_validation.h"
#include "start_job.h"
#include "audio_volume.h"
#include "display_state.h"
#define F(value) value
using namespace lasergame;
using std::min;
namespace lasergame{struct Guard{bool failed=false;};Guard& storageGuard(){static Guard guard;return guard;}struct Received{Mac from;Packet packet;uint8_t extra[12]={};Received()=default;Received(const Mac& m,const Packet& p):from(m),packet(p){}};struct CommandResult{uint16_t status;AckCode code;uint32_t revision;};}
uint32_t now41=10000;uint32_t millis(){return now41;}
bool commitOkay=true;int commits=0,errors=0,applies=0,publishCalls=0;bool lastUnsafe=false;
namespace lasergame{bool commitStorage(){++commits;if(!commitOkay)storageGuard().failed=true;return commitOkay;}}
struct {alignas(4) uint8_t data[1152];void write(size_t index,uint8_t value){data[index]=value;}uint8_t read(size_t index){return data[index];}size_t length(){return 1152;}uint8_t* getDataPtr(){return data;}const uint8_t* getConstDataPtr(){return data;}template<class T>void put(size_t index,const T& value){memcpy(data+index,&value,sizeof(value));}}EEPROM;
struct Result{uint16_t status=202;};
struct Console {
  ArenaSettings arena;GameDescriptor gameDescriptor;StartJob startJob;uint16_t startRejected=0;MainRole role;Fleet fleet;ReportState reporting;LowPowerState lowPowerState;uint16_t lastMatch=99;uint8_t selfId=1;bool profileReady=false;
  SetupState setupState;uint8_t setupMain=0;uint32_t setupGeneration=0;
  bool(*mainChangeBlocked)()=nullptr;bool mainOwnershipReady=true,resultPending=false;unsigned matchRequests=0;
  bool resultsSettling()const{return resultPending;}
  bool updateBusy()const{return false;}
  struct{struct{uint8_t remaining=0;}items[15];}commands;
  int queued=0;Packet lastPacket;
  Console(){role.id=1;role.generation=7;}
  bool queueCommand(uint8_t,Packet packet,uint32_t){++queued;lastPacket=packet;return true;}
  Result requestMatch(const char*,uint16_t=0){++matchRequests;return {};}Result requestPlayer(uint8_t,const char*){return {};}
}fieldConsole;
struct Radio{bool ready=true;std::vector<Packet> sent;bool send(const Mac&,const Packet& packet){sent.push_back(packet);return true;}void broadcast(const Packet& packet){sent.push_back(packet);}void broadcastReport(const RadioReport& report){sent.push_back(report.packet);}}radio;
uint8_t player=1,teamId=0,hue=0;bool admin=true,started=false,equipeChosen=false,needRefreshAll=false;
uint8_t r_nbRespawns=3,r_nbMortsDefinitives=2;uint32_t r_timeRespawn=8000,r_timeGameDuration=20*60000;bool light_on=true,r_friendlyFire=true;
Scores scores;ScoreLedger scoreLedger;EpochClock roundClock;uint16_t noticeRevision[15]={};
RuntimeState gameState;TriggerGate triggerGate;bool vivant=true,invincible=false,munitions_illim=false,rapidFire=false;int munitions=40,respawnsRestants=3;
SetupJournal setupJournal;TeamSetup setupJob;bool policyMigration=false,profileMigration=false,legacyActiveStopped=false,setupFinishedPersist=true;uint32_t lastSetupReport=0,lastIssuedTicket=0;
uint32_t descriptorRequestAt=0;
uint8_t minimumClockEpoch=0;
bool setGlobalAdmin(bool,bool){return true;}bool setPlayerAdmin(uint8_t,uint8_t,uint32_t){return true;}void publishAdmin(){}
SoundTracks soundTracks;SoundEvents soundQueue;
DisplayState display;
ReportSchedule<16> reports;
void publish(const Packet& packet){assert(packet.idMessage>=NamesRevision&&packet.idMessage<=RuleRevision);++publishCalls;}
uint8_t volume=22;
struct {void play(uint8_t){}void playFromMP3Folder(uint8_t){}void volume(uint8_t){}}myDFPlayer;
void applyArenaRuntime(){++applies;}void showError(const char*,const char*,bool unsafe=false){++errors;lastUnsafe=unsafe;}
void sendParametersCibles(){}bool applySoundMap(uint8_t,const uint8_t*){return true;}
bool applyCheats(bool,bool,bool){return commitStorage();}void deconnecter(){}
bool resetGunState(uint8_t,uint32_t){return true;}
AckCode applyGunPower(const Packet&){return AckOk;}
void saveRole(MainRole& role){if(commitStorage())role.dirty=false;}
bool reserveTicket(uint32_t,uint32_t&);
CommandResult assignTeamCommand(const ControlView&);
CommandResult beginFfa(const ControlView&);
${globals}
${block(gun,'void persistScores(')}
${methods}
${setupRuntime.replace('#pragma once','')}
void promote(bool extensionAbsent){const bool importedOwner=admin;${block(gun,'if (extensionAbsent && importedOwner)')}}
void reset(){memset(EEPROM.data,255,sizeof(EEPROM.data));for(uint8_t i=0;i<28;++i)EEPROM.data[201+i]=i+1;scores=Scores();scoreLedger=ScoreLedger();roundClock=EpochClock();gameState=RuntimeState();setupJournal=SetupJournal();setupJob=TeamSetup();policyMigration=profileMigration=legacyActiveStopped=false;setupFinishedPersist=true;fieldConsole=Console();radio=Radio();commits=errors=applies=publishCalls=0;commitOkay=true;lastUnsafe=false;player=1;admin=true;started=equipeChosen=false;teamId=hue=0;storageGuard().failed=false;settingsReady=true;settingsSending=false;settingsPeer=0;settingsReceiver=SettingsReceiver();teamConfirmationPending=false;display=DisplayState();}
ControlView control(uint8_t operation,uint8_t target,uint32_t revision,const uint8_t* payload,size_t size){static uint8_t bytes[148];const size_t count=encodeControl48(bytes,sizeof(bytes),55,operation,target,revision,payload,size,1,7);ControlView view;assert(count&&decodeControl48(bytes,count,view));return view;}
void configure(uint8_t id,uint8_t team){fieldConsole.fleet.receive(gunMac(id),Packet(Telemetry,0x300|(uint32_t(team)<<13)),millis());auto* d=fieldConsole.fleet.find(gunMac(id));d->firmware=408;d->gun().hasAction=true;d->gun().actionAt=millis();d->gun().actionFlags=ActionKnown|ActionTeamConfirmed;d->gun().adminRevision=1;d->gun().teamsRevision=fieldConsole.arena.teamsRevision();d->mainPlayer=1;d->mainGeneration=7;d->capabilitiesAt=millis();d->onlineSince=millis()-2000;}
int main(){
  uint8_t ffa[17];memset(ffa,255,sizeof(ffa));profileWrite16(ffa,3);ffa[2]=0;ffa[3]=1;
  reset();configure(1,0);configure(2,1);auto configuredResult=handleCommand(control(FreeForAll,0,1,ffa,17));assert(configuredResult.status==200&&commits==0&&!setupJob.state.busy&&setupJob.state.requestId==55);
  reset();configure(1,0);configure(2,0);fieldConsole.fleet.find(gunMac(2))->statusAt=millis()-4000;configuredResult=handleCommand(control(FreeForAll,0,1,ffa,17));assert(configuredResult.status==409&&configuredResult.code==AckUnavailable&&commits==0&&radio.sent.empty());
  reset();configure(1,0);configure(2,0);configuredResult=handleCommand(control(FreeForAll,0,1,ffa,17));assert(configuredResult.status==202&&commits==1&&setupJournal.phase==1&&setupJob.state.mask==2);
  auto blockedName=handleCommand(control(AssignTeam,1,1,ffa+3,1));assert(blockedName.code==AckBusy);
  serviceSetup(millis());auto sent=std::find_if(radio.sent.begin(),radio.sent.end(),[](const Packet& p){return p.idMessage==TeamAssign;});assert(sent!=radio.sent.end()&&sent->value==((2u<<8)|129)&&sent->term==7&&sent->session()==0);
  Packet applied(TeamAck,(2u<<8)|129);applied.term=7;assert(!setupJob.acknowledge(gunMac(1),applied,millis()));assert(setupJob.acknowledge(gunMac(2),applied,millis()));serviceSetup(millis());assert(!setupJob.state.failed&&!setupJob.state.busy&&!setupJob.state.mask&&setupJournal.phase==2&&commits==2);
  reset();configure(1,0);configure(2,0);configuredResult=handleCommand(control(FreeForAll,0,1,ffa,17));assert(configuredResult.status==202);fieldConsole.role.generation=8;serviceSetup(millis());assert(setupJob.state.failed&&setupJob.state.errorCode==SetupChanged&&setupJob.state.mask==2&&setupJournal.phase==3);
  reset();ArenaSettings changed=fieldConsole.arena;assert(changed.setPlayerName(2,"OSCAR"));commitOkay=false;
  assert(!saveArena(changed)&&!strcmp(fieldConsole.arena.playerName(2),"PAM")&&applies==0&&lastUnsafe&&commits==1&&publishCalls==0);
  reset();commitOkay=false;assert(!setLocalTeam(3,true)&&teamId==0&&!equipeChosen&&lastUnsafe);commitOkay=true;assert(setLocalTeam(3,true)&&teamId==3&&equipeChosen&&EEPROM.data[624]==1);
  const int stable=commits;assert(setLocalTeam(3,true)&&commits==stable);
  reset();scores.reset(5);scoreLedger.reset(5);scores.died(2,false);assert(scoreLedger.death(1,fieldConsole.arena.rules()));
  started=true;munitions=13;respawnsRestants=2;roundClock.start(60000,millis());
  const auto beforeClock=roundClock.left(millis());const auto beforePoints=scoreLedger.points();const auto beforeDeaths=scores.deaths;
  assert(setLocalTeam(4,true)&&teamId==4&&started&&munitions==13&&respawnsRestants==2);
  assert(roundClock.left(millis())==beforeClock&&roundClock.epoch==1&&scoreLedger.points()==beforePoints&&scores.deaths==beforeDeaths&&scores.match==5);
  reset();started=true;scores.reset(5);fieldConsole.fleet.receive(gunMac(1),Packet(Telemetry,0x300|(1u<<10)|(1u<<11)).inSession(5),millis());
  auto* configured=fieldConsole.fleet.find(gunMac(1));configured->firmware=408;configured->gun().hasAction=true;configured->gun().actionAt=millis();configured->gun().adminRevision=1;configured->mainPlayer=1;configured->mainGeneration=7;configured->capabilitiesAt=millis();
  const uint8_t newTeam=3;auto teamResult=handleCommand(control(AssignTeam,1,1,&newTeam,1));
  assert(teamResult.status==202&&fieldConsole.lastPacket.idMessage==TeamAssign&&fieldConsole.lastPacket.session()==5&&commits==1&&teamId==0&&teamResult.revision==2);
  teamResult=handleCommand(control(AssignTeam,1,2,&newTeam,1));assert(teamResult.status==409&&teamResult.code==AckConflict);
  reset();assert(loadExtension()&&scoreLedger.match()==0&&commits==0);assert(fieldConsole.arena.rules().lives==3&&fieldConsole.arena.namesRevision()==1);for(uint8_t i=0;i<28;++i)assert(EEPROM.data[201+i]==i+1);
  promote(true);assert(commits==1&&fieldConsole.arena.namesRevision()==2&&fieldConsole.arena.teamsRevision()==2&&fieldConsole.arena.rulesRevision()==2);
  reset();const uint8_t name[8]={'O','S','C','A','R',0,0,0};commitOkay=false;auto result=handleCommand(control(RenamePlayer,2,1,name,8));assert(result.status==500&&result.code==AckStorage&&!strcmp(fieldConsole.arena.playerName(2),"PAM"));
  reset();result=handleCommand(control(RenamePlayer,2,1,name,8));assert(result.status==200&&result.revision==2&&!strcmp(fieldConsole.arena.playerName(2),"OSCAR"));int before=commits;result=handleCommand(control(RenamePlayer,2,1,name,8));assert(result.status==409&&result.code==AckConflict&&commits==before);
  reset();fieldConsole.resultPending=true;const uint8_t startAgain[]={1,0,0};const auto unchangedResult=EEPROM;
  result=handleCommand(control(MatchAction,0,0,startAgain,3));
  assert(result.status==409&&result.code==AckBusy&&!result.revision&&!commits&&!fieldConsole.matchRequests&&fieldConsole.resultPending);
  assert(!memcmp(EEPROM.data,unchangedResult.data,sizeof(EEPROM.data)));
  fieldConsole.resultPending=false;result=handleCommand(control(MatchAction,0,0,startAgain,3));assert(result.status==202&&fieldConsole.matchRequests==1);
  reset();uint8_t bad[8];memset(bad,'A',8);result=handleCommand(control(RenamePlayer,2,1,bad,8));assert(result.status==400&&commits==0);
  reset();player=2;result=handleCommand(control(RenamePlayer,2,1,name,8));assert(result.code==AckNotMain&&commits==0);
  reset();GameRules next;next.ammoMax=99;next.lives=9;next.killBack=400;uint8_t rules[32];encodeRules(rules,next);result=handleCommand(control(EditRules,0,1,rules,32));assert(result.status==200&&fieldConsole.arena.rules().lives==9&&fieldConsole.arena.rulesRevision()==2);
  reset();EEPROM.data[231]=0;auto nameOnly=fieldConsole.arena;assert(nameOnly.setPlayerName(2,"OSCAR")&&saveArena(nameOnly)&&EEPROM.data[231]==0);
  auto lights=fieldConsole.arena;GameRules dark=lights.rules();dark.flags&=~RuleLights;assert(lights.setRules(dark)&&saveArena(lights)&&EEPROM.data[231]==0); // Profile edits preserve explicit local override.
  for(bool success:{false,true}){
    reset();commitOkay=success;ArenaSettings update;assert(update.setPlayerName(2,"OSCAR"));SettingsSender sender;assert(sender.begin(NamesDataset,update,7,10000));
    for(uint32_t tick=10000;tick<10500;++tick){Packet packet;if(sender.next(tick,packet))observeSettings({gunMac(1),packet},tick);}
    assert(!success?radio.sent.empty():radio.sent.size()==1);assert(!strcmp(fieldConsole.arena.playerName(2),success?"OSCAR":"PAM"));
    if(success){const int count=commits;for(uint32_t tick=10500;tick<11000;++tick){Packet packet;if(sender.next(tick,packet))observeSettings({gunMac(1),packet},tick);}assert(commits==count);}
  }
  reset();settingsMain=settingsTerm=0;for(uint32_t tick=10000;tick<14000;tick+=100)serviceSettings(tick);assert(commits==0); // Heartbeats and empty sync never write storage.
  reset();equipeChosen=true;teamId=2;display.requestTeam(2,10000,true);display.teamDraft=3;display.teamPending=true;
  teamConfirmationPending=true;teamConfirmationTeam=3;teamConfirmationAt=10000;
  serviceSettings(10001);assert(teamConfirmationPending&&display.teamPending&&commits==0&&errors==0);
  teamId=3;serviceSettings(10002);assert(!teamConfirmationPending&&commits==0&&errors==0);
  reset();equipeChosen=true;teamId=2;display.teamPending=true;teamConfirmationPending=true;teamConfirmationTeam=3;teamConfirmationAt=10000;
  serviceSettings(13000);assert(!teamConfirmationPending&&!display.teamPending&&errors==1&&commits==0);
  for(bool known:{false,true}){
    reset();GameDescriptor terminal;terminal.id=(uint64_t(1)<<56)|(uint64_t(7)<<24)|5;terminal.match=7;terminal.participants=3;terminal.ended=true;
    const uint32_t proof=mainHandoffProof(known?terminal:GameDescriptor(),fieldConsole.arena);
    fieldConsole.gameDescriptor=terminal;player=2;admin=false;
    const auto result=handleCommand(control(SelectMain,2,proof,nullptr,0));assert(result.status==200&&result.revision==8&&fieldConsole.role.id==2&&fieldConsole.role.generation==8&&commits==1&&fieldConsole.gameDescriptor.same(terminal)&&fieldConsole.gameDescriptor.ended);
  }
  reset();player=2;fieldConsole.mainChangeBlocked=[](){return true;};const auto pinnedRole=fieldConsole.role;
  auto fenced=handleCommand(control(SelectMain,2,mainHandoffProof(GameDescriptor(),fieldConsole.arena),nullptr,0));assert(fenced.status==409&&fenced.code==AckBusy&&commits==0&&fieldConsole.role.id==pinnedRole.id&&fieldConsole.role.generation==pinnedRole.generation&&radio.sent.empty());
  reset();const uint32_t emptyProof=mainHandoffProof(GameDescriptor(),fieldConsole.arena);const auto unmodified=EEPROM;
  fieldConsole.lowPowerState.on=true;auto noop=handleCommand(control(SelectMain,1,emptyProof,nullptr,0));
  assert(noop.status==200&&noop.revision==7&&commits==0&&fieldConsole.role.explicitClaim&&!fieldConsole.role.dirty&&fieldConsole.lowPowerState.on);
  assert(!memcmp(unmodified.data,EEPROM.data,sizeof(EEPROM.data)));
  for(unsigned blocked=0;blocked<3;++blocked){reset();
    if(blocked==0)fieldConsole.mainOwnershipReady=false;
    if(blocked==1)fieldConsole.role.dirty=true;
    if(blocked==2)fieldConsole.mainChangeBlocked=[](){return true;};
    const auto rejected=handleCommand(control(SelectMain,1,0,nullptr,0));
    assert(rejected.status==409&&rejected.code==AckBusy&&!fieldConsole.role.explicitClaim&&commits==0&&fieldConsole.role.generation==7);
  }
  reset();GameDescriptor historical;historical.id=(uint64_t(1)<<56)|(uint64_t(7)<<24)|6;historical.match=8;historical.participants=3;historical.ended=true;
  auto sourceDescriptor=historical;sourceDescriptor.id--;const auto knownProof=mainHandoffProof(sourceDescriptor,fieldConsole.arena),unknownProof=mainHandoffProof(GameDescriptor(),fieldConsole.arena);fieldConsole.gameDescriptor=historical;player=2;admin=false;
  player=1;noop=handleCommand(control(SelectMain,1,mainHandoffProof(historical,fieldConsole.arena),nullptr,0));assert(noop.status==200&&noop.revision==7&&commits==0);player=2;
  auto conflict=handleCommand(control(SelectMain,2,knownProof,nullptr,0));assert(conflict.code==AckConflict&&commits==0&&fieldConsole.role.id==1);
  fieldConsole.gameDescriptor.ended=false;conflict=handleCommand(control(SelectMain,2,unknownProof,nullptr,0));assert(conflict.code==AckBusy&&commits==0);
  fieldConsole.gameDescriptor.ended=true;assert(fieldConsole.arena.setPlayerName(1,"CHANGE"));conflict=handleCommand(control(SelectMain,2,unknownProof,nullptr,0));assert(conflict.code==AckConflict&&commits==0);
}
`});
  execFileSync(binary);
});
