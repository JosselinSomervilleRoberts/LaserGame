import {colors,teamColor,esc,gunLabel,ready,canReturnToBase,scoreKnown,number,uptime,rankPlayers,deviceState,confirmed,messages,activeMatch,currentScore,playerRoster,playerSignals,unpairedTargets,equipmentLamp,targetAssociated,targetLinked} from './model.mjs';
import {createDemoSource} from './demo.mjs';
import {apiFetch as fetch,isAndroid} from './transport.mjs';
import {canUpdate,planUpdates,updateStatus} from './updates.mjs';

const byId = id => document.getElementById(id);
async function responseError(response,fallback) {
  const text=await response.text();
  try{const data=JSON.parse(text);if(data.error?.message){const error=new Error(data.error.message);error.code=data.error.code;error.status=response.status;return error;}}catch{}
  const error=new Error(text.slice(0,400)||fallback+' (HTTP '+response.status+')');error.status=response.status;return error;
}
let devices = [], meta = {}, feedHealthy = false, feedDelayed = false, busy = false, selected = null, pending = null;
let lastReportAt=null,lastReportDevices=[];
const isPreview=isAndroid||['localhost','127.0.0.1','::1'].includes(location.hostname);
let connectionType='wifi';
let connectionOrigin='http://192.168.4.1';
const requestTimeout=()=>isAndroid||connectionType==='usb'?15000:6000;
let configuredHostId=null;
const requestedSource=new URLSearchParams(location.search??'').get('source');
let dataMode=['real','demo'].includes(requestedSource)?requestedSource:isAndroid?'real':isPreview?'demo':'real',demo=createDemoSource(),generation=0,pollTimer=null,inflight=null,pendingUpdate=null,otaJob={state:'idle'},otaTimer=null;
let updateSelection=new Set();
let settingsPlayer=null;
async function loadSourceHint() {
  try{const response=await fetch('/api/source',{cache:'no-store'});if(!response.ok)return;const source=await response.json();if(source.ssid){configuredHostId=source.hostPlayer;byId('joinSsid').textContent=source.ssid;byId('apName').textContent=source.ssid;}if(source.origin){connectionOrigin=source.origin;byId('realAddress').value=source.origin;}if(source.transport)connectionType=source.transport;showTransport();}catch{}
}
async function refreshPorts(){
  try{const response=await fetch('/api/ports');if(!response.ok)throw await responseError(response,'Cannot list USB ports');const data=await response.json();byId('usbPort').innerHTML=data.ports.map(p=>'<option value="'+esc(p.port)+'">'+esc(p.port)+' · '+esc(p.description)+'</option>').join('');byId('usbHint').textContent=data.ports.length?'Firmware 4.0 · close other serial monitors':'No USB device found · check the data cable';}
  catch(error){byId('usbHint').textContent=error.message;}
}
function showTransport(){
    byId('wifiFields').hidden=connectionType!=='wifi'||isAndroid;byId('usbFields').hidden=connectionType!=='usb';
  byId('realAddress').required=connectionType==='wifi'&&!isAndroid;byId('usbPort').required=connectionType==='usb';
  for(const button of document.querySelectorAll('[data-transport]'))button.setAttribute('aria-pressed',String(button.dataset.transport===connectionType));
  byId('wifiSteps').hidden=connectionType!=='wifi'||isAndroid;byId('androidSteps').hidden=!isAndroid;
  byId('passwordField').hidden=connectionType!=='usb';byId('realPassword').required=connectionType==='usb';
  byId('transportToggle').hidden=isAndroid;
  if(connectionType==='usb')refreshPorts();
}
function chooseSource(mode) {
  if(busy||pending||pendingUpdate||!['real','demo'].includes(mode))return;
  dataMode=mode;generation++;inflight?.abort();clearTimeout(pollTimer);
  devices=[];meta={};selected=null;feedHealthy=feedDelayed=false;lastReportAt=null;lastReportDevices=[];byId('notice').textContent='';
  byId('realConnect').hidden=!(isPreview&&mode==='real');
  byId('realPassword').value='';byId('feed').textContent=mode==='real'?'Real · connecting':'Demo';byId('hostMode').textContent=mode==='real'?'Connecting to game API':'Simulation · no device commands';render();poll();
  byId('connectError').hidden=true;byId('connectError').textContent='';
}
const dot = (online,paired=true) => '<span aria-hidden="true" class="status-dot ' + (!online?'off':paired?'on':'warn') + '"></span>';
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
  if (!['scores','debug','guide'].includes(view)) return;
  for (const name of ['scores','debug','guide']) byId(name + 'View').hidden = name !== view;
  document.querySelectorAll('[data-view]').forEach(button => button.classList.toggle('active',button.dataset.view === view));
  byId('pageTitle').textContent = {scores:'Players',debug:'Device debug',guide:'Setup & protocol'}[view];
  byId('matchButton').hidden = view !== 'scores';
}
function render() {
  const current = meta.match || activeMatch(devices);
  const roster=playerRoster(devices);
  const guns = rankPlayers(devices,current), targets = devices.filter(d => d.kind === 'target').sort((a,b) => a.id-b.id);
  const looseTargets=unpairedTargets(devices),connectionLive=feedHealthy||feedDelayed;
  if(!roster.some(d=>d.id===selected))selected=guns[0]?.id??1;
  for(const mode of ['real','demo']) {
    byId(mode+'Source').setAttribute('aria-pressed',String(dataMode===mode));
    byId(mode+'Source').disabled=busy||!!pending||!!pendingUpdate;
  }
  byId('connectButton').disabled=busy||!!pendingUpdate;
  byId('connectButton').textContent=busy?'Connecting…':'Connect';
  byId('fleetUpdates').disabled=busy||!!pending||!!pendingUpdate||!feedHealthy;
  byId('rulesButton').disabled=busy||!!pending||!!pendingUpdate||!feedHealthy||devices.some(d=>d.kind==='gun'&&d.online&&d.playing);
  byId('connectForm').hidden=connectionLive&&dataMode==='real';
  byId('disconnectButton').hidden=!connectionLive||dataMode!=='real';
  byId('disconnectButton').disabled=busy||!!pendingUpdate;
  byId('credentialsNote').hidden=connectionLive&&dataMode==='real';
  byId('wifiSteps').hidden=connectionType!=='wifi'||isAndroid||connectionLive;
  byId('androidSteps').hidden=!isAndroid||connectionLive;
  put('playerOverview',roster.map(d=>{
    const signals=playerSignals(d,devices),state=d.seen?deviceState(d):'Not seen';
    return '<button class="equipment-card '+(d.id===selected?'selected ':'')+(!d.seen?'never-seen':'')+'" data-select="'+d.id+'" aria-label="Select '+gunLabel(d.id)+'"><header><strong>'+gunLabel(d.id)+'</strong><span>'+esc(state)+'</span></header><div class="signals">'+signals.map(signal=>'<span class="signal '+signal.state+'"><i aria-hidden="true"></i><strong>'+signal.label+'</strong><small>'+signal.text+'</small></span>').join('')+'</div><footer>'+(scoreKnown(d)?number(d.score)+' points · '+number(d.kills)+(d.kills===1?' kill':' kills'):'No score report')+'</footer></button>';
  }).join(''));
  byId('unpairedTargetsPanel').hidden=!looseTargets.length;
  put('unpairedTargetOverview',looseTargets.map(target=>'<article class="target-card"><header><strong>Target '+target.id+'</strong><span>'+esc(target.position??'Target')+'</span></header><div class="target-presence '+equipmentLamp(target)+'"><i aria-hidden="true"></i><span>'+(!target.online?'Offline':target.protocol!==5?'Update firmware':target.statusFresh===false?'Status stale':'Online · unpaired')+'</span></div></article>').join(''));
  byId('gunsCount').textContent = guns.filter(d => d.online).length;
  byId('readyCount').textContent = guns.filter(ready).length;
  byId('targetsCount').textContent = targets.filter(d => d.online).length;
  const liveScores = guns.filter(d => currentScore(d,current));
  byId('killCount').textContent = liveScores.length ? number(liveScores.reduce((sum,d) => sum + d.kills,0)) : '—';
  const playing = guns.filter(d => d.online && d.playing);
  byId('matchButton').textContent = playing.length ? 'Stop match' : 'Start match';
  byId('matchButton').disabled = busy || !!pending || !!pendingUpdate || !feedHealthy || !(playing.length || guns.some(ready));
  byId('matchLabel').textContent = current ? (playing.length?'Match ':'Last match ') + current.toString(16).toUpperCase().padStart(4,'0') : playing.length?'Match unknown':'No active match';
  put('players', guns.length ? guns.map((d,index) => {
    const state = deviceState(d), known = scoreKnown(d), live = currentScore(d,current);
    return '<tr class="' + (selected === d.id ? 'selected' : '') + '"><td class="rank mono">' + (live ? index+1 : '—') + '</td><td><button class="player-select" data-select="' + esc(d.id) + '" aria-label="Select ' + gunLabel(d.id) + '"><span class="team-mark" style="background:' + teamColor(d.hue) + '"></span><span><span class="player-name">' + gunLabel(d.id) + '</span><span class="links">' + link(d.online&&d.front,'F') + link(d.online&&d.back,'B') + '</span></span></button></td><td class="numeric score' + (!live ? ' stale' : '') + '" title="' + (live ? 'Live score' : known ? 'Last reported score' : 'No score report') + '">' + (known ? number(d.score) : '—') + '</td><td class="numeric muted">' + (known ? number(d.kills) + ' / ' + number(d.deaths) : '— / —') + '</td><td><span class="state' + (!d.online ? ' offline' : !ready(d) ? ' warning' : '') + '">' + dot(d.online,ready(d)) + esc(state) + '</span></td></tr>';
  }).join('') : '<tr><td colspan="5" class="empty">No gun reports · power on the equipment</td></tr>');
  const d = roster.find(d => d.id === selected);
  byId('playerTitle').textContent = d ? gunLabel(d.id) : 'Player';
  byId('playerProtocol').textContent = d?.seen ? 'Protocol ' + d.protocol : 'Not seen';
  const disabled = busy || !!pending || !!pendingUpdate || !feedHealthy || !d?.online || d?.protocol !== 5 || d?.statusFresh === false;
  const out=!!d?.playing&&(d.alive===false||d.alive===0)&&d.respawns===0;
  const returnAllowed=!disabled&&canReturnToBase(d);
  const baseReturnButton=out?'<button class="button" data-player="'+d.id+'" data-action="base-return"'+(returnAllowed?'':' disabled')+' title="'+
    (returnAllowed?(d.rules.returns-d.usedBaseReturns)+' base returns remaining':'No base return available; check links, clock and return allowance')+'"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 11 9-8 9 8M5 10v11h14V10M9 21v-7h6v7"/></svg>Return to base</button>':'';
  byId('playerSettings').disabled=disabled||devices.some(d=>d.kind==='gun'&&d.online&&d.playing);
  put('playerDetail', d ? '<div class="identity mono">' + (d.mac?esc(d.mac):'No device report') + '</div><div class="detail-grid"><div><span class="label">Score' + (current&&d.match!==current ? ' · previous match' : d.seen&&!d.scoreFresh ? ' · last report' : '') + '</span><strong>' + (scoreKnown(d) ? number(d.score) : '—') + '</strong></div><div><span class="label">Kills / deaths</span><strong>' + (scoreKnown(d) ? number(d.kills)+' / '+number(d.deaths) : '— / —') + '</strong></div><div><span class="label">Ammo</span><strong>' + (d.online ? number(d.ammo) : '—') + '</strong></div><div><span class="label">Respawns</span><strong>' + (d.online ? number(d.respawns) : '—') + '</strong></div></div><div class="detail-links"><span>' + dot(d.online&&d.front) + 'Front</span><span>' + dot(d.online&&d.back) + 'Back</span></div><div class="detail-actions"><button class="button primary" data-player="' + d.id + '" data-action="' + (d.playing ? 'stop' : 'start') + '"' + (disabled || (!d.playing&&!ready(d)) ? ' disabled' : '') + '>' + (d.playing ? 'Stop game' : playing.length ? 'Join match' : 'Start game') + '</button><button class="button" data-player="' + d.id + '" data-action="' + (d.lights ? 'lights-off' : 'lights-on') + '"' + (disabled || devices.some(gun=>gun.kind==='gun'&&gun.online&&gun.playing) ? ' disabled' : '') + '>' + (d.lights ? 'Lights off' : 'Lights on') + '</button>'+baseReturnButton+'</div><div class="detail-meta"><span>' + esc(deviceState(d)) + (Number.isFinite(d.age)&&d.age>=0 ? ' · last seen ' + esc(d.age) + 's ago' : '') + '</span><span>Uptime ' + uptime(d.uptime) + '</span></div>' : '<p class="empty">Select a player</p>');
  put('targets', targets.length ? targets.map(d => '<tr><td class="mono">' + esc(d.mac) + '</td><td>' + esc(d.position) + '</td><td><span class="state' + (!d.online ? ' offline' : '') + '">' + dot(d.online,targetLinked(d)) + (d.online ? 'Online' : 'Offline') + '</span></td><td>' + (!d.online ? 'Unknown' : targetLinked(d) ? gunLabel(d.gun) : targetAssociated(d) ? gunLabel(d.gun)+' · reconnecting' : 'Unpaired') + '</td><td class="numeric muted">' + esc(d.age) + 's</td></tr>').join('') : '<tr><td colspan="5" class="empty">No target reports</td></tr>');
  put('hostMetrics', [['RX packets',number(meta.rx),'Validated frames'],['TX delivered',number(meta.delivered),number(meta.deliveryErrors)+' radio failures'],['Host heap',Number.isFinite(meta.heap)?number(Math.round(meta.heap/1024))+' KB':'—','Free memory'],['Loop gap',number(meta.serviceGap)+' ms',number(meta.malformed)+' invalid · '+number(meta.overflow)+' overflow']].map(([label,value,note]) => '<div class="metric"><span class="label">'+label+'</span><strong>'+value+'</strong><small>'+note+'</small></div>').join(''));
  const updatingBlocked=busy||!!pending||!!pendingUpdate||!feedHealthy||devices.some(d=>d.kind==='gun'&&d.online&&d.playing);
  put('equipment', devices.length ? [...devices].sort((a,b)=>a.kind.localeCompare(b.kind)||a.id-b.id).map(d => '<tr><td><strong>'+ (d.kind==='gun'?gunLabel(d.id):'Target '+d.id) +'</strong><div class="mono muted small">'+esc(d.mac)+'</div></td><td>'+dot(d.online,d.kind==='gun'?ready(d):targetLinked(d))+(d.online?'Online':'Offline')+'</td><td>'+esc(deviceState(d))+'</td><td class="numeric">'+uptime(d.uptime)+'</td><td class="numeric">'+(d.online&&Number.isFinite(d.heap)?number(Math.round(d.heap/1024))+' KB':'—')+'</td><td class="numeric'+(d.gap>=300?' warning-text':'')+'">'+(d.online&&Number.isFinite(d.gap)?number(d.gap)+' ms':'—')+'</td><td class="numeric'+(d.drops?' warning-text':'')+'">'+(d.online?number(d.rx)+' / '+number(d.drops):'—')+'</td><td><button class="button update-button" data-update-id="'+d.id+'" data-kind="'+d.kind+'"'+(updatingBlocked||!canUpdate(d)?' disabled':'')+' title="Stop the match first; current firmware and an OTA password are required">Wi-Fi update</button></td></tr>').join('') : '<tr><td colspan="8" class="empty">No device reports</td></tr>');
  put('trace', meta.events?.length ? meta.events.map(event => '<tr><td class="muted">'+uptime(event.at/1000)+'</td><td>'+esc(event.from)+'</td><td>'+esc(messages[event.id]??'Message '+event.id)+' <span class="muted">'+event.id+'</span></td><td class="numeric muted">0x'+Number(event.value).toString(16).padStart(8,'0')+'</td></tr>').join('') : '<tr><td colspan="4" class="empty">No application events yet</td></tr>');
}
async function send(player,action) {
  if(dataMode==='demo')return demo.control(action,player);
  const response = await fetch('/api/control',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','X-LaserGame-Control':'1'},body:new URLSearchParams({player,action}),signal:AbortSignal.timeout(requestTimeout())});
  if (!response.ok) throw await responseError(response,'Control failed');
  return response.json();
}
function openSettings(player){
  if(busy||pending||pendingUpdate||!feedHealthy||devices.some(d=>d.kind==='gun'&&d.online&&d.playing))return;
  settingsPlayer=player;const gun=devices.find(d=>d.kind==='gun'&&d.id===(player??selected));
  byId('settingsTitle').textContent=player?gunLabel(player)+' · Team & rules':'Game rules';
  byId('settingsScope').textContent=player?'This player':'All online guns';byId('teamSettings').hidden=!player;
  byId('teamChoice').value=gun?.team??0;byId('colorChoice').value=gun?.hue??0;
  byId('colorPreview').style.background=teamColor(gun?.hue??0);
  byId('friendlyFire').checked=gun?.friendlyFire!==false;
  for(const [field,key,fallback] of [['ruleRespawns','respawns',3],['ruleReturns','returns',255],['ruleRespawn','respawn',8],['ruleMinutes','minutes',20]])byId(field).value=gun?.rules?.[key]??fallback;
  byId('settingsStatus').textContent='';byId('settingsDialog').showModal();
}
async function saveSettings(event){
  event.preventDefault();if(busy||pending||pendingUpdate||!feedHealthy||devices.some(d=>d.kind==='gun'&&d.online&&d.playing))return;
  const changes=[['respawns','ruleRespawns'],['returns','ruleReturns'],['respawn','ruleRespawn'],['minutes','ruleMinutes']].map(([rule,input])=>({rule,value:Number(byId(input).value)}));
  if(changes.some(c=>!Number.isInteger(c.value)||c.value<0||c.value>255))return;
  if(settingsPlayer){
    const color=Number(byId('colorChoice').value),team=Number(byId('teamChoice').value);
    if(!Number.isInteger(color)||color<0||color>255||!Number.isInteger(team)||team<0||team>7){byId('settingsStatus').textContent='Invalid team or color';return;}
    changes.unshift({rule:'team',value:color|(team<<8)|(Number(byId('friendlyFire').checked)<<16)});
  }
  const ids=devices.filter(d=>d.kind==='gun'&&d.online&&d.protocol===5&&(!settingsPlayer||d.id===settingsPlayer)).map(d=>d.id);
  busy=true;byId('saveSettings').disabled=true;render();
  try {
    for(const id of ids)for(const change of changes){
      byId('settingsStatus').textContent=gunLabel(id)+' · '+change.rule;
      if(dataMode==='demo'){demo.configure(id,change.rule,change.value);continue;}
      const response=await fetch('/api/config',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','X-LaserGame-Control':'1'},body:new URLSearchParams({player:id,...change}),signal:AbortSignal.timeout(requestTimeout())});
      if(!response.ok)throw await responseError(response,'Configuration failed');
      let confirmed=false;
      for(let attempt=0;attempt<15;attempt++){
        await new Promise(resolve=>setTimeout(resolve,300));
        const report=await fetch('/api/devices',{signal:AbortSignal.timeout(requestTimeout())});if(!report.ok)throw await responseError(report,'Confirmation failed');
        const data=await report.json(),d=data.devices.find(d=>d.kind==='gun'&&d.id===id);
        if(d?.online&&d.statusFresh!==false&&(change.rule==='team'?(d.team===((change.value>>8)&7)&&d.hue===(change.value&255)&&d.friendlyFire===Boolean(change.value&(1<<16))):d.rules?.[change.rule]===change.value)){confirmed=true;break;}
      }
      if(!confirmed)throw new Error(gunLabel(id)+' did not confirm '+change.rule+'; remaining changes were not sent');
      // Let the bounded retry queue drain before the next independent rule.
      await new Promise(resolve=>setTimeout(resolve,750));
    }
    byId('settingsStatus').textContent='Confirmed';
  }catch(error){byId('settingsStatus').textContent=error.message;}
  finally{busy=false;byId('saveSettings').disabled=false;render();}
}
async function control(action,player=null,stopConfirmed=false) {
  if (busy || pending || pendingUpdate || !feedHealthy) return;
  if(player===null&&action==='stop'&&!stopConfirmed){byId('stopConfirm').hidden=false;byId('confirmStop').focus();return;}
  byId('stopConfirm').hidden=true;
  busy=true; render();
  try {
    let result;
    if(dataMode==='demo')result=demo.control(action,player);
    else if (player!==null) result=await send(player,action);
    else {
      const response=await fetch('/api/match',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','X-LaserGame-Control':'1'},body:new URLSearchParams({action}),signal:AbortSignal.timeout(requestTimeout())});
      if(!response.ok) throw await responseError(response,'Match control failed');
      result=await response.json();
    }
    pending={action,players:result.players??[Number(player)],match:result.match,previousReturns:result.previousReturns,until:Date.now()+6000};
    byId('notice').textContent='Queued · waiting for device reports';
  } catch(error) {byId('notice').textContent='Control failed · '+error.message;}
  finally{busy=false;render();}
}
async function poll() {
  const epoch=generation,mode=dataMode;
  try {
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
    devices=data.devices;meta=data;feedHealthy=true;feedDelayed=false;lastReportAt=Date.now();lastReportDevices=data.devices;
    if(isAndroid&&typeof data.origin==='string')connectionOrigin=data.origin;
    byId('feed').textContent=mode==='demo'?'Demo':'Real · connected';
    byId('feedDot').className='status-dot '+(mode==='demo'?'demo':'on');
    byId('hostMode').textContent=mode==='demo'?'Simulation · no device commands':'Main '+(data.mainPlayer??data.hostPlayer)+' · channel '+(data.channel??1)+(data.home?.connected?' · Home online':'');
    byId('hostLabel').textContent=gunLabel(data.hostPlayer??1);
    byId('hostAddress').textContent=mode==='demo'?'Demo':connectionType==='usb'?'USB debug':connectionOrigin.replace(/^http:\/\//,'');
    byId('apName').textContent='LaserGame-'+(mode==='real'?(data.hostPlayer??1):(configuredHostId??data.hostPlayer??1));
    if(mode==='real')byId('joinSsid').textContent='LaserGame-'+(data.hostPlayer??1);
    byId('updated').textContent=new Date().toLocaleTimeString('en-GB');
    if(mode==='real'){byId('connectionStatus').textContent='Connected to '+gunLabel(data.hostPlayer??1)+' · '+(connectionType==='usb'?'USB':'Wi-Fi');byId('connectError').hidden=true;}
    if(pending&&confirmed(pending,devices)){pending=null;byId('notice').textContent=mode==='demo'?'Demo state updated':'Confirmed by device reports';}
    else if(pending&&Date.now()>pending.until){pending=null;byId('notice').textContent='Not confirmed · check device links';}
    render();
  } catch(error) {
    if(epoch!==generation)return;
    const age=lastReportAt===null?Infinity:Math.max(0,Date.now()-lastReportAt);
    const invalidSource=['MAIN_UPDATING','PROTOCOL_MISMATCH','INVALID_RESPONSE','AUTH_FAILED','NOT_CONNECTED','SOURCE_CHANGED','WIFI_CHANGED','USB_DISCONNECTED'].includes(error.code);
    const transient=!invalidSource&&(error.status===503 || error.name==='AbortError' ||
      ['HOST_BUSY','TIMEOUT','NETWORK_UNREACHABLE','CONNECTION_REFUSED','BUSY'].includes(error.code));
    feedHealthy=false;feedDelayed=transient&&age<4000;
    if(feedDelayed) {
      devices=lastReportDevices.map(d=>{
        const reportAge=(Number.isFinite(d.age)?d.age*1000:0)+age,fresh=reportAge<4000;
        return {...d,age:Math.floor(reportAge/1000),online:!!d.online&&fresh,statusFresh:d.statusFresh!==false&&fresh,scoreFresh:false};
      });
    } else devices=devices.map(d=>({...d,online:false,statusFresh:false,scoreFresh:false}));
    byId('feed').textContent=feedDelayed?'Real · feed delayed':'Real · unavailable';
    byId('feedDot').className='status-dot '+(feedDelayed?'warn':'off');
    if(isPreview&&mode==='real')byId('realConnect').hidden=false;
    byId('connectionStatus').textContent=feedDelayed?'Feed delayed · last report '+Math.floor(age/1000)+'s ago. Controls paused.':error.message;
    if(mode==='real'&&!feedDelayed){byId('hostLabel').textContent='Not connected';byId('hostMode').textContent='Real API unavailable';}
    if(pending&&Date.now()>pending.until)pending=null;
    render();
  } finally {if(epoch===generation)pollTimer=setTimeout(poll,1000);}
}
function requestUpdate(kind,id) {
  if(busy||pending||pendingUpdate||!feedHealthy)return;
  updateSelection=new Set(kind?[kind+':'+id]:[]);byId('updatesConsent').checked=false;byId('updateSelectionError').textContent='';
  byId('phoneUpdateNote').hidden=!isAndroid;byId('otaPasswordField').hidden=isAndroid||dataMode==='demo';
  renderUpdateSelection();byId('updatesDialog').showModal();
}
function renderUpdateSelection(){
  const icon=kind=>kind==='gun'?'<path d="M4 8h12l4 4h-8l-3 7H5l2-7H4Z"/>':'<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>';
  put('updateDeviceChoices',[...devices].sort((a,b)=>a.kind.localeCompare(b.kind)||a.id-b.id).map(d=>{
    const key=d.kind+':'+d.id,allowed=canUpdate(d),name=d.kind==='gun'?gunLabel(d.id):'Target '+d.id;
    const state=!d.online?'Offline':!d.updateReady?'USB installation required':!d.sharedUpdateReady?'One-time OTA migration':d.controlReady===false?'Syncing Main':'Ready';
    return '<label class="update-choice"><input type="checkbox" data-update-select="'+key+'"'+(updateSelection.has(key)&&allowed?' checked':'')+(!allowed?' disabled':'')+'><svg viewBox="0 0 24 24" aria-hidden="true">'+icon(d.kind)+'</svg><span><strong>'+name+'</strong><small>'+(d.kind==='target'?esc(d.position)+' target':d.id===meta.hostPlayer?'Host · updated last':'Gun firmware')+'</small></span><span class="eligibility">'+state+'</span></label>';
  }).join(''));
  const count=devices.filter(d=>canUpdate(d)&&updateSelection.has(d.kind+':'+d.id)).length;
  byId('updateSelectionCount').textContent=count+' selected';byId('prepareUpdates').textContent=dataMode==='demo'?'Preview '+count+' updates':'Update '+count+' devices';
  byId('prepareUpdates').disabled=!count||!byId('updatesConsent').checked||(isAndroid&&dataMode==='real');
}
function renderOtaJob(){
  byId('cacheProgress').textContent=otaJob.cache?'Images → main · '+(otaJob.cache.progress??0)+'%':'';
  byId('cacheBar').hidden=!otaJob.cache;byId('cacheBar').value=otaJob.cache?.progress??0;
  byId('updateJobs').hidden=otaJob.state==='idle';byId('updateBatchState').textContent=dataMode==='demo'?'Demo · no hardware changes':otaJob.state;
  const paths={success:'<circle cx="12" cy="12" r="9"/><path d="m7 12 3 3 7-7"/>',error:'<path d="m12 3 10 18H2Z"/><path d="M12 9v5m0 3h.01"/>',queued:'<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',spinner:'<circle cx="12" cy="12" r="8" opacity=".2"/><path d="M12 4a8 8 0 0 1 8 8"/>'};
  put('uploadList',(otaJob.devices??[]).map((d,index)=>{const status=updateStatus(d,otaJob),name=d.kind==='gun'?gunLabel(d.id):'Target '+d.id;
    const text='<span><strong>'+name+'</strong><small>'+esc(d.ip??'Same arena Wi-Fi')+'</small></span><span class="update-result '+status.icon+'"><svg viewBox="0 0 24 24" class="'+(status.icon==='spinner'?'update-spinner':'')+'" aria-hidden="true">'+paths[status.icon]+'</svg><span>'+esc(status.label)+'</span></span>';
    return d.state==='failed'?'<button class="upload-row upload-error" data-update-error="'+index+'" title="'+esc(status.error)+'" aria-label="Show '+name+' update error">'+text+'</button>':'<div class="upload-row">'+text+'</div>';
  }).join(''));
  byId('otaStatus').textContent=otaJob.error??(otaJob.state==='complete'?(dataMode==='demo'?'Demo update preview · no firmware was uploaded':'All selected devices updated and reporting again'):otaJob.upload?.state==='uploading'?'Uploading · '+otaJob.upload.progress+'%':'');
}
async function pollOtaJob(){
  try{const response=await fetch('/api/ota/status',{signal:AbortSignal.timeout(5000)});if(!response.ok)throw await responseError(response,'Updater unavailable');otaJob=await response.json();pendingUpdate=['idle','complete','failed'].includes(otaJob.state)?null:{fleet:true};renderOtaJob();render();}
  catch(error){byId('otaStatus').textContent=error.message;}
  finally{if(pendingUpdate)otaTimer=setTimeout(pollOtaJob,1000);}
}
async function startFleetUpdate(){
  if(busy||pendingUpdate||!byId('updatesConsent').checked)return;
  let plan;try{plan=planUpdates(devices,[...updateSelection],meta.hostPlayer);}catch(error){byId('updateSelectionError').textContent=error.message;return;}
  if(isAndroid&&dataMode==='real')return;
  busy=true;render();
  try {
    if(dataMode==='demo'){otaJob={state:'complete',devices:plan.map(d=>({...d,state:'simulated'}))};renderOtaJob();}
    else {
      const response=await fetch('/api/ota/fleet',{method:'POST',headers:{'Content-Type':'application/json','X-LaserGame-Control':'1'},body:JSON.stringify({keys:plan.map(d=>d.kind+':'+d.id),confirmed:true,password:byId('otaPassword').value}),signal:AbortSignal.timeout(15000)});
      if(!response.ok)throw await responseError(response,'Update failed');otaJob=await response.json();pendingUpdate={fleet:true};clearTimeout(otaTimer);pollOtaJob();
    }
    byId('updatesDialog').close();
  }catch(error){byId('updateSelectionError').textContent=error.message;}
  finally{byId('otaPassword').value='';busy=false;render();}
}
document.querySelectorAll('[data-source]').forEach(button=>button.addEventListener('click',()=>chooseSource(button.dataset.source)));
byId('rulesButton').addEventListener('click',()=>openSettings(null));
byId('playerSettings').addEventListener('click',()=>openSettings(selected));
byId('closeSettings').addEventListener('click',()=>{if(!busy)byId('settingsDialog').close();});
byId('colorChoice').addEventListener('input',()=>{byId('colorPreview').style.background=teamColor(byId('colorChoice').value);});
byId('settingsForm').addEventListener('submit',saveSettings);
byId('findGuns').addEventListener('click',async()=>{
  byId('findGuns').disabled=true;byId('discoveredGuns').textContent='Searching local network…';
  try{const r=await fetch('/api/discover',{signal:AbortSignal.timeout(8000)});if(!r.ok)throw await responseError(r,'Discovery failed');const data=await r.json();
    put('discoveredGuns',data.guns.length?data.guns.map(g=>'<button type="button" class="button" data-discovered="'+esc(g.origin)+'">'+gunLabel(g.player)+(g.player===g.main?' · Main':'')+'</button>').join(''):'No gun found · check power and home Wi-Fi');
  }catch(error){byId('discoveredGuns').textContent=error.message;}finally{byId('findGuns').disabled=false;}
});
byId('discoveredGuns').addEventListener('click',event=>{const b=event.target.closest('[data-discovered]');if(b)byId('realAddress').value=b.dataset.discovered;});
byId('connectForm').addEventListener('submit',async event=>{
  event.preventDefault();if(busy)return;
  if(connectionType==='usb'&&!byId('usbResetConsent').checked){byId('connectError').textContent='Confirm the possible USB restart before connecting';byId('connectError').hidden=false;return;}
  generation++;inflight?.abort();clearTimeout(pollTimer);devices=[];meta={};feedHealthy=feedDelayed=false;lastReportAt=null;lastReportDevices=[];dataMode='real';busy=true;byId('connectError').hidden=true;byId('connectionStatus').textContent='Connecting over '+(connectionType==='usb'?'USB':'Wi-Fi')+'…';render();
  try {
    const response=await fetch('/api/connect',{method:'POST',headers:{'Content-Type':'application/json','X-LaserGame-Control':'1'},body:JSON.stringify({transport:connectionType,url:byId('realAddress').value,password:connectionType==='usb'?byId('realPassword').value:'',port:byId('usbPort').value,confirmReset:byId('usbResetConsent').checked}),signal:AbortSignal.timeout(connectionType==='usb'?45000:15000)});
    if(!response.ok)throw await responseError(response,'Connection failed');
    if(connectionType==='wifi'&&!isAndroid)connectionOrigin=byId('realAddress').value;
    busy=false;chooseSource('real');
  }catch(error){busy=false;chooseSource('real');byId('connectError').textContent=(error.code?'['+error.code+'] ':'')+error.message;byId('connectError').hidden=false;}
  finally{byId('realPassword').value='';busy=false;render();}
});
document.querySelectorAll('[data-transport]').forEach(button=>button.addEventListener('click',async()=>{
  if(busy||pending||pendingUpdate||connectionType===button.dataset.transport)return;
  generation++;inflight?.abort();clearTimeout(pollTimer);
  await fetch('/api/disconnect',{method:'POST',headers:{'X-LaserGame-Control':'1'}});
  connectionType=button.dataset.transport;showTransport();chooseSource('real');
}));
byId('refreshPorts').addEventListener('click',refreshPorts);
byId('disconnectButton').addEventListener('click',async()=>{if(busy||pendingUpdate)return;await fetch('/api/disconnect',{method:'POST',headers:{'X-LaserGame-Control':'1'}});chooseSource('real');});
byId('playerOverview').addEventListener('click',event=>{const button=event.target.closest('[data-select]');if(button){selected=Number(button.dataset.select);render();}});
byId('equipment').addEventListener('click',event=>{const button=event.target.closest('[data-update-id]');if(button&&!button.disabled)requestUpdate(button.dataset.kind,Number(button.dataset.updateId));});
byId('fleetUpdates').addEventListener('click',()=>requestUpdate());
byId('closeUpdates').addEventListener('click',()=>{byId('otaPassword').value='';byId('updatesDialog').close();});
byId('updatesDialog').addEventListener('cancel',()=>{byId('otaPassword').value='';});
byId('updatesConsent').addEventListener('change',renderUpdateSelection);
byId('updateDeviceChoices').addEventListener('change',event=>{const key=event.target.dataset.updateSelect;if(key){event.target.checked?updateSelection.add(key):updateSelection.delete(key);renderUpdateSelection();}});
document.querySelectorAll('[data-update-preset]').forEach(button=>button.addEventListener('click',()=>{updateSelection=new Set(devices.filter(d=>canUpdate(d)&&(button.dataset.updatePreset==='both'||d.kind===button.dataset.updatePreset)).map(d=>d.kind+':'+d.id));renderUpdateSelection();}));
byId('prepareUpdates').addEventListener('click',startFleetUpdate);
byId('uploadList').addEventListener('click',event=>{const button=event.target.closest('[data-update-error]');if(!button)return;const device=otaJob.devices?.[Number(button.dataset.updateError)];if(!device)return;byId('updateErrorTitle').textContent=(device.kind==='gun'?gunLabel(device.id):'Target '+device.id)+' update failed';byId('updateErrorDetail').textContent=device.error??otaJob.error??'No update confirmation';byId('updateErrorDialog').showModal();});
byId('closeUpdateError').addEventListener('click',()=>byId('updateErrorDialog').close());
document.querySelectorAll('[data-view]').forEach(button=>button.addEventListener('click',()=>selectView(button.dataset.view)));
document.querySelector('.brand').addEventListener('click',event=>{event.preventDefault();selectView('scores');});
document.querySelectorAll('[data-topic]').forEach(button=>button.addEventListener('click',()=>{
  for(const topic of ['connect','usb','ota','protocol']) byId(topic+'Guide').hidden=topic!==button.dataset.topic;
  document.querySelectorAll('[data-topic]').forEach(b=>{b.classList.toggle('active',b===button);b.setAttribute('aria-selected',String(b===button));});
}));
byId('players').addEventListener('click',event=>{const button=event.target.closest('[data-select]');if(button){selected=Number(button.dataset.select);render();}});
byId('playerDetail').addEventListener('click',event=>{const button=event.target.closest('button[data-action]');if(button&&!button.disabled)control(button.dataset.action,Number(button.dataset.player));});
byId('matchButton').addEventListener('click',()=>control(devices.some(d=>d.kind==='gun'&&d.online&&d.playing)?'stop':'start'));
byId('cancelStop').addEventListener('click',()=>{byId('stopConfirm').hidden=true;byId('matchButton').focus();});
byId('confirmStop').addEventListener('click',()=>control('stop',null,true));
byId('export').addEventListener('click',()=>{
  const text=JSON.stringify({source:dataMode,exportedAt:new Date().toISOString(),feedHealthy,...meta,devices},null,2);
  if(isAndroid){globalThis.LaserGameNative.exportSnapshot(text);return;}
  const blob=new Blob([text],{type:'application/json'});
  const url=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=url;anchor.download='lasergame-diagnostics.json';anchor.click();URL.revokeObjectURL(url);
});
selectView(location.hash.slice(1)||'scores');
showTransport();
if(isAndroid){byId('wifiFields').hidden=true;byId('realAddress').required=false;byId('realConnect').hidden=false;byId('openGunApi').hidden=true;}
if(isPreview)loadSourceHint();
if(isPreview&&!isAndroid&&dataMode==='real')pollOtaJob();
document.documentElement?.setAttribute('data-ui-ready','true');
poll();
