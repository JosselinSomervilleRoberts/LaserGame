import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {rankPlayers,deviceState,confirmed,uptime,scoreKnown,playerRoster,playerSignals,equipmentLamp,targetAssociated,playerKit,unpairedTargets,withUpdateStatus,firmwareVersion,firmwareLabel,playerCardStyle,ready} from '../web/model.mjs';
import {DEFAULT_NAMES,DEFAULT_TEAMS,DEFAULT_RULES,DEFAULT_PRESETS} from '../web/arena.mjs';
import {CONFIGURED_GUNS} from '../web/equipment-config.mjs';
import {decodeCommand,rulesFromBytes} from '../web/control-wire.mjs';
const arena41=()=>({teamPolicy:'all-teams',names:[...DEFAULT_NAMES],teams:structuredClone(DEFAULT_TEAMS),rules:{...DEFAULT_RULES,irCorrection:false},defaults:{...DEFAULT_RULES,irCorrection:false},revisions:{names:1,teams:1,rules:1,defaults:1}});
const snapshot41=(devices=[],extra={})=>({demo:false,controlVersion:4,firmware:'4.8',hostPlayer:1,mainPlayer:1,mainTerm:1,mainReady:true,channel:1,match:12,arena:arena41(),devices,...extra});

const asScript=path=>readFileSync(new URL(path,import.meta.url),'utf8').replace(/^import .*?;\n/gm,'').replace(/^export /gm,'');
const equipmentScript=asScript('../web/equipment-config.mjs');
const lcdScript=asScript('../web/lcd-icons.mjs')+'\n'+asScript('../web/lcd-icon-view.mjs');
const controlScript=asScript('../web/control-wire.mjs'),arenaScript=asScript('../web/arena.mjs');
const historyScript=asScript('../web/history.mjs');
const timelineScript=asScript('../web/timeline.mjs');
const model=asScript('../web/model.mjs');
const demoScript=asScript('../web/demo.mjs');
const updatesScript=readFileSync(new URL('../web/updates.mjs',import.meta.url),'utf8').replace(/^export /gm,'');
const script=readFileSync(new URL('../web/app.js',import.meta.url),'utf8').replace(/^import .*?;\n/gm,'').replace(/poll\(\);\s*$/,'');
function page(fetch=async()=>{throw new Error('offline');},android=false,clock=Date,hostname='',search='',runShortTimers=false){
  const elements=new Map();
  const element=id=>{if(!elements.has(id))elements.set(id,{textContent:'',innerHTML:'',dataset:{},style:{},className:'',hidden:false,disabled:false,handlers:{},showModal(){this.open=true;},close(){this.open=false;},addEventListener(event,handler){this.handlers[event]=handler;},focus(){this.focused=true;},classList:{values:new Set(),toggle(name,on){if(on===undefined)on=!this.values.has(name);if(on)this.values.add(name);else this.values.delete(name);},contains(name){return this.values.has(name);}},setAttribute(key,value){this.attributes??={};this.attributes[key]=value;}});return elements.get(id);};
  const timers=[];
  const context=vm.createContext({fetch,isAndroid:android,Uint8Array,Uint32Array,ArrayBuffer,DataView,URLSearchParams,AbortSignal,AbortController,Date:clock,Blob,URL,structuredClone,clearTimeout(){},location:{hash:'',hostname,search},confirm(){return true;},setTimeout(handler,delay){timers.push({handler:handler.name,delay,callback:handler});if(runShortTimers&&delay<=750)queueMicrotask(handler);},navigator:{clipboard:{async writeText(){}}},document:{addEventListener(){},getElementById:element,querySelector(){return element('topbar');},querySelectorAll(){return [];},createElement(){return {click(){}};}}});
  vm.runInContext(controlScript+'\n'+equipmentScript+'\n'+arenaScript+'\n'+model+'\n'+lcdScript+'\n'+historyScript+'\n'+timelineScript+'\n'+demoScript+'\n'+updatesScript+'\n'+script,context);
  vm.runInContext('meta='+JSON.stringify(snapshot41()),context);
  return {elements,timers,run(code){return vm.runInContext(code,context);}};
}
const gun={kind:'gun',protocol:5,firmwareCode:416,id:1,mac:'32:32:32:32:32:01',team:0,teamConfirmed:true,setupRevs:{names:1,teams:1,rules:1,defaults:1},actionFresh:true,actionKnown:true,hasSavedKit:true,shots:10,shotsKnown:true,adminRevision:1,disabled:false,paused:false,enabled:true,cheats:0,ammoMax:40,clockEpoch:1,online:true,front:1,back:1,playing:0,alive:1,lights:1,hue:64,ammo:40,respawns:3,age:0,match:12,score:300,kills:4,deaths:2,scoreFresh:true};
test('every dashboard hook exists in HTML or is created at startup',()=>{
  const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
  const source=readFileSync(new URL('../web/app.js',import.meta.url),'utf8');
  const hooks=[...source.matchAll(/byId\(['"]([^'"]+)['"]\)/g)].map(match=>match[1]);
  for(const hook of new Set(hooks)){
    if(hook==='communicationNotifications'){
      assert.match(source,/stack\.id='communicationNotifications'/);
      assert.match(source,/document\.body\.append\(stack\)/);
    }else assert.ok(html.includes('id="'+hook+'"'),hook+' must exist');
  }
});
test('all-player volume sends scoped sequential commands and reports unavailable guns',async()=>{
  const sent=[],data=snapshot41([{...gun,firmwareCode:408},{...gun,id:2,firmwareCode:408},{...gun,id:3,firmwareCode:407}]);
  const p=page(async(url,options)=>{assert.equal(url,'/api/command');const command=decodeCommand(options.body);sent.push(command);assert.equal(command.operation,14);assert.equal(command.mainPlayer,1);assert.equal(command.mainTerm,1);return {ok:true,json:async()=>({status:200,code:0,requestId:command.requestId,revision:17})};});
  p.run('meta='+JSON.stringify(data)+';devices=meta.devices;feedHealthy=true;render();byId("allVolumeLevel").value=17');
  await p.elements.get('applyAllVolume').handlers.click();
  assert.deepEqual(sent.map(command=>command.target),[1,2]);assert.ok(sent.every(command=>command.payload[0]===17));
  assert.match(p.elements.get('allVolumeStatus').textContent,/Saved 17\/30: G1, G2/);assert.match(p.elements.get('allVolumeStatus').textContent,/Offline\/needs update:.*G3/);assert.equal(p.run('busy'),false);
});
test('all-player volume stops on ambiguous failure or a source change and never retries',async()=>{
  for(const failure of ['reply','source','deadline']){
    let sent=0,now=0;class Clock extends Date{static now(){return now;}}
    const p=page(async(url,options)=>{sent++;const command=decodeCommand(options.body);if(failure==='source')p.run('generation++');if(failure==='deadline')now=30001;return {ok:true,json:async()=>({status:failure==='reply'?202:200,code:0,requestId:command.requestId,revision:17})};},false,Clock);
    p.run('devices='+JSON.stringify([{...gun,firmwareCode:408},{...gun,id:2,firmwareCode:408}])+';feedHealthy=true;render();byId("allVolumeLevel").value=17');
    await p.elements.get('applyAllVolume').handlers.click();assert.equal(sent,1);assert.match(p.elements.get('allVolumeStatus').textContent,/not confirmed|unconfirmed/);assert.match(p.elements.get('allVolumeStatus').textContent,/not retried/);assert.equal(p.run('busy'),false);
  }
});
test('IR repair defaults on, remains an explicit draft and preserves a saved off choice',()=>{
  const p=page(async()=>assert.fail('Draft must not send'));p.run('meta.arena.rules.irCorrection=true;fillRules(DEFAULT_RULES)');assert.equal(p.elements.get('irCorrection').checked,true);
  p.run('byId("irCorrection").checked=false');assert.equal(p.run('readRules().irCorrection'),false);assert.equal(p.run('rulesBytes(readRules())[13]&64'),0);assert.equal(p.run('meta.arena.rules.irCorrection'),true);
  p.run('fillRules({...DEFAULT_RULES,irCorrection:false})');assert.equal(p.elements.get('irCorrection').checked,false);
  assert.doesNotMatch(readFileSync('web/index.html','utf8'),/<input\s+<input/);
});
test('IR decoder drafts never send and confirmed unsafe cannot survive a mode/unsafe change',()=>{
  const p=page(async()=>assert.fail('Draft must not send'));
  for(const mode of [0,1,2]){
    p.run('fillRules({...DEFAULT_RULES,irDecoder:'+mode+'})');assert.equal(p.run('readRules().irDecoder??0'),mode);
    assert.equal(p.elements.get('confirmedIrOption').disabled,true);
  }
  p.run('fillRules({...presetRules("lives"),unsafeIr:true,irDecoder:3})');
  assert.equal(p.elements.get('confirmedIrOption').disabled,false);assert.equal(p.run('readRules().irDecoder'),3);
  p.run('byId("unsafeIr").checked=false;updateRuleMode()');assert.equal(p.run('readRules().irDecoder??0'),0);assert.equal(p.elements.get('confirmedIrOption').disabled,true);
  p.run('fillRules({...presetRules("lives"),unsafeIr:true,irDecoder:3});selectRuleMode("score")');
  assert.equal(p.run('readRules().irDecoder??0'),0);assert.equal(p.elements.get('confirmedIrOption').disabled,true);
});
test('Soft to Standard sends byte15 zero, and confirmation cannot overlook the omitted decoder default',async()=>{
  const data=snapshot41([{...gun,firmwareCode:409}]);data.arena.rules={...data.arena.rules,irDecoder:2};const writes=[];
  const p=page(async(url,options)=>{if(url!=='/api/command')return {ok:true,json:async()=>data};const command=decodeCommand(options.body);writes.push(command);return {ok:true,json:async()=>({status:202,code:0,requestId:command.requestId,revision:2})};});
  p.run('meta='+JSON.stringify(data)+';devices=meta.devices;feedHealthy=true;rulesBaseRevision=1;fillRules(meta.arena.rules);byId("irDecoder").value="0"');
  await p.run('saveRules({preventDefault(){}})');assert.equal(writes.length,1);assert.equal(writes[0].payload[15],0);
  p.run('meta.arena.revisions.rules=2;devices[0].setupRevs.rules=2');
  assert.equal(p.run('settingsConfirmed(pendingSetting,devices,meta)'),false);
  p.run('delete meta.arena.rules.irDecoder');assert.equal(p.run('settingsConfirmed(pendingSetting,devices,meta)'),true);
});
test('explicit and omitted Standard are equivalent and do not send a redundant Apply',async()=>{
  const p=page(async()=>assert.fail('Equivalent Standard must not send'));
  p.run('devices='+JSON.stringify([{...gun,firmwareCode:409}])+';feedHealthy=true;meta.arena.rules.irDecoder=0;rulesBaseRevision=1;fillRules(meta.arena.rules)');
  await p.run('saveRules({preventDefault(){}})');assert.equal(p.elements.get('rulesStatus').textContent,'No changes');
});
test('score-mode dead reports with a legacy zero budget never render eliminated',()=>{
  const data=snapshot41([{...gun,playing:1,alive:0,respawns:0}],{meta:{descriptorKnown:true,gameEnded:false,participantMask:1,mode:'score',teamPolicy:'all-teams'}});
  const p=page();p.run('meta='+JSON.stringify(data)+';devices=meta.devices;feedHealthy=true;render()');
  assert.match(p.elements.get('players').innerHTML,/Respawn/);assert.doesNotMatch(p.elements.get('players').innerHTML,/Eliminated/);
  assert.equal(deviceState(data.devices[0],'score'),'Respawning');
  data.meta.mode='lives';data.devices[0].lives=0;p.run('meta='+JSON.stringify(data)+';devices=meta.devices;render()');assert.match(p.elements.get('players').innerHTML,/Eliminated/);
});
test('IR repair cannot send the new flag to an older Main',async()=>{
  const p=page(async()=>assert.fail('Do not send unsupported rule flags'));
  p.run('devices='+JSON.stringify([{...gun,firmwareCode:407}])+';feedHealthy=true;openRules();byId("irCorrection").checked=true');
  await p.run('saveRules({preventDefault(){}})');assert.match(p.elements.get('rulesStatus').textContent,/ready 4.8 source/);assert.equal(p.run('pendingSetting'),null);
});
test('Unsafe IR is Lives-only and pause/resume cannot send when no game exists',async()=>{
  let calls=0;const p=page(async path=>{if(path==='/api/presets')return {ok:true,json:async()=>({version:1,presets:DEFAULT_PRESETS})};calls++;throw new Error('No command expected');});p.run('devices='+JSON.stringify([{...gun,firmwareCode:407}])+';feedHealthy=true;openRules();selectRuleMode("lives");byId("unsafeIr").checked=true;updateRuleMode()');
  assert.equal(p.elements.get('unsafeIrField').hidden,false);assert.equal(p.elements.get('irCorrection').disabled,true);assert.equal(p.run('readRules().unsafeIr'),true);
  await p.run('saveRules({preventDefault(){}})');assert.match(p.elements.get('rulesStatus').textContent,/ready 4.8 source/);assert.equal(calls,0);
  p.run('selectRuleMode("score")');assert.equal(p.elements.get('unsafeIrField').hidden,true);assert.equal(p.run('readRules().unsafeIr'),false);
  p.run('meta.meta={descriptorKnown:true,gameEnded:true};render()');assert.equal(p.elements.get('pauseGame').disabled,true);await p.run('control("pause")');assert.equal(calls,0);assert.match(p.elements.get('notice').textContent,/No active game/);
});
test('failed OTA exposes Retry, preserves an offline selection and unlocks when original Main/device return',()=>{
  const p=page();p.run('otaJob={state:"failed",hostPlayer:1,term:1,devices:[{kind:"gun",id:9,state:"failed",error:"Command pending"}]};pendingUpdate=null;renderOtaJob()');assert.match(p.elements.get('uploadList').innerHTML,/data-update-retry="0"/);assert.equal(p.elements.get('clearUploadFailures').hidden,false);
  p.run('feedHealthy=false;retryFailedUpdate(0)');assert.equal(p.elements.get('updatesDialog').open,true);assert.equal(p.run('updateSelection.has("gun:9")'),true);assert.equal(p.elements.get('prepareUpdates').disabled,true);
  p.run('devices='+JSON.stringify([{...gun,id:9,updateReady:true,sharedUpdateReady:true}])+';feedHealthy=true;byId("updatesConsent").checked=true;renderUpdateSelection()');assert.equal(p.elements.get('prepareUpdates').disabled,false);assert.equal(p.run('retryUpdateScope.expectedHostPlayer'),1);
});
test('update labels precede a fixed trailing icon, including parallel percentages and failed rows',()=>{
  const p=page();p.run('otaJob={state:"uploading",transport:"home",devices:[{kind:"target",id:1,state:"uploading",progress:37},{kind:"target",id:3,state:"uploading",progress:82},{kind:"gun",id:9,state:"complete"},{kind:"target",id:20,state:"failed",error:"No proof"}]};renderOtaJob()');
  const html=p.elements.get('uploadList').innerHTML;
  for(const label of ['Uploading · 37%','Uploading · 82%','Updated','Not confirmed'])
    assert.ok(html.includes('<span>'+label+'</span><svg'),label+' must precede its icon');
  assert.match(html,/data-update-retry="3"/);
  const css=readFileSync(new URL('../web/style.css',import.meta.url),'utf8');
  assert.match(css,/\.upload-row>\.update-result,\.upload-error>\.update-result\{[^}]*display:flex;[^}]*align-items:center;[^}]*justify-content:flex-end/);
  assert.match(css,/\.update-result>svg\{width:16px;height:16px;flex:0 0 16px\}/);
});
test('offline failed targets remain visibly selected in the retry dialog',()=>{
  const p=page();p.run('otaJob={state:"failed",hostPlayer:1,term:1,devices:[{kind:"target",id:19,state:"failed"}]};feedHealthy=false;retryFailedUpdate(0)');
  assert.match(p.elements.get('updateDeviceChoices').innerHTML,/Target 19/);assert.match(p.elements.get('updateDeviceChoices').innerHTML,/data-update-select="target:19" checked disabled/);assert.equal(p.elements.get('updateSelectionCount').textContent,'1 selected · 1 waiting');assert.equal(p.elements.get('prepareUpdates').textContent,'Waiting for connection');
});
test('configured OTA credentials hide the redundant input without disabling authentication fallback',()=>{
  const p=page();p.run('feedHealthy=true;sourceInfo={otaPasswordConfigured:true};byId("otaPassword").value="old-entry";requestUpdate()');
  assert.equal(p.elements.get('otaPasswordField').hidden,true);assert.equal(p.elements.get('otaPassword').value,'');
  p.run('sourceInfo={otaPasswordConfigured:false};requestUpdate()');assert.equal(p.elements.get('otaPasswordField').hidden,false);
});
test('power unknown is visibly different from Off and a missing target firmware explains unready kits',()=>{
  const p=page();p.run('feedHealthy=true;devices='+JSON.stringify([{...gun,lowPower:false},{kind:'target',id:1,gun:1,online:true,statusFresh:true,finalized:true,linked:1,lowPower:null,firmwareCode:0}])+';meta.devices=devices');
  const html=p.run('equipmentPowerButton(devices[1])');assert.match(html,/power-unknown-symbol[^>]*>\?/);assert.match(html,/Awaiting firmware report/);
  assert.equal(p.run('setupState(devices[0],devices)'),'Target 1 firmware unknown');
  p.run('devices[1].firmwareCode=416');assert.equal(p.run('setupState(devices[0],devices)'),'Target 1 power unknown');
});
test('LED diagnostics distinguish standby, actual game death and the old lobby darkness without inventing hardware feedback',()=>{
  const p=page();p.run('devices='+JSON.stringify([{...gun,alive:0,playing:0,lights:1,lowPower:false},{kind:'target',id:19,gun:1,online:true,statusFresh:true,finalized:true,linked:1,lowPower:false,firmwareCode:415}])+';meta.devices=devices');
  assert.equal(p.run('targetLedState(devices[1],devices)'),'Off · old lobby death flag');
  p.run('devices[1].firmwareCode=416');assert.equal(p.run('targetLedState(devices[1],devices)'),'Lobby pattern');
  p.run('devices[0].playing=1');assert.equal(p.run('targetLedState(devices[1],devices)'),'Off · in-game death');
  p.run('devices[1].lowPower=true');assert.equal(p.run('targetLedState(devices[1],devices)'),'Off · standby');
  p.run('devices[1].lowPower=null');assert.equal(p.run('targetLedState(devices[1],devices)'),'Unknown · power not reported');
  p.run('devices[1].online=false');assert.equal(p.run('targetLedState(devices[1],devices)'),'Unknown · no fresh status');
});
test('an open descriptor with no playing reports is visible and still blocks power, never silently ended',()=>{
  const p=page();p.run('devices='+JSON.stringify([{...gun,lowPower:false}])+';meta.devices=devices;feedHealthy=true;meta.meta={descriptorKnown:true,gameEnded:false,gameId:"0100000100000001",participantMask:1};render()');
  assert.match(p.elements.get('matchLabel').textContent,/Unconfirmed round/);assert.equal(p.elements.get('matchButton').textContent,'Stop game');
  assert.equal(p.elements.get('lowPowerButton').disabled,true);assert.match(p.elements.get('startBlockReason').textContent,/Use Stop game/);assert.equal(p.elements.get('startBlockReason').hidden,false);
  assert.match(p.run('equipmentPowerButton(devices[0])'),/disabled/);assert.match(p.run('equipmentPowerButton(devices[0])'),/Stop the unfinished round/);
  assert.equal(p.run('meta.meta.gameEnded'),false);
});
test('Stop uploads is a scoped explicit request and a changed job cannot be mistaken for stopped',async()=>{
  let sent;const p=page(async(path,options)=>{assert.equal(path,'/api/ota/stop');sent=JSON.parse(options.body);return {ok:true,json:async()=>({state:'waiting',hostPlayer:1,term:1,jobId:44,devices:[],stopRequested:true})};});p.run('otaJob={state:"waiting",hostPlayer:1,term:1,jobId:44,devices:[]};pendingUpdate={fleet:true}');await p.run('stopUploads()');assert.deepEqual(sent,{expectedHostPlayer:1,expectedMainTerm:1,expectedJobId:44});assert.equal(p.run('otaJob.stopRequested'),true);
});
test('live time graphs reuse polling, filter teams/players and expose inspectable sampled values',async()=>{
  let now=0;class Clock extends Date{static now(){return now;}}
  const data=snapshot41([{...gun,team:1,playing:1},{...gun,id:2,team:2,playing:1}],{meta:{descriptorKnown:true,gameEnded:false,gameId:'0100000100000001',participantMask:3,mode:'score',teamPolicy:'all-teams'}}),paths=[];
  const p=page(async path=>{paths.push(path);return {ok:true,json:async()=>data};},false,Clock);
  await p.run('poll()');now=2000;data.devices[0].score=400;await p.run('poll()');
  assert.equal(paths.filter(path=>path==='/api/devices').length,2);assert.ok(paths.every(path=>['/api/devices','/api/source'].includes(path)));assert.equal(p.run('matchTimeline.data.samples.length'),2);
  assert.match(p.elements.get('statsCharts').innerHTML,/Score|Kills|Deaths|Accuracy/);p.run('selectView("game");statsScope="players";statsChoice="p:2";renderStats();inspectStats(0)');
  assert.match(p.elements.get('statsLegend').innerHTML,/PAM/);assert.doesNotMatch(p.elements.get('statsLegend').innerHTML,/MICHAEL/);assert.equal(p.elements.get('statsCursorLabel').textContent,'0:00');assert.equal(p.elements.get('statsFollow').disabled,false);
  p.run('selectView("scores")');assert.equal(p.elements.get('statsPanel').hidden,true);
});
test('history selection renders saved time graphs and honestly handles old results without samples',async()=>{
  const p=page();p.run('dataMode="demo"');await p.run('poll()');p.run('matchTimeline.observe(demo.snapshot(),Date.now()+2000,"demo")');await p.run('control("stop",null,true)');await p.run('poll()');
  assert.ok(p.run('demoHistories[0].timeline.samples.length')>=1);p.run('selectView("history")');assert.equal(p.elements.get('statsPanel').hidden,false);assert.equal(p.elements.get('statsCaption').textContent,'Demo · simulated reports');
  p.run('delete demoHistories[0].timeline;renderHistory()');assert.match(p.elements.get('statsCaption').textContent,/No timeline recorded/);assert.equal(p.elements.get('statsInspector').hidden,true);
});
test('compact connection modes expose actual route facts and source consent, not configured guesses',async()=>{
  const source={mode:'home',status:'connected',needsConsent:false,route:{transport:'wifi',kind:'home',hostPlayer:8,ssid:'Actual joined LAN',origin:'http://192.168.2.40',port:null}};
  const p=page(async path=>({ok:true,json:async()=>path==='/api/source'?source:{demo:false,devices:[]}}));await p.run('loadSourceHint()');
  assert.match(p.elements.get('connectionStatus').textContent,/Home Wi-Fi · G08 · Actual joined LAN · 192\.168\.2\.40/);assert.doesNotMatch(p.elements.get('connectionStatus').textContent,/Somerville|Gun 05/);
  p.run('sourceInfo={mode:"auto",status:"idle",needsConsent:true,route:null};renderConnection()');assert.equal(p.elements.get('usbConsent').hidden,false);
});
test('Real bootstrap attempts Auto once only for an idle source, never for Demo or an already connected route',async()=>{
  let writes=0;const p=page(async(path,options)=>{if(options?.method==='POST')writes++;return {ok:true,json:async()=>path==='/api/source'?{mode:'auto',status:'idle',route:null}:snapshot41()};});
  await p.run('bootstrapConnection()');assert.equal(writes,1);
  p.run('dataMode="demo"');await p.run('bootstrapConnection()');assert.equal(writes,1);
});
test('hot team assignment is applied explicitly and preserves current match, clock, lives and scores',async()=>{
  const p=page();p.run('dataMode="demo";meta=demo.snapshot();devices=meta.devices;feedHealthy=true;openSettings(1);byId("teamChoice").value=3');const before=p.run('structuredClone(devices[0])');assert.equal(p.elements.get('saveSettings').disabled,false);await p.run('saveSettings({preventDefault(){}})');await p.run('poll()');const after=p.run('devices[0]');assert.equal(after.team,3);for(const key of ['match','remainingMs','respawns','score','kills','deaths'])assert.equal(after[key],before[key]);
});
test('mode pills choose explicit drafts, unlimited ammo disables only capacity, and Score/Lives fields stay distinct',()=>{
  const p=page();p.run('fillRules(presetRules("lives"))');assert.equal(p.elements.get('livesRuleField').hidden,false);assert.equal(p.elements.get('durationRuleField').hidden,true);assert.equal(p.elements.get('ruleMinutes').value,0);
  p.run('fillRules(presetRules("score"));byId("ammoUnlimited").checked=true;updateRuleMode()');assert.equal(p.elements.get('ruleAmmo').disabled,true);assert.equal(p.elements.get('ruleReload').disabled,true);assert.equal(p.elements.get('ruleAmmo').value,40);assert.equal(p.elements.get('ruleReload').value,2000);assert.equal(p.elements.get('livesRuleField').hidden,true);assert.equal(p.elements.get('durationRuleField').hidden,false);
  p.run('byId("ammoUnlimited").checked=false;updateRuleMode()');assert.equal(p.elements.get('ruleReload').disabled,false);assert.equal(p.elements.get('ruleReload').value,2000);
});
test('sound toggles encode independently as complete draft rules and do not send controls',()=>{
  const p=page(async()=>assert.fail('Draft changes must not send'));p.run('fillRules(DEFAULT_RULES);byId("disableShootingSound").checked=true;byId("disableKillConfirmationSound").checked=true');assert.equal(p.run('readRules().disableShootingSound'),true);assert.equal(p.run('readRules().disableKillConfirmationSound'),true);assert.equal(p.run('rulesBytes(readRules())[13]&48'),48);assert.equal(p.run('meta.arena.rules.disableShootingSound'),false);
});
test('demo presets seed four editable records; selecting, editing, saving and deleting stay local',async()=>{
  let calls=0;const p=page(async()=>{calls++;assert.fail('Demo presets must not reach a real adapter');});p.run('dataMode="demo";openRules();choosePreset("preset:quiet-score")');assert.equal(p.run('presets.length'),4);assert.equal(p.elements.get('disableShootingSound').checked,true);assert.equal(p.elements.get('disableKillConfirmationSound').checked,true);assert.equal(p.run('meta.arena.rules.disableShootingSound'),false);
  p.run('byId("ruleAmmo").value=47;markPresetCustom()');assert.equal(p.elements.get('presetChoice').value,'custom');assert.equal(p.elements.get('savePreset').textContent,'Update preset');await p.run('savePreset()');assert.equal(p.run('demoPresets.find(p=>p.id==="quiet-score").rules.ammoMax'),47);assert.equal(p.run('meta.arena.rules.ammoMax'),40);
  p.run('choosePreset("new");byId("presetName").value="Night game"');await p.run('savePreset()');assert.equal(p.run('demoPresets.length'),5);const id=p.run('presetEditId');await p.run('deletePreset()');assert.equal(p.run('demoPresets.some(p=>p.id==="'+id+'")'),false);assert.equal(p.run('demoPresets.length'),4);assert.equal(p.elements.get('ruleAmmo').value,47);assert.equal(calls,0);
});
test('Enter in the preset name saves locally instead of submitting hardware rules',async()=>{
  const p=page(async()=>assert.fail('Demo preset must not submit hardware'));p.run('dataMode="demo";openRules();choosePreset("new");byId("presetName").value="Keyboard preset"');let prevented=false;await p.elements.get('presetName').handlers.keydown({key:'Enter',preventDefault(){prevented=true;}});assert.equal(prevented,true);assert.equal(p.run('demoPresets.some(p=>p.name==="Keyboard preset")'),true);assert.equal(p.run('pendingSetting'),null);assert.equal(p.run('meta.arena.rules.ammoMax'),40);
});
test('Real preset changes use only local preset routes, require acknowledged saves and never Apply implicitly',async()=>{
  let list=structuredClone(DEFAULT_PRESETS),reads=0,writes=[];const p=page(async(path,options)=>{assert.equal(path,'/api/presets');if(options?.method==='POST'){const body=JSON.parse(options.body);writes.push(body);assert.equal(options.headers['X-LaserGame-Control'],'1');if(body.action==='save')list=list.map(entry=>entry.id===body.preset.id?body.preset:entry);else list=list.filter(entry=>entry.id!==body.id);}else reads++;return {ok:true,json:async()=>({version:1,presets:list})};});
  p.run('fillRules(DEFAULT_RULES)');await p.run('loadPresets()');p.run('choosePreset("preset:classic-score");byId("ruleReload").value=3000;markPresetCustom()');await p.run('savePreset()');assert.equal(writes.length,1);assert.equal(writes[0].action,'save');assert.equal(writes[0].preset.rules.reloadMs,3000);assert.equal(p.run('meta.arena.rules.reloadMs'),2000);await p.run('deletePreset()');assert.equal(writes[1].action,'delete');assert.equal(reads,1);
});
test('offline presets/rules are editable locally while every hardware rule operation remains locked',async()=>{
  let writes=0;const p=page(async(path,options)=>{assert.equal(path,'/api/presets');if(options?.method==='POST')writes++;return {ok:true,json:async()=>({version:1,presets:DEFAULT_PRESETS})};});p.run('feedHealthy=false;devices=[];render();openRules()');await new Promise(setImmediate);assert.equal(p.elements.get('rulesButton').disabled,false);assert.equal(p.elements.get('hotRulesControls').disabled,false);for(const id of ['applyRules','makeDefault','resetRules'])assert.equal(p.elements.get(id).disabled,true);
  p.run('byId("ruleReload").value=3500');await p.run('saveRules({preventDefault(){}})');await p.run('defaultRules("defaults")');await p.run('defaultRules("resetRules")');assert.equal(writes,0);
});
test('unknown connection never displays an assumed gun address in the footer',()=>{
  const p=page();p.run('sourceInfo={mode:"auto",status:"idle",route:null};byId("hostAddress").textContent="192.168.4.1";renderConnection()');assert.equal(p.elements.get('hostAddress').hidden,true);assert.equal(p.elements.get('hostAddress').textContent,'');
});
test('preset saves reject invalid names/rules, surface errors and do not claim success for a missing reply',async()=>{
  let posts=0;const p=page(async(path,options)=>{if(options?.method==='POST')posts++;return {ok:false,status:503,text:async()=> 'Preset storage failed'};});p.run('fillRules(DEFAULT_RULES);presetChoice="new";byId("presetName").value=""');await p.run('savePreset()');assert.equal(posts,0);assert.match(p.elements.get('presetsStatus').textContent,/1–40/);p.run('byId("presetName").value="Broken";byId("ruleAmmo").value=100');await p.run('savePreset()');assert.equal(posts,0);p.run('byId("ruleAmmo").value=40');await p.run('savePreset()');assert.equal(posts,1);assert.match(p.elements.get('presetsStatus').textContent,/failed/);assert.notEqual(p.elements.get('presetsStatus').textContent,'Preset saved');
});
test('presets are not polled with equipment, and stale source replies cannot populate a new source',async()=>{
  let resolve;const p=page(path=>{assert.equal(path,'/api/presets');return new Promise(done=>{resolve=done;});});const loading=p.run('loadPresets()');p.run('generation++;presets=[]');resolve({ok:true,json:async()=>({version:1,presets:DEFAULT_PRESETS})});await loading;assert.equal(p.run('presets.length'),0);assert.equal(p.run('presetBusy'),false);
});
test('mode switching is a local draft action without a second confirmation or hardware command',()=>{
  const p=page(async()=>assert.fail('Draft changes must not send'));p.run('fillRules(presetRules("score"));confirm=()=>{throw new Error("No mode confirmation")};selectRuleMode("lives")');assert.equal(p.elements.get('ruleMode').value,'lives');assert.equal(p.elements.get('ruleLives').value,5);assert.equal(p.elements.get('ruleMinutes').value,0);assert.equal(p.run('meta.arena.rules.mode'),'score');
});
test('Demo stop, Apply Lives and Start render remaining lives per player and side, with an explicit untimed clock',async()=>{
  const p=page(async()=>assert.fail('Demo must not reach hardware'));p.run('dataMode="demo"');await p.run('poll()');await p.run('control("stop",null,true)');await p.run('poll()');p.run('openRules();selectRuleMode("lives")');await p.run('saveRules({preventDefault(){}})');await p.run('poll()');await p.run('control("start")');await p.run('confirmStartSelection()');await p.run('poll()');
  assert.equal(p.run('meta.meta.mode'),'lives');assert.equal(p.elements.get('gameValueLabel').textContent,'Lives remaining');assert.equal((p.elements.get('players').innerHTML.match(/class="numeric score">5<\/td>/g)??[]).length,3);assert.match(p.elements.get('teamStandings').innerHTML,/RED[^]*metric-label">Lives<[^]*team-score mono"[^>]*>10</);assert.match(p.elements.get('teamStandings').innerHTML,/BLUE[^]*metric-label">Lives<[^]*team-score mono"[^>]*>5</);assert.doesNotMatch(p.elements.get('players').innerHTML,/ HP/);
  assert.equal(p.elements.get('gameTimer').textContent,'Untimed');assert.equal(p.elements.get('addTime').hidden,true);assert.equal(p.elements.get('subtractTime').disabled,true);
});
test('default Demo Stop then Start has ready4.3 targets and an enabled Start button',async()=>{
  const p=page(async()=>assert.fail('Demo must not reach hardware'));p.run('dataMode="demo"');await p.run('poll()');await p.run('control("stop",null,true)');await p.run('poll()');assert.equal(p.elements.get('matchButton').disabled,false);assert.equal(p.elements.get('matchButton').textContent,'Start game');await p.run('control("start")');assert.equal(p.elements.get('startConfirm').open,true);await p.run('confirmStartSelection()');await p.run('poll()');assert.ok(p.run('devices.filter(d=>d.kind==="gun"&&d.playing).length')>0);
});
test('only explicit current-Main result-pending proof blocks Start before any command',async()=>{
  let calls=0;const p=page(async()=>{calls++;assert.fail('Pending result must not control equipment');});
  p.run('demo.control("stop");meta={...demo.snapshot(),demo:false,resultPending:false};devices=meta.devices;feedHealthy=true;render()');
  assert.equal(p.elements.get('matchButton').disabled,false);
  p.run('meta.resultPending=true;render()');assert.equal(p.elements.get('matchButton').disabled,true);
  assert.equal(p.elements.get('matchButton').title,'Final scores are settling');
  assert.equal(p.elements.get('startBlockReason').textContent,'Final scores are settling');
  assert.equal(p.elements.get('gameState').textContent,'Final scores are settling');
  await p.run('control("start")');assert.equal(calls,0);assert.equal(p.run('pending'),null);
  assert.equal(p.elements.get('notice').textContent,'Final scores are settling');
  for(const value of [false,null,1,'1',undefined]){
    p.run(value===undefined?'delete meta.resultPending;render()':'meta.resultPending='+JSON.stringify(value)+';render()');
    assert.equal(p.elements.get('matchButton').disabled,false);assert.equal(p.elements.get('startBlockReason').textContent,'');
  }
  p.run('meta.resultPending=true;meta.hostPlayer=2;render()');assert.equal(p.run('authoritativeResultPending()'),false);
  assert.equal(p.elements.get('matchButton').disabled,false); // A follower cannot assert Main's local result capture.
  p.run('meta.hostPlayer=meta.mainPlayer;meta.mainReady=false');assert.equal(p.run('authoritativeResultPending()'),false);
  p.run('meta.mainReady=true;connectionType="usb"');assert.equal(p.run('authoritativeResultPending()'),false);
  p.run('connectionType="wifi"');
  p.run('meta.mainReady=true;feedHealthy=false');assert.equal(p.run('authoritativeResultPending()'),false);
  p.run('feedHealthy=true;delete meta.resultPending;settlingResults.add("real:"+meta.meta.gameId);render()');
  assert.equal(p.elements.get('matchButton').disabled,false); // Local finalizing UI is not authoritative admission.
});
test('Start Busy zero explains possible final-result settling without inferring missing kits or replaying',async()=>{
  let writes=0;const p=page(async(path,options)=>{
    assert.equal(path,'/api/command');assert.equal(options.method,'POST');writes++;
    return {ok:false,status:409,text:async()=>JSON.stringify({error:{message:'Equipment busy'},code:4,revision:0})};
  });
  p.run('demo.control("stop");meta={...demo.snapshot(),demo:false};devices=meta.devices;feedHealthy=true');
  await p.run('control("start")');assert.equal(writes,0);await p.run('confirmStartSelection()');assert.equal(writes,1);assert.equal(p.run('pending'),null);
  assert.equal(p.elements.get('notice').textContent,'Equipment busy / final results may still be settling');
  assert.doesNotMatch(p.elements.get('notice').textContent,/not ready/);
});
test('Start opens a compact ready-only selection and confirms exactly the checked IDs once',async()=>{
  const sent=[],p=page(async(path,options)=>{assert.equal(path,'/api/command');const command=decodeCommand(options.body);sent.push(command);return {ok:true,json:async()=>({status:202,code:0,requestId:command.requestId,revision:45})};});
  p.run('demo.control("stop");meta={...demo.snapshot(),demo:false};devices=meta.devices.filter(d=>d.kind!=="target"||d.gun!==3);meta.devices=devices;feedHealthy=true');
  await p.elements.get('matchButton').handlers.click();assert.equal(sent.length,0);assert.equal(p.elements.get('startConfirm').open,true);
  assert.deepEqual(Array.from(p.run('[...startContext.selected]')),[1,2]);
  assert.match(p.elements.get('startPlayers').innerHTML,/data-start-player="3" disabled/);assert.match(p.elements.get('startPlayers').innerHTML,/Targets missing/);
  p.run('selectStartPlayer(3,true);selectStartPlayer(16,true);selectStartPlayer(1,false)');await p.run('control("start")');
  assert.deepEqual(Array.from(p.run('[...startContext.selected]')),[2]);
  await p.elements.get('confirmStart').handlers.click();await p.elements.get('confirmStart').handlers.click();
  assert.equal(sent.length,1);assert.equal(sent[0].operation,8);assert.equal(sent[0].mainPlayer,1);assert.equal(sent[0].mainTerm,1);
  assert.equal(new DataView(sent[0].payload.buffer).getUint16(3,true),2);assert.deepEqual(Array.from(p.run('pending.players')),[2]);
});
test('a selected player becoming unavailable blocks confirmation without silently shrinking the draft',async()=>{
  let posts=0;const p=page(async()=>{posts++;assert.fail('Unavailable selected player must not send');});
  p.run('demo.control("stop");meta={...demo.snapshot(),demo:false};devices=meta.devices;feedHealthy=true');await p.run('control("start")');
  p.run('devices=devices.filter(d=>d.kind!=="target"||d.gun!==1);render()');
  assert.equal(p.elements.get('confirmStart').disabled,true);assert.match(p.elements.get('startSelectionStatus').textContent,/Gun 01 no longer ready/);
  assert.equal(p.run('startContext.selected.has(1)'),true);await p.run('confirmStartSelection()');assert.equal(posts,0);
  p.run('selectStartPlayer(1,false)');assert.equal(p.elements.get('confirmStart').disabled,false);assert.equal(p.run('startContext.selected.has(1)'),false);
});
test('newly ready players are shown but never added to an open Start selection automatically',async()=>{
  const p=page();p.run('demo.control("stop");meta={...demo.snapshot(),demo:false};devices=meta.devices;devices.find(d=>d.kind==="gun"&&d.id===3).lowPower=true;feedHealthy=true');
  await p.run('control("start")');assert.deepEqual(Array.from(p.run('[...startContext.selected]')),[1,2]);
  p.run('devices.find(d=>d.kind==="gun"&&d.id===3).lowPower=false;render()');
  assert.deepEqual(Array.from(p.run('[...startContext.selected]')),[1,2]);p.run('selectStartPlayer(3,true)');assert.deepEqual(Array.from(p.run('[...startContext.selected]')),[1,2,3]);
});
test('cancel, Escape, empty selection, lost feed and changed Main never send Start',async()=>{
  for(const change of ['cancel','escape','empty','feed','main','generation','game']){
    let posts=0;const p=page(async()=>{posts++;assert.fail('Stale or cancelled selection must not send');});
    p.run('demo.control("stop");meta={...demo.snapshot(),demo:false};devices=meta.devices;feedHealthy=true');await p.run('control("start")');
    if(change==='cancel')p.elements.get('cancelStart').handlers.click();
    else if(change==='escape')p.elements.get('startConfirm').handlers.cancel();
    else p.run(change==='empty'?'[1,2,3].forEach(id=>selectStartPlayer(id,false))':change==='feed'?'feedHealthy=false;render()':change==='main'?'meta.mainTerm++;render()':change==='generation'?'generation++;render()':'meta.meta.gameId="changed";render()');
    await p.run('confirmStartSelection()');assert.equal(posts,0);
    if(!['cancel','escape'].includes(change))assert.equal(p.elements.get('confirmStart').disabled,true);
  }
});
test('all-standby equipment can inspect Start reasons but cannot confirm or wake any device',async()=>{
  const p=page(async()=>assert.fail('Opening selection never wakes devices'));
  p.run('demo.control("stop");meta={...demo.snapshot(),demo:false};devices=meta.devices;devices.forEach(d=>d.lowPower=true);meta.lowPower=true;feedHealthy=true;render()');
  assert.equal(p.elements.get('matchButton').disabled,false);await p.run('control("start")');
  assert.equal(p.run('startContext.selected.size'),0);assert.equal(p.elements.get('confirmStart').disabled,true);await p.run('confirmStartSelection()');assert.equal(p.run('pending'),null);
});
test('a fresh applied gun-only wake updates the gun without waking its sleeping targets or inventing readiness',()=>{
  const p=page(async()=>assert.fail('Reports must not send controls'));
  p.run('demo.control("stop");meta={...demo.snapshot(),demo:false};devices=meta.devices;devices.forEach(d=>d.lowPower=true);devices.find(d=>d.kind==="gun"&&d.id===meta.mainPlayer).lowPower=false;meta.lowPower=false;feedHealthy=true;render()');
  const asleep=p.run('equipmentPowerButton(devices.find(d=>d.kind==="gun"&&d.id===2))');
  assert.match(asleep,/is-low-power/);assert.match(asleep,/aria-pressed="true"/);
  p.run('devices.find(d=>d.kind==="gun"&&d.id===2).lowPower=false;render()');
  const awake=p.run('equipmentPowerButton(devices.find(d=>d.kind==="gun"&&d.id===2))');
  assert.match(awake,/is-normal-power/);assert.match(awake,/aria-pressed="false"/);assert.doesNotMatch(awake,/is-low-power/);
  assert.equal(p.run('kitPowerState(2)'),null); // Sleeping targets do not become an awake kit.
  const rows=p.run('playerSignals(devices.find(d=>d.kind==="gun"&&d.id===2),devices)');
  assert.notEqual(rows[0].text,'Low power');assert.equal(rows[1].text,'Low power');assert.equal(rows[2].text,'Low power');
  assert.match(p.elements.get('playerOverview').innerHTML,/Gun 02 · Normal power/);
  assert.equal(p.run('kitReady42(devices.find(d=>d.kind==="gun"&&d.id===2),devices,meta)'),false);
  p.run('devices.find(d=>d.kind==="gun"&&d.id===2).online=false;devices.find(d=>d.kind==="gun"&&d.id===2).statusFresh=false;render()');
  assert.equal(p.run('deviceState(devices.find(d=>d.kind==="gun"&&d.id===2))'),'Offline');
  p.run('devices.find(d=>d.kind==="gun"&&d.id===2).lowPower=true'); // Last cached sleep value is not current proof.
  const stale=p.run('equipmentPowerButton(devices.find(d=>d.kind==="gun"&&d.id===2))');
  assert.match(stale,/is-unknown-power/);assert.match(stale,/aria-pressed="mixed"/);assert.doesNotMatch(stale,/is-low-power/);
});
test('authoritative Lives reports do not need known points for life, K/D or exact-shot accuracy',()=>{
  const snapshot=snapshot41([{...gun,playing:1,lives:2,score:null,scoreFresh:false,statsFresh:true,kills:2,deaths:1,shotsKnown:true,shots:4}],{meta:{descriptorKnown:true,gameId:'0100000100000001',gameEnded:false,participantMask:1,mode:'lives',rulesRevision:1},arena:{...arena41(),rules:{...DEFAULT_RULES,mode:'lives',lives:5,minutes:0}}});
  const p=page();p.run('meta='+JSON.stringify(snapshot)+';devices=meta.devices;feedHealthy=true;render()');assert.equal(p.elements.get('gameValueLabel').textContent,'Lives remaining');assert.match(p.elements.get('players').innerHTML,/class="numeric score">2<\/td>/);assert.match(p.elements.get('players').innerHTML,/2 \/ 1/);assert.match(p.elements.get('players').innerHTML,/50%/);assert.equal(p.elements.get('killCount').textContent,'2');
  p.run('devices[0].online=false;render()');assert.match(p.elements.get('players').innerHTML,/class="numeric score">—<\/td>/);assert.doesNotMatch(p.elements.get('players').innerHTML,/Eliminated/);assert.equal(p.elements.get('gameState').textContent,'Game status unknown');
});
test('timed Lives with missing clock reports stays syncing, not untimed or restarted',()=>{
  const snapshot=snapshot41([{...gun,playing:1,lives:5,remainingMs:null}],{meta:{descriptorKnown:true,mode:'lives',gameEnded:false},arena:{...arena41(),rules:{...DEFAULT_RULES,mode:'lives',lives:5,minutes:10}}});const p=page();p.run('meta='+JSON.stringify(snapshot)+';devices=meta.devices;feedHealthy=true;render()');assert.equal(p.elements.get('gameTimer').textContent,'—');assert.equal(p.elements.get('gameClockHint').textContent,'Clock syncing');assert.equal(p.elements.get('addTime').disabled,true);assert.equal(p.elements.get('addTime').hidden,false);
});
test('team tiles place the metric label above its value, separate K/D/ratio and icon accuracy, with players in the footer',()=>{
  const p=page();p.run('dataMode="demo";meta=demo.snapshot();devices=meta.devices;feedHealthy=true;render()');const cards=p.elements.get('teamStandings').innerHTML;assert.match(cards,/team-value[^]*metric-label">Score<[^]*team-score/);assert.match(cards,/team-stats[^]*>K <strong[^]*>D <strong[^]*>Ratio <strong/);assert.match(cards,/team-accuracy"><svg/);assert.match(cards,/<footer><span>2\/2 players/);
  const css=readFileSync(new URL('../web/style.css',import.meta.url),'utf8');assert.match(css,/team-standings\{display:contents\}/);assert.match(css,/game-overview\{display:grid;grid-template-columns/);assert.match(css,/game-clock[^}]*align-self:start/);
});
test('even participating team counts use a clock strip; odd counts preserve the independent tile layout',()=>{
  const p=page();p.run('meta=demo.snapshot();devices=meta.devices;meta.meta.participantMask=3;feedHealthy=true;render()');assert.equal(p.elements.get('gameOverview').classList.contains('clock-strip'),true);
  p.run('meta.meta.participantMask=11;render()');assert.equal(p.elements.get('gameOverview').classList.contains('clock-strip'),false);
  p.run('devices=[];meta.meta={descriptorKnown:false};render()');assert.equal(p.elements.get('gameOverview').classList.contains('clock-strip'),true);
});
test('team editor keeps sixteen bright LED swatches next to each name in one desktop row',()=>{
  const p=page();p.run('meta=demo.snapshot();openTeams()');const html=p.elements.get('teamEditor').innerHTML;assert.equal((html.match(/data-swatch-team=/g)??[]).length,256);assert.match(html,/data-team-name="0"[^]*color-swatches[^]*data-team-color="0"/);assert.doesNotMatch(html,/data-swatch="#8d8d94"/);assert.equal(DEFAULT_TEAMS[0].name,'PINK');assert.equal(DEFAULT_TEAMS[0].color,'#ff00aa');
});
test('explicit all-teams policy includes PINK team zero, while a legacy descriptor retains singleton semantics',()=>{
  const p=page();p.run('dataMode="demo";meta=demo.snapshot();devices=meta.devices;devices[0].team=0;devices[2].team=0;feedHealthy=true;render()');assert.match(p.elements.get('teamStandings').innerHTML,/PINK[^]*title="1,600"/);p.run('meta.meta.teamPolicy="zero-is-solo";render()');assert.doesNotMatch(p.elements.get('teamStandings').innerHTML,/PINK/);
});
test('a running LGM4 game with unknown descriptor policy synchronizes without assuming SOLO or complete team totals',()=>{
  const p=page();p.run('dataMode="demo";meta=demo.snapshot();devices=meta.devices;devices[0].team=0;devices[2].team=0;meta.meta={descriptorKnown:false,teamPolicy:null};feedHealthy=true;render()');assert.equal(p.elements.get('gameState').textContent,'Synchronizing game policy');assert.match(p.elements.get('teamStandings').innerHTML,/PINK[^]*team-score mono" title="—">—/);assert.doesNotMatch(p.elements.get('teamStandings').innerHTML,/title="1,600"/);assert.doesNotMatch(p.elements.get('players').innerHTML,/rank mono">1<\/td>/);
});
test('4.3 legacy nonterminal descriptors expose Stop, not Start, without resuming or inventing a new game',()=>{
  const data=snapshot41([gun],{meta:{descriptorKnown:true,gameId:'0100000100000001',gameEnded:false,teamPolicy:'zero-is-solo',participantMask:1,mode:'score'},setup:{known:true,busy:false,failed:false,errorCode:0,mask:0,requestId:0}}),p=page();p.run('meta='+JSON.stringify(data)+';devices=meta.devices;feedHealthy=true;render()');assert.equal(p.elements.get('matchButton').textContent,'Stop legacy game');assert.equal(p.elements.get('matchButton').disabled,false);assert.match(p.elements.get('gameState').textContent,/Finish legacy game/);
});
test('ending a legacy descriptor under a new arena policy tries one verified old result, never archives the new profile',async()=>{
  let reads=0,posts=0;const p=page(async(path,options)=>{if(options?.method==='POST')posts++;else if(path==='/api/result')reads++;return {ok:false,status:404,text:async()=> 'No stored result'};});p.run('meta=demo.snapshot();meta.demo=false;meta.meta.teamPolicy="zero-is-solo";meta.meta.gameEnded=true;observedGames.add("real:"+meta.meta.gameId)');await p.run('archiveConfirmedResult()');await p.run('archiveConfirmedResult()');assert.equal(reads,1);assert.equal(posts,0);assert.equal(p.run('completedResults.size'),0);assert.match(p.elements.get('notice').textContent,/Legacy game ended; verified result unavailable/);
});
test('a verified matching old result keeps its legacy policy and names when the current arena is4.3',async()=>{
  const current=snapshot41([{...gun,playing:0}],{meta:{descriptorKnown:true,gameId:'0100000100000001',gameEnded:true,participantMask:1,mode:'score',teamPolicy:'zero-is-solo',rulesRevision:1}}),old=structuredClone(current);old.controlVersion=2;old.arena.names=old.arena.names.slice(0,9);old.arena.teams=old.arena.teams.slice(0,8);old.arena.teamPolicy='zero-is-solo';old.arena.names[0]='OLDNAME';current.arena.names[0]='NEWNAME';let saved=null,reads=0;const p=page(async(path,options)=>{if(path==='/api/result'){reads++;return {ok:true,json:async()=>old};}if(options?.method==='POST'){saved=JSON.parse(options.body);return {ok:true,json:async()=>({saved:true})};}return {ok:true,json:async()=>({version:1,games:saved?[saved]:[]})};});p.run('meta='+JSON.stringify(current)+';devices=meta.devices');await p.run('archiveConfirmedResult()');assert.equal(reads,1);assert.equal(saved.version,1);assert.equal(saved.players[0].name,'OLDNAME');assert.notEqual(saved.players[0].name,'NEWNAME');
});
test('FFA is one control3 Main-owned request and only exact job/state reports complete it',async()=>{
  const players=CONFIGURED_GUNS.map(g=>({...gun,id:g.id,playing:0,team:7,controlReady:true})),data=snapshot41(players,{meta:{descriptorKnown:true,gameId:'0100000100000001',gameEnded:true,teamPolicy:'all-teams',participantMask:479,mode:'score'},setup:{known:true,busy:false,failed:false,errorCode:0,mask:0,requestId:0}});let command=null,writes=0;
  const p=page(async(path,options)=>{if(path==='/api/command'){writes++;command=decodeCommand(options.body);data.setup={known:true,busy:true,failed:false,errorCode:0,mask:479,requestId:command.requestId};return {ok:true,json:async()=>({queued:true,status:202,code:0,requestId:command.requestId,revision:10})};}return {ok:true,json:async()=>data};});p.run('meta='+JSON.stringify(data)+';devices=meta.devices;feedHealthy=true;openTeams()');await p.run('startFfaSetup()');assert.equal(writes,1);assert.equal(command.version,4);assert.equal(command.operation,13);assert.equal(p.elements.get('matchButton').disabled,true);assert.equal(p.run('devices[0].team'),7);
  for(const [index,player] of data.devices.entries()){player.team=index;player.teamConfirmed=true;}data.setup={known:true,busy:false,failed:false,errorCode:0,mask:0,requestId:command.requestId+1};await p.run('poll()');assert.notEqual(p.run('pendingSetup'),null);data.setup.requestId=command.requestId;await p.run('poll()');assert.equal(p.run('pendingSetup'),null);assert.equal(p.elements.get('ffaStatus').textContent,'Free-for-all setup confirmed');assert.equal(writes,1);
});
test('verified ACK200 FFA accepts fresh desired teams without claiming a new job or clearing old failed setup',async()=>{
  const players=CONFIGURED_GUNS.map((g,team)=>({...gun,id:g.id,playing:0,team,controlReady:true,adminRevision:9})),data=snapshot41(players,{meta:{descriptorKnown:true,gameEnded:true,teamPolicy:'all-teams'},setup:{known:true,busy:false,failed:true,errorCode:1,mask:1,requestId:987}});let writes=0;const p=page(async(path,options)=>{if(path==='/api/command'){writes++;const c=decodeCommand(options.body);return {ok:true,json:async()=>({status:200,queued:false,code:0,requestId:c.requestId,revision:9})};}return {ok:true,json:async()=>data};});p.run('meta='+JSON.stringify(data)+';devices=meta.devices;feedHealthy=true;openTeams()');await p.run('startFfaSetup()');assert.equal(writes,1);assert.equal(p.run('pendingSetup'),null);assert.equal(p.run('meta.setup.requestId'),987);assert.equal(p.run('meta.setup.failed'),true);assert.match(p.elements.get('ffaStatus').textContent,/already applied.*verified/);assert.doesNotMatch(p.elements.get('ffaPlayers').innerHTML,/Unresolved/);
});
test('ACK200 no-op waits for fresh desired facts and rejects changed authority while ACK202 still needs job ID',async()=>{
  const players=CONFIGURED_GUNS.map((g,team)=>({...gun,id:g.id,playing:0,team,controlReady:true,adminRevision:9})),data=snapshot41(players,{meta:{descriptorKnown:true,gameEnded:true,teamPolicy:'all-teams'},setup:{known:true,busy:false,failed:true,errorCode:1,mask:1,requestId:987}});const p=page(async(path,options)=>{if(path==='/api/command'){const c=decodeCommand(options.body);return {ok:true,json:async()=>({status:200,queued:false,code:0,requestId:c.requestId,revision:9})};}return {ok:true,json:async()=>data};});p.run('meta='+JSON.stringify(data)+';devices=meta.devices;devices[0].team=7;feedHealthy=true;openTeams()');await p.run('startFfaSetup()');assert.equal(p.run('pendingSetup.noop'),true);assert.notEqual(p.elements.get('ffaStatus').textContent,'Free-for-all already applied · verified');data.mainTerm=2;await p.run('poll()');assert.equal(p.run('pendingSetup'),null);assert.match(p.elements.get('ffaStatus').textContent,/applied teams retained/);assert.equal(p.run('noopStillVerified()'),false);
});
test('ACK200 pending no-op completes on fresh desired facts even when the old failed job ID remains unchanged',async()=>{
  const players=CONFIGURED_GUNS.map((g,team)=>({...gun,id:g.id,playing:0,team,controlReady:true,adminRevision:9})),data=snapshot41(players,{meta:{descriptorKnown:true,gameEnded:true,teamPolicy:'all-teams'},setup:{known:true,busy:false,failed:true,errorCode:1,mask:1,requestId:987}});const p=page(async(path,options)=>{if(path==='/api/command'){const c=decodeCommand(options.body);return {ok:true,json:async()=>({status:200,queued:false,code:0,requestId:c.requestId,revision:9})};}return {ok:true,json:async()=>data};});p.run('meta='+JSON.stringify(data)+';devices=meta.devices;devices[0].team=7;feedHealthy=true;openTeams()');await p.run('startFfaSetup()');assert.equal(p.run('pendingSetup.noop'),true);await p.run('poll()');assert.equal(p.run('pendingSetup'),null);assert.equal(p.run('meta.setup.requestId'),987);assert.equal(p.run('meta.setup.failed'),true);assert.match(p.elements.get('ffaStatus').textContent,/already applied.*verified/);
});
test('queued control3 intent retains the caller captured Main proof when current authority changes',async()=>{
  let frame=null;const p=page(async(path,options)=>{frame=decodeCommand(options.body);return {ok:true,json:async()=>({queued:true,status:202,code:0,requestId:frame.requestId,revision:1})};});p.run('meta.mainPlayer=2;meta.mainTerm=99');await p.run('requestPacked("team",{player:1,team:0,expectedRevision:1,mainPlayer:1,mainTerm:7})');assert.equal(frame.mainPlayer,1);assert.equal(frame.mainTerm,7);
});
test('offline FFA preflight sends nothing and partial failure retains applied teams with unresolved state',async()=>{
  let writes=0;const players=CONFIGURED_GUNS.map(g=>({...gun,id:g.id,playing:0,team:7,controlReady:true})),data=snapshot41(players,{meta:{descriptorKnown:true,gameEnded:true,teamPolicy:'all-teams'},setup:{known:true,busy:false,failed:false,errorCode:0,mask:0,requestId:0}});const p=page(async(path,options)=>{if(path==='/api/command'){writes++;const command=decodeCommand(options.body);data.devices[0].team=0;data.setup={known:true,busy:false,failed:true,errorCode:1,mask:478,requestId:command.requestId};return {ok:true,json:async()=>({queued:true,status:202,code:0,requestId:command.requestId,revision:5})};}return {ok:true,json:async()=>data};});p.run('meta='+JSON.stringify(data)+';devices=meta.devices;feedHealthy=true;openTeams();devices[7].online=false');await p.run('startFfaSetup()');assert.equal(writes,0);assert.match(p.elements.get('ffaStatus').textContent,/G09/);p.run('devices[7].online=true');await p.run('startFfaSetup()');await p.run('poll()');assert.equal(writes,1);assert.equal(p.run('pendingSetup'),null);assert.equal(p.run('devices[0].team'),0);assert.equal(p.run('devices[1].team'),7);assert.match(p.elements.get('ffaStatus').textContent,/applied teams retained/);assert.match(p.elements.get('ffaPlayers').innerHTML,/Unresolved/);
});
test('update selection includes configured unseen guns disabled without hiding observed targets',()=>{
  const p=page();p.run('devices='+JSON.stringify([{...gun,id:1,updateReady:true,sharedUpdateReady:true},{kind:'target',id:17,position:'Front',online:true,protocol:5,firmwareCode:407,updateReady:true,sharedUpdateReady:true}])+';renderUpdateSelection()');const html=p.elements.get('updateDeviceChoices').innerHTML;assert.equal((html.match(/data-update-select=/g)??[]).length,9);for(const id of [7,8,9])assert.match(html,new RegExp('data-update-select="gun:'+id+'"[^>]*disabled[^]*Not seen'));assert.match(html,/data-update-select="target:17"/);
});
test('known participant masks exclude same-session foreign guns from game rows, team totals and clocks, but not equipment',()=>{
  const p=page();p.run('meta=demo.snapshot();devices=meta.devices;feedHealthy=true;devices.find(d=>d.kind==="gun"&&d.id===5).online=true;devices.find(d=>d.kind==="gun"&&d.id===5).statusFresh=true;devices.find(d=>d.kind==="gun"&&d.id===5).scoreFresh=true;devices.find(d=>d.kind==="gun"&&d.id===5).score=999999;render()');assert.match(p.elements.get('teamStandings').innerHTML,/BLUE[^]*title="950"[^]*1\/1 players/);assert.doesNotMatch(p.elements.get('players').innerHTML,/data-select="5"/);assert.match(p.elements.get('playerOverview').innerHTML,/data-select="5"/);
  p.run('devices.find(d=>d.kind==="gun"&&d.id===2).online=false;render()');assert.match(p.elements.get('teamStandings').innerHTML,/BLUE[^]*team-score mono" title="—">—/);assert.match(p.elements.get('players').innerHTML,/data-select="2"[^]*Offline/);
  p.run('meta.meta={descriptorKnown:false};render()');assert.match(p.elements.get('players').innerHTML,/data-select="5"/);
});
test('missing authoritative participants get unknown Game-only rows and cannot make team totals look complete',()=>{
  const snapshot=snapshot41([{...gun,team:1}],{meta:{descriptorKnown:true,gameId:'0100000100000001',gameEnded:false,participantMask:33,mode:'score',rulesRevision:1}}),p=page();p.run('meta='+JSON.stringify(snapshot)+';devices=meta.devices;feedHealthy=true;render()');assert.match(p.elements.get('players').innerHTML,/data-select="6"[^]*Awaiting report/);assert.doesNotMatch(p.elements.get('playerOverview').innerHTML,/data-select="6"/);assert.equal(p.elements.get('gameReportState').textContent,'1 / 2 live reports');assert.match(p.elements.get('teamStandings').innerHTML,/RED[^]*team-score mono" title="—">—[^]*1\/\? players/);assert.doesNotMatch(p.elements.get('players').innerHTML,/PLAYER6[^]*Team.*SOLO/);
  p.run('openSettings(6)');assert.equal(p.elements.get('settingsDialog').open,true);assert.match(p.elements.get('settingsState').innerHTML,/Awaiting report/);assert.equal(p.elements.get('settingsControls').disabled,true);assert.equal(p.run('canConfigure42("player",6)'),false);assert.equal(p.run('canConfigure42("name",6)'),false);
});
test('large or negative team values stay compact with exact values available, without reducing figure fonts',()=>{
  const p=page();assert.equal(p.run('formatTeamValue(1600)'),'1,600');assert.equal(p.run('formatTeamValue(-2147483648)'),'-2.1B');p.run('meta=demo.snapshot();devices=meta.devices;devices[0].score=-2147483648;devices[2].score=-200000;feedHealthy=true;render()');const cards=p.elements.get('teamStandings').innerHTML;assert.match(cards,/Exact value: -2,147,683,648/);assert.match(cards,/title="-2,147,683,648"/);const css=readFileSync(new URL('../web/style.css',import.meta.url),'utf8');assert.match(css,/team-main\{display:grid;grid-template-columns:minmax\(0,1fr\) 88px/);assert.match(css,/game-overview\{align-items:stretch\}/);
});
test('compact negative values preserve fitting fractional precision',()=>{const p=page();assert.equal(p.run('formatTeamValue(-1500)'),'-1.5K');});
test('info popup is placed inside its modal top layer, not hidden behind the backdrop',()=>{
  const p=page();p.run('dialogShell={appendChild(node){this.child=node;node.parentElement=this;}};infoButton={dataset:{info:"120 ms radio floor"},closest(){return dialogShell;}};showInfo(infoButton)');assert.equal(p.run('byId("infoPopover").parentElement===dialogShell'),true);assert.equal(p.elements.get('infoPopover').hidden,false);assert.equal(p.elements.get('infoPopover').textContent,'120 ms radio floor');
});
test('global Stop automatically opens a completed result once, including incomplete reports',async()=>{
  const p=page();p.run('dataMode="demo"');await p.run('poll()');p.run('selectView("game");devices[0].scoreFresh=false');await p.run('control("stop",null,true)');await p.run('poll()');assert.equal(p.run('currentView'),'history');assert.equal(p.elements.get('resultPanel').hidden,false);assert.match(p.elements.get('resultContent').innerHTML,/RED wins/);
  assert.equal(p.elements.get('teamsButton').hidden,true);assert.equal(p.elements.get('synchronizeGame').hidden,true);assert.match(p.elements.get('resultContent').innerHTML,/result-complete/);assert.match(p.elements.get('resultContent').innerHTML,/37%/);assert.match(p.elements.get('resultContent').innerHTML,/result-heading[^]*background:rgb/);
  p.run('selectView("scores")');await p.run('poll()');assert.equal(p.run('currentView'),'scores');assert.equal(p.elements.get('teamsButton').hidden,false);
});
test('an observed terminal game with missing reports opens a nice incomplete result, never a fake winner',async()=>{
  const id='0100000100000001',snapshot=snapshot41([{...gun,online:false,statusFresh:false,scoreFresh:false}],{meta:{descriptorKnown:true,gameId:id,gameEnded:true,participantMask:1,mode:'score',rulesRevision:1}});
  const p=page(async(path,options)=>({ok:true,json:async()=>options?.method==='POST'?{saved:true}:{version:1,games:[]}}));p.run('meta='+JSON.stringify(snapshot)+';devices=meta.devices;lastActiveGameId="'+id+'";observedGames.add("real:'+id+'");selectView("game")');const pendingArchive=p.run('archiveConfirmedResult()');assert.match(p.elements.get('resultContent').innerHTML,/Finalizing result/);p.timers.find(timer=>timer.delay===2200).callback();await pendingArchive;
  assert.equal(p.run('currentView'),'history');assert.equal(p.elements.get('resultPanel').hidden,false);assert.match(p.elements.get('resultContent').innerHTML,/Incomplete result/);assert.doesNotMatch(p.elements.get('resultContent').innerHTML,/ wins/);
});
test('an unobserved terminal descriptor cannot archive current future settings as an old result',async()=>{
  let posts=0;const p=page(async(path,options)=>{if(options?.method==='POST')posts++;return {ok:false,text:async()=> 'No saved result'};});p.run('meta={...demo.snapshot(),demo:false};meta.meta.gameEnded=true;meta.arena.rules.reloadMs=9000');const pendingArchive=p.run('archiveConfirmedResult()');await Promise.resolve();assert.equal(posts,0);assert.equal(p.run('completedResults.size'),0);p.timers.find(timer=>timer.delay===2200).callback();await pendingArchive;assert.equal(posts,0);assert.equal(p.run('completedResults.size'),0);
});
test('Real result waits for final credits, freezing only identity/profile/date until settled metrics arrive',async()=>{
  const id='0100000100000001',snapshot=snapshot41([{...gun,score:100}],{meta:{descriptorKnown:true,gameId:id,gameEnded:true,participantMask:1,mode:'score',rulesRevision:1}});let saved=null;
  const p=page(async(path,options)=>{if(path==='/api/result')return {ok:false,text:async()=> 'Result not mounted'};if(options?.method==='POST')saved=JSON.parse(options.body);return {ok:true,json:async()=>({version:1,games:saved?[saved]:[]})};});
  p.run('meta='+JSON.stringify(snapshot)+';devices=meta.devices;lastActiveGameId="'+id+'";observedGames.add("real:'+id+'")');const request=p.run('archiveConfirmedResult()');assert.equal(saved,null);assert.equal(p.run('completedResults.get("real:'+id+'").players[0].score'),null);assert.equal(p.run('completedResults.get("real:'+id+'").winner'),null);
  p.run('meta.devices[0].score=150;meta.devices[0].kills=5;meta.arena.rules.reloadMs=9000;meta.arena.names[0]="SALLY"');p.timers.find(timer=>timer.delay===2200).callback();await request;assert.equal(saved.players[0].score,150);assert.equal(saved.players[0].name,'MICHAEL');assert.equal(saved.rules.reloadMs,2000);assert.deepEqual(saved.winner,{kind:'player',id:1});assert.doesNotMatch(p.elements.get('resultContent').innerHTML,/Finalizing result/);
});
test('authoritative pending result keeps provisional history until a normal settled feed permits final capture',async()=>{
  const id='0100000100000001',snapshot=snapshot41([{...gun,score:100}],{resultPending:true,meta:{descriptorKnown:true,gameId:id,gameEnded:true,participantMask:1,mode:'score',rulesRevision:1}});
  let reads=0,saved=null;const p=page(async(path,options)=>{
    if(path==='/api/result'){reads++;return {ok:true,json:async()=>({...snapshot,resultPending:false,devices:[{...gun,score:150}]})};}
    if(options?.method==='POST')saved=JSON.parse(options.body);
    return {ok:true,json:async()=>({version:1,games:saved?[saved]:[]})};
  });
  p.run('meta='+JSON.stringify(snapshot)+';devices=meta.devices;feedHealthy=true;lastActiveGameId="'+id+'";observedGames.add("real:'+id+'");selectView("game")');
  await p.run('archiveConfirmedResult()');await p.run('archiveConfirmedResult()');
  assert.equal(reads,0);assert.equal(saved,null);assert.equal(p.timers.filter(timer=>timer.delay===2200).length,0);
  assert.equal(p.run('settledGames.has("real:'+id+'")'),false);
  assert.equal(p.run('settlingResults.has("real:'+id+'")'),true);
  assert.equal(p.run('completedResults.get("real:'+id+'").players[0].score'),null);
  assert.match(p.elements.get('resultContent').innerHTML,/Finalizing result/);
  p.run('meta.resultPending=false');const capture=p.run('archiveConfirmedResult()');
  p.timers.find(timer=>timer.delay===2200).callback();await capture;
  assert.equal(reads,1);assert.equal(saved.players[0].score,150);assert.equal(p.run('settledGames.has("real:'+id+'")'),true);
  assert.equal(p.run('settlingResults.has("real:'+id+'")'),false);assert.doesNotMatch(p.elements.get('resultContent').innerHTML,/Finalizing result/);
});
test('result capture rechecks pending proof after its existing delay without fetching or settling early',async()=>{
  const id='0100000100000001',snapshot=snapshot41([{...gun}],{resultPending:false,meta:{descriptorKnown:true,gameId:id,gameEnded:true,participantMask:1,mode:'score',rulesRevision:1}});
  let reads=0,posts=0;const p=page(async(path,options)=>{
    if(path==='/api/result')reads++;if(options?.method==='POST')posts++;
    return {ok:true,json:async()=>({version:1,games:[]})};
  });
  p.run('meta='+JSON.stringify(snapshot)+';devices=meta.devices;feedHealthy=true;observedGames.add("real:'+id+'")');
  const capture=p.run('archiveConfirmedResult()');p.run('meta.resultPending=true');
  p.timers.find(timer=>timer.delay===2200).callback();await capture;
  assert.equal(reads,0);assert.equal(posts,0);assert.equal(p.run('settledGames.has("real:'+id+'")'),false);
  assert.equal(p.run('archiving.has("real:'+id+'")'),false);assert.equal(p.run('settlingResults.has("real:'+id+'")'),true);
});
test('a lost feed preserves a reported pending history fence but never supplies fresh control authority',async()=>{
  const id='0100000100000001',snapshot=snapshot41([{...gun}],{resultPending:false,meta:{descriptorKnown:true,gameId:id,gameEnded:true,participantMask:1,mode:'score',rulesRevision:1}});
  let reads=0,posts=0;const p=page(async(path,options)=>{
    if(path==='/api/result')reads++;if(options?.method==='POST')posts++;
    return {ok:true,json:async()=>({version:1,games:[]})};
  });
  p.run('meta='+JSON.stringify(snapshot)+';devices=meta.devices;feedHealthy=true;observedGames.add("real:'+id+'")');
  const capture=p.run('archiveConfirmedResult()');p.run('meta.resultPending=true;feedHealthy=false');
  assert.equal(p.run('authoritativeResultPending()'),false);
  p.timers.find(timer=>timer.delay===2200).callback();await capture;
  assert.equal(reads,0);assert.equal(posts,0);assert.equal(p.run('settledGames.has("real:'+id+'")'),false);
  assert.equal(p.run('settlingResults.has("real:'+id+'")'),true);assert.match(p.elements.get('resultContent').innerHTML,/Finalizing result/);
});
test('a late pending header does not permanently consume an unobserved game result request',async()=>{
  const id='0100000100000001',snapshot=snapshot41([{...gun}],{resultPending:false,meta:{descriptorKnown:true,gameId:id,gameEnded:true,participantMask:1,mode:'score',rulesRevision:1}});
  let reads=0,posts=0;const p=page(async(path,options)=>{
    if(path==='/api/result'){reads++;return {ok:true,json:async()=>snapshot};}
    if(options?.method==='POST')posts++;
    return {ok:true,json:async()=>({version:1,games:[]})};
  });
  p.run('meta='+JSON.stringify(snapshot)+';devices=meta.devices;feedHealthy=true');
  const waiting=p.run('archiveConfirmedResult()');assert.equal(p.run('resultRequests.has("real:'+id+'")'),true);
  p.run('meta.resultPending=true');p.timers.find(timer=>timer.delay===2200).callback();await waiting;
  assert.equal(reads,0);assert.equal(posts,0);assert.equal(p.run('resultRequests.has("real:'+id+'")'),false);
  p.run('meta.resultPending=false');const captured=p.run('archiveConfirmedResult()');
  p.timers.filter(timer=>timer.delay===2200).at(-1).callback();await captured;
  assert.equal(reads,1);assert.equal(posts,1);assert.equal(p.run('settledGames.has("real:'+id+'")'),true);
});
test('advanced connection is explicit and Wi-Fi never forwards a leftover USB password',async()=>{
  let body;const p=page(async(path,options)=>{if(path==='/api/connect')body=JSON.parse(options.body);return {ok:true,json:async()=>({mode:'gun',status:'connected',route:{transport:'wifi',kind:'gun',origin:'http://192.168.4.1'},demo:false,devices:[]})};});
  p.run('advancedConnection=true;connectionMode="gun";byId("realAddress").value="http://192.168.4.1";byId("realPassword").value="leftover"');await p.run('connectMode("gun")');assert.equal(body.mode,'gun');assert.equal(body.origin,'http://192.168.4.1');assert.ok(!('password' in body));
});
test('admin controls wait for revisioned reports and individual lights work during play',async()=>{
  const p=page();p.run('dataMode="demo";meta=demo.snapshot();devices=meta.devices;feedHealthy=true;openSettings(1)');assert.equal(p.elements.get('settingsLights').disabled,false);
  const before=p.run('devices[0].score');await p.run('control("kill",1)');assert.equal(p.run('devices[0].alive'),1);assert.notEqual(p.run('pending'),null);await p.run('poll()');assert.equal(p.run('devices[0].alive'),0);assert.equal(p.run('devices[0].score'),before);assert.equal(p.run('pending'),null);
  await p.run('control("pause")');await p.run('poll()');assert.equal(p.run('meta.globalAdmin.paused'),true);assert.equal(p.elements.get('pauseGame').textContent,'Resume');assert.equal(p.elements.get('pauseGame').attributes['aria-label'],'Resume game');
});
test('default rules and team lights are distinct encoded datasets and confirmed only from reports',async()=>{
  const p=page();p.run('dataMode="demo";demo.control("stop");meta=demo.snapshot();devices=meta.devices;feedHealthy=true;openRules();byId("ruleReload").value=4000');await p.run('defaultRules("defaults")');assert.equal(p.run('meta.arena.defaults.reloadMs'),2000);await p.run('poll()');assert.equal(p.run('meta.arena.defaults.reloadMs'),4000);assert.equal(p.run('meta.arena.rules.reloadMs'),2000);
  await p.run('defaultRules("resetRules")');await p.run('poll()');assert.equal(p.run('meta.arena.rules.reloadMs'),4000);
  p.run('openTeams();teamsDraft[1].lightsOff=true');await p.run('saveTeamEntry(1)');await p.run('poll()');assert.equal(p.run('meta.arena.teams[1].lightsOff'),true);
});
test('debug copy completes only after clipboard resolution, and demo stays entirely local',async()=>{
  let reads=0;const p=page(async()=>{reads++;return {ok:true,json:async()=>({inventory:[],source:{route:null},capturedAt:null})};});
  p.run('navigator.clipboard.writeText=async()=>{throw new Error("denied")};');await p.run('copyDebug("inventory")');assert.equal(p.elements.get('debugCopyStatus').textContent,'denied');assert.equal(reads,1);
  p.run('dataMode="demo";navigator.clipboard.writeText=async()=>{}');await p.run('copyDebug("bundle")');assert.equal(p.elements.get('debugCopyStatus').textContent,'Copied');assert.equal(reads,1);
});
test('terminal result archive is idempotent, demo-local, and keeps end settings after edits',async()=>{
  const p=page(async()=>assert.fail('Demo result must not reach real history'));p.run('dataMode="demo";demo.control("stop");meta=demo.snapshot();devices=meta.devices');await p.run('archiveConfirmedResult()');await p.run('archiveConfirmedResult()');assert.equal(p.run('demoHistories.length'),1);
  p.run('meta.arena.rules.reloadMs=9000;meta.arena.names[0]="SALLY"');await p.run('archiveConfirmedResult()');assert.equal(p.run('demoHistories[0].rules.reloadMs'),2000);assert.equal(p.run('demoHistories[0].players[0].name'),'MICHAEL');assert.match(p.elements.get('resultContent').innerHTML,/RED wins/);
});
test('hot rules editor uses the reported arena friendly-fire setting',()=>{
  const p=page();p.run('meta.arena.rules.friendlyFire=false;openRules()');assert.equal(p.elements.get('friendlyFire').checked,false);
  p.run('meta.arena.rules.friendlyFire=true;openRules()');assert.equal(p.elements.get('friendlyFire').checked,true);
});
test('pending game/update operations allow inspection but never editing',()=>{
  const p=page();p.run('feedHealthy=true;devices='+JSON.stringify([gun])+';pending={action:"start"}');p.run('openSettings(1)');assert.equal(p.elements.get('settingsDialog')?.open,true);assert.equal(p.elements.get('settingsControls').disabled,true);assert.equal(p.elements.get('saveSettings').disabled,true);
});
test('demo team assignment is local and waits for reported confirmation',async()=>{
  let calls=0;const p=page(async()=>{calls++;assert.fail('must not access hardware');});
  p.run('dataMode="demo";demo.control("stop");devices=demo.snapshot().devices;meta=demo.snapshot();feedHealthy=true;openSettings(1);byId("teamChoice").value=3');
  await p.run('saveSettings({preventDefault(){}})');assert.equal(p.run('devices.find(d=>d.kind==="gun"&&d.id===1).team'),1);
  await p.run('poll()');assert.equal(p.run('devices.find(d=>d.kind==="gun"&&d.id===1).team'),3);assert.equal(p.elements.get('settingsStatus').textContent,'Confirmed by reported revision');assert.equal(calls,0);
});
test('empty state has unknown score, not a made-up zero',()=>{
  const p=page();p.run('render()');assert.match(p.elements.get('players').innerHTML,/No match reports/);assert.equal(p.elements.get('matchButton').disabled,true);assert.equal(p.elements.get('killCount').textContent,'—');
});
test('ready, partial and offline devices remain distinct',()=>{
  const p=page();p.run('feedHealthy=true; devices='+JSON.stringify([gun,{...gun,id:2,back:0},{...gun,id:3,online:false,scoreFresh:false}]));p.run('render()');
  assert.match(p.elements.get('playerOverview').innerHTML,/Partial link/);assert.match(p.elements.get('players').innerHTML,/Offline/);
  assert.equal(p.elements.get('gunsCount').textContent,2);assert.equal(p.elements.get('readyCount').textContent,0);
});
test('leaderboard uses score, then kills, then deaths; stale players are last',()=>{
  const order=rankPlayers([{...gun,id:1,score:50},{...gun,id:2,score:500},{...gun,id:3,score:900,online:false},{...gun,id:4,score:500,kills:5}]);
  assert.deepEqual(order.map(d=>d.id),[4,2,1,3]);
});
test('unknown score never sorts as zero or appears as zero',()=>{
  assert.equal(scoreKnown({...gun,score:null}),false);
  const p=page();p.run('devices='+JSON.stringify([{...gun,score:null,kills:null,deaths:null,scoreFresh:false}]));p.run('render()');
  assert.match(p.elements.get('players').innerHTML,/— \/ —/);assert.doesNotMatch(p.elements.get('playerDetail').innerHTML,/points/);
});
test('scores from a previous match cannot lead the active round',()=>{
  const players=rankPlayers([{...gun,id:1,playing:1,match:15,score:0,kills:0},{...gun,id:2,playing:0,match:12,score:900}]);
  assert.deepEqual(players.map(d=>d.id),[1,2]);
});
test('finished match standings do not mix in older-round scores',()=>{
  const players=rankPlayers([{...gun,id:1,playing:0,match:15,score:0},{...gun,id:2,playing:0,match:12,score:900}],15);
  assert.deepEqual(players.map(d=>d.id),[1,2]);
});
test('radio strings cannot inject markup',()=>{
  const p=page();p.run('devices='+JSON.stringify([{...gun,mac:'<img src=x onerror=evil()>'}]));p.run('render()');
  assert.doesNotMatch(p.elements.get('playerDetail').innerHTML,/<img/);assert.match(p.elements.get('playerDetail').innerHTML,/&lt;img/);
});
test('lost host invalidates old online state and disables controls',async()=>{
  const p=page();p.run('feedHealthy=true;devices='+JSON.stringify([gun]));await p.run('poll()');
  assert.equal(p.elements.get('gunsCount').textContent,0);assert.equal(p.elements.get('matchButton').disabled,true);assert.match(p.elements.get('feed').textContent,/unavailable/);
});
test('controls use one packed POST, finite timeout and a matching acknowledgement',async()=>{
  let request;const p=page(async(url,options)=>{request={url,options};const c=decodeCommand(options.body);return {ok:true,json:async()=>({queued:true,status:202,code:0,requestId:c.requestId,revision:12})};});
  await p.run('send(1,"start")');assert.equal(request.url,'/api/command');assert.equal(request.options.method,'POST');assert.equal(request.options.headers['X-LaserGame-Control'],'1');assert.equal(decodeCommand(request.options.body).operation,6);
});
test('queued is not confirmed until matching reported state arrives',()=>{
  const pending={players:[1],action:'start',match:12};
  assert.equal(confirmed(pending,[gun]),false);
  assert.equal(confirmed(pending,[{...gun,playing:1,match:13}]),false);
  assert.equal(confirmed(pending,[{...gun,playing:1}]),true);
  assert.equal(confirmed({players:[1],action:'lights-off'},[gun]),false);
  assert.equal(confirmed({players:[1],action:'lights-off'},[{...gun,lights:0}]),true);
});
test('match stop confirmation is nonblocking and waits for actual reports',async()=>{
  let stopped=false;const p=page(async(url,options)=>{if(url==='/api/command'){const c=decodeCommand(options.body);stopped=true;return {ok:true,json:async()=>({queued:true,status:202,code:0,requestId:c.requestId,revision:12})};}return {ok:true,json:async()=>snapshot41([{...gun,playing:stopped?0:1}])};});
  p.run('feedHealthy=true;devices='+JSON.stringify([{...gun,playing:1}]));
  await p.run('control("stop")');assert.equal(p.elements.get('stopConfirm').hidden,false);
  await p.elements.get('confirmStop').handlers.click();assert.match(p.elements.get('notice').textContent,/Accepted/);
  await p.run('poll()');assert.equal(p.elements.get('notice').textContent,'Confirmed by device reports');
});
test('Stop is a centered modal with no automatic command and rejects a changed game before confirmation',async()=>{
  let posts=0;const p=page(async()=>{posts++;assert.fail('Changed scope must not stop another game');});p.run('dataMode="demo";meta=demo.snapshot();devices=meta.devices;feedHealthy=true');await p.run('control("stop")');assert.equal(p.elements.get('stopConfirm').open,true);assert.equal(p.elements.get('stopConfirm').hidden,false);assert.equal(p.run('pending'),null);assert.equal(p.run('demo.snapshot().meta.gameEnded'),false);
  p.run('meta.meta.gameId="0100000100000002"');await p.elements.get('confirmStop').handlers.click();assert.equal(p.elements.get('stopConfirm').open,false);assert.match(p.elements.get('notice').textContent,/Game or Main changed/);assert.equal(p.run('demo.snapshot().meta.gameEnded'),false);assert.equal(posts,0);
});
test('header connection indicators use actual route facts, never selected-mode defaults',()=>{
  const p=page();p.run('dataMode="real";connectionMode="usb";sourceInfo={status:"idle",route:null};feedHealthy=false;renderConnectionBadge()');assert.match(p.elements.get('connectionMethod').innerHTML,/status-dot off/);assert.doesNotMatch(p.elements.get('connectionMethod').innerHTML,/USB|G05|192\.168/);
  p.run('sourceInfo={status:"connected",route:{transport:"usb",hostPlayer:7,port:"/dev/cu.actual"}};feedHealthy=true;renderConnectionBadge()');assert.match(p.elements.get('connectionMethod').innerHTML,/status-dot on/);assert.match(p.elements.get('connectionMethod').innerHTML,/USB/);assert.match(p.elements.get('connectionMethod').innerHTML,/G07/);
});
test('player rows, status, firmware and inline Main mark remain compact without replacing input drafts',()=>{
  const p=page();p.run('meta=demo.snapshot();devices=meta.devices;feedHealthy=true;openSettings(1);byId("playerName").value="DRAFT";render()');assert.equal(p.elements.get('playerName').value,'DRAFT');assert.match(p.elements.get('settingsMain').innerHTML,/main-mark/);assert.match(p.elements.get('settingsState').innerHTML,/status-dot/);assert.match(p.elements.get('playerAddresses').innerHTML,/Firmware/);assert.match(p.elements.get('playerOverview').innerHTML,/equipment-title[^]*MICHAEL[^]*main-mark/);
  const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');assert.equal((html.match(/id="pageTitle"/g)??[]).length,1);assert.ok(html.indexOf('id="pageTitle"')<html.indexOf('<main>'));assert.doesNotMatch(html,/class="page-heading"/);assert.match(html,/class="game-overview"/);assert.match(html,/id="stopConfirm" class="stop-dialog"/);
});
test('stale target pairing is not reported as linked',()=>{
  assert.equal(deviceState({kind:'target',online:false,linked:1}),'Offline');
  const p=page();p.run('devices='+JSON.stringify([{kind:'target',protocol:5,id:2,mac:'32:32:32:32:50:02',position:'Back',online:true,linked:0,paired:1,gun:1,age:0}]));p.run('render()');assert.match(p.elements.get('targets').innerHTML,/Unpaired/);assert.match(p.elements.get('unpairedTargetOverview').innerHTML,/Back 2/);
});
test('legacy protocol is a visible update requirement',()=>{assert.equal(deviceState({...gun,protocol:3}),'Update firmware');});
test('uptime format is consistent and unknown values stay unknown',()=>{assert.equal(uptime(3661),'01:01:01');assert.equal(uptime(null),'—');});
test('player inspection never renders null age text',()=>{
  const p=page();p.run('selected=9;render();openSettings(9)');assert.doesNotMatch(p.elements.get('playerDetail').innerHTML,/nulls|undefineds/);
  p.run('devices='+JSON.stringify([{...gun,age:null}])+';render();openSettings(1)');assert.doesNotMatch(p.elements.get('playerAddresses').innerHTML,/nulls|undefineds/);
});
test('no-op rendering preserves existing controls',()=>{
  const p=page();p.run('devices='+JSON.stringify([gun]));p.run('render()');const before=p.elements.get('playerDetail').innerHTML;p.run('render()');assert.equal(p.elements.get('playerDetail').innerHTML,before);
});
test('setup topics are served by the website, not embedded in firmware',()=>{
  const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
  for(const topic of ['connectGuide','usbGuide','otaGuide','protocolGuide'])assert.ok(html.includes(topic));
  assert.ok(html.includes('No extra board'));assert.ok(html.includes('Laptop → Main → equipment'));assert.ok(!html.includes('espota.py'));
  const api=readFileSync(new URL('../lib/LaserGame/console.h',import.meta.url),'utf8');
  assert.ok(!api.includes('dashboard.h')&&!api.includes('text/html'));
});
test('configured player slots have three independent signals',()=>{
  const roster=playerRoster([gun]);
  assert.equal(roster.length,8);assert.equal(roster[7].seen,false);
  assert.deepEqual(playerSignals(roster[0],[]).map(s=>s.state),['on','off','off']);
  assert.deepEqual(playerSignals(roster[7],[]).map(s=>s.state),['off','off','off']);
  const states=playerSignals({...gun,seen:true},[{kind:'target',protocol:5,id:2,finalized:true,gun:1,position:'Front',online:false,age:8},{kind:'target',protocol:5,id:3,finalized:true,gun:1,position:'Back',online:true,linked:false,age:0}]);
  assert.deepEqual(states.map(s=>s.state),['on','off','warn']);
});
test('equipment cards do not call missing saved-kit targets unpaired after registry recovery',()=>{
  const p=page();
  for(const hasSavedKit of [true,null,false]){
    p.run('devices='+JSON.stringify([{...gun,id:3,hasSavedKit,front:0,back:0}])+';meta.devices=devices;feedHealthy=true;render()');
    const text=hasSavedKit===false?'Not paired':'Unknown',html=p.elements.get('playerOverview').innerHTML;
    const start=html.indexOf('data-select="3"'),end=html.indexOf('</article>',start),card=html.slice(start,end);
    assert.match(card,new RegExp('Front</strong><small>'+text+'</small>'));
    assert.match(card,new RegExp('Back</strong><small>'+text+'</small>'));
    assert.doesNotMatch(card,/data-target-setup=/); // No guessed target IDs or inspection routes.
  }
});
test('inventory has eight configured IDs without renumbering; valid observed Gun 6 stays visible and flagged',()=>{
  const configured=playerRoster([]);assert.deepEqual(configured.map(d=>d.id),[1,2,3,4,5,7,8,9]);assert.deepEqual(DEFAULT_NAMES.slice(0,9),['MICHAEL','PAM','JIM','DWIGHT','TOBY','PLAYER6','RYAN','KEVIN','CREED']);
  const observed=playerRoster([{...gun,id:6,name:'SPARE'}]);assert.equal(observed.length,9);assert.equal(observed.find(d=>d.id===6).unconfigured,true);assert.equal(observed.find(d=>d.id===9).unconfigured,false);
  const p=page();p.run('devices='+JSON.stringify([{...gun,id:6,name:'SPARE'}])+';render()');assert.match(p.elements.get('playerOverview').innerHTML,/data-select="6"[^]*Unconfigured/);assert.match(p.elements.get('playerOverview').innerHTML,/CREED/);assert.doesNotMatch(p.elements.get('playerOverview').innerHTML,/ANGELA/);
});
test('a kit owned by unobserved Gun 6 remains loose and grouped once, without inventing a gun',()=>{
  const kit=[{kind:'target',id:17,sibling:42,position:'Front',gun:6,finalized:true,linked:true,online:false},{kind:'target',id:42,sibling:17,position:'Back',gun:6,finalized:true,linked:true,online:false}];assert.equal(playerRoster(kit).some(d=>d.id===6),false);assert.equal(unpairedTargets(kit).length,2);
  const p=page();p.run('devices='+JSON.stringify(kit)+';render()');assert.equal(p.elements.get('unpairedTargetsPanel').hidden,false);assert.equal((p.elements.get('unpairedTargetOverview').innerHTML.match(/class="target-card/g)??[]).length,1);assert.match(p.elements.get('unpairedTargetOverview').innerHTML,/Saved owner G06 · unregistered/);assert.doesNotMatch(p.elements.get('playerOverview').innerHTML,/data-select="6"/);
});
test('player inspection keeps drafts and last-reported identity if an observed unconfigured gun drops from a feed',()=>{
  const p=page();p.run('devices='+JSON.stringify([{...gun,id:6,name:'SPARE'}])+';openSettings(6);byId("playerName").value="DRAFT";devices=[];render()');assert.equal(p.elements.get('playerName').value,'DRAFT');assert.equal(p.elements.get('settingsDialog').open,true);assert.equal(p.elements.get('inspectionFreshness').textContent,'Last reported');assert.match(p.elements.get('settingsTitle').textContent,/G06/);
});
test('demo never fetches or controls hardware',async()=>{
  let calls=0;const p=page(async()=>{calls++;throw new Error('No hardware');});
  p.run('dataMode="demo"');await p.run('poll()');await p.run('send(1,"stop")');
  assert.equal(calls,0);assert.equal(p.elements.get('feed').textContent,'Demo');
});
test('real mode refuses simulated responses',async()=>{
  const p=page(async()=>({ok:true,json:async()=>({demo:true,devices:[gun]})}));
  await p.run('poll()');assert.equal(p.elements.get('gunsCount').textContent,0);assert.match(p.elements.get('connectionStatus').textContent,/refused simulated/);
});
test('switching mode clears old data and rejects an old in-flight response',async()=>{
  let resolve;const p=page(()=>new Promise(r=>{resolve=r;}));
  const oldPoll=p.run('poll()');p.run('chooseSource("demo")');
  resolve({ok:true,json:async()=>({demo:false,devices:[{...gun,score:99999}]})});
  await oldPoll;
  assert.equal(p.elements.get('feed').textContent,'Demo');assert.doesNotMatch(p.elements.get('players').innerHTML,/99,999/);
});
test('a connection form failure survives subsequent polling errors',async()=>{
  const p=page(async url=>({ok:false,status:url==='/api/connect'?502:503,text:async()=>JSON.stringify({error:url==='/api/connect'?{code:'AUTH_FAILED',message:'The gun rejected the API password'}:{code:'NOT_CONNECTED',message:'No API connection yet'}})}));
  p.run('byId("realAddress").value="http://192.168.4.1";byId("realPassword").value="incorrect"');
  await p.elements.get('connectForm').handlers.submit({preventDefault(){}});
  await p.run('poll()');
  assert.equal(p.elements.get('connectError').hidden,false);assert.match(p.elements.get('connectError').textContent,/AUTH_FAILED/);assert.match(p.elements.get('connectError').textContent,/rejected/);
  assert.equal(p.elements.get('connectButton').disabled,false);assert.equal(p.elements.get('realPassword').value,'');
});
test('USB requires explicit possible-reset acknowledgement',async()=>{
  const p=page();p.run('connectionMode="usb";advancedConnection=true');
  await p.elements.get('connectForm').handlers.submit({preventDefault(){}});
  assert.match(p.elements.get('connectError').textContent,/restart/);
  assert.equal(p.elements.get('connectError').hidden,false);
});
test('Android starts in real mode with native connection instructions',()=>{
  const p=page(undefined,true);
  assert.equal(p.run('dataMode'),'real');
  assert.equal(p.elements.get('transportToggle').hidden,true);
  assert.equal(p.elements.get('passwordField').hidden,true);
  assert.equal(p.elements.get('realAddress').required,false);
});
test('Wi-Fi connection submits no password or host number',async()=>{
  let data;const p=page(async(url,options)=>{if(url==='/api/connect')data=JSON.parse(options.body);return {ok:true,json:async()=>url==='/api/connect'?{connected:true}:{demo:false,hostPlayer:5,devices:[]}};});
  await p.elements.get('connectForm').handlers.submit({preventDefault(){}});
  assert.ok(!('password' in data));assert.equal(data.mode,'auto');assert.ok(!('ssid' in data));assert.ok(!('hostPlayer' in data));
});
test('fleet selection requires stable-power acknowledgement and demo never uploads',async()=>{
  const p=page(()=>assert.fail('Demo must not upload'));
  p.run('dataMode="demo";demo.control("stop");devices=demo.snapshot().devices;meta=demo.snapshot();feedHealthy=true;requestUpdate()');
  assert.equal(p.elements.get('updatesDialog').open,true);
  assert.equal(p.elements.get('prepareUpdates').disabled,true);
  p.run('updateSelection=new Set(["gun:1","target:19"]);byId("updatesConsent").checked=true;renderUpdateSelection()');
  await p.run('startFleetUpdate()');assert.equal(p.elements.get('updatesDialog').open,false);
  assert.match(p.elements.get('uploadList').innerHTML,/Demo preview/);
});
test('failed dashboard startup has a visible error and reload action',()=>{
  const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
  assert.match(html,/id="uiError"/);assert.match(html,/id="uiReload"/);
  assert.match(html,/data-ui-ready/);assert.match(html,/unhandledrejection/);
});
test('equipment lamps mean offline, online waiting, and paired only',()=>{
  assert.equal(equipmentLamp({...gun,online:false},true),'off');
  assert.equal(equipmentLamp(gun,false),'warn');
  assert.equal(equipmentLamp(gun,true),'on');
  assert.equal(equipmentLamp({...gun,statusFresh:false},true),'warn');
  assert.equal(equipmentLamp({...gun,protocol:4},true),'warn');
  assert.equal(playerSignals({...gun,front:0,back:0},[])[0].state,'warn');
});
test('targets only group after a real association, not a remembered owner',()=>{
  const waiting={kind:'target',id:18,position:'Back',gun:9,paired:1,linked:0,finalized:false,online:true,protocol:5};
  assert.equal(targetAssociated(waiting),false);assert.deepEqual(unpairedTargets([gun,waiting]),[waiting]);
  const linked={...waiting,gun:1,linked:1,finalized:true};
  assert.equal(playerKit(gun,[gun,linked])[1],linked);assert.equal(unpairedTargets([gun,linked]).length,0);
  const signals=playerSignals(gun,[linked]);assert.equal(signals[2].label,'Back 18');assert.equal(signals[2].state,'on');
  const offline={...linked,online:false,linked:0};
  assert.equal(playerKit(gun,[offline])[1],offline);assert.equal(playerSignals(gun,[offline])[2].state,'off');
  assert.equal(targetAssociated({...linked,finalized:undefined}),true); // Existing 4.0 link report.
  assert.equal(targetAssociated({...linked,finalized:false}),false);
});
test('a busy feed preserves recent lamps but pauses controls; four seconds expires them',async()=>{
  let now=10000,good=true;class Clock extends Date{static now(){return now;}}
  const p=page(async()=>good?{ok:true,json:async()=>({demo:false,hostPlayer:1,devices:[gun]})}:{ok:false,status:503,text:async()=>JSON.stringify({error:{code:'HOST_BUSY',message:'Memory busy'}})},false,Clock);
  await p.run('poll()');good=false;now+=1000;await p.run('poll()');
  assert.equal(p.elements.get('gunsCount').textContent,1);assert.equal(p.elements.get('matchButton').disabled,true);
  assert.equal(p.elements.get('connectForm').hidden,true);assert.match(p.elements.get('feed').textContent,/delayed/);
  assert.match(p.elements.get('connectionStatus').textContent,/Controls paused/);
  now=14000;await p.run('poll()');assert.equal(p.elements.get('gunsCount').textContent,0);assert.match(p.elements.get('playerOverview').innerHTML,/signal off/);
  good=true;now+=100;await p.run('poll()');assert.equal(p.elements.get('gunsCount').textContent,1);assert.equal(p.elements.get('feed').textContent,'Real · connected');
});
test('individual old reports expire inside the feed grace window',async()=>{
  let now=10000,good=true;class Clock extends Date{static now(){return now;}}
  const p=page(async()=>good?{ok:true,json:async()=>({demo:false,hostPlayer:1,devices:[{...gun,age:3}]})}:{ok:false,status:503,text:async()=>JSON.stringify({error:{code:'HOST_BUSY',message:'Busy'}})},false,Clock);
  await p.run('poll()');good=false;now+=1500;await p.run('poll()');assert.equal(p.elements.get('gunsCount').textContent,0);
});
test('programming and invalid-source errors bypass feed grace',async()=>{
  for(const code of ['MAIN_UPDATING','SOURCE_CHANGED','WIFI_CHANGED','PROTOCOL_MISMATCH']){
    let now=10000,good=true;class Clock extends Date{static now(){return now;}}
    const p=page(async()=>good?{ok:true,json:async()=>({demo:false,hostPlayer:1,devices:[gun]})}:{ok:false,status:503,text:async()=>JSON.stringify({error:{code,message:'Source unavailable'}})},false,Clock);
    await p.run('poll()');good=false;now+=100;await p.run('poll()');assert.equal(p.elements.get('gunsCount').textContent,0,code);assert.doesNotMatch(p.elements.get('feed').textContent,/delayed/);
  }
});
test('a source-mode switch cannot reuse a recent feed for grace',async()=>{
  let now=10000,good=true;class Clock extends Date{static now(){return now;}}
  const p=page(async()=>good?{ok:true,json:async()=>({demo:false,hostPlayer:1,devices:[gun]})}:{ok:false,status:503,text:async()=>JSON.stringify({error:{code:'HOST_BUSY',message:'Busy'}})},false,Clock);
  await p.run('poll()');p.run('chooseSource("demo")');good=false;p.run('chooseSource("real")');await p.run('poll()');assert.equal(p.elements.get('gunsCount').textContent,0);assert.doesNotMatch(p.elements.get('feed').textContent,/delayed/);
});
test('Android displays the discovered home endpoint instead of the arena address',async()=>{
  const p=page(async path=>({ok:true,json:async()=>path==='/api/source'?{mode:'home',status:'connected',route:{transport:'wifi',kind:'home',origin:'http://192.168.1.14',hostPlayer:1}}:{demo:false,hostPlayer:1,origin:'http://192.168.1.14',devices:[gun]}}),true);
  await p.run('poll()');assert.equal(p.elements.get('hostAddress').textContent,'192.168.1.14');
});
test('update selection waits for current Main control readiness',()=>{
  const p=page();p.run('feedHealthy=true;devices='+JSON.stringify([{...gun,updateReady:true,sharedUpdateReady:true,controlReady:false}])+';requestUpdate()');
  assert.match(p.elements.get('updateDeviceChoices').innerHTML,/Awaiting Main synchronization/);
  assert.match(p.elements.get('updateDeviceChoices').innerHTML,/disabled/);
  assert.equal(p.elements.get('prepareUpdates').disabled,true);
});
test('updating targets use a transfer lamp without changing offline flags, counts or kit association',()=>{
  const target={kind:'target',protocol:5,id:17,gun:1,position:'Front',finalized:true,linked:false,online:false,age:5};
  const p=page();p.run('feedHealthy=true;devices='+JSON.stringify([gun,target])+';otaJob={state:"uploading",devices:[{kind:"target",id:17,state:"uploading"}]};otaLastReportAt=Date.now();render()');
  assert.match(p.elements.get('targets').innerHTML,/Updating/);
  assert.match(p.elements.get('equipment').innerHTML,/Updating/);
  assert.match(p.elements.get('playerOverview').innerHTML,/signal transfer[^]*Front 17[^]*Updating/);
  assert.equal(p.elements.get('targetsCount').textContent,0);
  assert.equal(p.run('devices[1].online'),false);assert.equal(p.run('devices[1].updating'),undefined);
  p.run('devices[1].finalized=false;render()');
  assert.match(p.elements.get('unpairedTargetOverview').innerHTML,/Updating/);
  assert.match(p.elements.get('unpairedTargetOverview').innerHTML,/target-presence transfer/);
});
test('updating placeholders never invent presence, score, version or a target position',()=>{
  const target={kind:'target',id:17,gun:1,position:'Front',finalized:true,online:true,firmwareCode:400};
  const original=[{...gun,online:false,scoreFresh:false}];
  const display=withUpdateStatus(original,[{kind:'target',id:17},{kind:'target',id:18},{kind:'gun',id:9}],[target]);
  assert.equal(display[1].position,'Front');assert.equal(display[1].online,false);assert.equal(display[1].scoreFresh,false);
  assert.equal(display[2].position,undefined);assert.equal(firmwareLabel(display[2]),'—');assert.equal(scoreKnown(display[3]),false);
  assert.equal(playerSignals(original[0],display)[1].text,'Updating');assert.equal(playerSignals(original[0],display)[1].state,'transfer');
  assert.equal(original[0].updating,undefined);assert.equal(target.online,true);
  const p=page();p.run('devices='+JSON.stringify(original)+';updateReports='+JSON.stringify([target])+';otaJob={state:"uploading",devices:[{kind:"target",id:17,state:"uploading"},{kind:"target",id:18,state:"preparing"},{kind:"gun",id:9,state:"restarting"}]};otaLastReportAt=Date.now();render()');
  assert.match(p.elements.get('targets').innerHTML,/Target 18/);assert.match(p.elements.get('unpairedTargetOverview').innerHTML,/Target 18[^]*Updating/);
  assert.equal(p.elements.get('targetsCount').textContent,0);assert.equal(p.elements.get('readyCount').textContent,0);assert.equal(p.elements.get('killCount').textContent,'—');
  p.run('selected=9;render()');assert.match(p.elements.get('playerDetail').innerHTML,/Updating/);assert.doesNotMatch(p.elements.get('playerDetail').innerHTML,/points/);
});
test('stale, failed and completed updater jobs cannot mask offline equipment',()=>{
  let now=1000;class Clock extends Date{static now(){return now;}}
  const p=page(undefined,false,Clock),target={kind:'target',protocol:5,id:17,online:false};
  p.run('devices='+JSON.stringify([target])+';otaJob={state:"uploading",devices:[{kind:"target",id:17,state:"uploading"}]};otaLastReportAt=Date.now();render()');
  assert.match(p.elements.get('targets').innerHTML,/Updating/);
  now=11000;p.run('render()');assert.doesNotMatch(p.elements.get('targets').innerHTML,/Updating/);assert.match(p.elements.get('targets').innerHTML,/Offline/);
  for(const state of ['complete','failed']){
    p.run('otaJob.state='+JSON.stringify(state)+';otaLastReportAt=Date.now();render()');assert.doesNotMatch(p.elements.get('targets').innerHTML,/Updating/);
  }
});
test('external jobs refresh updating status and idle polling continues on laptop Real',async()=>{
  const job={state:'uploading',devices:[{kind:'target',id:17,state:'uploading'}]};
  const p=page(async url=>({ok:true,json:async()=>url==='/api/ota/status'?job:{}}),false,Date,'127.0.0.1');
  p.run('dataMode="real"');await p.run('pollOtaJob()');
  assert.match(p.elements.get('unpairedTargetOverview').innerHTML,/Target 17[^]*Updating/);
  assert.ok(p.timers.some(timer=>timer.handler==='pollOtaJob'&&timer.delay===1000));
  job.state='idle';await p.run('pollOtaJob()');
  assert.ok(p.timers.some(timer=>timer.handler==='pollOtaJob'&&timer.delay===5000));
  assert.doesNotMatch(p.elements.get('unpairedTargetOverview').innerHTML,/Updating/);
});
test('old in-flight updater replies are rejected after a source change',async()=>{
  let resolve;const p=page(()=>new Promise(r=>{resolve=r;}));
  const old=p.run('pollOtaJob()');p.run('chooseSource("demo")');
  resolve({ok:true,json:async()=>({state:'uploading',devices:[{kind:'target',id:17,state:'uploading'}]})});await old;
  assert.equal(p.run('otaLastReportAt'),null);assert.doesNotMatch(p.elements.get('unpairedTargetOverview').innerHTML,/Updating/);
});
test('firmware versions are factual and stale/offline values are marked last known',()=>{
  assert.equal(firmwareVersion(400),'4.0');assert.equal(firmwareVersion(303),'3.3');assert.equal(firmwareVersion(410),'4.10');
  for(const code of [null,undefined,0,'400',NaN,400.1])assert.equal(firmwareVersion(code),'—');
  assert.equal(firmwareLabel({...gun,firmwareCode:400}),'4.0');
  assert.equal(firmwareLabel({...gun,firmwareCode:400,statusFresh:false}),'4.0 · last known');
  assert.equal(firmwareLabel({...gun,firmwareCode:303,online:false}),'3.3 · last known');
  const target={kind:'target',protocol:5,id:17,position:'Front',gun:0,online:false,firmwareCode:303};
  const p=page();p.run('devices='+JSON.stringify([{...gun,firmwareCode:400},target])+';render()');
  assert.match(p.elements.get('playerOverview').innerHTML,/FW 4\.0/);
  assert.match(p.elements.get('unpairedTargetOverview').innerHTML,/Firmware 3\.3 · last known/);
  assert.match(p.elements.get('targets').innerHTML,/3\.3 · last known/);assert.match(p.elements.get('equipment').innerHTML,/4\.0/);
});
test('USB inventory only reads ports/source and never guesses a CH340 role',async()=>{
  const calls=[];let source={connected:true,transport:'wifi',hostPlayer:9};
  const p=page(async(url,options={})=>{calls.push({url,method:options.method??'GET'});return {ok:true,json:async()=>url==='/api/ports'?{ports:[{port:'/dev/cu.usbserial-123',description:'CH340 <serial>'}]}:source};},false,Date,'127.0.0.1','?source=demo');
  p.run('dataMode="real"');await p.run('refreshUsbConnections()');p.run('render()');
  assert.equal(p.elements.get('usbConnectionsPanel').hidden,false);
  assert.match(p.elements.get('usbConnections').innerHTML,/Not inspected/);assert.match(p.elements.get('usbConnections').innerHTML,/CH340 &lt;serial&gt;/);
  assert.doesNotMatch(p.elements.get('usbConnections').innerHTML,/Target|Gun|Monitoring/);
  assert.match(p.elements.get('targets').innerHTML,/No target reports/);
  source={connected:true,transport:'usb',hostPlayer:9,port:'/dev/cu.usbserial-123'};await p.run('refreshUsbConnections()');
  assert.match(p.elements.get('usbConnections').innerHTML,/Monitoring · Gun 09/);
  assert.ok(calls.every(call=>call.method==='GET'&&['/api/ports','/api/source'].includes(call.url)));
});
test('USB inventory is hidden and does not enumerate ports in demo or Android',async()=>{
  for(const android of [false,true]){
    const calls=[];const p=page(async url=>{calls.push(url);return {ok:true,json:async()=>({})};},android,Date,'127.0.0.1','?source=demo');
    p.run('dataMode='+JSON.stringify(android?'real':'demo'));await p.run('refreshUsbConnections()');p.run('render()');
    assert.equal(p.elements.get('usbConnectionsPanel').hidden,true);assert.ok(!calls.includes('/api/ports'));
  }
});
test('plain laptop URL defaults to Real and explicit Demo never falls back from failures',async()=>{
  const p=page(async url=>({ok:true,json:async()=>url==='/api/ports'?{ports:[]}:url==='/api/ota/status'?{state:'idle'}:url==='/api/devices'?{demo:false,devices:[]}:{}}),false,Date,'127.0.0.1');
  assert.equal(p.run('dataMode'),'real');await p.run('poll()');assert.equal(p.run('devices.length'),0);
  const demoCalls=[],demoPage=page(async url=>{demoCalls.push(url);return {ok:true,json:async()=>({})};},false,Date,'127.0.0.1','?source=demo');
  assert.equal(demoPage.run('dataMode'),'demo');await demoPage.run('poll()');assert.ok(demoPage.run('devices.length')>0);assert.ok(!demoCalls.includes('/api/devices'));
  const failed=page(undefined,false,Date,'127.0.0.1');await failed.run('poll()');
  assert.equal(failed.run('dataMode'),'real');assert.equal(failed.run('devices.length'),0);assert.match(failed.elements.get('feed').textContent,/unavailable/);
});

test('Main commit suppresses offline claims but real device-offline reports remain offline',async()=>{
  let error='MAIN_UPDATING';
  const p=page(async()=>({ok:false,status:503,text:async()=>JSON.stringify({error:{code:error,message:'Source not currently available'}})}));
  const main={...gun,id:9,online:false},target={kind:'target',protocol:5,id:18,online:false};
  p.run('devices='+JSON.stringify([main,target])+';otaJob={state:"uploading",hostPlayer:9,devices:[{kind:"gun",id:9,state:"restarting"}]};otaLastReportAt=Date.now()');
  await p.run('poll()');assert.match(p.elements.get('equipment').innerHTML,/Updating/);assert.match(p.elements.get('targets').innerHTML,/Monitoring paused/);
  p.run('otaJob.devices=[{kind:"target",id:17,state:"uploading"}]');error='NETWORK_UNREACHABLE';await p.run('poll()');
  assert.match(p.elements.get('targets').innerHTML,/Offline/);assert.doesNotMatch(p.elements.get('targets').innerHTML,/Monitoring paused/);assert.equal(p.elements.get('gunsCount').textContent,0);
  const realOffline=page(async()=>({ok:true,json:async()=>({demo:false,hostPlayer:9,devices:[main,target]})}));
  realOffline.run('otaJob={state:"uploading",hostPlayer:9,devices:[{kind:"target",id:17,state:"uploading"}]};otaLastReportAt=Date.now()');
  await realOffline.run('poll()');assert.match(realOffline.elements.get('targets').innerHTML,/Offline/);assert.doesNotMatch(realOffline.elements.get('targets').innerHTML,/Monitoring paused/);
});
test('receiver streaming restores only stale kit topology and stops additional monitor requests',async()=>{
  let calls=0,now=1000;class Clock extends Date{static now(){return now;}}
  const main={...gun,id:9,online:false,statusFresh:false,scoreFresh:false};
  const targets=[17,18].map(id=>({kind:'target',protocol:5,id,gun:9,position:id===17?'Front':'Back',finalized:true,linked:true,online:false,statusFresh:false,scoreFresh:false,firmwareCode:400}));
  const p=page(async path=>{if(path==='/api/devices')calls++;return {ok:true,json:async()=>({demo:false,devices:[]})};},false,Clock);
  p.run('otaJob='+JSON.stringify({state:'uploading',hostPlayer:9,index:0,devices:[{kind:'target',id:17,state:'uploading'}],lastKnownDevices:[main,...targets]})+';otaLastReportAt=Date.now();feedErrorCode="RECEIVER_UPDATING";render()');
  assert.equal(p.elements.get('hostMode').textContent,'Direct home-Wi-Fi maintenance');
  assert.match(p.elements.get('playerOverview').innerHTML,/Front 17[^]*Updating[^]*Back 18[^]*Unknown/);
  assert.match(p.elements.get('equipment').innerHTML,/Gun 09[^]*Monitoring paused/);assert.equal(p.elements.get('targetsCount').textContent,'—');assert.equal(p.elements.get('killCount').textContent,'—');
  assert.equal((p.elements.get('targets').innerHTML.match(/<tr>/g)??[]).length,2);
  await p.run('poll()');assert.equal(calls,0);
  now=11000;p.run('render()');assert.doesNotMatch(p.elements.get('targets').innerHTML,/Updating|Monitoring paused/);
  await p.run('poll()');assert.equal(calls,1);assert.match(p.elements.get('targets').innerHTML,/No target reports/);
});
test('player backgrounds use reported hue and unseen players stay neutral',()=>{
  assert.match(playerCardStyle(gun),/hsl\(90 32% 13%\)/);
  for(const change of [{seen:false},{hue:null},{hue:'64'},{hue:256}])assert.equal(playerCardStyle({...gun,...change}),'');
  const p=page();p.run('devices='+JSON.stringify([gun])+';render()');
  assert.match(p.elements.get('playerOverview').innerHTML,/style="--kit-surface:rgb\(/);
  const unknown=p.elements.get('playerOverview').innerHTML.match(/<button[^>]*data-select="9"[^>]*>/)[0];assert.doesNotMatch(unknown,/style=/);
});
test('player-card and score-row clicks open the same configuration and inspection dialog',()=>{
  const p=page();p.run('feedHealthy=true;devices='+JSON.stringify([gun])+';render()');
  const event={target:{closest:selector=>selector==='[data-select]'?{dataset:{select:'1'}}:null}};
  p.elements.get('playerOverview').handlers.click(event);assert.equal(p.elements.get('settingsDialog').open,true);assert.equal(p.elements.get('settingsTitle').textContent,'MICHAEL · G01');assert.equal(p.elements.get('settingsControls').disabled,false);
  p.elements.get('settingsDialog').close();p.elements.get('players').handlers.click(event);assert.equal(p.elements.get('settingsDialog').open,true);
  p.elements.get('settingsDialog').close();p.elements.get('playerOverview').handlers.click({target:{closest:()=>({dataset:{select:'9'}})}});
  assert.equal(p.elements.get('settingsDialog').open,true);assert.equal(p.elements.get('teamChoice').disabled,true);assert.equal(p.elements.get('saveSettings').disabled,true);assert.match(p.elements.get('settingsState').innerHTML,/Not seen/);
});
test('player inspection has read-only identities, real routes, roles, targets and diagnostics',()=>{
  const targets=[17,18].map(id=>({kind:'target',id,position:id===17?'Front':'Back',gun:1,finalized:true,online:true,linked:true,protocol:5,mac:'32:32:32:32:50:'+id.toString(16),firmwareCode:400,heap:32000,gap:22,rx:50,drops:1,uptime:70}));
  const p=page();p.run('feedHealthy=true;devices='+JSON.stringify([{...gun,firmwareCode:400,heap:24000,gap:30,rx:99,drops:0,uptime:100},...targets])+';meta={hostPlayer:1,mainPlayer:1,mainTerm:12,channel:6,ap:{ssid:"LaserGame-1",ip:"192.168.4.1"},home:{connected:true,ip:"192.168.1.99"},radioIdentity:{ap:"32:32:32:32:32:02"}};connectionOrigin="http://192.168.1.99";openSettings(1)');
  const addresses=p.elements.get('playerAddresses').innerHTML;assert.match(p.elements.get('settingsMain').innerHTML,/Main \/ Admin/);
  for(const fact of ['Radio MAC','32:32:32:32:32:01','LaserGame-1 · 192.168.4.1','http://192.168.1.99','Target 17','Target 18'])assert.ok(addresses.includes(fact),fact);
  const diagnostics=p.elements.get('playerDiagnostics').innerHTML;assert.match(diagnostics,/Front 17/);assert.match(diagnostics,/Back 18/);assert.match(diagnostics,/30 ms/);assert.match(diagnostics,/99 \/ 0/);
  const modal=readFileSync(new URL('../web/index.html',import.meta.url),'utf8').split('<dialog id="settingsDialog"')[1].split('</dialog>')[0];
  assert.doesNotMatch(modal,/<input[^>]*(?:mac|sibling|targetId|factory)/i);
  p.run('byId("teamChoice").value=4;byId("colorChoice").value=150;devices[0].heap=20000;render()');
  assert.equal(p.elements.get('teamChoice').value,4);assert.equal(p.elements.get('colorChoice').value,150);assert.match(p.elements.get('playerDiagnostics').innerHTML,/20 KB/);
});
test('inspection remains available offline, in a match and during OTA but cannot write',async()=>{
  for(const setup of ['devices[0].online=false','devices[0].statusFresh=false','devices[0].playing=1','pendingUpdate={fleet:true}']){
    let writes=0;const p=page(async()=>{writes++;assert.fail('read-only inspection must not send');});
    p.run('feedHealthy=true;devices='+JSON.stringify([gun])+';'+setup+';openSettings(1)');
    assert.equal(p.elements.get('settingsDialog').open,true);assert.equal(p.elements.get('teamChoice').disabled,setup!=='devices[0].playing=1');assert.equal(p.elements.get('settingsLights').disabled,setup!=='devices[0].playing=1');
    await p.run('saveSettings({preventDefault(){}})');assert.equal(writes,0);
  }
});
test('hot rules send one complete transaction and wait for actual revision',async()=>{
  const data=snapshot41([gun]),writes=[];const p=page(async(url,options)=>{if(url==='/api/command'){const c=decodeCommand(options.body);writes.push(c);data.arena.rules=rulesFromBytes(c.payload);data.arena.revisions.rules=2;data.devices=[{...gun,setupRevs:{names:1,teams:1,rules:2}}];return {ok:true,json:async()=>({queued:true,status:202,code:0,requestId:c.requestId,revision:2})};}return {ok:true,json:async()=>data};});
  p.run('feedHealthy=true;devices='+JSON.stringify([gun])+';openRules();byId("ruleRespawn").value=10000');
  await p.run('saveRules({preventDefault(){}})');assert.equal(writes.length,1);assert.equal(writes[0].operation,4);assert.equal(p.run('meta.arena.revisions.rules'),1);
  await p.run('poll()');assert.equal(p.elements.get('rulesStatus').textContent,'Confirmed by reported revision');
  await p.run('saveRules({preventDefault(){}})');assert.equal(writes.length,1);assert.equal(p.elements.get('rulesStatus').textContent,'No changes');
});
test('global Stop confirms only original participants, never waits on a foreign gun, and retains missing original guns',async()=>{
  const data=snapshot41([{...gun,id:1,playing:1},{...gun,id:4,playing:1},{...gun,id:8,match:99,playing:0}],{hostPlayer:4,mainPlayer:4,meta:{descriptorKnown:true,gameId:'0100000100000001',gameEnded:false,participantMask:9,mode:'score',teamPolicy:'all-teams'}});
  const p=page(async(url,options)=>{const c=decodeCommand(options.body);assert.equal(c.operation,8);assert.equal(c.payload[0],2);return {ok:true,json:async()=>({status:202,code:0,requestId:c.requestId,revision:12})};});
  p.run('meta='+JSON.stringify(data)+';devices=meta.devices;feedHealthy=true');
  await p.run('control("stop",null,true)');assert.deepEqual(Array.from(p.run('pending.players')),[1,4]);
  p.run('devices[0].playing=devices[1].playing=0;devices[2].online=false');assert.equal(p.run('actionConfirmed(pending)'),false);
  p.run('meta.meta.gameEnded=true');assert.equal(p.run('actionConfirmed(pending)'),true);
  p.run('devices[0].playing=null');assert.equal(p.run('actionConfirmed(pending)'),false);p.run('devices[0].playing=0;devices[0].match=99');assert.equal(p.run('actionConfirmed(pending)'),false);
  p.run('devices[0].match=12;devices[0].online=false');assert.equal(p.run('actionConfirmed(pending)'),false);
  assert.equal(p.run('actionTimeoutMessage(pending)'),'Stop not confirmed · G01');
  p.run('pending=null;devices=devices.filter(d=>d.id!==1)');await p.run('control("stop",null,true)');assert.deepEqual(Array.from(p.run('pending.players')),[1,4]);
});
test('invalid hot-rule limits never send a packed command',async()=>{
  let writes=0;const p=page(async(path,options)=>{if(options?.method==='POST'){writes++;assert.fail('invalid rule must not be sent');}return {ok:true,json:async()=>({version:1,presets:DEFAULT_PRESETS})};});
  p.run('feedHealthy=true;devices='+JSON.stringify([gun])+';openRules();byId("ruleAmmo").value=100');
  await p.run('saveRules({preventDefault(){}})');assert.equal(writes,0);assert.match(p.elements.get('rulesStatus').textContent,/Invalid rules/);
});
test('the player-dialog light button uses the existing confirmed lobby control',async()=>{
  const p=page();p.run('dataMode="demo";demo.control("stop");devices=demo.snapshot().devices;feedHealthy=true;openSettings(1)');
  await p.elements.get('settingsLights').handlers.click();assert.equal(p.elements.get('settingsLights').disabled,true);assert.match(p.elements.get('settingsStatus').textContent,/Waiting for lights/);
  await p.run('poll()');assert.equal(p.run('devices.find(d=>d.kind==="gun"&&d.id===1).lights'),0);assert.equal(p.elements.get('settingsLights').textContent,'Lights on');assert.equal(p.elements.get('settingsStatus').textContent,'Demo state updated');
});
test('background USB refresh never re-enters loading after an initial empty list',async()=>{
  let resolve,wait=false;
  const p=page(async url=>url==='/api/ports'&&wait?new Promise(r=>{resolve=r;}):{ok:true,json:async()=>url==='/api/ports'?{ports:[]}:{}} ,false,Date,'127.0.0.1','?source=demo');
  p.run('dataMode="real"');await p.run('refreshUsbConnections()');const before=p.elements.get('usbConnections').innerHTML;
  assert.match(before,/No USB serial devices/);wait=true;const next=p.run('refreshUsbConnections()');
  assert.equal(p.elements.get('usbConnections').innerHTML,before);assert.equal(p.elements.get('usbConnectionsStatus').textContent,'');
  resolve({ok:true,json:async()=>({ports:[]})});await next;assert.equal(p.elements.get('usbConnections').innerHTML,before);
});
test('a background USB listing error retains detected ports and stays local',async()=>{
  let good=true;
  const p=page(async url=>url==='/api/ports'&&!good?{ok:false,status:503,text:async()=>'{"error":{"code":"BUSY","message":"Ports busy"}}'}:{ok:true,json:async()=>url==='/api/ports'?{ports:[{port:'mock',description:'CH340'}]}:{}} ,false,Date,'127.0.0.1','?source=demo');
  p.run('dataMode="real";byId("notice").textContent="Game ready";byId("feed").textContent="Real · connected"');await p.run('refreshUsbConnections()');good=false;await p.run('refreshUsbConnections()');
  assert.match(p.elements.get('usbConnections').innerHTML,/CH340/);assert.match(p.elements.get('usbConnections').innerHTML,/Last detected · not inspected/);assert.doesNotMatch(p.elements.get('usbConnections').innerHTML,/No USB|Checking/);
  assert.equal(p.elements.get('notice').textContent,'Game ready');assert.equal(p.elements.get('feed').textContent,'Real · connected');assert.equal(p.elements.get('usbConnectionsStatus').textContent,'USB list not refreshed');
});
test('player name draft survives live diagnostics and reconnection',()=>{
  const p=page();p.run('feedHealthy=true;devices='+JSON.stringify([gun])+';openSettings(1);byId("playerName").value="DRAFT";devices[0].online=false;render();devices[0].online=true;render()');
  assert.equal(p.elements.get('playerName').value,'DRAFT');
});
test('blue transfer state is distinct from both online readiness and grey paused units',()=>{
  const offline={...gun,online:false,statusFresh:false,scoreFresh:false,monitoringPaused:true};
  for(const flag of ['updating','verifyingFirmware']){
    const d={...offline,[flag]:true};assert.equal(equipmentLamp(d,true),'transfer');assert.equal(d.online,false);assert.equal(ready(d),false);
  }
  assert.equal(equipmentLamp(offline,true),'off');
  const css=readFileSync(new URL('../web/style.css',import.meta.url),'utf8');
  assert.match(css,/--transfer:#86b9ef/);assert.match(css,/\.signal\.transfer i,\.status-dot\.transfer\{background:var\(--transfer\)\}/);
  assert.doesNotMatch(css.split(':root{--transfer:')[1],/animation|pulse|glow/);
});
