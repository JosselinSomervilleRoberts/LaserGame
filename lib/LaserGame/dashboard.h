#pragma once
#include <Arduino.h>
// Generated from web/index.html by scripts/embed-dashboard.mjs.
static const char kDashboard[] PROGMEM = R"DASHBOARD(
<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>LaserGame · Field control</title>
<style>
:root{font-family:system-ui,-apple-system,sans-serif;color:#202c27;background:#f4f3ed;font-synthesis:none;--muted:#6b746e;--line:#d9ddd3;--green:#215d43}*{box-sizing:border-box}body{margin:0}button{font:inherit;cursor:pointer}button:disabled{cursor:not-allowed;opacity:.4}aside{position:fixed;inset:0 auto 0 0;width:220px;background:#202e27;color:#f4f3ed;padding:36px 26px;display:flex;flex-direction:column}.brand{font-size:23px;font-weight:650;letter-spacing:-1px}.brand span{color:#b8caa4}.nav{margin-top:56px;padding:12px 0;border-bottom:1px solid #4f5d50;color:#c6d5bf}.sidefoot{margin-top:auto;font-size:12px;line-height:1.9;color:#b4beb3}.mono{font-family:ui-monospace,SFMono-Regular,monospace;font-size:12px}main{margin-left:220px;padding:36px 5vw;max-width:1550px}header{display:flex;justify-content:space-between;align-items:flex-start;gap:24px}h1{font-size:40px;font-weight:580;letter-spacing:-1.5px;margin:8px 0 10px}p{line-height:1.5;color:var(--muted);margin:0}h2{font-size:20px;font-weight:600;letter-spacing:-.4px;margin:0}.connection{border:1px solid var(--line);padding:9px 13px;border-radius:20px;white-space:nowrap;font-size:13px;display:flex;gap:8px;align-items:center}.dot{display:inline-block;width:7px;height:7px;border-radius:50%;background:#8d968e;margin-right:5px}.dot.on{background:#32744e}.stats{display:grid;grid-template-columns:repeat(3,1fr);margin:34px 0 36px;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}.stat{padding:22px 0}.stat+.stat{border-left:1px solid var(--line);padding-left:28px}.stat strong{display:block;font-size:38px;font-weight:500;letter-spacing:-1px}.stat small{font-size:13px;color:var(--muted)}.sectionhead{display:flex;justify-content:space-between;align-items:center;gap:20px;margin:32px 0 18px}.sectionhead p{font-size:13px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(265px,1fr));gap:16px}.card{background:#fafbf7;border:1px solid var(--line);border-radius:8px;padding:20px}.cardhead{display:flex;justify-content:space-between;align-items:center}.player{display:flex;align-items:center;gap:10px;font-size:19px;font-weight:600}.swatch{width:4px;height:28px;border-radius:2px}.badge{font-size:12px;padding:5px 9px;border-radius:4px;background:#e8ede2;color:#31513c}.badge.off{background:#ebece7;color:#666d67}.badge.partial{background:#f1e7cf;color:#725420}.mac{color:var(--muted);margin:9px 0 22px}.links{display:flex;justify-content:space-between;font-size:13px;padding-bottom:14px;border-bottom:1px solid var(--line)}.game{display:flex;justify-content:space-between;font-size:13px;padding:15px 0}.actions{display:flex;gap:7px;flex-wrap:wrap}.actions button,.quiet{background:transparent;color:#355342;border:1px solid #c9d2c3;border-radius:5px;padding:8px 11px;font-size:12px}.actions .primary{background:var(--green);border-color:var(--green);color:white}.quiet{font-size:13px}.empty{border:1px dashed #c2cbbb;border-radius:8px;padding:45px 28px}.empty strong{display:block;margin-bottom:8px;font-size:18px;font-weight:550}.empty p{max-width:540px;font-size:14px}.tablewrap{overflow:auto;border:1px solid var(--line);border-radius:8px}table{width:100%;border-collapse:collapse;text-align:left;background:#fafbf7;white-space:nowrap}th{font-size:12px;color:var(--muted);font-weight:500;background:#ecefe5}th,td{padding:15px 20px;border-bottom:1px solid var(--line)}td{font-size:13px}tr:last-child td{border:0}footer{margin:30px 0;font-size:12px;color:var(--muted);line-height:1.7}.notice{min-height:25px;font-size:13px;color:#725420;margin-top:16px}a{color:inherit}.sr{position:absolute;left:-10000px}@media(max-width:760px){aside{position:static;width:auto;padding:18px 24px}.nav,.sidefoot{display:none}main{margin:0;padding:24px}h1{font-size:32px}header{flex-direction:column;gap:16px}.stats{margin-top:25px}.stat+.stat{padding-left:16px}.stat strong{font-size:30px}.sectionhead{align-items:flex-start}}
</style>
<aside><div class="brand">Laser<span>Game</span></div><div class="nav">Field control</div><div class="sidefoot">Local network · Channel 1<br><span class="mono">ESP-NOW / v3</span><br>No cloud connection needed.</div></aside>
<main>
<header><div><p class="mono">LaserGame / Live equipment</p><h1>Field control.</h1><p>Connection health, player state, and a few useful controls.</p></div><div class="connection"><span id="feedDot" class="dot"></span><span id="feed">Connecting to gateway</span></div></header>
<div class="stats"><div class="stat"><strong id="gunsCount">—</strong><small>guns online</small></div><div class="stat"><strong id="readyCount">—</strong><small>players fully connected</small></div><div class="stat"><strong id="targetsCount">—</strong><small>targets online</small></div></div>
<div class="sectionhead"><div><h2>Players</h2><p>Both targets must be connected to start.</p></div><button id="stopAll" class="quiet" disabled>Stop all games</button></div>
<div id="players" class="grid"><div class="empty"><strong>Waiting for equipment</strong><p>Connect to the gateway Wi-Fi and turn on your guns and targets. Live reports will appear here. This page does not invent device status.</p></div></div>
<div class="notice" id="notice" role="status" aria-live="polite"></div>
<div class="sectionhead"><div><h2>Targets</h2><p>Device presence is separate from its gun connection.</p></div><span id="updated" class="mono">Not yet updated</span></div>
<div id="targets"><div class="empty"><strong>No target reports yet</strong><p>Targets report once per second. Devices become offline after four seconds without a report.</p></div></div>
<footer>Controls are sent over radio. Check the reported state to confirm a change.<br><span id="diagnostics">Gateway diagnostics unavailable.</span></footer>
</main>
<script>
'use strict';
let devices = [], busy = false, feedHealthy = false;
const byId = id => document.getElementById(id);
const colors = ['#b84d40','#b99130','#89a851','#3e8454','#58a6ab','#406baf','#885ca5','#b26c91'];
const dot = online => '<span class="dot' + (online ? ' on' : '') + '"></span>';
const ready = d => d.online && d.front && d.back;
const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function render() {
  const guns = devices.filter(d => d.kind === 'gun').sort((a,b) => a.id-b.id);
  const targets = devices.filter(d => d.kind === 'target').sort((a,b) => a.id-b.id);
  byId('gunsCount').textContent = guns.filter(d => d.online).length;
  byId('readyCount').textContent = guns.filter(ready).length;
  byId('targetsCount').textContent = targets.filter(d => d.online).length;
  byId('stopAll').disabled = busy || !feedHealthy || !guns.some(d => d.online && d.playing);
  byId('players').innerHTML = guns.length ? guns.map(d => {
    const state = !d.online ? 'Offline' : ready(d) ? (d.playing ? 'In game' : 'Ready') : 'Partial link';
    const disabled = busy || !feedHealthy || !d.online ? ' disabled' : '';
    return '<article class="card"><div class="cardhead"><div class="player"><span class="swatch" style="background:' + colors[(d.hue >>> 5) & 7] + '"></span>Player ' + esc(d.id) + '</div><span class="badge' + (!d.online ? ' off' : !ready(d) ? ' partial' : '') + '">' + state + '</span></div><div class="mac mono">' + esc(d.mac) + '</div><div class="links"><span>' + dot(d.online && d.front) + 'Front target</span><span>' + dot(d.online && d.back) + 'Back target</span></div><div class="game"><span>' + (!d.online ? 'Last report ' + esc(d.age) + 's ago' : d.playing ? (d.alive ? 'Alive' : 'Respawning / out') : 'Waiting for game') + '</span><span>' + (d.online ? esc(d.ammo) + ' rounds' : '—') + '</span></div><div class="actions"><button class="primary" data-player="' + esc(d.id) + '" data-action="' + (d.playing ? 'stop' : 'start') + '"' + (disabled || (!d.playing && !ready(d) ? ' disabled' : '')) + '>' + (d.playing ? 'Stop game' : 'Start game') + '</button><button data-player="' + esc(d.id) + '" data-action="' + (d.lights ? 'lights-off' : 'lights-on') + '"' + disabled + '>' + (d.lights ? 'Lights off' : 'Lights on') + '</button></div></article>';
  }).join('') : '<div class="empty"><strong>No guns online yet</strong><p>Turn on a gun running v3 firmware. It will report here even before its targets connect.</p></div>';
  byId('targets').innerHTML = targets.length ? '<div class="tablewrap"><table><thead><tr><th>Target</th><th>Position</th><th>Radio presence</th><th>Gun link</th><th>Last report</th></tr></thead><tbody>' + targets.map(d => '<tr><td class="mono">' + esc(d.mac) + '</td><td>' + esc(d.position) + '</td><td>' + dot(d.online) + (d.online ? 'Online' : 'Offline') + '</td><td>' + (!d.online ? 'Unknown' : d.linked ? 'Player ' + esc(d.gun) + ' · linked' : d.paired ? 'Player ' + esc(d.gun) + ' · reconnecting' : 'Not paired') + '</td><td>' + esc(d.age) + 's ago</td></tr>').join('') + '</tbody></table></div>' : '<div class="empty"><strong>No target reports yet</strong><p>Turn on the targets to check their individual presence and gun links.</p></div>';
}
async function poll() {
  try {
    const response = await fetch('/api/devices', {cache:'no-store', signal:AbortSignal.timeout(3500)});
    if (!response.ok) throw new Error('Gateway returned ' + response.status);
    const data = await response.json();
    if (!Array.isArray(data.devices)) throw new Error('Invalid gateway response');
    devices = data.devices; feedHealthy = true;
    byId('feed').textContent = data.demo ? 'Demo equipment · no radio connection' : 'Live · updating every second';
    byId('feedDot').className = 'dot on';
    byId('updated').textContent = 'Updated ' + new Date().toLocaleTimeString();
    byId('diagnostics').textContent = 'Uptime ' + data.uptime + 's · Send errors ' + data.sendErrors + ' · Invalid packets ' + data.malformed + ' · Queue overflow ' + data.overflow;
    render();
  } catch (error) {
    feedHealthy = false;
    byId('feed').textContent = 'Gateway unavailable · data is stale';
    byId('feedDot').className = 'dot';
    // Never continue presenting old device reports as online.
    devices = devices.map(d => ({...d, online:false}));
    render();
  } finally { setTimeout(poll, 1000); }
}
async function send(player, action) {
  const response = await fetch('/api/control', {method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded','X-LaserGame-Control':'1'}, body:new URLSearchParams({player,action}), signal:AbortSignal.timeout(3500)});
  const text = await response.text();
  if (!response.ok) throw new Error(text);
  return text;
}
byId('players').addEventListener('click', async event => {
  const button = event.target.closest('button[data-action]');
  if (!button || busy || !feedHealthy) return;
  busy = true; render();
  try { byId('notice').textContent = await send(button.dataset.player, button.dataset.action); }
  catch (error) { byId('notice').textContent = 'Control failed: ' + error.message; }
  finally { busy = false; render(); }
});
byId('stopAll').addEventListener('click', async () => {
  if (busy || !feedHealthy || !confirm('Stop all currently running games?')) return;
  busy = true; render();
  try {
    for (const gun of devices.filter(d => d.kind === 'gun' && d.online && d.playing)) await send(gun.id, 'stop');
    byId('notice').textContent = 'Stop commands queued. Check player states for confirmation.';
  } catch (error) { byId('notice').textContent = 'Some stop commands may not have reached the gateway: ' + error.message; }
  finally { busy = false; render(); }
});
poll();
</script>
</html>
)DASHBOARD";
