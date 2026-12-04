import {colors,teamColor,esc,gunLabel,ready,scoreKnown,number,uptime,rankPlayers,deviceState,confirmed,messages,activeMatch,currentScore,playerRoster,playerSignals,unpairedTargets,equipmentLamp,targetAssociated,targetLinked,targetLedState,withUpdateStatus,withUsbStatus,usbRecord,firmwareLabel,playerCardStyle,playerKit,targetKits} from './model.mjs';
import {buildResult,mergeResult,resultHighlights} from './history.mjs';
import {MatchTimeline,timelineSeries,statsTime,statsLegend,statsCharts,statsDetail} from './timeline.mjs';
import {CONFIGURED_GUNS} from './equipment-config.mjs';
import {lcdIconLegend} from './lcd-icon-view.mjs';
import {createDemoSource,demoStatsPreview} from './demo.mjs';
import {apiFetch as fetch,isAndroid} from './transport.mjs';
import {canUpdate,planUpdates,updateStatus,activeUpdateDevices,updateMonitoringPaused,updateAvailability} from './updates.mjs';
import {CONTROL_MIME,namedCommand,decodeCommand,ACK_MESSAGES,nameValue,colorValue,validRules,rulesBytes,rulesFromBytes,rulesEqual} from './control-wire.mjs';
import {DEFAULT_NAMES,DEFAULT_TEAMS,DEFAULT_RULES,DEFAULT_PRESETS,presetRules,rgbaTint,killAccuracy,kdRatio,validArena,playerName,playerTeam,colorSynced,setupSynced,kitReady42,startReadinessReason,lowPowerStartReason,lifeState,gameRowStyle,gameValueKnown,gameStatsKnown,scopeGameReports,rankGamePlayers,teamStandings,matchClock,formatClock,settingsConfirmed} from './arena.mjs';

const byId = id => document.getElementById(id);
const communicationBadges=new Map();
function refreshCommunicationBadge(id,force=false){communicationBadges.get(id)?.sync(force);}
function installCommunicationBadges(){
  if(typeof MutationObserver!=='function'||!document.createElement)return;
  const stack=byId('communicationNotifications')??document.createElement('div');
  stack.id='communicationNotifications';stack.className='communication-notifications';stack.hidden=true;
  stack.setAttribute('aria-label','Notifications');stack.setAttribute('popover','manual');document.body.append(stack);
  const syncStack=(raise=false)=>{const active=Array.from(stack.children).some(c=>!c.hidden);stack.hidden=!active;
    if(typeof stack.showPopover==='function')try{const open=stack.matches(':popover-open');if(open&&(!active||raise))stack.hidePopover();if(active&&(!open||raise))stack.showPopover();}catch{}
  };
  for(const id of ['notice','resetKitsStatus','lowPowerStatus','settingsStatus','makeMainStatus','volumeStatus','allVolumeStatus','teamEditorStatus','ffaStatus','rulesStatus','presetsStatus','cheatsStatus','debugCopyStatus','connectError','usbConnectionsStatus','otaStatus','updateSelectionError']){
    const element=byId(id);if(!element||communicationBadges.has(id))continue;
    const wrapper=document.createElement('div'),close=document.createElement('button');
    wrapper.className='communication-badge';wrapper.hidden=true;stack.append(wrapper);wrapper.append(element);element.classList.add('communication-message');
    close.type='button';close.className='communication-dismiss';close.setAttribute('aria-label','Dismiss message');close.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg>';wrapper.append(close);
    let message='',dismissed=false,timer=null;
    const sync=(force=false)=>{const text=element.textContent?.trim()??'';
      const changed=text!==message||force;
      if(changed){clearTimeout(timer);message=text;dismissed=false;if(text){stack.append(wrapper);timer=setTimeout(()=>{dismissed=true;wrapper.hidden=true;syncStack();},15000);}}
      wrapper.hidden=!text||element.hidden||dismissed;
      syncStack(changed);
    };
    close.addEventListener('click',event=>{event.stopPropagation();clearTimeout(timer);dismissed=true;wrapper.hidden=true;syncStack();});
    new MutationObserver(()=>sync()).observe(element,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['hidden']});
    communicationBadges.set(id,{sync});sync();
  }
}
async function responseError(response,fallback) {
  const text=await response.text();
  try{const data=JSON.parse(text);if(data.error?.message){const error=new Error(data.error.message);error.code=data.error.code;error.status=response.status;error.ackCode=data.code;error.ackRevision=data.revision;return error;}}catch{}
  const error=new Error(text.slice(0,400)||fallback+' (HTTP '+response.status+')');error.status=response.status;return error;
}
let devices = [], meta = {}, feedHealthy = false, feedDelayed = false, busy = false, selected = null, pending = null;
let lastReportAt=null,lastReportDevices=[],feedErrorCode=null;
const isPreview=isAndroid||['localhost','127.0.0.1','::1'].includes(location.hostname);
let connectionType='wifi',connectionMode='auto',sourceInfo=null,advancedConnection=false;
let histories=[],demoHistories=[],selectedResult=null,historyBusy=false,archiving=new Set(),archived=new Map(),completedResults=new Map(),observedGames=new Set(),resultRequests=new Set(),terminalFrames=new Map(),settlingResults=new Set(),settledGames=new Set();
let lastActiveGameId=null,autoShowKey=null;
const matchTimeline=new MatchTimeline();
let statsScope='teams',statsChoice='all',statsCursorAt=null,statsRendered=null;
let connectionOrigin='http://192.168.4.1';
const requestTimeout=()=>isAndroid||connectionType==='usb'?15000:10000;
let configuredHostId=null;
const requestedSource=new URLSearchParams(location.search??'').get('source');
let dataMode=['real','demo'].includes(requestedSource)?requestedSource:'real',demo=createDemoSource(),generation=0,pollTimer=null,inflight=null,pendingUpdate=null,otaJob={state:'idle'},otaTimer=null;
let updateSelection=new Set();
let retryUpdateScope=null,retryErrorIndex=null;
let otaLastReportAt=null,updateReports=[];
let finishedUpdateNotice={key:'',closed:false,timer:null};
let usbConnections=[],usbConnectionsError='',usbConnectionsBusy=false,usbConnectionsChecked=false,usbConnectionsStale=false,usbSourcePort=null,usbSourcePlayer=null,usbTimer=null;
let settingsPlayer=null,settingsOriginal=null,stopContext=null,startContext=null;
let powerSelection={kind:null,id:0},targetSelection=null,targetHueDraft=null;
let pendingSetup=null,lastNoopSetup=null;
let presets=[],demoPresets=structuredClone(DEFAULT_PRESETS),presetEditId=null,presetChoice='custom',presetBusy=false,presetRequestToken=0;
let pendingSetting=null,pendingClock=null,currentView='scores',lastActiveMatch=0,rulesBaseRevision=0,teamsBaseRevision=0,teamsDraft=[];
const icon=name=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+({settings:'<path d="M4 7h16M4 17h16M8 4v6m8 4v6"/>',pause:'<path d="M8 5v14m8-14v14"/>',power:'<path d="M12 3v9M6.3 5.8a9 9 0 1 0 11.4 0"/>',sleep:'<path d="M20.5 15.8A9 9 0 0 1 8.2 3.5 9 9 0 1 0 20.5 15.8Z"/>',dead:'<path d="m6 6 12 12M6 18 18 6"/>',offline:'<path d="m3 3 18 18M7 7a8 8 0 0 1 12 2M4 11a12 12 0 0 1 3-3M9 15l3 3 3-3"/>'}[name]??'<circle cx="12" cy="12" r="8"/>')+'</svg>';
function powerLabel(value){return value===true?'Low power':value===false?'Normal power':'Power unknown';}
function deviceToolsReady(minimum=411){
  const main=devices.find(d=>d.kind==='gun'&&d.id===meta.mainPlayer),localMain=meta.hostPlayer===meta.mainPlayer;
  return !busy&&!pending&&!pendingSetup&&!pendingUpdate&&!pendingSetting&&!pendingClock&&(dataMode==='demo'||feedHealthy&&meta.controlVersion===4&&Number.isInteger(meta.mainTerm)&&meta.mainTerm>0&&main?.online&&main.statusFresh!==false&&main.firmwareCode>=minimum&&meta.mainReady!==false&&(localMain||main.controlReady===true)&&!(connectionType==='usb'&&!localMain));
}
function powerDeviceKeys(selection,equipment=devices){
  if(selection.kind===null)return equipment.filter(d=>d.online&&d.statusFresh!==false&&['gun','target'].includes(d.kind)&&d.firmwareCode>=410).map(d=>d.kind+':'+d.id);
  const selected=equipment.find(d=>d.kind===(selection.kind==='kit'?'gun':selection.kind)&&d.id===selection.id);if(!selected?.online||selected.statusFresh===false)return [];
  return [selected,...(selection.kind==='kit'?equipment.filter(d=>d.kind==='target'&&d.gun===selection.id&&d.online&&d.statusFresh!==false&&d.finalized===true&&d.linked):[])].map(d=>d.kind+':'+d.id);
}
function kitPowerState(id){const keys=powerDeviceKeys({kind:'kit',id});const modes=keys.map(k=>devices.find(d=>d.kind+':'+d.id===k)?.lowPower);return modes.length&&modes.every(v=>v===true)?true:modes.length&&modes.every(v=>v===false)?false:null;}
function equipmentPowerButton(device,kit=false){
  const kind=kit?'kit':device.kind,state=kit?kitPowerState(device.id):device.online&&device.statusFresh!==false&&!device.monitoringPaused?device.lowPower:null,minimum=kind==='gun'?412:411;
  const available=device?.online&&device.statusFresh!==false&&device.firmwareCode>=(kind==='gun'?412:410)&&deviceToolsReady(minimum)&&maintenanceStopped();
  const unknown=state!==true&&state!==false;
  const title=!device.online?'Offline':device.statusFresh===false?'Awaiting status report':!Number.isInteger(device.firmwareCode)||device.firmwareCode<100?'Awaiting firmware report':device.firmwareCode<(kind==='gun'?412:410)?'Firmware update required':!maintenanceStopped()?'Stop the unfinished round before changing power':!available?'Main busy or unavailable':powerLabel(state)+' · '+(state===false?'turn low power on':'set normal power');
  return '<button type="button" class="icon-button power-button '+(state===true?'is-low-power':state===false?'is-normal-power':'is-unknown-power')+'" data-power-kind="'+kind+'" data-power-id="'+device.id+'" aria-pressed="'+(unknown?'mixed':String(state))+'" aria-label="Toggle low power for '+(device.kind==='gun'?gunLabel(device.id)+(kit?' kit':''):'Target '+device.id)+' · '+powerLabel(state)+'" title="'+esc(title)+'"'+(available?'':' disabled')+'>'+(unknown?'<span class="power-unknown-symbol" aria-hidden="true">?</span>':icon(state===true?'sleep':'power'))+'</button>';
}
function targetPresence(t){
  return '<div class="target-presence '+equipmentLamp(t,targetLinked(t))+'"'+(Number.isInteger(t.idleHue)?' style="--target-idle-color:'+teamColor(t.idleHue)+'"':'')+'><button type="button" class="target-inspect" data-target-setup="'+t.id+'" aria-label="Set up Target '+t.id+'"><i aria-hidden="true"></i><span>'+esc(t.position??'Target')+' '+t.id+'</span><span class="muted">'+esc(deviceState(t))+'</span><small class="target-firmware">Firmware '+esc(firmwareLabel(t))+'</small></button>'+equipmentPowerButton(t)+'</div>';
}
function routeLabel(source=sourceInfo){
  const route=source?.status==='connected'?source.route:null;if(!route)return source?.status==='searching'?'Searching':'Not connected';
  const transport=route.transport==='usb'?'USB':route.kind==='home'?'Home Wi-Fi':'Gun Wi-Fi',gun=Number.isInteger(route.hostPlayer)?' · G'+String(route.hostPlayer).padStart(2,'0'):'';
  return transport+gun+(route.ssid?' · '+route.ssid:'')+(route.transport==='usb'&&route.port?' · '+route.port:route.origin?' · '+route.origin.replace(/^http:\/\//,''):'');
}
async function loadSourceHint(){
  const epoch=generation;try{const response=await fetch('/api/source',{cache:'no-store'});if(!response.ok)return;const source=await response.json();if(epoch!==generation)return;sourceInfo=source;connectionMode=source.mode??connectionMode;
    const route=source.route;if(route?.origin){connectionOrigin=route.origin;byId('hostAddress').textContent=route.origin.replace(/^http:\/\//,'');}if(route?.transport)connectionType=route.transport;
    if(route?.ssid){byId('joinSsid').textContent=route.ssid;byId('apName').textContent=route.ssid;}configuredHostId=route?.hostPlayer??null;
    renderConnection();
  }catch{}
}
function renderConnectionBadge(){
  const route=sourceInfo?.status==='connected'?sourceInfo.route:null;
  if(dataMode==='demo'){put('connectionMethod','<span class="status-dot demo"></span><span>Demo</span>');return;}
  const state=route&&feedHealthy?'on':sourceInfo?.status==='error'||feedErrorCode&&!feedDelayed?'error':'off';
  const usb='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21V3m-3 3 3-3 3 3M12 16l-6-4V8m6 4 6-4V5"/></svg>',wifi='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9a14 14 0 0 1 18 0M6 13a9 9 0 0 1 12 0m-9 4a4 4 0 0 1 6 0M12 21h.01"/></svg>',gun='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h12l4 4h-8l-3 7H5l2-7H4Z"/></svg>';
  put('connectionMethod','<span class="status-dot '+state+'"></span>'+(route?(route.transport==='usb'?usb+'<span>USB</span>':wifi+'<span>Wi-Fi</span>')+(Number.isInteger(route.hostPlayer)?'<span class="gun-route">'+gun+'G'+String(route.hostPlayer).padStart(2,'0')+'</span>':''):'<span>'+(sourceInfo?.status==='searching'?'Searching':'Not connected')+'</span>'));byId('connectionMethod').setAttribute('title',routeLabel());
}
function renderConnection(){
  byId('hostAddress').hidden=dataMode==='demo'||sourceInfo?.status!=='connected'||!sourceInfo?.route?.origin;
  if(byId('hostAddress').hidden)byId('hostAddress').textContent='';
  for(const button of document.querySelectorAll('[data-connect-mode]')){button.setAttribute('aria-pressed',String(button.dataset.connectMode===connectionMode));button.disabled=busy||!!pending||!!pendingUpdate||(isAndroid&&button.dataset.connectMode==='usb');}
  if(sourceInfo&&!feedDelayed&&(feedHealthy||!feedErrorCode||sourceInfo.status==='searching'))byId('connectionStatus').textContent=routeLabel();renderConnectionBadge();
  byId('usbConsent').hidden=!sourceInfo?.needsConsent;byId('refreshConnection').disabled=busy||!!pending||!!pendingUpdate;
  byId('connectForm').hidden=!advancedConnection;byId('connectionSettings').setAttribute('aria-expanded',String(advancedConnection));
  const usb=connectionMode==='usb';byId('usbFields').hidden=!usb;byId('wifiFields').hidden=usb;byId('passwordField').hidden=!usb;
  byId('realAddress').required=false;byId('realPassword').required=false;byId('usbPort').required=false;
  if(sourceInfo?.error&&!['NOT_CONNECTED','CONNECTION_PENDING'].includes(sourceInfo.error.code)){const e=sourceInfo.error;byId('connectError').textContent=typeof e==='string'?e:(e.code?'['+e.code+'] ':'')+(e.message??'Connection unavailable');byId('connectError').hidden=false;}else if(feedHealthy&&sourceInfo?.status==='connected')byId('connectError').hidden=true;
}
async function connectMode(mode=connectionMode,refresh=false,consent=false){
  if(busy||pending||pendingSetup||pendingUpdate||dataMode!=='real')return;
  if(mode==='usb'&&advancedConnection&&!consent&&!byId('usbResetConsent').checked){byId('connectError').textContent='Confirm the possible USB restart before connecting';byId('connectError').hidden=false;return;}
  matchTimeline.gap();generation++;inflight?.abort();clearTimeout(pollTimer);pendingSetting=pendingClock=null;busy=true;connectionMode=mode;renderConnection();
  try{const body={mode,...(mode!=='usb'&&advancedConnection&&byId('realAddress').value?{origin:byId('realAddress').value}:{}),...(mode==='usb'&&byId('usbPort').value?{port:byId('usbPort').value}:{}),...(mode==='usb'&&byId('realPassword').value?{password:byId('realPassword').value}:{}),confirmReset:consent||byId('usbResetConsent').checked};
    const response=await fetch(refresh?'/api/refresh':'/api/connect',{method:'POST',headers:{'Content-Type':'application/json','X-LaserGame-Control':'1'},body:JSON.stringify(refresh?{confirmReset:body.confirmReset}:body),signal:AbortSignal.timeout(45000)});
    if(!response.ok)throw await responseError(response,'Connection failed');sourceInfo=await response.json();byId('connectError').hidden=true;await loadSourceHint();
  }catch(error){byId('connectError').textContent=(error.code?'['+error.code+'] ':'')+error.message;byId('connectError').hidden=false;}
  finally{byId('realPassword').value='';busy=false;render();poll();}
}
async function refreshPorts(){
  try{const response=await fetch('/api/ports');if(!response.ok)throw await responseError(response,'Cannot list USB ports');const data=await response.json();byId('usbPort').innerHTML=data.ports.map(p=>'<option value="'+esc(p.port)+'">'+esc(p.port)+' · '+esc(p.description)+'</option>').join('');byId('usbHint').textContent=data.ports.length?'Firmware 4.0 · close other serial monitors':'No USB device found · check the data cable';}
  catch(error){byId('usbHint').textContent=error.message;}
}
function renderUsbConnections(){
  byId('usbConnectionsPanel').hidden=dataMode!=='real'||!isPreview||isAndroid;
  byId('refreshUsbConnections').disabled=usbConnectionsBusy;
  byId('usbConnectionsStatus').textContent=usbConnectionsError;
  put('usbConnections',usbConnections.length?usbConnections.map(port=>{
    const selected=port.port===usbSourcePort;
    const record=usbRecord(port),name=record?(record.kind==='gun'?gunLabel(record.id):'Target '+record.id)+(record.position?' · '+record.position:''):port.description||'USB serial device';
    const uploading=record?.state==='uploading'&&record.statusFresh===true&&!usbConnectionsStale;
    const status=usbConnectionsStale?(record?'Last detected · identified':'Last detected · not inspected'):uploading?'Uploading'+(Number.isFinite(record.progress)?' · '+record.progress+'%':''):record?.state==='failed'&&record.statusFresh?'USB update failed':record?'USB connected':selected?'Monitoring'+(usbSourcePlayer?' · '+gunLabel(usbSourcePlayer):''):'Not inspected';
    return '<div class="usb-connection"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21V3m-3 3 3-3 3 3M12 16l-6-4V8m6 4 6-4V5"/><circle cx="6" cy="6" r="2"/><path d="M16 3h4v4h-4Z"/></svg><div><strong>'+esc(name)+'</strong><span class="mono">'+esc(port.port)+'</span></div><span class="usb-connection-state">'+esc(status)+'</span></div>';
  }).join(''):'<div class="usb-connection-empty">'+(usbConnectionsError?'Port list unavailable':!usbConnectionsChecked&&usbConnectionsBusy?'Checking ports…':'No USB serial devices')+'</div>');
}
async function refreshUsbConnections(){
  if(usbConnectionsBusy||dataMode!=='real'||!isPreview||isAndroid)return;
  const epoch=generation;usbConnectionsBusy=true;renderUsbConnections();
  try{
    const [portsResponse,sourceResponse]=await Promise.all([fetch('/api/ports',{cache:'no-store',signal:AbortSignal.timeout(5000)}),fetch('/api/source',{cache:'no-store',signal:AbortSignal.timeout(5000)})]);
    if(!portsResponse.ok)throw await responseError(portsResponse,'Cannot list USB ports');
    const data=await portsResponse.json(),source=sourceResponse.ok?await sourceResponse.json():{};
    if(epoch!==generation)return;
    if(!Array.isArray(data.ports))throw new Error('Invalid USB port list');
    usbConnections=data.ports.filter(p=>typeof p.port==='string');usbConnectionsError='';usbConnectionsStale=false;
    usbSourcePort=source.connected===true&&source.transport==='usb'&&typeof source.port==='string'?source.port:null;
    usbSourcePlayer=Number.isInteger(source.hostPlayer)&&source.hostPlayer>=1&&source.hostPlayer<=15?source.hostPlayer:null;
  }catch(error){if(epoch===generation){usbConnectionsStale=true;usbConnectionsError=usbConnectionsChecked?'USB list not refreshed':error.message;}}
  finally{if(epoch===generation){usbConnectionsChecked=true;usbConnectionsBusy=false;render();if(dataMode==='real'&&isPreview&&!isAndroid)usbTimer=setTimeout(refreshUsbConnections,5000);}}
}
function showTransport(){byId('transportToggle').hidden=true;renderConnection();}
function chooseSource(mode) {
  if(busy||pending||pendingSetup||pendingUpdate||!['real','demo'].includes(mode))return;
  matchTimeline.reset();statsCursorAt=null;dataMode=mode;generation++;inflight?.abort();clearTimeout(pollTimer);
  devices=[];meta={};selected=null;feedHealthy=feedDelayed=false;lastReportAt=null;lastReportDevices=[];byId('notice').textContent='';byId('ffaStatus').textContent='';
  feedErrorCode=null;
  pendingSetting=pendingClock=pendingSetup=lastNoopSetup=null;lastActiveMatch=0;selectView('scores');
  otaLastReportAt=null;updateReports=[];clearTimeout(otaTimer);
  if(mode==='real'&&isPreview&&!isAndroid)otaTimer=setTimeout(pollOtaJob,1000);
  usbSourcePort=null;usbConnections=[];usbConnectionsError='';usbConnectionsBusy=usbConnectionsChecked=usbConnectionsStale=false;clearTimeout(usbTimer);
  if(mode==='real'&&isPreview&&!isAndroid)usbTimer=setTimeout(refreshUsbConnections,1000);
  byId('realConnect').hidden=!(isPreview&&mode==='real');
  byId('realPassword').value='';byId('feed').textContent=mode==='real'?'Real · connecting':'Demo';byId('hostMode').textContent=mode==='real'?'Connecting to game API':'Simulation · no device commands';render();presetBusy=false;presetRequestToken++;presets=[];presetEditId=null;presetChoice='custom';renderPresetEditor();if(mode==='real'&&isPreview)loadHistory();poll();
  byId('connectError').hidden=true;byId('connectError').textContent='';
}
const dot = (online,paired=true,transferring=false) => '<span aria-hidden="true" class="status-dot ' + (transferring?'transfer':!online?'off':paired?'on':'warn') + '"></span>';
const link = (on,name) => '<span aria-label="' + (name==='F'?'Front':'Rear') + (on?' linked':' unlinked') + '"><i aria-hidden="true" class="link-mark' + (on ? ' on' : '') + '"></i>' + name + '</span>';
function put(id, html) {
  const element=byId(id);
  if(element.innerHTML===html)return;
  const focused=document.activeElement;
  const restore=focused&&element.contains?.(focused)?{...focused.dataset}:null;
  element.innerHTML=html;
  if(restore?.action)element.querySelector('button[data-player="'+restore.player+'"][data-action="'+restore.action+'"]')?.focus({preventScroll:true});
  else if(restore?.select)element.querySelector('button[data-select="'+restore.select+'"]')?.focus({preventScroll:true});
}
function selectView(view) {
  byId('allVolume').hidden=!['scores','game'].includes(view);
  if (!['scores','game','history','debug','guide'].includes(view)) return;currentView=view;
  for (const name of ['scores','game','history','debug','guide']) byId(name + 'View').hidden = name !== view;
  document.querySelectorAll('[data-view]').forEach(button => button.classList.toggle('active',button.dataset.view === view));
  byId('pageTitle').textContent = {scores:'Equipment',game:'Game',history:'History',debug:'Device debug',guide:'Guide'}[view];
  byId('matchButton').hidden = !['scores','game'].includes(view);if(view==='history'&&dataMode==='real')loadHistory();
  for(const id of ['teamsButton','rulesButton','clearCheats','synchronizeGame','resetKits','lowPowerButton','testModeButton'])byId(id).hidden=!['scores','game'].includes(view);
  byId('startBlockReason').hidden=true;
  renderStats();
}
function renderStats(){
  const result=currentView==='history'?(dataMode==='demo'?demoHistories:histories).find(r=>r.id===selectedResult):null;
  byId('statsPanel').hidden=currentView!=='game'&&!(currentView==='history'&&result);
  if(byId('statsPanel').hidden)return;
  const timeline=result?.timeline??(currentView==='game'?matchTimeline.forGame(meta.meta?.gameId):null);
  const profile=result??{mode:meta.meta?.mode,teamPolicy:meta.meta?.teamPolicy,teams:meta.arena?.teams??[],players:timeline?.players.map(id=>({id,name:playerName({id},meta.arena)}))??[]};
  const all=timelineSeries(timeline,profile,statsScope);
  if(!all.some(s=>s.key===statsChoice))statsChoice='all';
  put('statsSelection','<option value="all">All '+(statsScope==='teams'?'teams':'players')+'</option>'+all.map(s=>'<option value="'+s.key+'">'+esc(s.label)+'</option>').join(''));byId('statsSelection').value=statsChoice;
  for(const b of document.querySelectorAll('[data-stats-scope]'))b.setAttribute('aria-pressed',String(b.dataset.statsScope===statsScope));
  const series=timelineSeries(timeline,profile,statsScope,statsChoice),samples=timeline?.samples??[];
  const index=statsCursorAt===null?samples.length-1:samples.reduce((best,p,i)=>Math.abs(p[0]-statsCursorAt)<Math.abs(samples[best][0]-statsCursorAt)?i:best,0);
  statsRendered={timeline,profile,index};
  byId('statsCaption').textContent=!timeline?(result?'No timeline recorded for this game':'Recording begins with a confirmed game report'):dataMode==='demo'?'Demo · simulated reports':result?'Recorded in this console':feedHealthy?'Live · existing reports only':'Feed unavailable · last recorded samples';
  byId('statsWindow').textContent=timeline?'First report '+new Date(timeline.startedAt).toLocaleTimeString('en-GB')+' · '+samples.length+' samples':'';
  put('statsLegend',statsLegend(series));put('statsCharts',statsCharts(series,profile.mode,index));put('statsValues',statsDetail(series,index,profile.mode));
  byId('statsInspector').hidden=!samples.length;byId('statsCursor').max=Math.max(0,samples.length-1);byId('statsCursor').value=Math.max(0,index);byId('statsCursor').disabled=samples.length<2;
  byId('statsCursorLabel').textContent=samples.length?statsTime(samples[index][0]):'—';byId('statsFollow').disabled=statsCursorAt===null;
}
function inspectStats(index){if(!statsRendered?.timeline||!Number.isInteger(index)||!statsRendered.timeline.samples[index])return;const at=statsRendered.timeline.samples[index][0];if(statsCursorAt===at)return;statsCursorAt=at;renderStats();}
function canConfigure42(kind='rules',player=0){
  if(dataMode==='real'&&connectionType==='usb'&&meta.hostPlayer!==meta.mainPlayer)return false;
  const main=devices.find(d=>d.kind==='gun'&&d.id===meta.mainPlayer),minimum=main?.firmwareCode>=411?411:main?.firmwareCode>=410?410:408;
  const cancelling=kind==='cancel-start'&&pending?.action==='start'&&pending.generation===generation&&pending.mainPlayer===meta.mainPlayer&&pending.mainTerm===meta.mainTerm&&main?.firmwareCode>=408;
  if(pendingSetup||meta.setup?.busy===true||busy||pending&&!cancelling||pendingSetting||pendingClock||pendingUpdate||!feedHealthy||meta.controlVersion!==4||meta.arena?.teamPolicy!=='all-teams'||!validArena(meta.arena)||!main?.online||main.statusFresh===false||!Number.isInteger(main.firmwareCode)||main.firmwareCode<minimum||meta.mainReady===false)return false;
  if(kind==='name'&&player&&!devices.some(d=>d.kind==='gun'&&d.id===player))return false;
  if(kind==='team'||kind==='player'){const d=devices.find(d=>d.kind==='gun'&&d.id===player);if(!d?.online||d.statusFresh===false||d.firmwareCode<minimum)return false;}
  return true;
}
function authoritativeResultPending(requireFresh=true){
  return dataMode==='real'&&connectionType!=='usb'&&(!requireFresh||feedHealthy)&&meta.resultPending===true&&meta.controlVersion===4&&
    Number.isInteger(meta.hostPlayer)&&meta.hostPlayer>=1&&meta.hostPlayer<=15&&
    meta.hostPlayer===meta.mainPlayer&&Number.isInteger(meta.mainTerm)&&meta.mainTerm>0&&meta.mainReady===true;
}
function resultPendingForGame(id,wanted){
  // Losing a feed cannot turn a reported pending result into settled evidence.
  // This retained scope is only a history fence, never authority for controls.
  return authoritativeResultPending(false)&&meta.meta?.descriptorKnown===true&&meta.meta.gameEnded===true&&
    meta.meta.gameId===id&&meta.match===wanted.match&&meta.meta.participantMask===wanted.mask&&meta.meta.mode===wanted.mode;
}
const mainMark=id=>id===meta.mainPlayer?'<span class="main-mark" title="Main / Admin"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z"/></svg>Main</span>':'';
function setupState(d,reports){
  if(d.updating||d.monitoringPaused||!d.online)return deviceState(d);
  const main=devices.find(device=>device.kind==='gun'&&device.id===meta.mainPlayer),minimum=meta.controlVersion>=4?(main?.firmwareCode>=410?410:408):meta.controlVersion>=3?(main?.firmwareCode>=406?406:main?.firmwareCode>=405?405:main?.firmwareCode>=408?404:403):402;if(d.firmwareCode<minimum||!Number.isInteger(d.firmwareCode))return 'Needs '+Math.floor(minimum/100)+'.'+minimum%100;
  if(!validArena(meta.arena)||!setupSynced(d,meta.arena))return 'Sync pending';
  if(d.teamConfirmed!==true)return 'Choose team';
  if(kitReady42(d,reports,meta))return 'Ready';
  for(const target of reports.filter(t=>t.kind==='target'&&t.gun===d.id&&t.finalized)){
    if(!target.online||target.statusFresh===false)return 'Target '+target.id+' status stale';
    if(!Number.isInteger(target.firmwareCode)||target.firmwareCode<100)return 'Target '+target.id+' firmware unknown';
    if(target.lowPower!==true&&target.lowPower!==false)return 'Target '+target.id+' power unknown';
    if(target.lowPower===true)return 'Target '+target.id+' in standby';
  }
  return deviceState(d);
}
function renderGame(reports,current){
  reports=scopeGameReports(reports,meta.meta,current);
  const mode=meta.meta?.mode==='lives'?'lives':'score',clock=matchClock(reports,{...meta,match:current}),untimed=mode==='lives'&&meta.meta?.descriptorKnown===true&&meta.arena?.rules?.minutes===0&&!clock,playing=reports.some(d=>d.kind==='gun'&&d.online&&d.playing&&d.match===current);
  const descriptorPolicy=['all-teams','zero-is-solo'].includes(meta.meta?.teamPolicy)?meta.meta.teamPolicy:null,teamPolicy=descriptorPolicy??(!playing&&meta.meta?.gameEnded!==false?meta.arena?.teamPolicy??null:null),policyKnown=['all-teams','zero-is-solo'].includes(teamPolicy);
  const legacyNeedsStop=meta.controlVersion>=3&&meta.arena?.teamPolicy==='all-teams'&&meta.meta?.teamPolicy==='zero-is-solo'&&meta.meta.gameEnded===false;
  byId('gameState').textContent=playing&&!policyKnown?'Synchronizing game policy':legacyNeedsStop?'Finish legacy game before 4.3 start':playing?meta.globalAdmin?.paused?'Game paused':'Game running':authoritativeResultPending()?'Final scores are settling':current?meta.meta?.gameEnded===false?'Game status unknown':'Last game':'No active game';byId('gameTimer').textContent=clock?formatClock(clock.remainingMs):untimed?'Untimed':'—';
  byId('gameClockHint').textContent=clock||untimed?'Match '+current.toString(16).toUpperCase().padStart(4,'0'):playing?'Clock syncing':'';
  byId('gameValueLabel').textContent=mode==='lives'?'Lives remaining':'Score';byId('addTime').hidden=byId('subtractTime').hidden=untimed;
  const clockEnabled=canConfigure42('clock')&&clock&&clock.epoch>=1&&clock.epoch<255;
  byId('addTime').disabled=byId('subtractTime').disabled=!clockEnabled;
  const standings=teamStandings(reports,meta.arena,current,mode,teamPolicy);
  const clockStrip=standings.length%2===0&&standings.every(team=>team.participantsKnown);byId('gameOverview').classList.toggle('clock-strip',clockStrip);byId('gameOverview').style.setProperty?.('--overview-count',String(clockStrip?(standings.length===6?3:Math.max(1,Math.min(4,standings.length))):Math.min(4,standings.length+1)));byId('gameTimer').classList.toggle('is-untimed',untimed);
  const targetIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/></svg>';
  put('teamStandings',standings.map((team,index)=>{const value=mode==='lives'?team.lives:team.score,display=formatTeamValue(value),exact=number(value),compact=display!==exact;return '<article class="team-standing" style="--team-color:'+team.color+';background:'+rgbaTint(team.color,.18)+'"><header><span class="mono muted">'+(value===null?'—':index+1)+'</span><strong>'+esc(team.name)+'</strong></header><div class="team-main"><div class="team-value"><span class="metric-label">'+(mode==='lives'?'Lives':'Score')+(compact?' <button class="info-button" type="button" data-info="Exact value: '+esc(exact)+'" aria-label="Exact value '+esc(exact)+'">i</button>':'')+'</span><strong class="team-score mono" title="'+esc(exact)+'">'+display+'</strong></div><div class="team-stats"><span>K <strong class="mono">'+number(team.kills)+'</strong></span><span>D <strong class="mono">'+number(team.deaths)+'</strong></span><span>Ratio <strong class="mono">'+ratioLabel(kdRatio(team))+'</strong></span></div></div><div class="team-accuracy">'+targetIcon+'<span>Accuracy</span><strong class="mono">'+(killAccuracy(team)===null?'—':Math.round(killAccuracy(team)*100)+'%')+'</strong></div><footer><span>'+team.reported+'/'+(team.participantsKnown?team.players:'?')+' players</span><button class="info-button" type="button" data-info="'+(team.participantsKnown?'Fresh player reports / participants in this team; an offline report is unknown, not zero lives':'A participant affiliation is unknown; team totals and player count remain unknown')+'" aria-label="About player reports">i</button></footer></article>';}).join(''));
  const rows=rankGamePlayers(reports,current,mode,policyKnown);byId('gameReportState').textContent=rows.length?rows.filter(d=>gameValueKnown(d,current,mode)).length+' / '+rows.length+' live reports':'Waiting for players';
  put('players',rows.length?rows.map((d,index)=>{
    const known=gameValueKnown(d,current,mode),stats=gameStatsKnown(d,current),state=lifeState(d,mode),team=playerTeam(d,meta.arena),life=d.reportMissing?'Awaiting report':state==='alive'?(d.reloading?'Reloading':'Alive'):state==='respawning'?'Respawn'+(Number.isFinite(d.actionMs)?' · '+Math.ceil(d.actionMs/1000)+'s':''):state==='out'?'Eliminated':state==='disabled'?'Paused by admin':state==='paused'?'Player paused':state==='idle'?'Stopped':state==='transfer'?deviceState(d):'Offline';
    return '<tr class="game-player '+state+'"'+(gameRowStyle(d,meta.arena)?' style="'+gameRowStyle(d,meta.arena)+'"':'')+'><td class="rank mono">'+(known&&policyKnown?index+1:'—')+'</td><td><button class="player-select" data-select="'+d.id+'"><span class="team-mark" style="background:'+(team&&colorSynced(d,meta.arena)?team.color:'#55555b')+'"></span><span><span class="player-name">'+esc(playerName(d,meta.arena))+mainMark(d.id)+'</span><small class="player-meta">G'+String(d.id).padStart(2,'0')+' · '+esc(team?.name??'Team unknown')+'</small></span></button></td><td class="numeric score">'+(known?number(mode==='lives'?d.lives:d.score):'—')+'</td><td class="numeric '+ratioClass(stats?kdRatio(d):null)+'">'+(stats?number(d.kills)+' / '+number(d.deaths)+'<small class="ratio">'+ratioLabel(kdRatio(d))+'</small>':'— / —')+'</td><td class="numeric '+ratioClass(stats&&d.shotsKnown?killAccuracy(d):null)+'">'+(stats&&d.shotsKnown?number(d.kills)+' / '+number(d.shots)+'<small class="ratio">'+(killAccuracy(d)===null?'—':Math.round(killAccuracy(d)*100)+'%')+'</small>':'— / —')+'</td><td class="numeric muted">'+(d.online&&d.statusFresh!==false?number(d.ammo)+' / '+number(d.ammoMax):'— / —')+'</td><td><span class="life-label">'+icon(state==='offline'?'offline':['paused','disabled'].includes(state)?'pause':state==='out'?'dead':'circle')+esc(life)+'</span></td><td>'+'<button class="icon-button" data-select="'+d.id+'" aria-label="Player controls">'+icon('settings')+'</button>'+'</td></tr>';
  }).join(''):'<tr><td colspan="8" class="empty">No match reports</td></tr>');
  const rules=meta.arena?.rules;byId('openHotRules').disabled=!canConfigure42('rules');
  put('hotRulesSummary',validArena(meta.arena)?[['Respawn',rules.respawnMs+' ms'],['Reload',rules.reloadMs+' ms'],['Shot interval',rules.fireIntervalMs+' ms'],['Ammo',rules.ammoMax],['Mode',rules.mode==='score'?'Score':'Lives'],['Lives / respawns',rules.lives===255&&rules.mode==='score'?'Unlimited':rules.lives],['Kill F / B',rules.killFront+' / '+rules.killBack],['Death F / B',rules.deathFront+' / '+rules.deathBack]].map(([label,value])=>'<div><dt>'+label+'</dt><dd class="mono">'+esc(value)+'</dd></div>').join(''):'<div class="empty">Arena profile not reported</div>');
  renderConnectionBadge();
  byId('pauseGame').textContent=meta.globalAdmin?.paused?'Resume':'Pause';byId('pauseGame').setAttribute('aria-label',meta.globalAdmin?.paused?'Resume game':'Pause game');for(const id of ['pauseGame','clearCheats','synchronizeGame'])byId(id).disabled=!canConfigure42('match')||meta.globalAdmin?.known!==true||(id==='pauseGame'&&!(meta.meta?.descriptorKnown===true&&meta.meta?.gameEnded===false));

}
function equipmentReports(){
  const paused=dataMode==='real'&&updateMonitoringPaused(otaJob,otaLastReportAt,feedErrorCode);
  const reports=withUpdateStatus(devices,dataMode==='real'?activeUpdateDevices(otaJob,otaLastReportAt):[],[...updateReports,...(paused&&Array.isArray(otaJob.lastKnownDevices)?otaJob.lastKnownDevices:[])],paused);
  return dataMode==='real'&&!isAndroid?withUsbStatus(reports,usbConnections,usbConnectionsStale):reports;
}
function render() {
  const current = meta.match || activeMatch(devices);
  const monitoringPaused=dataMode==='real'&&updateMonitoringPaused(otaJob,otaLastReportAt,feedErrorCode);
  const displayDevices=equipmentReports();
  updateReports=displayDevices.filter(d=>d.updating||d.monitoringPaused);
  const roster=playerRoster(displayDevices);
  const guns = rankPlayers(displayDevices,current), targets = displayDevices.filter(d => d.kind === 'target').sort((a,b) => a.id-b.id);
  const looseTargets=targetKits(displayDevices).filter(kit=>kit.owner===null||!roster.some(gun=>gun.id===kit.owner)),connectionLive=feedHealthy||feedDelayed||monitoringPaused;
  if(monitoringPaused){
    byId('feed').textContent='Real · monitoring paused';byId('feedDot').className='status-dot warn';
    const updating=otaJob.devices?.[otaJob.index??0];
    byId('hostLabel').textContent=gunLabel(otaJob.hostPlayer);byId('hostMode').textContent=updating?.kind==='gun'&&updating.id===otaJob.hostPlayer?'Flashing Main firmware':'Direct home-Wi-Fi maintenance';
    byId('connectionStatus').textContent='Firmware transfer · equipment status unknown until monitoring resumes';
  }else if(byId('feed').textContent==='Real · monitoring paused'){
    byId('feed').textContent=feedHealthy?'Real · connected':'Real · unavailable';byId('feedDot').className='status-dot '+(feedHealthy?'on':'off');
    if(!feedHealthy){byId('hostLabel').textContent='Not connected';byId('hostMode').textContent='Real API unavailable';byId('connectionStatus').textContent='Updater status unavailable · equipment status unknown';}
  }
  renderUsbConnections();
  if(!roster.some(d=>d.id===selected))selected=guns[0]?.id??1;
  for(const mode of ['real','demo']) {
    byId(mode+'Source').setAttribute('aria-pressed',String(dataMode===mode));
    byId(mode+'Source').disabled=busy||!!pending||!!pendingSetup||!!pendingUpdate;
  }
  byId('connectButton').disabled=busy||!!pendingUpdate;
  byId('connectButton').textContent=busy?'Connecting…':'Connect';
  byId('fleetUpdates').disabled=busy||!!pending||!!pendingUpdate||!feedHealthy;
  byId('rulesButton').disabled=busy;byId('teamsButton').disabled=!canConfigure42('teamEntry');
  renderConnection();
  updateKitMaintenanceAccess();
  updateLowPowerAccess();
  updateTestModeAccess();
  byId('disconnectButton').hidden=!connectionLive||dataMode!=='real';
  byId('disconnectButton').disabled=busy||!!pendingUpdate;
  byId('credentialsNote').hidden=true;
  byId('wifiSteps').hidden=true;
  byId('androidSteps').hidden=true;
  put('playerOverview',roster.map(d=>{
    const signals=playerSignals(d,displayDevices),state=d.lowPower===true||d.testMode===true?deviceState(d):setupState(d,displayDevices);
    return '<article class="equipment-card '+(d.id===selected?'selected ':'')+(d.updating?'transferring ':'')+(!d.seen?'never-seen':'')+'"'+(playerCardStyle(d,meta.arena)?' style="'+playerCardStyle(d,meta.arena)+'"':'')+'><header><button type="button" class="equipment-details" data-select="'+d.id+'" aria-label="Settings and details for '+gunLabel(d.id)+'"><span class="equipment-title"><strong>'+esc(playerName(d,meta.arena))+'</strong>'+mainMark(d.id)+'</span><span>'+esc(state)+'</span></button>'+equipmentPowerButton(d,true)+'</header><div class="signals">'+signals.map(signal=>{
      const target=signal.targetId?displayDevices.find(t=>t.kind==='target'&&t.id===signal.targetId):null;
      const powerDevice=target??(signal.label==='Gun'?d:null);
      return '<div class="signal '+signal.state+'">'+(target?'<button class="signal-inspect" type="button" data-target-setup="'+target.id+'" aria-label="Set up Target '+target.id+'">':'<span class="signal-inspect">')+'<i aria-hidden="true"></i><strong>'+signal.label+'</strong><small>'+signal.text+'</small><small class="equipment-firmware">FW '+esc(signal.firmware)+'</small>'+(target?'</button>':'</span>')+(powerDevice?equipmentPowerButton(powerDevice):'')+'</div>';
    }).join('')+'</div><footer>G'+String(d.id).padStart(2,'0')+' · '+esc(playerTeam(d,meta.arena)?.name??'Team not reported')+(meta.arena&&!colorSynced(d,meta.arena)?' · sync pending':'')+(d.unconfigured?' · <span class="unconfigured-label">Unconfigured</span>':'')+'</footer></article>';
  }).join(''));
  byId('unpairedTargetsPanel').hidden=!looseTargets.length;
  put('unpairedTargetOverview',looseTargets.map(kit=>'<article class="target-card '+(kit.members.some(t=>t.receivingFirmware||t.updating||t.verifyingFirmware)?'transferring':'')+'"><header><strong>Kit '+kit.members.map(t=>t.id).join(' / ')+'</strong><span>'+ (kit.owner!==null&&!roster.some(gun=>gun.id===kit.owner)?'Saved owner G'+String(kit.owner).padStart(2,'0')+' · unregistered':kit.conflict?'Identity conflict':kit.siblingKnown?'Sibling pair':'Sibling unknown')+'</span></header><div class="kit-members">'+kit.members.map(targetPresence).join('')+'</div></article>').join(''));
  byId('gunsCount').textContent = monitoringPaused?'—':guns.filter(d => d.online).length;
  byId('readyCount').textContent = monitoringPaused?'—':guns.filter(d=>kitReady42(d,displayDevices,meta)).length;
  byId('targetsCount').textContent = monitoringPaused?'—':targets.filter(d => d.online).length;
  const liveStats = scopeGameReports(guns,meta.meta,current).filter(d => gameStatsKnown(d,current));
  byId('killCount').textContent = liveStats.length ? number(liveStats.reduce((sum,d) => sum + d.kills,0)) : '—';
  const playing = guns.filter(d => d.online && d.playing),activeDescriptor=meta.meta?.descriptorKnown===true&&meta.meta.gameEnded===false;
  byId('matchButton').textContent = pending?.action==='start'?'Cancel start':activeDescriptor&&meta.controlVersion>=3&&meta.meta?.teamPolicy==='zero-is-solo'?'Stop legacy game':playing.length||activeDescriptor ? 'Stop game' : 'Start game';
  byId('matchButton').disabled = !canConfigure42(pending?.action==='start'?'cancel-start':'match');
  const startPowerReason=!playing.length&&!activeDescriptor&&!pending?'Select ready players':'';
  if(testModeNeedsStop()&&deviceToolsReady()&&maintenanceStopped())byId('matchButton').disabled=false;
  const resultPending=!playing.length&&!activeDescriptor&&!pending&&authoritativeResultPending();
  if(resultPending)byId('matchButton').disabled=true;
  byId('matchButton').title=resultPending?'Final scores are settling':startPowerReason;
  byId('startBlockReason').textContent=activeDescriptor&&!playing.length?'An unconfirmed round is still open. Use Stop game before power changes.':resultPending?'Final scores are settling':'';
  byId('startBlockReason').hidden=!byId('startBlockReason').textContent;
  byId('applyAllVolume').disabled=!canConfigure42()||!devices.some(d=>d.kind==='gun'&&d.id===meta.mainPlayer&&d.firmwareCode>=408);
  byId('confirmStop').disabled=!canConfigure42('match');
  byId('matchLabel').textContent = current ? (playing.length?'Match ':activeDescriptor?'Unconfirmed round ':'Last match ') + current.toString(16).toUpperCase().padStart(4,'0') : playing.length?'Match unknown':'No active match';
  const d = roster.find(d => d.id === selected);
  byId('playerTitle').textContent = d ? playerName(d,meta.arena)+' · '+gunLabel(d.id) : 'Player';
  byId('playerProtocol').textContent = d?.seen ? 'Protocol ' + d.protocol : 'Not seen';
  const disabled = busy || !!pending || !!pendingUpdate || !feedHealthy || !d?.online || d?.protocol !== 5 || d?.statusFresh === false;
  byId('playerSettings').disabled=busy||!d;
  put('playerDetail', d ? '<div class="setup-detail"><span class="mono">'+esc(d.mac||'Radio MAC not reported')+'</span><span>'+esc(setupState(d,displayDevices))+'</span>'+mainMark(d.id)+'<button class="button" data-open-player="'+d.id+'">Player setup</button></div>' : '<p class="empty">Select a player</p>');

  put('targets', targets.length ? targets.map(d => '<tr><td class="mono">' + (d.mac?esc(d.mac):'Target '+d.id) + '</td><td>' + esc(d.position??'—') + '</td><td><span class="state' + (!d.online ? ' offline' : '') + '">' + dot(d.online,targetLinked(d),d.updating) + (d.verifyingFirmware ? 'Verifying' : d.updating ? 'Updating' : d.monitoringPaused ? 'Monitoring paused' : d.online ? 'Online' : 'Offline') + '</span></td><td>' + (!d.online ? 'Unknown' : targetLinked(d) ? gunLabel(d.gun) : targetAssociated(d) ? gunLabel(d.gun)+' · reconnecting' : 'Unpaired') + '</td><td class="numeric muted">' + (!d.monitoringPaused&&Number.isFinite(d.age)?esc(d.age)+'s':'—') + '</td><td class="numeric muted">' + esc(firmwareLabel(d)) + '</td></tr>').join('') : '<tr><td colspan="6" class="empty">No target reports</td></tr>');
  put('hostMetrics', [['RX packets',number(meta.rx),'Validated frames'],['TX delivered',number(meta.delivered),number(meta.deliveryErrors)+' radio failures'],['Host heap',Number.isFinite(meta.heap)?number(Math.round(meta.heap/1024))+' KB':'—','Free memory'],['Loop gap',number(meta.serviceGap)+' ms',number(meta.malformed)+' invalid · '+number(meta.overflow)+' overflow']].map(([label,value,note]) => '<div class="metric"><span class="label">'+label+'</span><strong>'+value+'</strong><small>'+note+'</small></div>').join(''));
  const updatingBlocked=busy||!!pending||!!pendingUpdate||!feedHealthy||devices.some(d=>d.kind==='gun'&&d.online&&d.playing);
  put('equipment', displayDevices.length ? [...displayDevices].sort((a,b)=>a.kind.localeCompare(b.kind)||a.id-b.id).map(d => '<tr><td><strong>'+ (d.kind==='gun'?gunLabel(d.id):'Target '+d.id) +(d.usbConnected?' · USB':'')+'</strong><div class="mono muted small">'+esc(d.mac)+'</div></td><td>'+dot(d.online,d.kind==='gun'?ready(d):targetLinked(d),d.updating)+(d.verifyingFirmware?'Verifying':d.updating?'Updating':d.monitoringPaused?'Monitoring paused':d.online?'Online':'Offline')+'</td><td>'+esc(deviceState(d))+(d.kind==='target'?'<small class="equipment-led-state" title="Expected from fresh reports, not an electrical measurement">LEDs expected: '+esc(targetLedState(d,displayDevices))+'</small>':'')+'</td><td class="numeric muted">'+esc(firmwareLabel(d))+'</td><td class="numeric">'+uptime(d.uptime)+'</td><td class="numeric">'+(d.online&&Number.isFinite(d.heap)?number(Math.round(d.heap/1024))+' KB':'—')+'</td><td class="numeric'+(d.gap>=300?' warning-text':'')+'">'+(d.online&&Number.isFinite(d.gap)?number(d.gap)+' ms':'—')+'</td><td class="numeric'+(d.drops?' warning-text':'')+'">'+(d.online?number(d.rx)+' / '+number(d.drops):'—')+'</td>'+ (isAndroid?'':'<td><button class="button update-button" data-update-id="'+d.id+'" data-kind="'+d.kind+'"'+(updatingBlocked||!canUpdate(d)?' disabled':'')+' title="Stop the match first; current firmware and an OTA password are required">Wi-Fi update</button></td>')+'</tr>').join('') : '<tr><td colspan="9" class="empty">No device reports</td></tr>');
  put('trace', meta.events?.length ? meta.events.map(event => '<tr><td class="muted">'+uptime(event.at/1000)+'</td><td>'+esc(event.from)+'</td><td>'+esc(messages[event.id]??'Message '+event.id)+' <span class="muted">'+event.id+'</span></td><td class="numeric muted">0x'+Number(event.value).toString(16).padStart(8,'0')+'</td></tr>').join('') : '<tr><td colspan="4" class="empty">No application events yet</td></tr>');
  renderGame(displayDevices,current);
  byId('fleetUpdates').hidden=isAndroid;byId('firmwareColumn').hidden=isAndroid;
  if(isAndroid){byId('updateJobs').hidden=true;byId('updatesDialog').hidden=true;byId('updateErrorDialog').hidden=true;}
  renderHistory();
  if(byId('settingsDialog').open){renderSettingsInspection(displayDevices);updateSettingsAccess();}
  if(byId('rulesDialog').open){updateRulesAccess();renderPresetEditor();}
  if(byId('teamsDialog').open){for(const button of document.querySelectorAll('[data-save-team]'))button.disabled=!canConfigure42('teamEntry');renderFfaSetup();}
  if(byId('updatesDialog').open)renderUpdateSelection();
  if(byId('targetDialog').open)renderTargetDialog();
  if(startContext)renderStartDialog();
}
async function requestPacked(kind,parameters,timeoutMs=12000){
  const version=dataMode==='demo'?demo.controlVersion:meta.controlVersion;const bytes=namedCommand(kind,{...parameters,mainPlayer:parameters.mainPlayer??meta.mainPlayer,mainTerm:parameters.mainTerm??meta.mainTerm,version:version===4?4:version===3?3:2}),request=decodeCommand(bytes);
  if(dataMode==='demo')return demo.command(bytes);
  const response=await fetch('/api/command',{method:'POST',headers:{'Content-Type':CONTROL_MIME,'X-LaserGame-Control':'1'},body:bytes,signal:AbortSignal.timeout(timeoutMs)});
  if(!response.ok)throw await responseError(response,'Command failed');
  const ack=await response.json();
  if(ack.requestId!==request.requestId||ack.version!==undefined&&ack.version!==request.version||ack.code!==0||![200,202].includes(ack.status))throw new Error(ACK_MESSAGES[ack.code]??'Invalid command acknowledgement');
  return ack;
}
async function send(player,action){return requestPacked('player',{player,action,match:meta.match??0});}
async function submitSetting(kind,parameters,expectedRevision){
  const status=kind==='teamEntry'?'teamEditorStatus':['rules','defaults','resetRules'].includes(kind)?'rulesStatus':'settingsStatus';
  if(!canConfigure42(kind,parameters.player??0)){byId(status).textContent='Wait for a ready 4.8 source';return;}
  if(parameters.rules?.unsafeIr&&dataMode!=='demo'&&!devices.some(d=>d.kind==='gun'&&d.id===meta.mainPlayer&&d.firmwareCode>=409)){byId(status).textContent='Framed Unsafe IR requires firmware 4.9 on Main, guns and both targets';return;}
  if(parameters.rules?.irCorrection&&dataMode!=='demo'&&!devices.some(d=>d.kind==='gun'&&d.id===meta.mainPlayer&&d.firmwareCode>=405)){byId(status).textContent='IR repair requires firmware 4.5 on Main, guns and both targets';return;}
  if(parameters.rules?.irDecoder&&dataMode!=='demo'&&!devices.some(d=>d.kind==='gun'&&d.id===meta.mainPlayer&&d.firmwareCode>=409)){byId(status).textContent='IR decoder options require firmware 4.9 on Main, guns and both targets';return;}
  const context={mainPlayer:meta.mainPlayer,mainTerm:meta.mainTerm,generation},players=devices.filter(d=>d.kind==='gun'&&d.online&&d.firmwareCode>=402).map(d=>d.id);
  busy=true;render();
  try{
    const ack=await requestPacked(kind,{...parameters,expectedRevision,mainPlayer:context.mainPlayer,mainTerm:context.mainTerm});
    if(context.generation!==generation)throw new Error('Source changed; not confirmed');
    pendingSetting={kind,...parameters,version:meta.controlVersion,catalogueRevision:expectedRevision,revision:ack.revision,...context,players,until:Date.now()+20000,status};
    byId(status).textContent='Accepted · waiting for reported revision';
  }catch(error){byId(status).textContent=error.message;}
  finally{busy=false;render();}
}
function canEditSettings(player=settingsPlayer){return canConfigure42('team',player??0);}
function maintenanceFirmwareFloor(){return 411;}
function updateSettingsAccess(){
  updateKitMaintenanceAccess();
  byId('applyAllVolume').disabled=!canConfigure42()||!devices.some(d=>d.kind==='gun'&&d.id===meta.mainPlayer&&d.firmwareCode>=408);
  const nameAllowed=devices.some(d=>d.kind==='gun'&&d.id===settingsPlayer)&&canConfigure42('name',settingsPlayer??0),teamAllowed=canConfigure42('team',settingsPlayer??0),playerAllowed=canConfigure42('player',settingsPlayer??0),gun=devices.find(d=>d.kind==='gun'&&d.id===settingsPlayer);
  byId('settingsControls').disabled=!(nameAllowed||teamAllowed||playerAllowed);
  byId('playerName').disabled=byId('savePlayerName').disabled=!nameAllowed;
  byId('teamChoice').disabled=byId('saveSettings').disabled=!teamAllowed;
  byId('disconnectPlayer').disabled=!playerAllowed||gun?.hasSavedKit===false;
  byId('settingsLights').disabled=!playerAllowed||gun?.lights==null;
  const volumeAllowed=playerAllowed&&gun?.firmwareCode>=408&&devices.some(d=>d.kind==='gun'&&d.id===meta.mainPlayer&&d.firmwareCode>=408);
  byId('gunVolume').disabled=byId('saveVolume').disabled=!volumeAllowed;
  for(const b of document.querySelectorAll('[data-admin-action]'))b.disabled=!playerAllowed;byId('adminPause').disabled=!playerAllowed||!gun?.playing;
  byId('adminKill').disabled=!playerAllowed||!gun?.playing||!gun?.alive;
  byId('adminRevive').disabled=!playerAllowed||!gun?.playing||gun?.alive===true||gun?.alive===1;
  byId('adminPause').textContent=gun?.paused?'Resume':'Pause';byId('adminPause').dataset.adminAction=gun?.paused?'resume':'pause';
  byId('adminEnable').textContent=gun?.disabled?'Enable':'Disable';byId('adminEnable').dataset.adminAction=gun?.disabled?'enable':'disable';
  byId('settingsLights').textContent=gun?.lights?'Lights off':'Lights on';
  byId('settingsEditNote').hidden=true;
  byId('teamConfirmation').textContent=gun?.teamConfirmed===true?'Team confirmed':gun?.online?'Choose and confirm a team':'Player offline';
  byId('makeMain').disabled=!canConfigure42()||meta.kitControls49!==true||!maintenanceStopped()||!gun?.online||gun.statusFresh===false||gun.kitControls49!==true||!(gun.firmwareCode>=maintenanceFirmwareFloor())||settingsPlayer===meta.mainPlayer;
  byId('makeMain').textContent=settingsPlayer===meta.mainPlayer?'Current Main':'Make Main';
}
function maintenanceStopped(){return meta.meta?.gameEnded!==false&&!devices.some(d=>d.kind==='gun'&&d.online&&d.playing);}
function kitResetPlan(equipment,mainPlayer,minimum=409){
  const online=equipment.filter(d=>d.online&&['gun','target'].includes(d.kind)),keys=new Set();
  if(!online.length||online.length>48)throw new Error('Need 1–48 online devices');
  for(const d of online){const key=d.kind+':'+d.id;if(!Number.isInteger(d.id)||d.id<1||d.id>(d.kind==='gun'?15:254)||keys.has(key))throw new Error('Invalid or duplicated equipment identity');keys.add(key);
    if(d.statusFresh===false||d.protocol!==5||d.kitControls49!==true||!(d.firmwareCode>=minimum))throw new Error((d.kind==='gun'?gunLabel(d.id):'Target '+d.id)+' needs a fresh updated report');
    if(d.kind==='gun'&&d.playing)throw new Error('Stop the game before resetting kits');}
  if(!online.some(d=>d.kind==='gun'&&d.id===mainPlayer))throw new Error('Main is unavailable');
  const kits=targetKits(equipment).filter(k=>k.members.some(d=>keys.has('target:'+d.id)));
  if(kits.length>16)throw new Error('Distinct idle colors support at most 16 target pairs');
  for(const kit of kits)if(kit.conflict||!kit.siblingKnown||kit.members.length!==2)
    throw new Error('Need validated sibling identities: '+kit.members.map(d=>'T'+d.id).join(' / '));
  const targets=kits.sort((a,b)=>Math.min(...a.members.map(d=>d.id))-Math.min(...b.members.map(d=>d.id))).flatMap((kit,index)=>
    kit.members.filter(d=>keys.has('target:'+d.id)).map(d=>({deviceKind:'target',deviceId:d.id,hue:index*16})));
  const guns=online.filter(d=>d.kind==='gun').sort((a,b)=>a.id-b.id).map(d=>({deviceKind:'gun',deviceId:d.id,hue:(d.id-1)*16}));
  const plan=[...targets,...guns.filter(d=>d.deviceId!==mainPlayer),...guns.filter(d=>d.deviceId===mainPlayer)];
  plan.unreachable=kits.flatMap(kit=>kit.members.filter(d=>!keys.has('target:'+d.id)).map(d=>d.id));
  return plan;
}
function updateKitMaintenanceAccess(){
  byId('resetKits').hidden=!['scores','game'].includes(currentView);
  let reason='';try{kitResetPlan(devices,meta.mainPlayer,maintenanceFirmwareFloor());}catch(error){reason=error.message;}
  if(!reason&&meta.kitControls49!==true)reason='Main needs the kit-controls update';
  byId('resetKits').disabled=!canConfigure42()||meta.kitControls49!==true||!maintenanceStopped()||!!reason;
  if(typeof testModeNeedsStop==='function'&&testModeNeedsStop()&&deviceToolsReady()&&maintenanceStopped())byId('resetKits').disabled=false;
  byId('resetKits').title=!maintenanceStopped()?'Stop the game before resetting kits':meta.kitControls49!==true||devices.some(d=>d.online&&(d.kitControls49!==true||!(d.firmwareCode>=maintenanceFirmwareFloor())))?'Update connected firmware to enable kit reset':reason||!feedHealthy?'Waiting for equipment reports':'Forget online gun–target pairings; keep physical identities';
  const status=byId('resetKitsStatus');status.hidden=!status.textContent||!['scores','game'].includes(currentView);
}
function resetKitStatus(text){const status=byId('resetKitsStatus');status.textContent=text;status.hidden=!text||!['scores','game'].includes(currentView);if(typeof refreshCommunicationBadge==='function')refreshCommunicationBadge('resetKitsStatus',true);}
function fleetPowerState(){return typeof meta.lowPower==='boolean'&&devices.filter(d=>d.online&&d.firmwareCode>=410).every(d=>d.lowPower===meta.lowPower)?meta.lowPower:null;}
function updateLowPowerAccess(){
  const button=byId('lowPowerButton'),state=fleetPowerState(),main=devices.find(d=>d.kind==='gun'&&d.id===meta.mainPlayer),legacyUnsupported=dataMode!=='demo'&&main?.firmwareCode<411&&devices.some(d=>d.online&&d.firmwareCode<410);
  button.hidden=!['scores','game'].includes(currentView);button.innerHTML=icon(state===true?'sleep':'power');button.className='icon-button power-button '+(state===true?'is-low-power':state===false?'is-normal-power':'is-unknown-power');
  button.disabled=!deviceToolsReady(410)||!maintenanceStopped()||legacyUnsupported;button.setAttribute('aria-label','Toggle low power for all equipment');button.setAttribute('aria-pressed',state===null?'mixed':String(state));
  button.title=!maintenanceStopped()?'Stop the game before changing power':legacyUnsupported?'Update unsupported firmware before changing global power':button.disabled?'Connect to an updated Main':powerLabel(state)+' · '+(state===false?'turn low power on':'set normal power');
  const status=byId('lowPowerStatus');status.hidden=!status.textContent||!['scores','game'].includes(currentView);
}
function lowPowerStatus(text){const status=byId('lowPowerStatus');status.textContent=text;status.hidden=!text||!['scores','game'].includes(currentView);if(typeof refreshCommunicationBadge==='function')refreshCommunicationBadge('lowPowerStatus',true);}
function togglePowerButton(kind=null,id=0){
  if(kind!==null&&!['gun','target','kit'].includes(kind))return;
  if(kind!==null&&(!Number.isInteger(id)||id<1||id>(kind==='target'?254:15)))return;
  if(!deviceToolsReady(kind==='gun'?412:kind===null?410:411)||!maintenanceStopped())return;
  powerSelection={kind,id};
  const current=kind===null?fleetPowerState():kind==='kit'?kitPowerState(id):devices.find(d=>d.kind===kind&&d.id===id)?.lowPower;
  return toggleLowPower(current===false); // Unknown/mixed state explicitly repairs to normal.
}
async function toggleLowPower(enabled){
  if(typeof enabled!=='boolean')return;
  const selection={...powerSelection},minimum=selection.kind==='gun'?412:selection.kind===null?410:411;
  if(!deviceToolsReady(minimum)||!maintenanceStopped())return;
  if(selection.kind===null)try{await stopTestingBefore('power mode');}catch(error){lowPowerStatus(error.message);return;}
  const scope={generation,mode:dataMode,mainPlayer:meta.mainPlayer,mainTerm:meta.mainTerm,
    ...(meta.meta?.descriptorKnown===true?{gameId:meta.meta.gameId}:{})},selected=powerDeviceKeys(selection),unsupported=selection.kind===null?devices.filter(d=>d.online&&d.firmwareCode<410).map(d=>(d.kind==='gun'?'G':'T')+d.id):[];
  if(!selected.length)return;
  busy=true;render();lowPowerStatus(enabled?'Enabling low power…':'Disabling low power…');
  try{
    const ack=await requestPacked('lowPower',{enabled,...(selection.kind!==null?{deviceKind:selection.kind==='kit'?'gun':selection.kind==='gun'?'gun-only':'target',deviceId:selection.id}:{}),mainPlayer:scope.mainPlayer,mainTerm:scope.mainTerm},6500);
    if(scope.generation!==generation||scope.mode!==dataMode||!maintenanceScopeCurrent(scope)||ack.status!==200||!Number.isInteger(ack.revision)||ack.revision<1)throw new Error('Low-power application reply is not confirmed');
    const deadline=Date.now()+5000;
    while(Date.now()<deadline){
      if(scope.generation!==generation||scope.mode!==dataMode||!maintenanceScopeCurrent(scope))throw new Error('Source or Main changed; low power was not repeated');
      if(dataMode==='demo'){const snapshot=demo.snapshot();if(powerDevicesConfirmed(scope,selected,enabled,snapshot)){devices=snapshot.devices;meta=snapshot;break;}}
      else{try{const response=await fetch('/api/devices',{cache:'no-store',signal:AbortSignal.timeout(Math.max(1,deadline-Date.now()))});if(response.ok){const snapshot=await response.json();if(powerDevicesConfirmed(scope,selected,enabled,snapshot)){devices=snapshot.devices;meta=snapshot;feedHealthy=true;break;}}}catch{}}
      await new Promise(resolve=>setTimeout(resolve,250));
    }
    if(!powerDevicesConfirmed(scope,selected,enabled,meta))throw new Error('Application ACK received, but fresh power reports are incomplete');
    lowPowerStatus((enabled?'Low power':'Normal power')+' confirmed: '+selected.map(key=>key.replace('gun:','G').replace('target:','T')).join(', ')+(unsupported.length?' · Unsupported unchanged: '+unsupported.join(', '):''));
  }catch(error){lowPowerStatus('Low power not fully confirmed · '+error.message+' · State may be partial; no command was repeated');}
  finally{busy=false;render();}
}
function powerDevicesConfirmed(scope,selected,enabled,snapshot){return snapshot.mainPlayer===scope.mainPlayer&&snapshot.mainTerm===scope.mainTerm&&(!scope.gameId||snapshot.meta?.gameId===scope.gameId)&&selected.every(key=>snapshot.devices?.some(d=>d.kind+':'+d.id===key&&d.online&&d.statusFresh!==false&&d.lowPower===enabled));}
function testModeActive(){return meta.testMode===true||devices.some(d=>d.online&&d.testMode===true);}
function testModeNeedsStop(){return testModeActive()||devices.some(d=>d.online&&d.firmwareCode>=411&&d.testMode!==false);}
function updateTestModeAccess(){
  const button=byId('testModeButton'),active=testModeActive(),supported=dataMode==='demo'||devices.filter(d=>d.online).every(d=>d.firmwareCode>=411);
  button.hidden=!['scores','game'].includes(currentView);button.textContent=active?'Stop testing mode':'Test mode';button.disabled=!deviceToolsReady()||!maintenanceStopped()||(!supported&&!active);
  button.title=!maintenanceStopped()?'Stop the game before testing':!supported?'Update online equipment to 4.11':active?'Restore normal paired operation':'Independent targets, unlimited test shots, no competitive scores';
}
async function setTestMode(enabled){
  if(!deviceToolsReady()||!maintenanceStopped())throw new Error('Connect to an idle updated Main before changing test mode');
  const scope={generation,mode:dataMode,mainPlayer:meta.mainPlayer,mainTerm:meta.mainTerm,...(meta.meta?.descriptorKnown===true?{gameId:meta.meta.gameId}:{})},selected=devices.filter(d=>d.online&&d.statusFresh!==false&&d.firmwareCode>=411).map(d=>d.kind+':'+d.id);
  if(enabled&&dataMode!=='demo'&&devices.some(d=>d.online&&d.firmwareCode<411))throw new Error('Update online equipment to 4.11 before testing');
  busy=true;render();lowPowerStatus(enabled?'Starting test mode…':'Stopping test mode…');
  try{
    const ack=await requestPacked('testMode',{enabled,mainPlayer:scope.mainPlayer,mainTerm:scope.mainTerm},6500);
    if(ack.status!==200||!Number.isInteger(ack.revision)||ack.revision<1||!maintenanceScopeCurrent(scope))throw new Error('Testing application reply is not confirmed');
    const deadline=Date.now()+5000;let confirmed=false;
    while(Date.now()<deadline){
      if(!maintenanceScopeCurrent(scope))throw new Error('Source, Main or game changed; testing was not repeated');
      try{const snapshot=dataMode==='demo'?demo.snapshot():await(await fetch('/api/devices',{cache:'no-store',signal:AbortSignal.timeout(Math.max(1,deadline-Date.now()))})).json();
        if(snapshot.mainPlayer===scope.mainPlayer&&snapshot.mainTerm===scope.mainTerm&&snapshot.testMode===enabled&&(!scope.gameId||snapshot.meta?.gameId===scope.gameId)&&selected.every(key=>snapshot.devices?.some(d=>d.kind+':'+d.id===key&&d.online&&d.statusFresh!==false&&d.testMode===enabled&&(!enabled||d.lowPower===false)))){devices=snapshot.devices;meta=snapshot;feedHealthy=true;confirmed=true;break;}}
      catch{}
      await new Promise(resolve=>setTimeout(resolve,250));
    }
    if(!confirmed)throw new Error('Testing reply received, but fresh mode reports are incomplete');
    lowPowerStatus(enabled?'Test mode confirmed · standalone shots, no competitive scoring':'Testing stopped · normal paired operation restored');
  }finally{busy=false;render();}
}
async function stopTestingBefore(action){if(testModeNeedsStop())try{await setTestMode(false);}catch(error){throw new Error('Testing was not confirmed stopped before '+action+' · '+error.message+' · no further command was sent');}}
async function toggleTestMode(){if(byId('testModeButton').disabled)return;try{await setTestMode(!testModeActive());}catch(error){lowPowerStatus('Testing not fully confirmed · '+error.message+' · no command was repeated');}}
function openTargetSetup(id){
  if(!Number.isInteger(id)||id<1||id>254)return;targetSelection=id;const target=devices.find(d=>d.kind==='target'&&d.id===id);targetHueDraft=Number.isInteger(target?.idleHue)?target.idleHue:null;renderTargetDialog();byId('targetDialog').showModal();
}
function renderTargetDialog(){
  const target=devices.find(d=>d.kind==='target'&&d.id===targetSelection),fresh=target?.online&&target.statusFresh!==false;
  byId('targetTitle').textContent='Target '+targetSelection+' setup';byId('targetDetails').textContent=(target?.position??'Position unknown')+' · '+(Number.isInteger(target?.sibling)?'Sibling T'+target.sibling:'Sibling unknown')+' · '+(target?deviceState(target):'Not seen');
  put('targetPowerControl',target?equipmentPowerButton(target):'');
  put('targetColorChoices',Array.from({length:16},(_,i)=>i*16).map(hue=>'<button type="button" data-target-hue="'+hue+'" style="--swatch:'+teamColor(hue)+'" aria-label="Idle hue '+hue+'" aria-pressed="'+(hue===targetHueDraft)+'"></button>').join(''));
  byId('targetColorValue').textContent=Number.isInteger(targetHueDraft)?'Idle hue '+targetHueDraft:'Choose an idle color';byId('saveTargetColor').disabled=!deviceToolsReady()||!maintenanceStopped()||!fresh||target?.firmwareCode<411||!Number.isInteger(targetHueDraft);
  byId('targetColorHint').textContent=target?.lowPower===true?'Choose Normal power to light this target. Color changes alone do not wake it.':'Idle/test color only; physical sibling and factory pairing hue are preserved.';
}
async function saveTargetColor(){
  if(byId('saveTargetColor').disabled)return;const id=targetSelection,hue=targetHueDraft,scope={generation,mode:dataMode,mainPlayer:meta.mainPlayer,mainTerm:meta.mainTerm,...(meta.meta?.descriptorKnown===true?{gameId:meta.meta.gameId}:{})};
  busy=true;render();try{const ack=await requestPacked('targetSetup',{deviceId:id,hue,mainPlayer:scope.mainPlayer,mainTerm:scope.mainTerm},6500);if(ack.status!==200||!Number.isInteger(ack.revision)||!maintenanceScopeCurrent(scope))throw new Error('Target color reply is not confirmed');
    const deadline=Date.now()+5000;let confirmed=false;
    while(Date.now()<deadline){
      if(!maintenanceScopeCurrent(scope))throw new Error('Source, Main or game changed; target color was not repeated');
      let snapshot=null;try{if(dataMode==='demo')snapshot=demo.snapshot();else{const r=await fetch('/api/devices',{cache:'no-store',signal:AbortSignal.timeout(Math.max(1,deadline-Date.now()))});if(r.ok)snapshot=await r.json();}}catch{}
      if(snapshot?.mainPlayer===scope.mainPlayer&&snapshot.mainTerm===scope.mainTerm&&(!scope.gameId||snapshot.meta?.gameId===scope.gameId)&&snapshot.devices?.some(d=>d.kind==='target'&&d.id===id&&d.online&&d.statusFresh!==false&&d.idleHue===hue)){devices=snapshot.devices;meta=snapshot;feedHealthy=true;confirmed=true;break;}
      await new Promise(resolve=>setTimeout(resolve,250));
    }
    if(!confirmed)throw new Error('Color was saved, but its fresh display-color report is unavailable');
    lowPowerStatus('Target '+id+' idle color saved · '+(devices.find(d=>d.kind==='target'&&d.id===id)?.lowPower===true?'use Normal power to light it':'factory identity and sibling unchanged'));
  }catch(error){lowPowerStatus('Target color not confirmed · '+error.message+' · no command was repeated');}finally{busy=false;render();}
}
function maintenanceScopeCurrent(scope){return scope.generation===generation&&scope.mode===dataMode&&scope.mainPlayer===meta.mainPlayer&&scope.mainTerm===meta.mainTerm&&(!scope.gameId||scope.gameId===meta.meta?.gameId)&&maintenanceStopped();}
function mainFollowReport(scope,selectedMain,snapshot){
  const expectedHost=['gun','usb'].includes(scope.routeKind)?scope.hostPlayer:selectedMain;
  return snapshot.hostPlayer===expectedHost&&snapshot.mainPlayer===selectedMain&&snapshot.mainTerm===scope.mainTerm+1&&snapshot.mainReady===true&&snapshot.controlVersion===4&&snapshot.kitControls49===true&&snapshot.arena?.teamPolicy==='all-teams'&&
    (!scope.gameId||snapshot.meta?.descriptorKnown===true&&snapshot.meta.gameId===scope.gameId&&snapshot.meta.gameEnded===scope.gameEnded&&snapshot.meta.teamPolicy===scope.teamPolicy);
}
async function resetAllKits(){
  if(byId('resetKits').disabled)return;
  if(typeof testModeNeedsStop==='function'&&testModeNeedsStop())try{await stopTestingBefore('reset');}catch(error){resetKitStatus(error.message);return;}
  const scope={generation,mode:dataMode,mainPlayer:meta.mainPlayer,mainTerm:meta.mainTerm,
    ...(meta.meta?.descriptorKnown===true?{gameId:meta.meta.gameId}:{})},done=[];
  let plan;try{plan=kitResetPlan(devices,scope.mainPlayer,maintenanceFirmwareFloor());}catch(error){resetKitStatus(error.message);return;}
  const offline=[...new Set([...devices.filter(d=>!d.online&&['gun','target'].includes(d.kind)).map(d=>(d.kind==='gun'?'G':'T')+d.id),...plan.unreachable.map(id=>'T'+id)])];
  if(!confirm('Reset '+plan.length+' online devices and forget their gun–target pairings? IDs, physical siblings, names and history stay unchanged.'+(offline.length?' Offline devices stay unchanged: '+offline.join(', '):'')))return;
  if(!maintenanceScopeCurrent(scope)){resetKitStatus('Source, Main or game changed; nothing was reset');return;}
  const deadline=Date.now()+30000;busy=true;render();
  try{for(const item of plan){
    if(!maintenanceScopeCurrent(scope)||Date.now()>=deadline)throw new Error('Reset scope changed or deadline expired');
    const device=devices.find(d=>d.kind===item.deviceKind&&d.id===item.deviceId);
    if(!device?.online||device.statusFresh===false)throw new Error('Selected equipment went offline');
    const ack=await requestPacked('resetDevice',{...item,mainPlayer:scope.mainPlayer,mainTerm:scope.mainTerm},Math.max(1,Math.min(5000,deadline-Date.now())));
    if(!maintenanceScopeCurrent(scope)||Date.now()>=deadline||ack.status!==200||!Number.isInteger(ack.revision)||ack.revision<1)throw new Error('Last reset is not confirmed');
    done.push((item.deviceKind==='gun'?'G':'T')+item.deviceId);resetKitStatus('Reset '+done.length+'/'+plan.length+' · '+done.join(', '));
  }resetKitStatus('Online reset confirmed: '+done.join(', ')+(offline.length?' · Unreachable unchanged: '+offline.join(', ')+' (no automatic reset on return)':''));
  }catch(error){resetKitStatus(error.message+' · Confirmed: '+(done.join(', ')||'none')+' · Remaining were not retried'+(offline.length?' · Unreachable unchanged: '+offline.join(', '):''));}
  finally{busy=false;render();}
}
async function makeSelectedMain(){
  if(byId('makeMain').disabled)return;
  const selectedMain=settingsPlayer,scope={generation,mode:dataMode,mainPlayer:meta.mainPlayer,mainTerm:meta.mainTerm,hostPlayer:meta.hostPlayer,routeKind:dataMode==='demo'?'demo':sourceInfo?.route?.kind,
    ...(meta.meta?.descriptorKnown===true?{gameId:meta.meta.gameId,gameEnded:meta.meta.gameEnded,teamPolicy:meta.meta.teamPolicy}:{})};
  if(scope.mainTerm>=0xffffffff){byId('makeMainStatus').textContent='Main generation exhausted; USB inspection required';return;}
  if(!confirm('Make '+gunLabel(selectedMain)+' Main? Home Wi-Fi will rediscover this gun. If using Gun Wi-Fi, keep the current API gun connected or join LaserGame-'+selectedMain+'.'))return;
  if(!maintenanceScopeCurrent(scope)){byId('makeMainStatus').textContent='Source, Main or game changed; nothing was sent';return;}
  busy=true;render();let accepted=false;
  try{
    try{const ack=await requestPacked('makeMain',{player:selectedMain,mainPlayer:scope.mainPlayer,mainTerm:scope.mainTerm},8000);
      if(ack.status!==200||ack.revision!==scope.mainTerm+1)throw new Error('Main application reply is not confirmed');accepted=true;
    }catch(error){if(error.status&&error.status<500||error.ackCode&&error.code!=='SOURCE_CHANGED'){throw error;}byId('makeMainStatus').textContent='Reply unavailable · checking the selected Main without repeating the command';}
    if(scope.generation!==generation||scope.mode!==dataMode)throw new Error('Source changed; Main selection was not repeated');
    if(dataMode==='demo'){const snapshot=demo.snapshot();devices=snapshot.devices;meta=snapshot;accepted=true;}
    else{const r=await fetch('/api/follow-main',{method:'POST',headers:{'Content-Type':'application/json','X-LaserGame-Control':'1'},body:JSON.stringify({previousMain:scope.mainPlayer,previousTerm:scope.mainTerm,mainPlayer:selectedMain,mainTerm:scope.mainTerm+1}),signal:AbortSignal.timeout(8000)});
      if(!r.ok)throw await responseError(r,'Main rediscovery unavailable');
      const deadline=Date.now()+45000;
      while(Date.now()<deadline){
        if(scope.generation!==generation||scope.mode!==dataMode)throw new Error('Connection selection changed; Main command was not repeated');
        try{const response=await fetch('/api/devices',{cache:'no-store',signal:AbortSignal.timeout(5000)});if(response.ok){const snapshot=await response.json();
          if(mainFollowReport(scope,selectedMain,snapshot)){devices=snapshot.devices;meta=snapshot;feedHealthy=true;accepted=true;break;}
          if(Number.isInteger(snapshot.mainTerm)&&snapshot.mainTerm>scope.mainTerm+1)throw new Error('Another Main generation superseded this selection');}}
        catch(error){if(error.message==='Another Main generation superseded this selection')throw error;}
        await new Promise(resolve=>setTimeout(resolve,500));
      }
    }
    if(!mainFollowReport(scope,selectedMain,meta))throw new Error('Selected Main full feed/game context unavailable. Join LaserGame-'+selectedMain+' or check its home Wi-Fi, then Refresh. No Main command was repeated.');
    byId('makeMainStatus').textContent=gunLabel(selectedMain)+' is Main · generation '+meta.mainTerm+(scope.routeKind==='usb'&&scope.hostPlayer!==selectedMain?' · USB monitoring stays connected; select Home Wi-Fi or Gun Wi-Fi for controls':'');await loadSourceHint();
  }catch(error){byId('makeMainStatus').textContent=(accepted?'Main replied, but route is unconfirmed · ':'Main not confirmed · ')+error.message;}
  finally{busy=false;render();}
}
function renderSettingsInspection(equipment=equipmentReports()){
  byId('playerInspection').hidden=!settingsPlayer;if(!settingsPlayer)return;
  const gun=playerRoster(equipment).find(d=>d.id===settingsPlayer)??{...settingsOriginal,kind:'gun',id:settingsPlayer,reportMissing:true,seen:false,online:false,statusFresh:false,scoreFresh:false},kit=playerKit(gun,equipment);
  byId('settingsTitle').textContent=playerName(gun,meta.arena)+' · G'+String(settingsPlayer).padStart(2,'0');put('settingsMain',mainMark(settingsPlayer));put('settingsState',dot(gun.online,ready(gun))+esc(gun.reportMissing?'Awaiting report':deviceState(gun)));
  const home=meta.mainPlayer===meta.hostPlayer&&meta.home?.connected&&meta.home.ip&&meta.home.ip!=='0.0.0.0'?'http://'+meta.home.ip:'—';
  const connected=sourceInfo?.status==='connected'?sourceInfo.route:null,route=dataMode==='demo'?'Demo':connected?.transport==='usb'?'USB · '+(connected.port??'—'):connected?.origin??'—';
  const info=[['Firmware',firmwareLabel(gun)],['Radio MAC',gun.mac||'—'],...(gun.factoryMac?[['Factory MAC',gun.factoryMac]]:[]),...(settingsPlayer===meta.hostPlayer&&meta.ap?.ssid?[['Gun Wi-Fi',meta.ap.ssid+' · '+(meta.ap.ip??'—')]]:[]),['Console route',route],['Main home API',home],['Arena channel',Number.isInteger(meta.channel)?meta.channel:'—'],['Main generation',Number.isInteger(meta.mainTerm)?meta.mainTerm:'—'],['Front target',kit[0]?'Target '+kit[0].id:'—'],['Back target',kit[1]?'Target '+kit[1].id:'—']];
  if(settingsPlayer===meta.hostPlayer)info.push(['AP MAC',meta.radioIdentity?.ap??'—']);
  put('playerAddresses',info.map(([label,value])=>'<div><dt>'+label+'</dt><dd>'+esc(value)+'</dd></div>').join(''));
  byId('inspectionFreshness').textContent=gun.online&&gun.statusFresh!==false?'Live reports':'Last reported';
  put('playerDiagnostics',[gun,...kit.filter(Boolean)].map(d=>'<tr><td>'+esc(d.kind==='gun'?gunLabel(d.id):(d.position??'Target')+' '+d.id)+'</td><td class="mono">'+esc(d.mac||'—')+'</td><td>'+esc(firmwareLabel(d))+'</td><td class="numeric">'+(Number.isFinite(d.heap)?number(Math.round(d.heap/1024))+' KB':'—')+'</td><td class="numeric">'+(Number.isFinite(d.gap)?number(d.gap)+' ms':'—')+'</td><td class="numeric">'+number(d.rx)+' / '+number(d.drops)+'</td><td class="numeric">'+uptime(d.uptime)+'</td></tr>').join(''));
  if(pending?.players?.includes(settingsPlayer)&&['lights-on','lights-off'].includes(pending.action))byId('settingsStatus').textContent='Waiting for lights confirmation';
  else if(byId('settingsStatus').textContent==='Waiting for lights confirmation')byId('settingsStatus').textContent=byId('notice').textContent;
}
function fillSettings(gun){
  settingsOriginal={...structuredClone(gun??{}),namesRevision:meta.arena?.revisions?.names??0,teamsRevision:meta.arena?.revisions?.teams??0};
  byId('playerName').value=meta.arena?.names?.[(settingsPlayer??selected??1)-1]??playerName({id:settingsPlayer??selected??1},meta.arena);
  put('teamChoice',(meta.arena?.teams??[]).map(team=>'<option value="'+team.id+'">'+esc(team.name)+(team.id===0&&meta.arena?.teamPolicy==='zero-is-solo'?' · free-for-all':'')+'</option>').join(''));
  byId('teamChoice').value=gun?.team??0;updateTeamChoiceColor();
}
function updateTeamChoiceColor(){
  const choice=byId('teamChoice'),team=meta.arena?.teams?.find(team=>team.id===Number(choice.value));
  choice.style.backgroundColor=team?.color?rgbaTint(team.color,.22):'';
  choice.style.borderColor=team?.color?rgbaTint(team.color,.5):'';
}
function openSettings(player=null){
  if(player===null){openRules();return;}
  if(busy||!Number.isInteger(player)||player<1||player>15)return;
  if(!playerRoster(equipmentReports()).some(d=>d.id===player)&&!(meta.meta?.descriptorKnown===true&&Number.isInteger(meta.meta.participantMask)&&(meta.meta.participantMask&(1<<(player-1)))))return;
  settingsPlayer=player;fillSettings(devices.find(d=>d.kind==='gun'&&d.id===player));
  byId('gunVolume').value=22;byId('volumeValue').textContent='22/30';byId('volumeStatus').textContent='';
  byId('settingsTitle').textContent=playerName({id:player},meta.arena)+' · '+gunLabel(player);
  byId('settingsScope').textContent='';byId('settingsStatus').textContent='';
  byId('settingsDialog').classList.toggle('player-settings-dialog',true);renderSettingsInspection();updateSettingsAccess();byId('settingsDialog').showModal();
}
async function savePlayerName(){
  try{const name=nameValue(byId('playerName').value);if(name===meta.arena?.names?.[settingsPlayer-1]){byId('settingsStatus').textContent='No changes';return;}
    if(settingsOriginal.namesRevision!==meta.arena?.revisions?.names)throw new Error('Roster changed; reopen the editor');
    await submitSetting('name',{player:settingsPlayer,name},settingsOriginal.namesRevision);
  }catch(error){byId('settingsStatus').textContent=error.message;}
}
async function saveSettings(event){
  event.preventDefault();const gun=devices.find(d=>d.kind==='gun'&&d.id===settingsPlayer),team=Number(byId('teamChoice').value);
  if(!Number.isInteger(team)||team<0||team>=meta.arena.teams.length){byId('settingsStatus').textContent='Invalid team';return;}
  if(gun?.team===team&&gun.teamConfirmed===true&&gun.setupRevs?.teams===meta.arena?.revisions?.teams){byId('settingsStatus').textContent='Team confirmed';return;}
  if(settingsOriginal.teamsRevision!==meta.arena?.revisions?.teams){byId('settingsStatus').textContent='Teams changed; reopen the editor';return;}
  await submitSetting('team',{player:settingsPlayer,team},settingsOriginal.teamsRevision);
}
const ruleInputs={respawnMs:'ruleRespawn',reloadMs:'ruleReload',fireIntervalMs:'ruleFireInterval',ammoMax:'ruleAmmo',lives:'ruleLives',minutes:'ruleMinutes',killFront:'ruleKillFront',killBack:'ruleKillBack',deathFront:'ruleDeathFront',deathBack:'ruleDeathBack',irDecoder:'irDecoder'};
function fillRules(rules){
  for(const [key,id] of Object.entries(ruleInputs))byId(id).value=key==='irDecoder'?(rules[key]??0):rules[key];byId('ruleMode').value=rules.mode;for(const [key,id] of [['lights','ruleLights'],['friendlyFire','friendlyFire'],['ammoUnlimited','ammoUnlimited'],['holdToFire','holdToFire'],['disableShootingSound','disableShootingSound'],['disableKillConfirmationSound','disableKillConfirmationSound'],['irCorrection','irCorrection'],['unsafeIr','unsafeIr']])byId(id).checked=rules[key];
  updateRuleMode();
}
function readRules(){
  const r={...Object.fromEntries(Object.entries(ruleInputs).map(([key,id])=>[key,Number(byId(id).value)])),mode:byId('ruleMode').value,lights:byId('ruleLights').checked,friendlyFire:byId('friendlyFire').checked,ammoUnlimited:byId('ammoUnlimited').checked,holdToFire:byId('holdToFire').checked,disableShootingSound:byId('disableShootingSound').checked,disableKillConfirmationSound:byId('disableKillConfirmationSound').checked,irCorrection:byId('irCorrection').checked,unsafeIr:byId('ruleMode').value==='lives'&&byId('unsafeIr').checked};
  if(Object.values(ruleInputs).some(id=>byId(id).value==='')||!validRules(r))throw new Error('Invalid rules: Score needs a timer; Lives needs at least one life; fire interval ≥80 ms');
  if(r.irDecoder===0)delete r.irDecoder;
  return r;
}
function updateRuleMode(){const mode=byId('ruleMode').value,unsafe=mode==='lives'&&byId('unsafeIr').checked;byId('confirmedIrOption').disabled=!unsafe;if(!unsafe&&Number(byId('irDecoder').value)===3)byId('irDecoder').value='0';byId('ruleLives').min=mode==='lives'?1:0;byId('ruleMinutes').min=mode==='score'?1:0;byId('livesRuleField').hidden=mode!=='lives';byId('unsafeIrField').hidden=mode!=='lives';byId('irCorrection').disabled=unsafe;byId('friendlyFire').disabled=unsafe;byId('durationRuleField').hidden=mode!=='score';byId('ruleAmmo').disabled=byId('ruleReload').disabled=byId('ammoUnlimited').checked;for(const button of document.querySelectorAll('[data-rule-mode]'))button.setAttribute('aria-pressed',String(button.dataset.ruleMode===mode));}
function updateRulesAccess(){byId('hotRulesControls').disabled=busy||!!pendingSetting||!!pendingClock||!!pendingUpdate||presetBusy;for(const id of ['applyRules','makeDefault','resetRules'])byId(id).disabled=!canConfigure42('rules');}
function openRules(){
  presetEditId=null;presetChoice='custom';byId('presetName').value='';renderPresetEditor();loadPresets();
  fillRules(validArena(meta.arena)?meta.arena.rules:DEFAULT_RULES);rulesBaseRevision=meta.arena?.revisions?.rules??0;
  byId('rulesRevision').textContent=rulesBaseRevision?'Current '+rulesBaseRevision+' · default '+meta.arena.revisions.defaults:'Arena profile not reported';byId('rulesStatus').textContent='';
  updateRulesAccess();byId('rulesDialog').showModal();
}
async function saveRules(event){
  event.preventDefault();try{const rules=readRules();if(rulesBaseRevision!==meta.arena?.revisions?.rules)throw new Error('Rules changed; reopen the editor');
    if(rules.mode!==meta.arena.rules.mode&&devices.some(d=>d.kind==='gun'&&d.online&&d.playing))throw new Error('Mode changes are lobby-only');
    if(rulesEqual(rules,meta.arena.rules)){byId('rulesStatus').textContent='No changes';return;}await submitSetting('rules',{rules},rulesBaseRevision);
  }catch(error){byId('rulesStatus').textContent=error.message;}
}
async function defaultRules(kind){
  if(!canConfigure42('rules'))return;
  try{const rules=kind==='defaults'?readRules():meta.arena.defaults;if(!confirm(kind==='defaults'?'Save this draft as the default for future resets?':'Restore saved defaults as current rules?'))return;
    if(kind==='resetRules'&&rules.mode!==meta.arena.rules.mode&&devices.some(d=>d.kind==='gun'&&d.online&&d.playing))throw new Error('Stop the game before resetting its mode');
    await submitSetting(kind,{rules},meta.arena.revisions[kind==='defaults'?'defaults':'rules']);if(kind==='resetRules'){fillRules(rules);markPresetCustom();}
  }catch(error){byId('rulesStatus').textContent=error.message;}
}
function validatedPresets(data){
  if(data?.version!==1||!Array.isArray(data.presets)||data.presets.length>50)throw new Error('Invalid preset list');
  const result=data.presets.map(p=>{if(!p||typeof p.id!=='string'||!/^[A-Za-z0-9_-]{1,48}$/.test(p.id)||typeof p.name!=='string'||!p.name.trim()||p.name.length>40||/[\x00-\x1f\x7f]/.test(p.name))throw new Error('Invalid preset');return {id:p.id,name:p.name.trim(),rules:rulesFromBytes(rulesBytes(p.rules))};});
  if(new Set(result.map(p=>p.id)).size!==result.length)throw new Error('Duplicate preset IDs');return result;
}
function renderPresetEditor(){
  put('presetChoice','<option value="custom">Custom</option><option value="new">New preset…</option>'+presets.map(p=>'<option value="preset:'+p.id+'">'+esc(p.name)+'</option>').join(''));
  byId('presetChoice').value=presetChoice;byId('presetChoice').disabled=presetBusy;
  byId('presetEditor').hidden=presetChoice!=='new'&&!presetEditId;
  byId('savePreset').textContent=presetEditId?'Update preset':'Save preset';byId('savePreset').disabled=presetBusy||busy;
  byId('deletePreset').hidden=!presetEditId;byId('deletePreset').disabled=presetBusy||busy;
  updateRulesAccess();
}
async function loadPresets(){
  if(presetBusy)return;const epoch=generation,mode=dataMode,token=++presetRequestToken;presetBusy=true;renderPresetEditor();
  try{if(mode==='demo')presets=structuredClone(demoPresets);else{const r=await fetch('/api/presets',{cache:'no-store',signal:AbortSignal.timeout(5000)});if(!r.ok)throw await responseError(r,'Presets unavailable');const list=validatedPresets(await r.json());if(epoch!==generation||mode!==dataMode)return;presets=list;}byId('presetsStatus').textContent='';}
  catch(error){if(epoch===generation)byId('presetsStatus').textContent=error.message;}
  finally{if(token===presetRequestToken){presetBusy=false;renderPresetEditor();}}
}
function choosePreset(value){
  if(presetBusy)return;
  if(value==='new'){presetEditId=null;presetChoice='new';byId('presetName').value='';renderPresetEditor();byId('presetName').focus();return;}
  if(value==='custom'){presetEditId=null;presetChoice='custom';byId('presetName').value='';renderPresetEditor();return;}
  const preset=presets.find(p=>'preset:'+p.id===value);if(!preset)return;
  presetEditId=preset.id;presetChoice=value;byId('presetName').value=preset.name;fillRules(preset.rules);byId('presetsStatus').textContent='';renderPresetEditor();
}
function markPresetCustom(){if(presetChoice==='new')return;presetChoice='custom';renderPresetEditor();}
async function savePreset(){
  if(presetBusy||busy)return;const epoch=generation,mode=dataMode,token=++presetRequestToken;
  try{
    const name=byId('presetName').value.trim();if(!name||name.length>40||/[\x00-\x1f\x7f]/.test(name))throw new Error('Use a preset name of 1–40 characters');
    const id=presetEditId??(globalThis.crypto?.randomUUID?.()??'preset-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10));
    const preset={id,name,rules:readRules()};presetBusy=true;renderPresetEditor();
    let list;
    if(mode==='demo'){list=demoPresets.filter(p=>p.id!==id);if(list.length>=50)throw new Error('At most 50 presets');list.push(structuredClone(preset));demoPresets=list;}
    else {const r=await fetch('/api/presets',{method:'POST',headers:{'Content-Type':'application/json','X-LaserGame-Control':'1'},body:JSON.stringify({action:'save',preset}),signal:AbortSignal.timeout(5000)});if(!r.ok)throw await responseError(r,'Preset not saved');list=validatedPresets(await r.json());if(!list.some(p=>p.id===id&&p.name===name&&JSON.stringify(p.rules)===JSON.stringify(rulesFromBytes(rulesBytes(preset.rules)))))throw new Error('Preset save was not confirmed');}
    if(epoch!==generation||mode!==dataMode)return;presets=structuredClone(list);presetEditId=id;presetChoice='preset:'+id;byId('presetsStatus').textContent='Preset saved';
  }catch(error){if(epoch===generation)byId('presetsStatus').textContent=error.message;}
  finally{if(token===presetRequestToken){presetBusy=false;renderPresetEditor();}}
}
async function deletePreset(){
  if(presetBusy||busy||!presetEditId)return;const preset=presets.find(p=>p.id===presetEditId);if(!preset||!confirm('Delete preset '+preset.name+'?'))return;
  const id=preset.id,epoch=generation,mode=dataMode,token=++presetRequestToken;presetBusy=true;renderPresetEditor();
  try{let list;if(mode==='demo'){demoPresets=demoPresets.filter(p=>p.id!==id);list=demoPresets;}else{const r=await fetch('/api/presets',{method:'POST',headers:{'Content-Type':'application/json','X-LaserGame-Control':'1'},body:JSON.stringify({action:'delete',id}),signal:AbortSignal.timeout(5000)});if(!r.ok)throw await responseError(r,'Preset not deleted');list=validatedPresets(await r.json());if(list.some(p=>p.id===id))throw new Error('Preset deletion was not confirmed');}
    if(epoch!==generation||mode!==dataMode)return;presets=structuredClone(list);presetEditId=null;presetChoice='custom';byId('presetsStatus').textContent='Preset deleted';
  }catch(error){if(epoch===generation)byId('presetsStatus').textContent=error.message;}
  finally{if(token===presetRequestToken){presetBusy=false;renderPresetEditor();}}
}
function openTeams(){
  teamsDraft=structuredClone(meta.arena?.teams??[]);teamsBaseRevision=meta.arena?.revisions?.teams??0;
  put('teamEditor',teamsDraft.length?teamsDraft.map(team=>'<div class="team-editor-row"><span class="mono muted">'+team.id+'</span><input data-team-name="'+team.id+'" aria-label="Team '+team.id+' name" value="'+esc(team.name)+'" pattern="[A-Za-z0-9 _-]{1,7}"><div class="color-swatches">'+DEFAULT_TEAMS.map(color=>'<button type="button" data-swatch-team="'+team.id+'" data-swatch="'+color.color+'" style="--swatch:'+color.color+'" aria-label="Use '+color.color+'"></button>').join('')+'</div><input data-team-color="'+team.id+'" aria-label="Team '+team.id+' RGB color" type="color" value="'+team.color+'"><input data-team-hex="'+team.id+'" aria-label="Team '+team.id+' hex color" value="'+team.color+'" maxlength="7"><label class="check-label"><input data-team-lights="'+team.id+'" type="checkbox"'+(team.lightsOff?' checked':'')+'>Lights off</label><button class="button" data-save-team="'+team.id+'">Save</button></div>').join(''):'<p class="empty">Team catalogue not reported</p>');
  byId('teamEditorStatus').textContent='';renderFfaSetup();byId('teamsDialog').showModal();
}
async function saveTeamEntry(team){
  try{if(teamsBaseRevision!==meta.arena?.revisions?.teams)throw new Error('Teams changed; reopen the editor');
    const entry=teamsDraft[team];await submitSetting('teamEntry',{team,name:nameValue(entry.name),color:colorValue(entry.color),lightsOff:entry.lightsOff},teamsBaseRevision);
  }catch(error){byId('teamEditorStatus').textContent=error.message;}
}
const setupErrors=['','Setup timed out','Main or catalogue changed','Setup storage failure','A gun rejected setup','Setup was interrupted','Equipment unavailable'];
function ffaAssignments(){return CONFIGURED_GUNS.map((gun,team)=>({player:gun.id,team}));}
function ffaPreflight(){
  if(meta.controlVersion!==4||meta.arena?.teamPolicy!=='all-teams')return 'Firmware 4.8 required';
  if(pendingSetup||meta.setup?.busy===true)return 'Main setup is running';
  if(meta.meta?.gameEnded===false||devices.some(d=>d.kind==='gun'&&d.online&&d.playing))return 'Stop the game before setup';
  if(!canConfigure42('ffa')||meta.setup?.known!==true)return 'Wait for settled Main status';
  const missing=CONFIGURED_GUNS.filter(gun=>{const d=devices.find(d=>d.kind==='gun'&&d.id===gun.id);return !d?.online||d.statusFresh===false||d.firmwareCode<408||!Number.isInteger(d.adminRevision)||d.adminRevision<1||d.controlReady!==true;});
  return missing.length?'Need fresh online '+missing.map(gun=>'G'+String(gun.id).padStart(2,'0')).join(', '):'';
}
function ffaApplied(assignments,catalogueRevision){return assignments.every(e=>devices.some(d=>d.kind==='gun'&&d.id===e.player&&d.online&&d.statusFresh!==false&&d.firmwareCode>=408&&Number.isInteger(d.adminRevision)&&d.adminRevision>0&&d.teamConfirmed===true&&d.team===e.team&&d.setupRevs?.teams===catalogueRevision));}
function noopStillVerified(){const p=lastNoopSetup;return !!p&&p.generation===generation&&p.mainPlayer===meta.mainPlayer&&p.mainTerm===meta.mainTerm&&p.catalogueRevision===meta.arena?.revisions?.teams&&!meta.setup?.busy&&p.statusRequestId===(meta.setup?.requestId??null)&&ffaApplied(p.assignments,p.catalogueRevision);}
function renderFfaSetup(){
  const reason=ffaPreflight();byId('ffaSetup').disabled=!!reason;byId('ffaSetup').textContent=pendingSetup?'Setting up…':'Free-for-all setup';
  const setup=meta.setup,verifiedNoop=noopStillVerified(),desired=pendingSetup?.assignments??ffaAssignments();
  put('ffaPlayers',desired.map(entry=>{const d=devices.find(d=>d.kind==='gun'&&d.id===entry.player),fresh=d?.online&&d.statusFresh!==false,applied=fresh&&d.firmwareCode>=408&&Number.isInteger(d.adminRevision)&&d.adminRevision>0&&d.teamConfirmed===true&&d.team===entry.team&&d.setupRevs?.teams===(pendingSetup?.catalogueRevision??meta.arena?.revisions?.teams),failed=!verifiedNoop&&setup?.known&&setup.failed&&!!(setup.mask&(1<<(entry.player-1)));return '<span class="ffa-player '+(failed?'error':applied?'on':fresh?'warn':'off')+'">'+dot(fresh,applied)+'<span>G'+String(entry.player).padStart(2,'0')+'</span><span>'+esc(applied?meta.arena.teams[entry.team].name:failed?'Unresolved':fresh?'Waiting':'No fresh report')+'</span></span>';}).join(''));
  if(pendingSetup?.noop)byId('ffaStatus').textContent='No-op acknowledged · verifying current teams';
  else if(pendingSetup)byId('ffaStatus').textContent=setup?.known&&setup.requestId===pendingSetup.requestId?(setup.failed?(setupErrors[setup.errorCode]??'Setup failed'):'Waiting for confirmed teams'):'Waiting for Main job report';
  else if(verifiedNoop&&!reason)byId('ffaStatus').textContent='Free-for-all already applied · verified';
  else if(setup?.known&&setup.failed)byId('ffaStatus').textContent=(setupErrors[setup.errorCode]??'Setup failed')+' · applied teams retained';
  else if(reason||!byId('ffaStatus').textContent||byId('ffaStatus').textContent.startsWith('Need fresh')||byId('ffaStatus').textContent.startsWith('Firmware')||byId('ffaStatus').textContent.startsWith('Stop the game')||byId('ffaStatus').textContent.startsWith('Wait for settled'))byId('ffaStatus').textContent=reason;
}
async function startFfaSetup(){
  const reason=ffaPreflight();if(reason){byId('ffaStatus').textContent=reason;return;}
  lastNoopSetup=null;
  const assignments=ffaAssignments(),context={generation,mainPlayer:meta.mainPlayer,mainTerm:meta.mainTerm,catalogueRevision:meta.arena.revisions.teams},started=Date.now();busy=true;render();
  try{const ack=await requestPacked('freeForAll',{assignments,expectedRevision:context.catalogueRevision,mainPlayer:context.mainPlayer,mainTerm:context.mainTerm});if(context.generation!==generation)throw new Error('Source changed; setup not confirmed');pendingSetup={...context,assignments,requestId:ack.requestId,revision:ack.revision,noop:ack.status===200,until:ack.status===200?Date.now()+5000:started+22000};if(ack.status===200)observeFfaSetup();if(pendingSetup)byId('ffaStatus').textContent=ack.status===200?'No-op acknowledged · verifying current teams':'Accepted · waiting for Main job report';}
  catch(error){byId('ffaStatus').textContent='Setup not confirmed · '+error.message;}finally{busy=false;render();}
}
function observeFfaSetup(){
  if(!pendingSetup)return;const p=pendingSetup,setup=meta.setup;
  if(p.generation!==generation||p.mainPlayer!==meta.mainPlayer||p.mainTerm!==meta.mainTerm||p.catalogueRevision!==meta.arena?.revisions?.teams){pendingSetup=null;byId('ffaStatus').textContent='Source, Main or catalogue changed · applied teams retained';return;}
  const applied=ffaApplied(p.assignments,p.catalogueRevision);
  if(p.noop){if(applied&&!setup?.busy){lastNoopSetup={...p,statusRequestId:setup?.requestId??null};pendingSetup=null;byId('ffaStatus').textContent='Free-for-all already applied · verified';return;}}
  else {if(setup?.known&&setup.requestId===p.requestId&&setup.failed){pendingSetup=null;byId('ffaStatus').textContent=(setupErrors[setup.errorCode]??'Setup failed')+' · unresolved '+p.assignments.filter(e=>setup.mask&(1<<(e.player-1))).map(e=>'G'+String(e.player).padStart(2,'0')).join(', ')+' · applied teams retained';return;}if(setup?.known&&setup.requestId===p.requestId&&!setup.busy&&!setup.failed&&setup.mask===0&&applied){pendingSetup=null;byId('ffaStatus').textContent='Free-for-all setup confirmed';return;}}
  if(Date.now()>p.until){pendingSetup=null;byId('ffaStatus').textContent='Setup not confirmed before timeout · applied teams retained';}
}
async function adjustTime(minutes){
  const clock=matchClock(devices,meta);if(!clock||!canConfigure42('clock')||clock.epoch<1||clock.epoch>=255)return;
  const context={mainPlayer:meta.mainPlayer,mainTerm:meta.mainTerm,generation},players=devices.filter(d=>d.kind==='gun'&&d.online&&d.playing&&d.match===clock.match).map(d=>d.id);
  busy=true;render();try{const ack=await requestPacked('clock',{minutes,match:clock.match,expectedRevision:clock.epoch,mainPlayer:context.mainPlayer,mainTerm:context.mainTerm});pendingClock={...context,players,match:clock.match,epoch:ack.revision,until:Date.now()+10000};byId('notice').textContent='Clock accepted · waiting for reports';}
  catch(error){byId('notice').textContent=error.message;}finally{busy=false;render();}
}
function startScopeCurrent(scope){
  return scope.generation===generation&&scope.mode===dataMode&&scope.mainPlayer===meta.mainPlayer&&
    scope.mainTerm===meta.mainTerm&&scope.gameId===(meta.meta?.gameId??null)&&maintenanceStopped();
}
function startSelectionError(selection){
  if(!selection||!Array.isArray(selection.players)||selection.players.length>15||new Set(selection.players).size!==selection.players.length||selection.players.some(id=>!Number.isInteger(id)||id<1||id>15))return 'Invalid player selection';
  if(!startScopeCurrent(selection))return 'Connection or game changed — reopen.';
  if(!canConfigure42('match'))return 'Waiting for current reports';
  if(authoritativeResultPending())return 'Final scores are settling';
  if(!selection.players.length)return 'Select a ready player';
  const reports=equipmentReports(),missing=selection.players.filter(id=>{const player=reports.find(d=>d.kind==='gun'&&d.id===id);return !player||!kitReady42(player,reports,meta);});
  return missing.length?missing.map(gunLabel).join(', ')+' no longer ready':'';
}
function openStartDialog(){
  if(startContext){renderStartDialog();return;}
  if(!canConfigure42('match')||!maintenanceStopped())return;
  const reports=equipmentReports();
  startContext={generation,mode:dataMode,mainPlayer:meta.mainPlayer,mainTerm:meta.mainTerm,gameId:meta.meta?.gameId??null,
    selected:new Set(playerRoster(reports).filter(d=>kitReady42(d,reports,meta)).map(d=>d.id))};
  byId('startSelectionStatus').textContent='';renderStartDialog();
  byId('startConfirm').hidden=false;byId('startConfirm').showModal();byId('confirmStart').focus();
}
function renderStartDialog(){
  if(!startContext)return;
  const reports=equipmentReports(),players=playerRoster(reports),readyCount=players.filter(d=>kitReady42(d,reports,meta)).length;
  put('startPlayers',players.map(d=>{
    const ready=kitReady42(d,reports,meta),selected=startContext.selected.has(d.id);
    return '<label class="start-player'+(!ready?' is-unready':'')+'"><input type="checkbox" data-start-player="'+d.id+'"'+(selected?' checked':'')+(!ready&&!selected?' disabled':'')+'><span>'+esc(gunLabel(d.id))+' · '+esc(playerName(d,meta.arena))+'</span><small>'+esc(ready?'Ready':startReadinessReason(d,reports,meta))+'</small></label>';
  }).join(''));
  byId('startSummary').textContent=readyCount+' ready · '+(players.length-readyCount)+' unavailable';
  const selection={...startContext,players:[...startContext.selected]},error=startSelectionError(selection);
  byId('startSelectionStatus').textContent=error;byId('startSelectionStatus').hidden=!error;
  byId('confirmStart').disabled=!!error;byId('confirmStart').textContent='Start '+selection.players.length;
}
function selectStartPlayer(id,checked){
  if(!startContext||!Number.isInteger(id)||id<1||id>15||typeof checked!=='boolean')return;
  const reports=equipmentReports(),player=reports.find(d=>d.kind==='gun'&&d.id===id);
  if(checked&&(!player||!kitReady42(player,reports,meta)))return;
  if(checked)startContext.selected.add(id);else startContext.selected.delete(id);
  renderStartDialog();
}
function closeStartDialog(){byId('startConfirm').close();byId('startConfirm').hidden=true;startContext=null;}
async function confirmStartSelection(){
  if(!startContext)return;
  const {selected,...scope}=startContext,selection={...scope,players:[...selected].sort((a,b)=>a-b)};
  if(startSelectionError(selection)){renderStartDialog();return;}
  closeStartDialog();return control('start',null,false,selection);
}
async function control(action,player=null,stopConfirmed=false,startSelection=null){
  if(action==='start'&&authoritativeResultPending()){byId('notice').textContent='Final scores are settling';return;}
  if(action==='start'&&player===null){
    if(!startSelection){openStartDialog();return;}
    const error=startSelectionError(startSelection);if(error){byId('notice').textContent=error;return;}
  }
  if(action==='start'&&typeof testModeNeedsStop==='function'&&testModeNeedsStop())try{await stopTestingBefore('Start');}catch(error){byId('notice').textContent=error.message;return;}
  if(action==='start'){const reason=lowPowerStartReason(devices,meta,player===null?startSelection.players:[player]);if(reason){byId('notice').textContent=reason;return;}}
  if(player===null&&['pause','resume'].includes(action)&&!(meta.meta?.descriptorKnown===true&&meta.meta?.gameEnded===false)){byId('notice').textContent='No active game to pause or resume';return;}
  const cancelling=action==='stop'&&player===null&&pending?.action==='start';
  if(!canConfigure42(cancelling?'cancel-start':player===null?'match':'player',player??0))return;
  if(cancelling)stopConfirmed=true;
  if(action==='stop'&&player===null&&!stopConfirmed){stopContext={generation,mode:dataMode,mainPlayer:meta.mainPlayer,mainTerm:meta.mainTerm,match:meta.match??0,gameId:meta.meta?.gameId??null};byId('stopConfirm').hidden=false;byId('stopConfirm').showModal();byId('cancelStop').focus();return;}
  if(action==='disconnect'&&!confirm('Disconnect this kit and forget its targets?'))return;
  closeStopDialog();const context=action==='start'&&player===null?{mainPlayer:startSelection.mainPlayer,mainTerm:startSelection.mainTerm,generation:startSelection.generation}:{mainPlayer:meta.mainPlayer,mainTerm:meta.mainTerm,generation};
  const cancelMatch=cancelling?pending.match:0;
  const stopPlayers=!cancelling&&action==='stop'&&player===null&&meta.meta?.descriptorKnown===true?scopeGameReports(devices,meta.meta,meta.match).filter(d=>d.kind==='gun').map(d=>d.id):null;
  const stopGameId=stopPlayers?meta.meta.gameId:null;
  const players=cancelling?[...pending.players]:stopPlayers??(player===null?(action==='start'?[...startSelection.players]:devices.filter(d=>d.kind==='gun'&&d.online).map(d=>d.id)):[player]),before=devices.find(d=>d.kind==='gun'&&d.id===player);
  const participants=player===null&&action==='start'&&devices.some(d=>d.kind==='gun'&&d.id===meta.mainPlayer&&d.firmwareCode>=408)?players.reduce((mask,id)=>mask|(1<<(id-1)),0):undefined;
  busy=true;render();try{
    const ack=await requestPacked(player===null?'match':'player',{player:player??0,action,participants,mainPlayer:context.mainPlayer,mainTerm:context.mainTerm,match:cancelling?cancelMatch:action==='start'&&!devices.some(d=>d.kind==='gun'&&d.online&&d.playing)?0:meta.match??0});
    pending={action,players,participants,gameId:stopGameId,cancelledStart:cancelling,match:['start','stop'].includes(action)?ack.revision:meta.match,global:player===null,revision:ack.revision,...context,until:Date.now()+(action==='start'?12000:10000)};
    byId('notice').textContent=action==='start'?'Starting '+players.map(id=>'G'+String(id).padStart(2,'0')).join(', ')+' · waiting for device reports':'Accepted · waiting for device reports';
  }catch(error){const mask=participants!==undefined&&error.ackCode===7&&Number.isInteger(error.ackRevision)&&error.ackRevision>0&&error.ackRevision<=32767?error.ackRevision:0;byId('notice').textContent=mask?'Start blocked · '+Array.from({length:15},(_,i)=>i+1).filter(id=>mask&(1<<(id-1))).map(id=>'G'+String(id).padStart(2,'0')).join(', ')+' not ready':action==='start'&&error.status===409&&error.ackCode===4&&error.ackRevision===0?'Equipment busy / final results may still be settling':'Control failed · '+error.message;}
  finally{busy=false;render();}
}
function formatTeamValue(value){if(!Number.isFinite(value))return '—';const exact=number(value);if(exact.length<=5)return exact;const candidate=new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:1}).format(value);return candidate.length<=5?candidate:new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:0}).format(value);}
const ratioLabel=value=>value===null?'—':value==='∞'?'∞':value.toFixed(2);
const ratioClass=value=>value===null?'muted':value==='∞'||value>=1?'ratio-good':value>=.5?'ratio-neutral':'ratio-low';
function actionConfirmed(job){
  if(job.cancelledStart&&(meta.meta?.descriptorKnown!==true||meta.meta?.gameEnded!==true||meta.match!==job.match))return false;
  if(job.global&&job.action==='stop'&&job.gameId&&(meta.meta?.descriptorKnown!==true||meta.meta.gameEnded!==true||meta.meta.gameId!==job.gameId||meta.match!==job.match))return false;
  if(job.action==='start'&&job.participants!==undefined&&meta.meta?.participantMask!==job.participants)return false;
  if(job.global&&!['start','stop'].includes(job.action)){if(meta.globalAdmin?.revision!==job.revision)return false;return job.action==='pause'?meta.globalAdmin.paused===true:job.action==='resume'?meta.globalAdmin.paused===false:job.action==='clear-cheats'?job.players.every(id=>devices.some(d=>d.id===id&&d.kind==='gun'&&d.statusFresh!==false&&d.cheats===0)):true;}
  if(job.action==='cheats')return devices.some(d=>d.kind==='gun'&&d.id===job.player&&d.online&&d.statusFresh!==false&&d.adminRevision===job.revision&&d.cheats===job.cheats);
  return confirmed(job,devices);
}
function actionTimeoutMessage(job){
  if(!['start','stop'].includes(job.action))return 'Action not confirmed';
  const missing=job.players.filter(id=>!confirmed({...job,players:[id]},devices));
  return (job.action==='start'?'Start':'Stop')+' not confirmed · '+(missing.length?missing.map(id=>'G'+String(id).padStart(2,'0')).join(', '):'participant or terminal scope not reported');
}
function openCheats(){const d=devices.find(d=>d.kind==='gun'&&d.id===settingsPlayer);if(!d||!canConfigure42('player',settingsPlayer))return;for(const [bit,id] of [[1,'cheatInvincible'],[2,'cheatAmmo'],[4,'cheatFire']])byId(id).checked=!!(d.cheats&bit);byId('cheatsStatus').textContent='';byId('cheatsDialog').showModal();}
async function saveCheats(){
  if(!canConfigure42('player',settingsPlayer))return;const context={player:settingsPlayer,mainPlayer:meta.mainPlayer,mainTerm:meta.mainTerm,generation},cheats=Number(byId('cheatInvincible').checked)|(Number(byId('cheatAmmo').checked)<<1)|(Number(byId('cheatFire').checked)<<2);
  busy=true;try{const ack=await requestPacked('cheats',{...context,cheats});pending={action:'cheats',player:context.player,players:[context.player],cheats,revision:ack.revision,...context,until:Date.now()+10000};byId('cheatsStatus').textContent='Accepted · waiting for device report';}catch(error){byId('cheatsStatus').textContent=error.message;}finally{busy=false;render();}
}
async function loadHistory(){
  if(historyBusy||dataMode==='demo')return;historyBusy=true;try{const r=await fetch('/api/history',{cache:'no-store'});if(!r.ok)throw await responseError(r,'History unavailable');const data=await r.json();if(data.version!==1||!Array.isArray(data.games))throw new Error('Invalid history');const stored=new Set(data.games.map(r=>r.id));histories=[...data.games,...[...completedResults.entries()].filter(([key,r])=>key.startsWith('real:')&&!stored.has(r.id)).map(([,r])=>r)];for(const result of histories){const key='real:'+result.id;if(stored.has(result.id))settledGames.add(key);completedResults.set(key,mergeResult(result,completedResults.get(key)??result));}byId('historyStatus').textContent=histories.length+' games';}catch(error){byId('historyStatus').textContent=error.message;}finally{historyBusy=false;renderHistory();}
}
function showResult(result,key){
  if(dataMode==='demo')demoHistories=[result,...demoHistories.filter(r=>r.id!==result.id)];else histories=[result,...histories.filter(r=>r.id!==result.id)];
  selectedResult=result.id;const show=autoShowKey!==key&&((observedGames.has(key)&&lastActiveGameId===result.id)||(pending?.global&&pending.action==='stop'));
  if(show){autoShowKey=key;selectView('history');}renderHistory();
}
async function archiveConfirmedResult(){
  const id=meta.meta?.gameId,key=dataMode+':'+id;if(meta.meta?.gameEnded!==true||!id||archiving.has(key))return;
  const epoch=generation,wanted={match:meta.match,mask:meta.meta.participantMask,mode:meta.meta.mode};let snapshot=meta;
  if(meta.meta?.teamPolicy==='zero-is-solo'&&meta.arena?.teamPolicy==='all-teams'){
    if(resultRequests.has(key))return;resultRequests.add(key);archiving.add(key);
    try{if(dataMode!=='real')throw new Error('No verified legacy result');const response=await fetch('/api/result',{cache:'no-store',signal:AbortSignal.timeout(8000)});if(!response.ok)throw new Error('No verified legacy result');const value=await response.json();if(epoch!==generation)return;if(value.meta?.gameId!==id||value.meta?.gameEnded!==true||value.meta?.teamPolicy!=='zero-is-solo'||value.arena?.teamPolicy!=='zero-is-solo'||value.match!==wanted.match||value.meta.participantMask!==wanted.mask||value.meta.mode!==wanted.mode||!buildResult(value))throw new Error('No verified legacy result');snapshot=value;settledGames.add(key);}
    catch{settledGames.add(key);archived.set(key,'legacy-unavailable');byId('notice').textContent='Legacy game ended; verified result unavailable';byId('historyStatus').textContent='Verified legacy result unavailable';return;}
    finally{archiving.delete(key);}
  }
  if(dataMode==='real'&&!settledGames.has(key)){
    const observed=observedGames.has(key);
    if(observed)settlingResults.add(key);
    if(!observed&&!completedResults.has(key)&&resultRequests.has(key))return;
    if(observed&&!terminalFrames.has(key)){
      const provisional=buildResult(meta);if(!provisional)return;
      const teams=new Map(provisional.players.map(p=>[p.id,p.team]));
      terminalFrames.set(key,{arena:structuredClone(meta.arena),descriptor:structuredClone(meta.meta),match:meta.match,teams,endedAt:provisional.endedAt,timeline:matchTimeline.forGame(id)});
      const blank={...provisional,outcomeComplete:false,statsComplete:false,winner:null,players:provisional.players.map(p=>({...p,score:null,kills:null,deaths:null,shots:null,lives:null,alive:null,enabled:null}))};
      completedResults.set(key,blank);settlingResults.add(key);showResult(blank,key);
    }
    if(resultPendingForGame(id,wanted)){byId('historyStatus').textContent='Final scores are settling';renderHistory();return;}
    if(!observed)resultRequests.add(key);archiving.add(key);
    try{
      await new Promise(resolve=>setTimeout(resolve,2200));if(epoch!==generation)return;
      if(resultPendingForGame(id,wanted)){if(!observed)resultRequests.delete(key);return;}
      let frozen=null;try{const r=await fetch('/api/result',{cache:'no-store',signal:AbortSignal.timeout(8000)});if(r.ok){const value=await r.json();if(value.meta?.gameId===id&&value.meta?.gameEnded===true&&value.match===wanted.match&&value.meta.participantMask===wanted.mask&&value.meta.mode===wanted.mode)frozen=value;}}catch{}
      if(epoch!==generation)return;
      if(!frozen&&resultPendingForGame(id,wanted)){if(!observed)resultRequests.delete(key);return;}
      const frame=terminalFrames.get(key);
      if(frozen)snapshot=frozen;
      else if(frame&&meta.meta?.gameId===id&&meta.meta?.gameEnded===true)snapshot={...meta,arena:frame.arena,meta:frame.descriptor,match:frame.match,devices:meta.devices.map(d=>d.kind==='gun'&&frame.teams.has(d.id)?{...d,team:frame.teams.get(d.id)}:d)};
      else {byId('historyStatus').textContent='Completed result was not captured';return;}
      if(frame)snapshot={...snapshot,arena:frame.arena,meta:frame.descriptor,match:frame.match,devices:snapshot.devices.map(d=>d.kind==='gun'&&frame.teams.has(d.id)?{...d,team:frame.teams.get(d.id)}:d)};
      settledGames.add(key);
    }finally{archiving.delete(key);if(settledGames.has(key)||!resultPendingForGame(id,wanted))settlingResults.delete(key);renderHistory();}
  }
  const frame=terminalFrames.get(key),incoming=buildResult(snapshot,frame?.endedAt);if(!incoming)return;
  const timeline=frame?.timeline??matchTimeline.forGame(incoming.id);if(timeline)incoming.timeline=timeline;
  const result=mergeResult(completedResults.get(key),incoming);completedResults.set(key,result);const fingerprint=JSON.stringify(result);if(archived.get(key)===fingerprint)return;archiving.add(key);showResult(result,key);
  try{if(dataMode==='demo'){archived.set(key,fingerprint);return;}
    const response=await fetch('/api/history',{method:'POST',headers:{'Content-Type':'application/json','X-LaserGame-Control':'1'},body:JSON.stringify(result),signal:AbortSignal.timeout(8000)});if(!response.ok)throw await responseError(response,'Result not saved');archived.set(key,fingerprint);loadHistory();
  }catch(error){archived.set(key,fingerprint);byId('historyStatus').textContent=error.message;}finally{archiving.delete(key);}
}
function renderHistory(){
  const games=dataMode==='demo'?demoHistories:histories;
  put('historyList',games.length?games.map(r=>'<button class="history-card'+(r.id===selectedResult?' selected':'')+'" data-result="'+esc(r.id)+'"><span><strong>'+esc(r.mode==='score'?'Score':'Lives')+'</strong><small>'+esc(new Date(r.endedAt).toLocaleString())+'</small></span><span>'+r.players.length+' players</span><span>'+(!r.outcomeComplete?'Incomplete':r.winner?(r.winner.kind==='team'?r.teams[r.winner.id]?.name:r.players.find(p=>p.id===r.winner.id)?.name)+' won':'Draw')+'</span></button>').join(''):'<div class="empty">No completed games'+(dataMode==='demo'?' · stop the demo game to see a result':'')+'</div>');
  const r=games.find(r=>r.id===selectedResult);byId('resultPanel').hidden=!r;if(!r){renderStats();return;}
  const finalizing=dataMode==='real'&&settlingResults.has('real:'+r.id);
  const winner=r.winner?(r.winner.kind==='team'?r.teams[r.winner.id]:r.players.find(p=>p.id===r.winner.id)):null,winColor=winner?(r.winner.kind==='team'?winner.color:r.teams[winner.team]?.color):'#8d8d94';
  put('resultContent','<header class="result-heading" style="--winner-color:'+winColor+';background:'+rgbaTint(winColor,.22)+'"><span class="muted">'+(r.demo?'Demo · ':'')+esc(r.mode==='score'?'Score':'Lives')+' result</span>'+(r.outcomeComplete?'<span class="result-complete"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="m8 12 3 3 5-6"/></svg>Completed</span>':'')+'<h2>'+esc(finalizing?'Finalizing result':!r.outcomeComplete?'Incomplete result':winner?winner.name+' wins':'Draw')+'</h2><span class="muted small">'+(finalizing?'Waiting for final reports':r.outcomeComplete?'Confirmed outcome':'Missing participant reports')+' · '+(r.statsComplete?'Complete statistics':'Some statistics unknown')+'</span></header><div class="result-highlights">'+resultHighlights(r).map(h=>'<div><span class="muted">'+esc(h.label)+(h.info?' <button class="info-button" type="button" data-info="'+esc(h.info)+'" title="'+esc(h.info)+'" aria-label="About '+esc(h.label)+'">i</button>':'')+'</span><strong>'+esc(h.name)+'</strong><span class="mono">'+esc(h.value)+'</span></div>').join('')+'</div><div class="table-scroll"><table><thead><tr><th>Player</th><th>Team</th><th class="numeric">'+(r.mode==='score'?'Score':'Lives')+'</th><th class="numeric">K / D</th><th class="numeric">Accuracy <button class="info-button" type="button" data-info="Kills divided by actual IR shots. Zero or unknown shots have no percentage" title="Kills divided by actual IR shots" aria-label="About accuracy">i</button></th></tr></thead><tbody>'+r.players.map(p=>'<tr><td>'+esc(p.name)+'</td><td>'+esc(r.teams[p.team]?.name??'—')+'</td><td class="numeric">'+number(p[r.mode==='score'?'score':'lives'])+'</td><td class="numeric">'+number(p.kills)+' / '+number(p.deaths)+'</td><td class="numeric">'+number(p.kills)+' / '+number(p.shots)+'<small class="ratio">'+(killAccuracy(p)===null?'—':Math.round(killAccuracy(p)*100)+'%')+'</small></td></tr>').join('')+'</tbody></table></div>');
  renderStats();
}
async function copyDebug(kind){
  byId('debugCopyStatus').textContent='Preparing';
  try{let data;if(dataMode==='demo'){const source={mode:'demo',status:'connected',route:null};data=kind==='inventory'?{capturedAt:null,source,inventory:devices}:kind==='log'?{capturedAt:null,source,log:meta.events??[]}:{version:1,capturedAt:null,source,inventory:devices,log:meta.events??[]};}else{const response=await fetch('/api/debug/'+kind,{cache:'no-store'});if(!response.ok)throw await responseError(response,'Debug data unavailable');data=await response.json();}const text=JSON.stringify(data,null,2);
    if(isAndroid&&typeof globalThis.LaserGameNative.copyText==='function'){if(await globalThis.LaserGameNative.copyText(text)!==true)throw new Error('Clipboard copy failed');byId('debugCopyStatus').textContent='Copied';}
    else if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(text);byId('debugCopyStatus').textContent='Copied';}
    else throw new Error('Clipboard unavailable');
  }catch(error){byId('debugCopyStatus').textContent=error.message;}
}
async function poll() {
  const epoch=generation,mode=dataMode;
  try {
    if(mode==='real'&&updateMonitoringPaused(otaJob,otaLastReportAt,feedErrorCode)){feedHealthy=feedDelayed=false;render();return;}
    let data;
    if(mode==='demo')data=demo.snapshot();
    else {
      inflight=new AbortController();
      const controller=inflight,timeout=setTimeout(()=>controller.abort(),requestTimeout());
      let response;
      try{response=await fetch('/api/devices',{cache:'no-store',signal:controller.signal});}finally{clearTimeout(timeout);}
      if(!response.ok)throw await responseError(response,'Real API unavailable');
      data=await response.json();
      if(data.demo!==false){const error=new Error('Real mode refused simulated data');error.code='PROTOCOL_MISMATCH';throw error;}
    }
    if(epoch!==generation)return;
    if(!Array.isArray(data.devices))throw new Error('Invalid device report');
    devices=data.devices;meta=data;feedHealthy=true;matchTimeline.observe(data,Date.now(),mode,mode==='demo'&&matchTimeline.key?.split(':')[1]!==data.meta?.gameId?demoStatsPreview(data):null);observeFfaSetup();feedDelayed=false;feedErrorCode=null;lastReportAt=Date.now();lastReportDevices=data.devices;
    if(pendingSetting){
      if(pendingSetting.generation!==generation||pendingSetting.mainPlayer!==meta.mainPlayer||pendingSetting.mainTerm!==meta.mainTerm){byId(pendingSetting.status).textContent='Source or Main changed · not confirmed';pendingSetting=null;}
      else if(settingsConfirmed(pendingSetting,devices,meta)){byId(pendingSetting.status).textContent='Confirmed by reported revision';if(['rules','resetRules'].includes(pendingSetting.kind))rulesBaseRevision=meta.arena.revisions.rules;if(pendingSetting.kind==='teamEntry')teamsBaseRevision=meta.arena.revisions.teams;if(['name','team'].includes(pendingSetting.kind))settingsOriginal={...settingsOriginal,namesRevision:meta.arena.revisions.names,teamsRevision:meta.arena.revisions.teams};pendingSetting=null;}
      else if(Date.now()>pendingSetting.until){byId(pendingSetting.status).textContent='Not confirmed · check the player reports';pendingSetting=null;}
    }
    if(pendingClock){
      if(pendingClock.generation!==generation||pendingClock.mainPlayer!==meta.mainPlayer||pendingClock.mainTerm!==meta.mainTerm){pendingClock=null;byId('notice').textContent='Main changed · clock not confirmed';}
      else if(pendingClock.players.every(id=>devices.some(d=>d.kind==='gun'&&d.id===id&&d.online&&d.match===pendingClock.match&&d.clockEpoch===pendingClock.epoch))){pendingClock=null;byId('notice').textContent='Clock confirmed by player reports';}
      else if(Date.now()>pendingClock.until){pendingClock=null;byId('notice').textContent='Clock not confirmed';}
    }
    const actualGame=devices.find(d=>d.kind==='gun'&&d.online&&d.statusFresh!==false&&d.playing&&d.match)?.match??0;
    if(actualGame&&actualGame!==lastActiveMatch)selectView('game');lastActiveMatch=actualGame;
    if(isAndroid&&typeof data.origin==='string')connectionOrigin=data.origin;
    byId('feed').textContent=mode==='demo'?'Demo':'Real · connected';
    byId('feedDot').className='status-dot '+(mode==='demo'?'demo':'on');
    byId('hostMode').textContent=mode==='demo'?'Simulation · no device commands':'Main '+(data.mainPlayer??data.hostPlayer)+' · channel '+(data.channel??1)+(data.home?.connected?' · Home online':'');
    byId('hostLabel').textContent=gunLabel(data.hostPlayer??1);
    byId('hostAddress').textContent=mode==='demo'?'Demo':connectionType==='usb'?'USB debug':connectionOrigin.replace(/^http:\/\//,'');
    byId('apName').textContent='LaserGame-'+(mode==='real'?(data.hostPlayer??1):(configuredHostId??data.hostPlayer??1));
    if(mode==='real')byId('joinSsid').textContent='LaserGame-'+(data.hostPlayer??1);
    byId('updated').textContent=new Date().toLocaleTimeString('en-GB');
    if(mode==='real'){loadSourceHint();byId('connectError').hidden=true;}
    if(data.meta?.descriptorKnown&&data.meta.gameEnded===false){lastActiveGameId=data.meta.gameId;observedGames.add(dataMode+':'+lastActiveGameId);}
    archiveConfirmedResult();
    if(pending&&(pending.generation!==generation||pending.mainPlayer!==meta.mainPlayer||pending.mainTerm!==meta.mainTerm)){pending=null;byId('notice').textContent='Main changed · action not confirmed';}
    else if(pending&&actionConfirmed(pending)){if(pending.action==='cheats')byId('cheatsStatus').textContent='Confirmed by device report';const cancelled=pending.cancelledStart;pending=null;byId('notice').textContent=cancelled?'Start cancelled':mode==='demo'?'Demo state updated':'Confirmed by device reports';}
    else if(pending&&Date.now()>pending.until){byId('notice').textContent=actionTimeoutMessage(pending);pending=null;}
    render();
  } catch(error) {
    if(epoch!==generation)return;
    matchTimeline.gap();
    feedErrorCode=error.code??null;
    const age=lastReportAt===null?Infinity:Math.max(0,Date.now()-lastReportAt);
    const invalidSource=['CACHE_RECEIVING','UPDATE_PREPARING','MAIN_UPDATING','RECEIVER_UPDATING','PROTOCOL_MISMATCH','INVALID_RESPONSE','AUTH_FAILED','NOT_CONNECTED','SOURCE_CHANGED','WIFI_CHANGED','USB_DISCONNECTED'].includes(error.code);
    const transient=!invalidSource&&(error.status===503 || error.name==='AbortError' ||
      ['HOST_BUSY','TIMEOUT','NETWORK_UNREACHABLE','CONNECTION_REFUSED','BUSY'].includes(error.code));
    feedHealthy=false;feedDelayed=transient&&age<4000;
    if(feedDelayed) {
      devices=lastReportDevices.map(d=>{
        const reportAge=(Number.isFinite(d.age)?d.age*1000:0)+age,fresh=reportAge<4000;
        return {...d,age:Math.floor(reportAge/1000),online:!!d.online&&fresh,statusFresh:d.statusFresh!==false&&fresh,scoreFresh:false};
      });
    } else devices=devices.map(d=>({...d,online:false,statusFresh:false,scoreFresh:false}));
    byId('feed').textContent=error.code==='BUSY'?'Real · applying command':feedDelayed?'Real · feed delayed':'Real · unavailable';
    byId('feedDot').className='status-dot '+(error.code==='BUSY'||feedDelayed?'warn':'off');
    if(isPreview&&mode==='real')byId('realConnect').hidden=false;
    byId('connectionStatus').textContent=feedDelayed?'Feed delayed · last report '+Math.floor(age/1000)+'s ago. Controls paused.':error.message;
    if(mode==='real'&&!feedDelayed&&error.code!=='BUSY'){byId('hostLabel').textContent='Not connected';byId('hostMode').textContent='Real API unavailable';}
    if(pending&&Date.now()>pending.until){byId('notice').textContent=actionTimeoutMessage(pending);pending=null;}
    render();
  } finally {if(epoch===generation)pollTimer=setTimeout(poll,1000);}
}
function requestUpdate(kind,id,allowUnavailable=false) {
  if(isAndroid)return;
  if(busy||pending||pendingUpdate||!feedHealthy&&!allowUnavailable)return;
  updateFinishedNotice(true);
  retryUpdateScope=null;updateSelection=new Set(kind?[kind+':'+id]:[]);byId('updatesConsent').checked=false;byId('updateSelectionError').textContent='';
  byId('phoneUpdateNote').hidden=!isAndroid;byId('otaPasswordField').hidden=isAndroid||dataMode==='demo'||sourceInfo?.otaPasswordConfigured===true;
  if(sourceInfo?.otaPasswordConfigured===true)byId('otaPassword').value='';
  renderUpdateSelection();byId('updatesDialog').showModal();
}
function retryFailedUpdate(index){
  const d=otaJob.devices?.[index];if(!d||otaJob.state!=='failed'&&otaJob.state!=='cancelled'||busy||pendingUpdate)return;
  const scope={expectedHostPlayer:otaJob.hostPlayer,expectedMainTerm:otaJob.term,retryJobId:otaJob.jobId};
  byId('updateErrorDialog').close();requestUpdate(d.kind,d.id,true);
  // Retain an offline selection: the open dialog refreshes when fresh reports
  // return, rather than leaving an unchecked/disabled device forever.
  retryUpdateScope=scope;updateSelection=new Set([d.kind+':'+d.id]);
  byId('updatesConsent').checked=false;byId('otaPassword').value='';renderUpdateSelection();
}
async function stopUploads(){
  if(isAndroid||!pendingUpdate)return;
  const scope={expectedHostPlayer:otaJob.hostPlayer,expectedMainTerm:otaJob.term,expectedJobId:otaJob.jobId};
  try{const r=await fetch('/api/ota/stop',{method:'POST',headers:{'Content-Type':'application/json','X-LaserGame-Control':'1'},body:JSON.stringify(scope),signal:AbortSignal.timeout(8000)});if(!r.ok)throw await responseError(r,'Stop not confirmed');otaJob=await r.json();renderOtaJob();}
  catch(error){byId('otaStatus').textContent=error.message;}
}
async function clearUploadFailures(){
  if(isAndroid||pendingUpdate||busy)return;
  try{const r=await fetch('/api/ota/clear',{method:'POST',headers:{'X-LaserGame-Control':'1'},body:'{}'});if(!r.ok)throw await responseError(r,'Cannot clear update outcome');otaJob=await r.json();renderOtaJob();render();}
  catch(error){byId('otaStatus').textContent=error.message;}
}
function renderUpdateSelection(){
  const icon=kind=>kind==='gun'?'<path d="M4 8h12l4 4h-8l-3 7H5l2-7H4Z"/>':'<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>';
  const choices=[...devices.filter(d=>d.kind!=='gun'),...playerRoster(devices)];
  if(retryUpdateScope)for(const d of otaJob.devices??[])if(updateSelection.has(d.kind+':'+d.id)&&!choices.some(x=>x.kind===d.kind&&x.id===d.id))choices.push({kind:d.kind,id:d.id,online:false,statusFresh:false,seen:true});
  put('updateDeviceChoices',choices.sort((a,b)=>a.kind.localeCompare(b.kind)||a.id-b.id).map(d=>{
    const key=d.kind+':'+d.id,allowed=canUpdate(d),name=d.kind==='gun'?gunLabel(d.id):'Target '+d.id;
    const state=updateAvailability(d);
    return '<label class="update-choice"><input type="checkbox" data-update-select="'+key+'"'+(updateSelection.has(key)?' checked':'')+(!allowed?' disabled':'')+'><svg viewBox="0 0 24 24" aria-hidden="true">'+icon(d.kind)+'</svg><span><strong>'+name+'</strong><small>'+(d.kind==='target'?esc(d.position??'Position unreported')+' target':d.id===meta.hostPlayer?'Host · updated last':'Gun firmware')+'</small></span><span class="eligibility">'+state+'</span></label>';
  }).join(''));
  const count=devices.filter(d=>canUpdate(d)&&updateSelection.has(d.kind+':'+d.id)).length;
  const wanted=updateSelection.size;byId('updateSelectionCount').textContent=wanted+' selected'+(wanted>count?' · '+(wanted-count)+' waiting':'');byId('prepareUpdates').textContent=wanted&&count===0?'Waiting for connection':dataMode==='demo'?'Preview '+count+' updates':'Update '+count+' devices';
  byId('prepareUpdates').disabled=!count||!byId('updatesConsent').checked||(isAndroid&&dataMode==='real');
  if(retryUpdateScope){const blocked=!feedHealthy||meta.mainPlayer!==retryUpdateScope.expectedHostPlayer||meta.mainTerm!==retryUpdateScope.expectedMainTerm;
    if(blocked){byId('prepareUpdates').disabled=true;byId('updateSelectionError').textContent='Reconnect the original Main first; this retry checks the running build before sending firmware';byId('updateSelectionError').dataset.retryWarning='1';}
    else if(byId('updateSelectionError').dataset.retryWarning==='1'){byId('updateSelectionError').textContent='';delete byId('updateSelectionError').dataset.retryWarning;}
  }
}
function renderOtaJob(){
  byId('updateJobs').hidden=otaJob.state==='idle';byId('updateBatchState').textContent=dataMode==='demo'?'Demo · no hardware changes':otaJob.state;
  const paths={success:'<circle cx="12" cy="12" r="9"/><path d="m7 12 3 3 7-7"/>',error:'<path d="m12 3 10 18H2Z"/><path d="M12 9v5m0 3h.01"/>',queued:'<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',spinner:'<circle cx="12" cy="12" r="8" opacity=".2"/><path d="M12 4a8 8 0 0 1 8 8"/>'};
  put('uploadList',(otaJob.devices??[]).map((d,index)=>{const status=updateStatus(d,otaJob),name=d.kind==='gun'?gunLabel(d.id):'Target '+d.id;
    const text='<span><strong>'+name+'</strong><small>Direct home Wi-Fi</small></span><span class="update-result '+status.icon+'"><span>'+esc(status.label)+'</span><svg viewBox="0 0 24 24" class="'+(status.icon==='spinner'?'update-spinner':'')+'" aria-hidden="true">'+paths[status.icon]+'</svg></span>';
    return d.state==='failed'?'<div class="upload-row failed-upload"><button class="upload-error" data-update-error="'+index+'" title="'+esc(status.error)+'" aria-label="Show '+name+' update error">'+text+'</button><button class="button" data-update-retry="'+index+'"'+(pendingUpdate||busy?' disabled':'')+'>Retry</button></div>':'<div class="upload-row">'+text+'</div>';
  }).join(''));
  byId('otaStatus').textContent=otaJob.error??(otaJob.state==='complete'?(dataMode==='demo'?'Demo update preview · no firmware was uploaded':otaJob.devices?.every(d=>d.state==='skipped')?'Already current — no transfer':'Changed devices updated; current builds skipped'):otaJob.devices?.some(d=>d.state==='verifying')?'Verifying firmware receipt':'');
  if(otaJob.waitReason||otaJob.stopRequested)byId('otaStatus').textContent=otaJob.stopRequested?otaJob.stopDetail??'Stopping after current device':otaJob.waitReason;
  byId('stopUploads').hidden=isAndroid||!pendingUpdate;byId('stopUploads').disabled=otaJob.stopRequested===true;
  byId('clearUploadFailures').hidden=isAndroid||!['failed','cancelled','complete'].includes(otaJob.state);byId('clearUploadFailures').disabled=!!pendingUpdate||busy;
  updateFinishedNotice();
}
function updateFinishedNotice(force=false){
  const terminal=['complete','failed','cancelled'].includes(otaJob.state),key=terminal?(otaJob.jobId??'')+':'+otaJob.state+':'+(otaJob.error??''):'';
  if(key!==finishedUpdateNotice.key||force){clearTimeout(finishedUpdateNotice.timer);finishedUpdateNotice={key,closed:false,timer:terminal?setTimeout(()=>{finishedUpdateNotice.closed=true;byId('updateJobs').hidden=true;},15000):null};}
  byId('closeUploadReport').hidden=isAndroid||!terminal;byId('updateJobs').hidden=isAndroid||otaJob.state==='idle'||terminal&&finishedUpdateNotice.closed;
}
async function pollOtaJob(){
  const epoch=generation;
  try{const response=await fetch('/api/ota/status',{signal:AbortSignal.timeout(5000)});if(!response.ok)throw await responseError(response,'Updater unavailable');const job=await response.json();if(epoch!==generation||dataMode!=='real')return;otaJob=job;otaLastReportAt=Date.now();pendingUpdate=['idle','complete','failed','cancelled'].includes(otaJob.state)?null:{fleet:true};renderOtaJob();render();}
  catch(error){if(epoch===generation){byId('otaStatus').textContent=error.message;render();}}
  finally{if(epoch===generation&&dataMode==='real'&&isPreview&&!isAndroid)otaTimer=setTimeout(pollOtaJob,pendingUpdate?1000:5000);}
}
async function startFleetUpdate(){
  if(isAndroid)return;
  if(busy||pendingUpdate||!byId('updatesConsent').checked)return;
  let plan;try{plan=planUpdates(devices,[...updateSelection],meta.hostPlayer,{allowSynchronization:true});}catch(error){byId('updateSelectionError').textContent=error.message;return;}
  if(isAndroid&&dataMode==='real')return;
  busy=true;render();
  try {
    if(dataMode==='demo'){otaJob={state:'complete',devices:plan.map(d=>({...d,state:'simulated'}))};renderOtaJob();}
    else {
      const response=await fetch('/api/ota/fleet',{method:'POST',headers:{'Content-Type':'application/json','X-LaserGame-Control':'1'},body:JSON.stringify({keys:plan.map(d=>d.kind+':'+d.id),confirmed:true,password:byId('otaPassword').value,transport:'home',expectedHostPlayer:meta.mainPlayer,expectedMainTerm:meta.mainTerm,...retryUpdateScope}),signal:AbortSignal.timeout(45000)});
      if(!response.ok)throw await responseError(response,'Update failed');otaJob=await response.json();otaLastReportAt=Date.now();updateReports=devices.filter(d=>plan.some(p=>p.kind===d.kind&&p.id===d.id));pendingUpdate={fleet:true};clearTimeout(otaTimer);pollOtaJob();
    }
    byId('updatesDialog').close();
  }catch(error){byId('updateSelectionError').textContent=error.message;}
  finally{byId('otaPassword').value='';busy=false;render();}
}
document.querySelectorAll('[data-source]').forEach(button=>button.addEventListener('click',()=>chooseSource(button.dataset.source)));
byId('pauseGame').addEventListener('click',()=>control(meta.globalAdmin?.paused?'resume':'pause'));
byId('clearCheats').addEventListener('click',()=>control('clear-cheats'));
byId('synchronizeGame').addEventListener('click',()=>control('synchronize'));
byId('resetKits').addEventListener('click',resetAllKits);
byId('lowPowerButton').addEventListener('click',()=>togglePowerButton());
byId('testModeButton').addEventListener('click',toggleTestMode);
byId('closeTarget').addEventListener('click',()=>byId('targetDialog').close());
byId('targetColorChoices').addEventListener('click',event=>{const choice=event.target.closest('[data-target-hue]');if(choice){targetHueDraft=Number(choice.dataset.targetHue);renderTargetDialog();}});
byId('saveTargetColor').addEventListener('click',saveTargetColor);
document.addEventListener('click',event=>{const power=event.target.closest('[data-power-kind]');if(power){event.stopPropagation();if(!power.disabled)togglePowerButton(power.dataset.powerKind,Number(power.dataset.powerId));return;}const target=event.target.closest('[data-target-setup]');if(target){event.stopPropagation();openTargetSetup(Number(target.dataset.targetSetup));}});
byId('makeMain').addEventListener('click',makeSelectedMain);
byId('resetRules').addEventListener('click',()=>defaultRules('resetRules'));
byId('makeDefault').addEventListener('click',()=>defaultRules('defaults'));
byId('ruleMode').addEventListener('change',updateRuleMode);byId('ammoUnlimited').addEventListener('change',updateRuleMode);byId('unsafeIr').addEventListener('change',updateRuleMode);
byId('irDecoder').addEventListener('change',updateRuleMode);
function selectRuleMode(mode){if(!['score','lives'].includes(mode)||byId('ruleMode').value===mode)return;fillRules(presetRules(mode));markPresetCustom();}
document.querySelectorAll('[data-rule-mode]').forEach(b=>b.addEventListener('click',()=>selectRuleMode(b.dataset.ruleMode)));
document.querySelectorAll('[data-admin-action]').forEach(b=>b.addEventListener('click',()=>b.dataset.adminAction==='cheats'?openCheats():control(b.dataset.adminAction,settingsPlayer)));
byId('saveCheats').addEventListener('click',saveCheats);byId('closeCheats').addEventListener('click',()=>byId('cheatsDialog').close());
byId('closeDebug').addEventListener('click',()=>byId('debugDialog').close());document.querySelectorAll('[data-copy-debug]').forEach(b=>b.addEventListener('click',()=>copyDebug(b.dataset.copyDebug)));
byId('historyList').addEventListener('click',e=>{const b=e.target.closest('[data-result]');if(b){selectedResult=b.dataset.result;renderHistory();}});
byId('statsSelection').addEventListener('change',()=>{statsChoice=byId('statsSelection').value;renderStats();});
byId('statsCursor').addEventListener('input',()=>inspectStats(Number(byId('statsCursor').value)));
byId('statsFollow').addEventListener('click',()=>{statsCursorAt=null;renderStats();});
byId('statsCharts').addEventListener('pointermove',e=>{if(e.pointerType==='mouse'){const p=e.target.closest('[data-stats-index]');if(p)inspectStats(Number(p.dataset.statsIndex));}});
byId('statsCharts').addEventListener('click',e=>{const p=e.target.closest('[data-stats-index]');if(p)inspectStats(Number(p.dataset.statsIndex));});
for(const b of document.querySelectorAll('[data-stats-scope]'))b.addEventListener('click',()=>{statsScope=b.dataset.statsScope;statsChoice='all';renderStats();});
function showInfo(button){const popover=byId('infoPopover'),container=button.closest?.('dialog')??document.body;if(container&&popover.parentElement!==container)container.appendChild(popover);popover.textContent=button.dataset.info;popover.hidden=false;}
document.addEventListener('focusin',e=>{const b=e.target.closest('[data-info]');if(b)showInfo(b);});
document.addEventListener('pointerover',e=>{const b=e.target.closest('[data-info]');if(b)showInfo(b);});
document.addEventListener('click',e=>{const b=e.target.closest('[data-info]');byId('infoPopover').hidden=!b;if(b)showInfo(b);});
document.querySelectorAll('dialog').forEach(dialog=>dialog.addEventListener('close',()=>{byId('infoPopover').hidden=true;}));
document.querySelectorAll('[data-info]').forEach(button=>{button.setAttribute('aria-describedby','infoPopover');button.addEventListener('mouseenter',()=>showInfo(button));button.addEventListener('mouseleave',()=>{byId('infoPopover').hidden=true;});button.addEventListener('focus',()=>showInfo(button));button.addEventListener('blur',()=>{byId('infoPopover').hidden=true;});});
byId('rulesButton').addEventListener('click',openRules);
byId('openHotRules').addEventListener('click',openRules);
byId('teamsButton').addEventListener('click',openTeams);byId('ffaSetup').addEventListener('click',startFfaSetup);
byId('closeRules').addEventListener('click',()=>byId('rulesDialog').close());
byId('closeTeams').addEventListener('click',()=>byId('teamsDialog').close());
byId('rulesForm').addEventListener('submit',saveRules);
byId('presetChoice').addEventListener('change',()=>choosePreset(byId('presetChoice').value));byId('savePreset').addEventListener('click',savePreset);byId('deletePreset').addEventListener('click',deletePreset);
byId('presetName').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();return savePreset();}});
byId('hotRulesControls').addEventListener('input',markPresetCustom);
byId('savePlayerName').addEventListener('click',savePlayerName);
byId('disconnectPlayer').addEventListener('click',()=>control('disconnect',settingsPlayer));
byId('addTime').addEventListener('click',()=>adjustTime(5));
byId('subtractTime').addEventListener('click',()=>adjustTime(-5));
byId('teamEditor').addEventListener('input',event=>{const name=event.target.dataset.teamName,color=event.target.dataset.teamColor;if(name!==undefined&&teamsDraft[Number(name)])teamsDraft[Number(name)].name=event.target.value;if(color!==undefined&&teamsDraft[Number(color)]){teamsDraft[Number(color)].color=event.target.value;document.querySelector('[data-team-hex="'+color+'"]').value=event.target.value;}const hex=event.target.dataset.teamHex,lights=event.target.dataset.teamLights;if(hex!==undefined&&teamsDraft[Number(hex)]){teamsDraft[Number(hex)].color=event.target.value;try{document.querySelector('[data-team-color="'+hex+'"]').value=colorValue(event.target.value);}catch{}}if(lights!==undefined&&teamsDraft[Number(lights)])teamsDraft[Number(lights)].lightsOff=event.target.checked;});
byId('teamEditor').addEventListener('click',event=>{const swatch=event.target.closest('[data-swatch-team]');if(swatch){const id=Number(swatch.dataset.swatchTeam);teamsDraft[id].color=swatch.dataset.swatch;document.querySelector('[data-team-color="'+id+'"]').value=swatch.dataset.swatch;document.querySelector('[data-team-hex="'+id+'"]').value=swatch.dataset.swatch;}const button=event.target.closest('[data-save-team]');if(button&&!button.disabled)saveTeamEntry(Number(button.dataset.saveTeam));});
byId('playerSettings').addEventListener('click',()=>openSettings(selected));
byId('closeSettings').addEventListener('click',()=>{if(!busy)byId('settingsDialog').close();});
byId('teamChoice').addEventListener('change',updateTeamChoiceColor);
byId('settingsForm').addEventListener('submit',saveSettings);
byId('settingsLights').addEventListener('click',async()=>{if(!canConfigure42('player',settingsPlayer))return;const gun=devices.find(d=>d.kind==='gun'&&d.id===settingsPlayer);await control(gun.lights?'lights-off':'lights-on',settingsPlayer);renderSettingsInspection();});
byId('gunVolume').addEventListener('input',()=>{byId('volumeValue').textContent=byId('gunVolume').value+'/30';});
byId('allVolumeLevel').addEventListener('input',()=>{byId('allVolumeValue').textContent=byId('allVolumeLevel').value+'/30';});
byId('applyAllVolume').addEventListener('click',async()=>{
  if(byId('applyAllVolume').disabled||!canConfigure42())return;
  const level=Number(byId('allVolumeLevel').value),context={generation,mainPlayer:meta.mainPlayer,mainTerm:meta.mainTerm},online=devices.filter(d=>d.kind==='gun'&&d.online&&d.statusFresh!==false&&Number.isInteger(d.id)&&d.id>=1&&d.id<=15),done=[],unavailable=playerRoster(devices).filter(d=>!d.online||d.statusFresh===false||!(d.firmwareCode>=408)).map(d=>d.id),deadline=Date.now()+30000;
  if(!Number.isInteger(level)||level<0||level>30)return;
  busy=true;render();
  try{for(const gun of online){if(!(gun.firmwareCode>=408))continue;
    if(context.generation!==generation||context.mainPlayer!==meta.mainPlayer||context.mainTerm!==meta.mainTerm||Date.now()>=deadline)throw new Error('Source changed or volume job timed out');
    const ack=await requestPacked('volume',{player:gun.id,volume:level,mainPlayer:context.mainPlayer,mainTerm:context.mainTerm},Math.max(1,Math.min(12000,deadline-Date.now())));
    if(context.generation!==generation||context.mainPlayer!==meta.mainPlayer||context.mainTerm!==meta.mainTerm||Date.now()>=deadline)throw new Error('Source changed or volume job timed out; last gun unconfirmed');
    if(ack.status!==200||ack.revision!==level)throw new Error('G'+gun.id+' volume not confirmed');done.push(gun.id);byId('allVolumeStatus').textContent='Saved: '+done.map(id=>'G'+id).join(', ');
  }byId('allVolumeStatus').textContent='Saved '+level+'/30: '+done.map(id=>'G'+id).join(', ')+(unavailable.length?' · Offline/needs update: '+unavailable.map(id=>'G'+id).join(', '):'');
  }catch(error){byId('allVolumeStatus').textContent=error.message+' · Saved: '+done.map(id=>'G'+id).join(', ')+' · Remaining were not retried';}finally{busy=false;render();}
});
byId('saveVolume').addEventListener('click',async()=>{
  if(byId('saveVolume').disabled)return;
  const player=settingsPlayer,level=Number(byId('gunVolume').value),context={generation,mainPlayer:meta.mainPlayer,mainTerm:meta.mainTerm};busy=true;render();
  try{const ack=await requestPacked('volume',{player,volume:level,mainPlayer:context.mainPlayer,mainTerm:context.mainTerm});if(context.generation!==generation||context.mainPlayer!==meta.mainPlayer||context.mainTerm!==meta.mainTerm||ack.status!==200||ack.revision!==level)throw new Error('Volume was not confirmed');byId('volumeStatus').textContent=gunLabel(player)+' · '+(level?'Volume '+level+'/30':'Muted');}
  catch(error){byId('volumeStatus').textContent=error.message;}finally{busy=false;render();}
});
put('lcdIconLegend',lcdIconLegend());
byId('findGuns').addEventListener('click',async()=>{
  byId('findGuns').disabled=true;byId('discoveredGuns').textContent='Searching local network…';
  try{const r=await fetch('/api/discover',{signal:AbortSignal.timeout(8000)});if(!r.ok)throw await responseError(r,'Discovery failed');const data=await r.json();
    put('discoveredGuns',data.guns.length?data.guns.map(g=>'<button type="button" class="button" data-discovered="'+esc(g.origin)+'">'+gunLabel(g.player)+(g.player===g.main?' · Main':'')+'</button>').join(''):'No gun found · check power and home Wi-Fi');
  }catch(error){byId('discoveredGuns').textContent=error.message;}finally{byId('findGuns').disabled=false;}
});
byId('discoveredGuns').addEventListener('click',event=>{const b=event.target.closest('[data-discovered]');if(b)byId('realAddress').value=b.dataset.discovered;});
byId('connectForm').addEventListener('submit',event=>{event.preventDefault();return connectMode();});
document.querySelectorAll('[data-connect-mode]').forEach(button=>button.addEventListener('click',()=>connectMode(button.dataset.connectMode)));
byId('refreshConnection').addEventListener('click',()=>connectMode(connectionMode,true));
byId('approveUsb').addEventListener('click',()=>connectMode(connectionMode,false,true));
byId('connectionSettings').addEventListener('click',()=>{advancedConnection=!advancedConnection;if(advancedConnection&&connectionMode==='usb')refreshPorts();renderConnection();});
byId('refreshPorts').addEventListener('click',refreshPorts);
byId('refreshUsbConnections').addEventListener('click',refreshUsbConnections);
byId('disconnectButton').addEventListener('click',async()=>{if(busy||pendingUpdate)return;await fetch('/api/disconnect',{method:'POST',headers:{'X-LaserGame-Control':'1'}});chooseSource('real');});
function selectPlayer(event){const button=event.target.closest('[data-select]');if(button){const id=Number(button.dataset.select);if(!Number.isInteger(id)||id<1||id>15)return;selected=id;render();openSettings(id);}}
byId('playerOverview').addEventListener('click',selectPlayer);
byId('equipment').addEventListener('click',event=>{const button=event.target.closest('[data-update-id]');if(button&&!button.disabled)requestUpdate(button.dataset.kind,Number(button.dataset.updateId));});
byId('fleetUpdates').addEventListener('click',()=>requestUpdate());
byId('closeUpdates').addEventListener('click',()=>{byId('otaPassword').value='';byId('updatesDialog').close();});
byId('updatesDialog').addEventListener('cancel',()=>{byId('otaPassword').value='';});
byId('updatesConsent').addEventListener('change',renderUpdateSelection);
byId('updateDeviceChoices').addEventListener('change',event=>{const key=event.target.dataset.updateSelect;if(key){event.target.checked?updateSelection.add(key):updateSelection.delete(key);renderUpdateSelection();}});
document.querySelectorAll('[data-update-preset]').forEach(button=>button.addEventListener('click',()=>{updateSelection=new Set(devices.filter(d=>canUpdate(d)&&(button.dataset.updatePreset==='both'||d.kind===button.dataset.updatePreset)).map(d=>d.kind+':'+d.id));renderUpdateSelection();}));
byId('prepareUpdates').addEventListener('click',startFleetUpdate);
byId('uploadList').addEventListener('click',event=>{const retry=event.target.closest('[data-update-retry]');if(retry){retryFailedUpdate(Number(retry.dataset.updateRetry));return;}const button=event.target.closest('[data-update-error]');if(!button)return;const device=otaJob.devices?.[Number(button.dataset.updateError)];if(!device)return;retryErrorIndex=Number(button.dataset.updateError);byId('updateErrorTitle').textContent=(device.kind==='gun'?gunLabel(device.id):'Target '+device.id)+' update not confirmed';byId('updateErrorDetail').textContent=device.error??otaJob.error??'No update confirmation';byId('updateErrorDialog').showModal();});
byId('retryFailedUpdate').addEventListener('click',()=>retryFailedUpdate(retryErrorIndex));
byId('stopUploads').addEventListener('click',stopUploads);
byId('clearUploadFailures').addEventListener('click',clearUploadFailures);
byId('closeUploadReport').addEventListener('click',()=>{clearTimeout(finishedUpdateNotice.timer);finishedUpdateNotice.closed=true;byId('updateJobs').hidden=true;});
byId('closeUpdateError').addEventListener('click',()=>byId('updateErrorDialog').close());
document.querySelectorAll('[data-view]').forEach(button=>button.addEventListener('click',()=>selectView(button.dataset.view)));
document.querySelector('.brand').addEventListener('click',event=>{event.preventDefault();selectView('scores');});
document.querySelectorAll('[data-topic]').forEach(button=>button.addEventListener('click',()=>{
  for(const topic of ['connect','usb','ota','protocol']) byId(topic+'Guide').hidden=topic!==button.dataset.topic;
  document.querySelectorAll('[data-topic]').forEach(b=>{b.classList.toggle('active',b===button);b.setAttribute('aria-selected',String(b===button));});
}));
byId('playerDetail').addEventListener('click',event=>{const button=event.target.closest('[data-open-player]');if(button)openSettings(Number(button.dataset.openPlayer));});
byId('players').addEventListener('click',event=>{const button=event.target.closest('button[data-action]');if(button){if(!button.disabled)control(button.dataset.action,Number(button.dataset.player));}else selectPlayer(event);});
byId('matchButton').addEventListener('click',()=>control(pending?.action==='start'||meta.meta?.gameEnded===false||devices.some(d=>d.kind==='gun'&&d.online&&d.playing)?'stop':'start'));
byId('startPlayers').addEventListener('change',event=>{const input=event.target.closest('input[data-start-player]');if(input)selectStartPlayer(Number(input.dataset.startPlayer),input.checked);});
byId('cancelStart').addEventListener('click',()=>{closeStartDialog();byId('matchButton').focus();});
byId('startConfirm').addEventListener('cancel',()=>{startContext=null;byId('startConfirm').hidden=true;});
byId('confirmStart').addEventListener('click',confirmStartSelection);
function closeStopDialog(){byId('stopConfirm').close();byId('stopConfirm').hidden=true;stopContext=null;}
byId('cancelStop').addEventListener('click',()=>{closeStopDialog();byId('matchButton').focus();});
byId('stopConfirm').addEventListener('cancel',()=>{stopContext=null;byId('stopConfirm').hidden=true;});
byId('confirmStop').addEventListener('click',()=>{const context=stopContext;if(!context)return;if(context.generation!==generation||context.mode!==dataMode||context.mainPlayer!==meta.mainPlayer||context.mainTerm!==meta.mainTerm||context.match!==(meta.match??0)||context.gameId!==(meta.meta?.gameId??null)){closeStopDialog();byId('notice').textContent='Game or Main changed · open Stop again';return;}return control('stop',null,true);});
byId('export').addEventListener('click',()=>{byId('debugCopyStatus').textContent='';byId('debugDialog').showModal();});
installCommunicationBadges();
selectView(location.hash.slice(1)||'scores');
showTransport();
if(isAndroid){byId('wifiFields').hidden=true;byId('realAddress').required=false;byId('realConnect').hidden=false;byId('openGunApi').hidden=true;}
async function bootstrapConnection(){await loadSourceHint();if(dataMode==='real'&&sourceInfo?.status==='idle')await connectMode('auto');}
if(isPreview&&dataMode==='real')bootstrapConnection();
if(isPreview&&!isAndroid&&dataMode==='real')pollOtaJob();
if(isPreview&&!isAndroid&&dataMode==='real')refreshUsbConnections();
document.documentElement?.setAttribute('data-ui-ready','true');
poll();
