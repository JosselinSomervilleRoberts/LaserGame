import {colors,esc,gunLabel,ready,scoreKnown,number,uptime,rankPlayers,deviceState,confirmed,messages,activeMatch,currentScore} from './model.mjs';

const byId = id => document.getElementById(id);
let devices = [], meta = {}, feedHealthy = false, busy = false, selected = null, pending = null;
const dot = online => '<span aria-hidden="true" class="status-dot' + (online ? ' on' : '') + '"></span>';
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
  byId('pageTitle').textContent = {scores:'Scoreboard',debug:'Device debug',guide:'Setup & protocol'}[view];
  byId('matchButton').hidden = view !== 'scores';
}
function render() {
  const current = meta.match || activeMatch(devices);
  const guns = rankPlayers(devices,current), targets = devices.filter(d => d.kind === 'target').sort((a,b) => a.id-b.id);
  if (!guns.some(d => d.id === selected)) selected = guns[0]?.id ?? null;
  byId('gunsCount').textContent = guns.filter(d => d.online).length;
  byId('readyCount').textContent = guns.filter(ready).length;
  byId('targetsCount').textContent = targets.filter(d => d.online).length;
  const liveScores = guns.filter(d => currentScore(d,current));
  byId('killCount').textContent = liveScores.length ? number(liveScores.reduce((sum,d) => sum + d.kills,0)) : '—';
  const playing = guns.filter(d => d.online && d.playing);
  byId('matchButton').textContent = playing.length ? 'Stop match' : 'Start match';
  byId('matchButton').disabled = busy || !!pending || !feedHealthy || !(playing.length || guns.some(ready));
  byId('matchLabel').textContent = current ? (playing.length?'Match ':'Last match ') + current.toString(16).toUpperCase().padStart(4,'0') : playing.length?'Match unknown':'No active match';
  put('players', guns.length ? guns.map((d,index) => {
    const state = deviceState(d), known = scoreKnown(d), live = currentScore(d,current);
    return '<tr class="' + (selected === d.id ? 'selected' : '') + '"><td class="rank mono">' + (live ? index+1 : '—') + '</td><td><button class="player-select" data-select="' + esc(d.id) + '" aria-label="Select ' + gunLabel(d.id) + '"><span class="team-mark" style="background:' + colors[(d.hue >>> 5)&7] + '"></span><span><span class="player-name">' + gunLabel(d.id) + '</span><span class="links">' + link(d.online&&d.front,'F') + link(d.online&&d.back,'B') + '</span></span></button></td><td class="numeric score' + (!live ? ' stale' : '') + '" title="' + (live ? 'Live score' : known ? 'Last reported score' : 'No score report') + '">' + (known ? number(d.score) : '—') + '</td><td class="numeric muted">' + (known ? number(d.kills) + ' / ' + number(d.deaths) : '— / —') + '</td><td><span class="state' + (!d.online ? ' offline' : !ready(d) ? ' warning' : '') + '">' + dot(d.online) + esc(state) + '</span></td></tr>';
  }).join('') : '<tr><td colspan="5" class="empty">No gun reports · power on the equipment</td></tr>');
  const d = guns.find(d => d.id === selected);
  byId('playerTitle').textContent = d ? gunLabel(d.id) : 'Player';
  byId('playerProtocol').textContent = d ? 'Protocol ' + d.protocol : '—';
  const disabled = busy || !!pending || !feedHealthy || !d?.online || d?.protocol !== 4 || d?.statusFresh === false;
  put('playerDetail', d ? '<div class="identity mono">' + esc(d.mac) + '</div><div class="detail-grid"><div><span class="label">Score' + (current&&d.match!==current ? ' · previous match' : !d.scoreFresh ? ' · last report' : '') + '</span><strong>' + (scoreKnown(d) ? number(d.score) : '—') + '</strong></div><div><span class="label">Kills / deaths</span><strong>' + (scoreKnown(d) ? number(d.kills)+' / '+number(d.deaths) : '— / —') + '</strong></div><div><span class="label">Ammo</span><strong>' + (d.online ? number(d.ammo) : '—') + '</strong></div><div><span class="label">Respawns</span><strong>' + (d.online ? number(d.respawns) : '—') + '</strong></div></div><div class="detail-links"><span>' + dot(d.online&&d.front) + 'Front</span><span>' + dot(d.online&&d.back) + 'Back</span></div><div class="detail-actions"><button class="button primary" data-player="' + d.id + '" data-action="' + (d.playing ? 'stop' : 'start') + '"' + (disabled || (!d.playing&&!ready(d)) ? ' disabled' : '') + '>' + (d.playing ? 'Stop game' : playing.length ? 'Join match' : 'Start game') + '</button><button class="button" data-player="' + d.id + '" data-action="' + (d.lights ? 'lights-off' : 'lights-on') + '"' + (disabled ? ' disabled' : '') + '>' + (d.lights ? 'Lights off' : 'Lights on') + '</button></div><div class="detail-meta"><span>' + esc(deviceState(d)) + ' · last seen ' + esc(d.age) + 's ago</span><span>Uptime ' + uptime(d.uptime) + '</span></div>' : '<p class="empty">Select a player</p>');
  put('targets', targets.length ? targets.map(d => '<tr><td class="mono">' + esc(d.mac) + '</td><td>' + esc(d.position) + '</td><td><span class="state' + (!d.online ? ' offline' : '') + '">' + dot(d.online) + (d.online ? 'Online' : 'Offline') + '</span></td><td>' + (!d.online ? 'Unknown' : d.linked ? gunLabel(d.gun) : d.paired ? gunLabel(d.gun)+' · reconnecting' : 'Unpaired') + '</td><td class="numeric muted">' + esc(d.age) + 's</td></tr>').join('') : '<tr><td colspan="5" class="empty">No target reports</td></tr>');
  put('hostMetrics', [['RX packets',number(meta.rx),'Validated frames'],['TX delivered',number(meta.delivered),number(meta.deliveryErrors)+' radio failures'],['Host heap',Number.isFinite(meta.heap)?number(Math.round(meta.heap/1024))+' KB':'—','Free memory'],['Loop gap',number(meta.serviceGap)+' ms',number(meta.malformed)+' invalid · '+number(meta.overflow)+' overflow']].map(([label,value,note]) => '<div class="metric"><span class="label">'+label+'</span><strong>'+value+'</strong><small>'+note+'</small></div>').join(''));
  put('equipment', devices.length ? [...devices].sort((a,b)=>a.kind.localeCompare(b.kind)||a.id-b.id).map(d => '<tr><td><strong>'+ (d.kind==='gun'?gunLabel(d.id):'Target '+d.id) +'</strong><div class="mono muted small">'+esc(d.mac)+'</div></td><td>'+dot(d.online)+(d.online?'Online':'Offline')+'</td><td>'+esc(deviceState(d))+'</td><td class="numeric">'+uptime(d.uptime)+'</td><td class="numeric">'+(d.online&&Number.isFinite(d.heap)?number(Math.round(d.heap/1024))+' KB':'—')+'</td><td class="numeric'+(d.gap>=300?' warning-text':'')+'">'+(d.online&&Number.isFinite(d.gap)?number(d.gap)+' ms':'—')+'</td><td class="numeric'+(d.drops?' warning-text':'')+'">'+(d.online?number(d.rx)+' / '+number(d.drops):'—')+'</td></tr>').join('') : '<tr><td colspan="7" class="empty">No device reports</td></tr>');
  put('trace', meta.events?.length ? meta.events.map(event => '<tr><td class="muted">'+uptime(event.at/1000)+'</td><td>'+esc(event.from)+'</td><td>'+esc(messages[event.id]??'Message '+event.id)+' <span class="muted">'+event.id+'</span></td><td class="numeric muted">0x'+Number(event.value).toString(16).padStart(8,'0')+'</td></tr>').join('') : '<tr><td colspan="4" class="empty">No application events yet</td></tr>');
}
async function send(player,action) {
  const response = await fetch('/api/control',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','X-LaserGame-Control':'1'},body:new URLSearchParams({player,action}),signal:AbortSignal.timeout(3500)});
  if (!response.ok) throw new Error(await response.text());
  return response.json();
}
async function control(action,player=null,stopConfirmed=false) {
  if (busy || pending || !feedHealthy) return;
  if(player===null&&action==='stop'&&!stopConfirmed){byId('stopConfirm').hidden=false;byId('confirmStop').focus();return;}
  byId('stopConfirm').hidden=true;
  busy=true; render();
  try {
    let result;
    if (player!==null) result=await send(player,action);
    else {
      const response=await fetch('/api/match',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','X-LaserGame-Control':'1'},body:new URLSearchParams({action}),signal:AbortSignal.timeout(3500)});
      if(!response.ok) throw new Error(await response.text());
      result=await response.json();
    }
    pending={action,players:result.players??[Number(player)],match:result.match,until:Date.now()+6000};
    byId('notice').textContent='Queued · waiting for device reports';
  } catch(error) {byId('notice').textContent='Control failed · '+error.message;}
  finally{busy=false;render();}
}
async function poll() {
  try {
    const response=await fetch('/api/devices',{cache:'no-store',signal:AbortSignal.timeout(3500)});
    if(!response.ok) throw new Error('Host returned '+response.status);
    const data=await response.json();
    if(!Array.isArray(data.devices)) throw new Error('Invalid device report');
    devices=data.devices;meta=data;feedHealthy=true;
    byId('feed').textContent=data.demo?'Demo':'Live';
    byId('feedDot').className='status-dot '+(data.demo?'demo':'on');
    byId('hostMode').textContent=data.demo?'Preview · no hardware':'AP + ESP-NOW · channel 1';
    byId('hostLabel').textContent=gunLabel(data.hostPlayer??1);
    byId('apName').textContent='LaserGame-'+(data.hostPlayer??1);
    document.querySelector('.topbar').dataset.feed=data.demo?'Demo':'Live';
    byId('updated').textContent=new Date().toLocaleTimeString('en-GB');
    if(pending && confirmed(pending,devices)) {pending=null;byId('notice').textContent='Confirmed by device reports';}
    else if(pending && Date.now()>pending.until) {pending=null;byId('notice').textContent='Not confirmed · check device links';}
    render();
  }catch(error){feedHealthy=false;devices=devices.map(d=>({...d,online:false,scoreFresh:false}));byId('feed').textContent='Host unavailable';byId('feedDot').className='status-dot';document.querySelector('.topbar').dataset.feed='Offline';render();}
  finally{setTimeout(poll,1000);}
}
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
  const blob=new Blob([JSON.stringify({exportedAt:new Date().toISOString(),feedHealthy,...meta,devices},null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=url;anchor.download='lasergame-diagnostics.json';anchor.click();URL.revokeObjectURL(url);
});
selectView(location.hash.slice(1)||'scores');
poll();
