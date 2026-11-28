#pragma once
#include <Arduino.h>
// Generated from web/index.html by scripts/embed-dashboard.mjs.
static const char kDashboard[] PROGMEM = R"DASHBOARD(
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<title>LaserGame</title>
<style>
/* Unslop direction: field instruments. Adapted with unslop by Damir Sokolovsky (@heydamir), CC BY 4.0. */
:root{color-scheme:dark;--base:#141415;--sidebar:#0f0f10;--panel:#19191b;--raised:#232325;--text:#ededed;--secondary:#a1a1a6;--muted:#8d8d94;--line:rgba(237,237,237,.09);--accent:#8dcea5;--good:#8dcea5;--warn:#d9b16f;--bad:#e88d88;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:14px;font-synthesis:none}
*{box-sizing:border-box}body{margin:0;background:var(--base);color:var(--text)}button,a{-webkit-tap-highlight-color:transparent}button{font:inherit;cursor:pointer}a{color:inherit;text-decoration:none}button:disabled{cursor:not-allowed;color:var(--muted);opacity:.45}svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0}[hidden]{display:none!important}
button:focus-visible,a:focus-visible{outline:2px solid var(--accent);outline-offset:4px}button{transition:background 140ms cubic-bezier(.22,1,.36,1),color 140ms cubic-bezier(.22,1,.36,1),border-color 140ms cubic-bezier(.22,1,.36,1)}h1,h2,h3,p{margin:0}h1{font-size:32px;line-height:1.25;font-weight:500;letter-spacing:-.02em}h2{font-size:15px;font-weight:500}h3{font-size:14px;font-weight:500}p{color:var(--secondary);line-height:1.65}strong{font-weight:500}code,.mono,.numeric{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-variant-numeric:tabular-nums}.mono{font-size:12px;letter-spacing:0}.muted{color:var(--muted)}.small{font-size:12px}.label{font-size:12px;line-height:16px;color:var(--secondary)}
.sidebar{width:240px;position:fixed;inset:0 auto 0 0;padding:32px 20px 20px;background:var(--sidebar);border-right:1px solid var(--line);display:flex;flex-direction:column}.brand{display:flex;gap:12px;align-items:center;font-size:18px;font-weight:500;padding:0 12px}.brand svg{width:24px;height:24px;color:var(--secondary)}nav{display:flex;flex-direction:column;gap:4px;margin-top:40px}.nav-item{height:36px;border:1px solid transparent;border-radius:8px;padding:0 12px;display:flex;align-items:center;gap:12px;text-align:left;background:transparent;color:var(--secondary)}.nav-item:hover{background:var(--panel);color:var(--text)}.nav-item.active{background:var(--raised);color:var(--text);border-color:var(--line)}.nav-item.active svg{color:var(--accent)}.host-note{display:grid;gap:8px;padding:24px 12px;margin-top:auto}.host-note strong{font-size:14px}.host-note .muted{font-size:12px;line-height:20px}.sidebar-foot{border-top:1px solid var(--line);display:flex;align-items:center;gap:8px;padding:20px 12px 0;color:var(--secondary);font-size:12px}.status-dot{width:6px;height:6px;display:inline-block;border-radius:50%;background:var(--muted);flex-shrink:0}.status-dot.on{background:var(--good)}.status-dot.demo{background:var(--warn)}
.workspace{margin-left:240px}.topbar{height:64px;padding:0 32px;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;align-items:center;gap:20px}.topbar>div{display:flex;align-items:center;gap:16px}.breadcrumb{font-size:12px;color:var(--secondary)}.breadcrumb>span:first-child{padding:0 12px;color:var(--muted)}.icon-button{height:32px;width:32px;display:grid;place-items:center;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--secondary)}.icon-button:hover{background:var(--raised);color:var(--text)}main{padding:32px;max-width:1600px;margin:0 auto}.page-heading{display:flex;justify-content:space-between;align-items:center;gap:24px;margin-bottom:24px}.button{height:36px;padding:0 16px;border:1px solid var(--line);border-radius:8px;background:var(--raised);color:var(--text);white-space:nowrap}.button:hover:not(:disabled){background:#2c2c2e}.button.primary{background:var(--text);color:#141415;border-color:var(--text)}.button.primary:hover:not(:disabled){background:#d5d5d7}.button.danger{color:var(--bad);background:transparent}.button.link{border-color:transparent;background:transparent;color:var(--secondary);padding:0}.notice{font-size:12px;color:var(--warn);line-height:20px;min-height:0}.notice:not(:empty){padding:12px 16px;margin-bottom:20px;border:1px solid var(--line);border-radius:8px;background:var(--panel)}
.summary{display:grid;grid-template-columns:repeat(4,1fr);border-top:1px solid var(--line);border-bottom:1px solid var(--line);padding:24px 0;margin-bottom:32px}.summary>div{display:grid;gap:12px;padding-left:24px;border-left:1px solid var(--line)}.summary>div:first-child{padding-left:0;border:0}.summary strong{font:500 28px/1 ui-monospace,SFMono-Regular,Consolas,monospace;letter-spacing:-.02em;font-variant-numeric:tabular-nums}.score-layout{display:grid;grid-template-columns:minmax(0,1fr) 280px;gap:20px;align-items:start}.panel{border:1px solid var(--line);border-radius:12px;background:var(--panel);overflow:hidden;min-width:0}.panel-head{min-height:56px;padding:16px 20px;border-bottom:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;gap:16px}.panel-head .mono{font-size:11px}.table-scroll{overflow-x:auto}table{width:100%;border-collapse:collapse;text-align:left;white-space:nowrap}th{font-size:12px;font-weight:400;color:var(--muted);background:rgba(237,237,237,.025)}th,td{height:48px;padding:12px 20px;border-bottom:1px solid var(--line);font-weight:400;font-size:12px}tr:last-child td{border-bottom:0}.numeric{text-align:right}.rank{width:40px;padding-right:4px!important;color:var(--muted)}.score-table th{height:40px}.score-table td{height:76px}.score-table .score{font-size:24px;font-weight:500;color:var(--text)}.score-table .score.stale{color:var(--muted)}.score-table tr.selected{background:var(--raised)}.score-table tr:hover{background:#202022}.player-select{display:flex;align-items:center;gap:12px;border:0;background:none;color:var(--text);padding:0;text-align:left}.team-mark{width:4px;height:28px;border-radius:2px;background:var(--muted)}.player-name{font-size:14px;font-weight:500;line-height:20px}.links{display:flex;gap:12px;margin-top:4px;font-size:11px;color:var(--muted);font-family:ui-monospace,SFMono-Regular,Consolas,monospace}.links span{display:flex;align-items:center;gap:4px}.link-mark{width:5px;height:5px;border-radius:1px;background:#515155}.link-mark.on{background:var(--good)}.state{display:inline-flex;align-items:center;gap:8px;color:var(--secondary)}.state.warning{color:var(--warn)}.state.offline{color:var(--muted)}.empty{padding:32px 20px!important;color:var(--muted);font-size:13px;font-weight:400;line-height:20px;text-align:left}
.detail-body{padding:20px}.identity{color:var(--muted);margin-bottom:24px;font-size:11px}.detail-grid{display:grid;grid-template-columns:1fr 1fr;gap:20px 16px;margin-bottom:24px}.detail-grid div{display:grid;gap:8px}.detail-grid strong{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:16px;font-variant-numeric:tabular-nums}.detail-links{display:flex;gap:16px;padding:16px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line);font-size:12px;margin-bottom:20px}.detail-links span{display:flex;align-items:center;gap:8px}.detail-actions{display:flex;flex-wrap:wrap;gap:8px}.detail-actions .button{padding:0 12px;font-size:12px}.detail-meta{display:grid;gap:8px;margin-top:24px;color:var(--muted);font-size:12px}.targets-panel{margin-top:24px}.debug-summary{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;margin-bottom:24px}.metric{padding:20px;border:1px solid var(--line);background:var(--panel);border-radius:12px;display:grid;gap:12px}.metric strong{font:500 24px/1 ui-monospace,SFMono-Regular,Consolas,monospace;font-variant-numeric:tabular-nums}.metric small{color:var(--muted);font-size:11px}.trace-panel{margin-top:24px}.trace-table td{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px}.debug-notes{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin:24px 0;font-size:12px}.debug-notes strong{color:var(--text)}.warning-text{color:var(--warn)}
.guide-tabs{display:flex;gap:4px;border-bottom:1px solid var(--line);margin-bottom:24px;overflow:auto}.topic{height:40px;padding:0 16px;border:0;border-bottom:2px solid transparent;background:none;color:var(--secondary);white-space:nowrap}.topic.active{border-bottom-color:var(--accent);color:var(--text)}.guide{max-width:1120px}.guide-body{padding:24px}.guide-body h3{margin:24px 0 12px}.guide-body>h3:first-child{margin-top:0}.guide-body p+p{margin-top:12px}.guide-body p{max-width:820px;font-size:13px}.guide-body code:not(pre code){background:var(--raised);color:#d7d7da;padding:2px 4px;border-radius:4px;font-size:12px}.steps{list-style:none;margin:0;padding:0;display:grid;gap:24px}.steps li{display:grid;grid-template-columns:32px 1fr;gap:16px}.steps li>span{font:12px/20px ui-monospace,SFMono-Regular,Consolas,monospace;color:var(--muted)}.steps h3{margin:0 0 8px}.connection-map{display:grid;grid-template-columns:1fr auto 1fr auto 1fr;gap:16px;align-items:center;margin:32px 0}.connection-map>div{padding:20px;border:1px solid var(--line);border-radius:8px;display:grid;gap:12px}.connection-map strong{font-size:14px}.connection-map .mono{color:var(--muted);font-size:11px}.map-link{font-size:11px;color:var(--muted)}.callout{margin-top:24px!important;border-left:2px solid #79674d;padding:12px 16px;background:var(--raised);border-radius:0 8px 8px 0}pre{padding:20px;margin:16px 0 24px;background:var(--sidebar);border:1px solid var(--line);border-radius:8px;overflow:auto;line-height:1.8;font-size:12px;color:#c7c7cc}pre code{font-size:12px}.protocol-grid{display:grid;grid-template-columns:1fr 1fr;gap:24px}.protocol-grid h3{margin-top:0}.packet-layout{display:flex;margin:20px 0;border:1px solid var(--line);border-radius:8px;overflow:hidden}.packet-layout span{flex:1;padding:16px 12px;background:var(--sidebar);border-right:1px solid var(--line);font:12px ui-monospace,SFMono-Regular,Consolas,monospace}.packet-layout span:last-child{border:0;flex:2}.packet-layout small{display:block;margin-top:8px;color:var(--muted);font-size:11px}.protocol-table{margin-top:32px}.protocol-table td:last-child{white-space:normal}
@media(min-width:1500px){.score-layout{grid-template-columns:minmax(0,1fr) 320px}}@media(max-width:1180px){.sidebar{width:208px}.workspace{margin-left:208px}.score-layout{grid-template-columns:minmax(0,1fr)}.inspector .detail-body{display:grid;grid-template-columns:1fr 1fr;gap:20px}.identity{grid-column:1/-1;margin:0}.detail-grid{margin:0}.detail-links{margin:0;border-top:0;padding-top:0}.detail-actions{grid-column:2;grid-row:3}.detail-meta{margin-top:0}.connection-map{gap:8px}.connection-map>div{padding:16px}.debug-summary{grid-template-columns:repeat(2,1fr)}}
@media(max-width:760px){.sidebar{position:static;width:auto;inset:auto;padding:20px 24px 0;border-right:0;border-bottom:1px solid var(--line)}.brand{padding:0;font-size:16px}.sidebar nav{flex-direction:row;margin-top:20px;gap:4px;overflow-x:auto}.nav-item{border-radius:8px 8px 0 0;gap:8px;padding:0 12px;white-space:nowrap;font-size:12px}.nav-item.active{border-bottom-color:transparent}.host-note,.sidebar-foot{display:none}.workspace{margin:0}.topbar{height:56px;padding:0 24px}.topbar>div{gap:8px}.topbar .mono{font-size:11px}.topbar:after{content:attr(data-feed);font-size:11px;color:var(--warn)}main{padding:24px}.page-heading{gap:12px;margin-bottom:24px}h1{font-size:28px}.summary{grid-template-columns:repeat(2,1fr);gap:24px 0;padding:20px 0;margin-bottom:24px}.summary>div{padding-left:20px}.summary>div:nth-child(3){padding-left:0;border:0}.summary strong{font-size:24px}.panel-head{padding:16px;gap:12px}.leaderboard .panel-head .mono{display:none}.score-table th,.score-table td{padding:12px}.score-table .score{font-size:20px}.score-table td{height:72px}.score-table .rank{padding-left:16px;width:32px}.score-table .state{font-size:11px}.score-table th:last-child,.score-table td:last-child{display:none}.player-name{font-size:13px}.team-mark{height:24px}.links{font-size:11px}.detail-body{padding:16px}.inspector .detail-body{display:block}.identity{margin-bottom:20px}.detail-grid{margin-bottom:20px}.detail-links{margin-bottom:16px}.detail-meta{margin-top:20px}.targets-panel{margin-top:20px}.debug-summary{gap:12px}.metric{padding:16px}.metric strong{font-size:20px}.debug-notes{grid-template-columns:1fr;gap:12px}.guide-tabs{margin-bottom:20px}.topic{font-size:12px;padding:0 12px}.guide-body{padding:20px}.protocol-grid{grid-template-columns:1fr}.connection-map{grid-template-columns:1fr;gap:12px}.map-link{text-align:center}.guide-body p{font-size:12px}.steps{gap:24px}.steps li{grid-template-columns:24px 1fr;gap:12px}.guide .panel-head .mono{display:none}.protocol-table{display:block;overflow:auto}.packet-layout span{padding:12px 8px}}
.mobile-label{display:none}
.confirm-bar{display:flex;justify-content:space-between;align-items:center;gap:16px;border:1px solid var(--line);border-radius:12px;background:var(--raised);padding:16px 20px;margin-bottom:24px}.confirm-bar>div{display:flex;gap:8px}.confirm-bar strong{font-size:13px}
@media(max-width:760px){.desktop-label{display:none}.mobile-label{display:inline}.confirm-bar{flex-direction:column;align-items:flex-start}}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}

</style>
</head>
<body>
<aside class="sidebar">
  <a class="brand" href="#scores"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M8 12h8m-4-4v8"/></svg>LaserGame</a>
  <nav aria-label="Sections">
    <button class="nav-item active" data-view="scores"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V10h4v10m4 0V4h4v16m4 0v-6h3v6"/></svg>Scores</button>
    <button class="nav-item" data-view="debug"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12h4l3-8 6 16 3-8h4"/></svg><span class="desktop-label">Device debug</span><span class="mobile-label">Debug</span></button>
    <button class="nav-item" data-view="guide"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h7l2 2 2-2h7v15h-7l-2 2-2-2H3Zm9 2v15"/></svg><span class="desktop-label">Setup &amp; protocol</span><span class="mobile-label">Setup</span></button>
  </nav>
  <div class="host-note"><span class="label">Console host</span><strong id="hostLabel">Gun 01</strong><span class="mono">192.168.4.1</span><span id="hostMode" class="muted">AP + ESP-NOW · channel 1</span></div>
  <div class="sidebar-foot"><span class="status-dot" id="feedDot"></span><span id="feed">Connecting</span></div>
</aside>
<div class="workspace">
  <header class="topbar"><span class="breadcrumb">Arena <span>/</span> <span id="matchLabel">No active match</span></span><div><span id="updated" class="mono muted">—</span><button class="icon-button" id="export" aria-label="Export diagnostics" title="Export diagnostics"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5"/></svg></button></div></header>
  <main>
    <div class="page-heading"><h1 id="pageTitle">Scoreboard</h1><button id="matchButton" class="button primary" disabled>Start match</button></div>
    <div id="notice" class="notice" role="status" aria-live="polite"></div>
    <div id="stopConfirm" class="confirm-bar" role="alertdialog" aria-labelledby="stopQuestion" hidden><strong id="stopQuestion">Stop all online games?</strong><div><button class="button" id="cancelStop">Cancel</button><button class="button primary" id="confirmStop">Stop match</button></div></div>
    <section id="scoresView" class="view">
      <div class="summary"><div><span class="label">Guns online</span><strong id="gunsCount">—</strong></div><div><span class="label">Ready to play</span><strong id="readyCount">—</strong></div><div><span class="label">Targets online</span><strong id="targetsCount">—</strong></div><div><span class="label">Reported kills</span><strong id="killCount">—</strong></div></div>
      <div class="score-layout">
        <section class="panel leaderboard"><div class="panel-head"><h2>Players</h2><span class="mono muted">+100 kill · −50 enemy death</span></div><div class="table-scroll"><table class="score-table"><thead><tr><th class="rank">#</th><th>Player / links</th><th class="numeric">Score</th><th class="numeric">K / D</th><th>State</th></tr></thead><tbody id="players"><tr><td colspan="5" class="empty">Waiting for gun reports</td></tr></tbody></table></div></section>
        <section class="panel inspector"><div class="panel-head"><h2 id="playerTitle">Player</h2><span class="mono muted" id="playerProtocol">—</span></div><div id="playerDetail" class="detail-body"><p class="empty">Select a player</p></div></section>
      </div>
      <section class="panel targets-panel"><div class="panel-head"><h2>Targets</h2><span class="muted small">Presence and gun link</span></div><div class="table-scroll"><table><thead><tr><th>Target</th><th>Position</th><th>Presence</th><th>Gun link</th><th class="numeric">Last seen</th></tr></thead><tbody id="targets"><tr><td colspan="5" class="empty">Waiting for target reports</td></tr></tbody></table></div></section>
    </section>
    <section id="debugView" class="view" hidden>
      <div class="debug-summary" id="hostMetrics"></div>
      <section class="panel"><div class="panel-head"><h2>Equipment</h2><span class="mono muted">4 s presence timeout</span></div><div class="table-scroll"><table><thead><tr><th>Device</th><th>Presence</th><th>Link</th><th class="numeric">Uptime</th><th class="numeric">Heap</th><th class="numeric">Loop gap</th><th class="numeric">RX / drops</th></tr></thead><tbody id="equipment"></tbody></table></div></section>
      <section class="panel trace-panel"><div class="panel-head"><h2>Radio trace</h2><span class="muted small">20 events · heartbeat traffic excluded</span></div><div class="table-scroll"><table class="trace-table"><thead><tr><th>Host time</th><th>Source</th><th>Message</th><th class="numeric">Payload</th></tr></thead><tbody id="trace"></tbody></table></div></section>
      <div class="debug-notes"><p><strong>TX delivered</strong> is the radio acknowledgement. A target is linked only after a matching heartbeat reply.</p><p><strong>Loop gap</strong> is the longest service interval in the last report. Compare it with the 300 ms heartbeat interval. ESP-NOW RSSI and battery level are not measured.</p></div>
    </section>
    <section id="guideView" class="view" hidden>
      <div class="guide-tabs" role="tablist" aria-label="Setup topics"><button class="topic active" data-topic="connect" role="tab" aria-selected="true">Connect</button><button class="topic" data-topic="usb" role="tab" aria-selected="false">USB update</button><button class="topic" data-topic="ota" role="tab" aria-selected="false">Wi-Fi update</button><button class="topic" data-topic="protocol" role="tab" aria-selected="false">Protocol</button></div>
      <article class="guide panel" id="connectGuide">
        <div class="panel-head"><h2>One gun runs the console</h2><span class="mono muted">No extra board</span></div>
        <div class="guide-body">
          <ol class="steps"><li><span>01</span><div><h3>Set the host and password</h3><p>Create <code>config/secrets.h</code> from the example. Set a private password and <code>LASERGAME_HOST_PLAYER</code> to one existing gun ID. Default: 1.</p></div></li><li><span>02</span><div><h3>Upload all equipment by USB</h3><p>Use normal <code>gun</code> and <code>plastron</code> firmware. The host gun still shoots and plays. All equipment must run protocol v4.</p></div></li><li><span>03</span><div><h3>Connect your phone or laptop</h3><p>Join <code id="apName">LaserGame-1</code>. Open <code>http://192.168.4.1</code> and sign in as <code>admin</code> with your configured password. Stay on that Wi-Fi even if it says “no internet”.</p></div></li><li><span>04</span><div><h3>Pair, then start</h3><p>Aim an unpaired gun at its front target and pull the trigger. The rear joins through its sibling. Both links must be present before starting. Damage tests need two complete kits; self-hits are ignored.</p></div></li></ol>
          <div class="connection-map"><div><span class="label">Phone / laptop</span><strong>Browser</strong><span class="mono">HTTP · 192.168.4.1</span></div><span class="map-link">Wi-Fi AP</span><div><span class="label">Existing gun</span><strong>Console + game</strong><span class="mono">Channel 1</span></div><span class="map-link">ESP-NOW</span><div><span class="label">Other equipment</span><strong>Guns + targets</strong><span class="mono">IR for shots</span></div></div>
          <p class="callout">Do not connect the host gun to a router on another channel. The radio must stay on channel 1. Turning off the host removes the console, not the other guns’ game logic.</p>
        </div>
      </article>
      <article class="guide panel" id="usbGuide" hidden><div class="panel-head"><h2>Build and upload over USB</h2><span class="mono muted">NodeMCU / ESP8266</span></div><div class="guide-body"><h3>1. Install the tools</h3><p>Python 3, Node.js 22+, a C++ compiler, and PlatformIO. PlatformIO builds Arduino C++ and installs the pinned board libraries.</p><pre><code>python3 -m pip install platformio==6.2.0
make test
python3 -m platformio run</code></pre><h3>2. Find the serial port</h3><p>Connect one board with a USB data cable. If no port appears, check the cable and the CH340 USB driver.</p><pre><code>python3 -m platformio device list</code></pre><h3>3. Upload the correct role</h3><pre><code>python3 -m platformio run -e gun -t upload --upload-port YOUR_PORT
# Target:
python3 -m platformio run -e plastron -t upload --upload-port YOUR_PORT
# Logs:
python3 -m platformio device monitor --port YOUR_PORT -b 115200</code></pre><p class="callout">Back up existing firmware first. Do not upload <code>gun_init</code> or <code>plastron_init</code> to an already configured board: they erase identities, pairing and saved game state. Update a gun and both targets together.</p></div></article>
      <article class="guide panel" id="otaGuide" hidden><div class="panel-head"><h2>Update over Wi-Fi</h2><span class="mono muted">Gameplay off during OTA</span></div><div class="guide-body"><h3>1. Install this firmware by USB first</h3><p>OTA only works after firmware with ArduinoOTA and your private password is installed.</p><h3>2. Enter maintenance</h3><p><strong>Gun:</strong> boot normally, then hold blue and black during the two-second window shown on the LCD. Do not hold black through reset. Wait for “WiFi maintenance”.</p><p><strong>Target:</strong> disconnect the IR receiver. Boot with GPIO2 high, then pull GPIO2 low during the two-second startup window for at least 200 ms. Do not short a connected receiver output. Remove the jumper after maintenance starts.</p><h3>3. Join the maintenance AP</h3><p>Join <code>lasergame-gun-&lt;chip&gt;</code> or <code>lasergame-target-&lt;chip&gt;</code> using your password. Maintenance uses <code>192.168.4.1</code>; it does not run the match.</p><pre><code>python3 -m platformio run -e gun
python3 ~/.platformio/packages/framework-arduinoespressif8266/tools/espota.py \
  -i 192.168.4.1 -p 8266 -f .pio/build/gun/firmware.bin \
  -a YOUR_PRIVATE_PASSWORD</code></pre><p>For a target use <code>-e plastron</code> and <code>.pio/build/plastron/firmware.bin</code>. Restart without the maintenance gesture after upload. Keep USB recovery available.</p><p class="callout">Use the matching firmware role. Password arguments may appear in shell history. OTA is password-protected, not signed or encrypted end-to-end.</p></div></article>
      <article class="guide panel" id="protocolGuide" hidden><div class="panel-head"><h2>Communication contract</h2><span class="mono muted">Protocol v4</span></div><div class="guide-body"><div class="protocol-grid"><div><h3>IR → shot</h3><pre><code>0x0PWRH866
P  player 1–9
W  weapon: 0 pairing, 1 pistol
R  role 1–2
H  team 0–7
866  fixed marker</code></pre><p>32-bit NEC / NEC-like frames only. Pairing is not damage. Unknown remotes, malformed fields and NEC repeats are ignored.</p></div><div><h3>ESP-NOW → state</h3><div class="packet-layout"><span>ID<small>byte 0</small></span><span>Version<small>byte 1</small></span><span>Match<small>bytes 2–3</small></span><span>Value<small>bytes 4–7</small></span></div><p>Eight bytes, little-endian. Receive callbacks validate size and enqueue; the main loop handles game logic. Gameplay uses channel 1 with no router association.</p></div></div><table class="protocol-table"><thead><tr><th>Messages</th><th>Purpose</th><th>Recovery</th></tr></thead><tbody><tr><td class="mono">1 / 15 → 2</td><td>Front / rear pairing</td><td>10 s candidate window; saved pairs survive timeouts</td></tr><tr><td class="mono">5 → 6</td><td>Heartbeat challenge / echo</td><td>300 ms interval · 3 s link timeout · 1 s reconnect</td></tr><tr><td class="mono">10 → 18</td><td>Hit / acknowledgement</td><td>4 attempts at 80 ms · sequence deduplication</td></tr><tr><td class="mono">16</td><td>Team, alive, game, lights</td><td>Complete snapshot with each heartbeat</td></tr><tr><td class="mono">70–72</td><td>Status, score, kills / deaths</td><td>Periodic reports · stale after 4 s</td></tr><tr><td class="mono">73</td><td>Cumulative kill credit</td><td>Match-scoped counters; repeats cannot add kills</td></tr><tr><td class="mono">74–76</td><td>RX / drops, heap / loop gap, uptime</td><td>Periodic diagnostics</td></tr></tbody></table><h3>Score rules</h3><p>Enemy kill +100 · friendly kill −50 · enemy death −50 · friendly death 0. The victim records credit once; repeated cumulative reports repair missed messages. Scores reset for a new match and survive a gun reboot.</p><p class="callout">AP and HTTP controls require your password. ESP-NOW is unencrypted and MACs can be spoofed. Use this on a trusted local arena network, not as an internet service.</p></div></article>
    </section>
  </main>
</div>
<script type="module">
const colors = ['#d08680','#d4b878','#a8bf83','#83b298','#85b9bb','#88a8d4','#b29cce','#cb9fba'];
const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const gunLabel = id => 'Gun ' + String(id).padStart(2,'0');
const ready = d => !!d.online && d.statusFresh !== false && !!d.front && !!d.back && d.protocol === 4;
const scoreKnown = d => Number.isFinite(d.score) && Number.isInteger(d.kills) && Number.isInteger(d.deaths);
const number = n => Number.isFinite(n) ? n.toLocaleString('en-US') : '—';
const activeMatch = devices => devices.find(d => d.kind === 'gun' && d.online && d.playing && d.match)?.match ?? 0;
const currentScore = (d,match) => d.online && d.scoreFresh && scoreKnown(d) && (!match || d.match === match);
const uptime = n => Number.isFinite(n) ? Math.floor(n/3600).toString().padStart(2,'0') + ':' + Math.floor(n/60%60).toString().padStart(2,'0') + ':' + Math.floor(n%60).toString().padStart(2,'0') : '—';
function rankPlayers(devices,match=activeMatch(devices)) {
  return devices.filter(d => d.kind === 'gun').sort((a,b) => {
    const af = currentScore(a,match), bf = currentScore(b,match);
    if (af !== bf) return af ? -1 : 1;
    if (af) return b.score - a.score || b.kills - a.kills || a.deaths - b.deaths || a.id - b.id;
    return a.id - b.id;
  });
}
function deviceState(d) {
  if (!d.online) return 'Offline';
  if (d.protocol !== 4) return 'Update firmware';
  if (d.statusFresh === false) return 'Status stale';
  if (d.kind === 'target') return d.linked ? 'Linked' : d.paired ? 'Reconnecting' : 'Unpaired';
  if (!ready(d)) return 'Partial link';
  if (!d.playing) return 'Idle';
  return d.alive ? 'Playing' : d.respawns > 0 ? 'Respawning' : 'Out';
}
function confirmed(pending, devices) {
  if (!pending.players.length) return false;
  return pending.players.every(id => {
    const d = devices.find(d => d.kind === 'gun' && d.id === id);
    if (!d || !d.online) return false;
    if (pending.action === 'start') return !!d.playing && d.match === pending.match;
    if (pending.action === 'stop') return !d.playing;
    return !!d.lights === (pending.action === 'lights-on');
  });
}
const messages = {1:'Pair front',2:'Pair accepted',3:'Invite rear',4:'Reconnect',5:'Heartbeat',6:'Heartbeat reply',7:'Probe',8:'Probe reply',10:'Hit',15:'Pair rear',16:'Target state',18:'Hit ack',30:'Game control',40:'Respawns',41:'Base returns',42:'Respawn time',43:'Game duration',44:'Lights',50:'Unpair',60:'Eliminate',73:'Kill credit'};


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

</script>
</body>
</html>
)DASHBOARD";
