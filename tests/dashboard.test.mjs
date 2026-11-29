import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {rankPlayers,deviceState,confirmed,uptime,scoreKnown,playerRoster,playerSignals,canReturnToBase,equipmentLamp,targetAssociated,playerKit,unpairedTargets} from '../web/model.mjs';

const model=readFileSync(new URL('../web/model.mjs',import.meta.url),'utf8').replace(/^export /gm,'');
const demoScript=readFileSync(new URL('../web/demo.mjs',import.meta.url),'utf8').replace(/^export /gm,'');
const updatesScript=readFileSync(new URL('../web/updates.mjs',import.meta.url),'utf8').replace(/^export /gm,'');
const script=readFileSync(new URL('../web/app.js',import.meta.url),'utf8').replace(/^import .*?;\n/gm,'').replace(/poll\(\);\s*$/,'');
function page(fetch=async()=>{throw new Error('offline');},android=false,clock=Date){
  const elements=new Map();
  const element=id=>{if(!elements.has(id))elements.set(id,{textContent:'',innerHTML:'',dataset:{},style:{},className:'',hidden:false,disabled:false,handlers:{},showModal(){this.open=true;},close(){this.open=false;},addEventListener(event,handler){this.handlers[event]=handler;},focus(){this.focused=true;},classList:{toggle(){}},setAttribute(){}});return elements.get(id);};
  const context=vm.createContext({fetch,isAndroid:android,URLSearchParams,AbortSignal,AbortController,Date:clock,Blob,URL,structuredClone,clearTimeout(){},location:{hash:''},confirm(){return true;},setTimeout(){},document:{getElementById:element,querySelector(){return element('topbar');},querySelectorAll(){return [];},createElement(){return {click(){}};}}});
  vm.runInContext(model+'\n'+demoScript+'\n'+updatesScript+'\n'+script,context);
  return {elements,run(code){return vm.runInContext(code,context);}};
}
const gun={kind:'gun',protocol:5,id:1,mac:'32:32:32:32:32:01',online:true,front:1,back:1,playing:0,alive:1,lights:1,hue:64,ammo:40,respawns:3,age:0,match:12,score:300,kills:4,deaths:2,scoreFresh:true};
const outGun={...gun,playing:1,alive:0,respawns:0,remainingMs:60000,usedBaseReturns:0,rules:{respawns:3,returns:2}};
test('base return requires a ready eliminated player with a known allowance and clock',()=>{
  assert.equal(canReturnToBase(outGun),true);
  for(const change of [{online:false},{statusFresh:false},{front:0},{back:0},{protocol:4},{playing:0},{alive:1},{respawns:1},{usedBaseReturns:null},{usedBaseReturns:2},{usedBaseReturns:-1},{rules:null},{rules:{returns:256}},{remainingMs:null},{match:0}])assert.equal(canReturnToBase({...outGun,...change}),false);
});
test('base-return confirmation requires exact counter advancement in the same round',()=>{
  const request={players:[1],action:'base-return',match:12,previousReturns:0};
  assert.equal(confirmed(request,[{...outGun,alive:1,usedBaseReturns:1}]),true);
  for(const change of [{alive:0},{match:13},{usedBaseReturns:0},{usedBaseReturns:2},{statusFresh:false}])assert.equal(confirmed(request,[{...outGun,alive:1,usedBaseReturns:1,...change}]),false);
  assert.equal(confirmed({...request,previousReturns:undefined},[{...outGun,alive:1,usedBaseReturns:1}]),false);
});
test('only eliminated players get the base-return button; unknown counts disable it',()=>{
  const p=page();p.run('feedHealthy=true;devices='+JSON.stringify([outGun])+';render()');
  let button=p.elements.get('playerDetail').innerHTML.match(/data-action="base-return"([^>]*)>/);assert.ok(button);assert.ok(!button[1].includes('disabled'));
  p.run('devices='+JSON.stringify([{...outGun,usedBaseReturns:null}])+';render()');button=p.elements.get('playerDetail').innerHTML.match(/data-action="base-return"([^>]*)>/);assert.ok(button[1].includes('disabled'));
  p.run('devices='+JSON.stringify([gun])+';render()');assert.ok(!p.elements.get('playerDetail').innerHTML.includes('data-action="base-return"'));
});
test('demo base return is local and preserves the round clock and score',async()=>{
  let calls=0;const p=page(async()=>{calls++;assert.fail('must not access hardware');});
  p.run('dataMode="demo";devices=demo.snapshot().devices;feedHealthy=true;selected=3');
  const before=p.run('demo.snapshot().devices.find(d=>d.kind==="gun"&&d.id===3)');
  await p.run('control("base-return",3)');
  const after=p.run('demo.snapshot().devices.find(d=>d.kind==="gun"&&d.id===3)');
  assert.equal(after.alive,1);assert.equal(after.respawns,3);assert.equal(after.usedBaseReturns,before.usedBaseReturns+1);
  assert.equal(after.score,before.score);assert.equal(after.match,before.match);assert.equal(after.remainingMs,before.remainingMs);assert.equal(calls,0);
  await p.run('poll()');assert.equal(p.elements.get('notice').textContent,'Demo state updated');
});
test('every static dashboard hook exists in its HTML',()=>{
  const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
  const hooks=[...readFileSync(new URL('../web/app.js',import.meta.url),'utf8').matchAll(/byId\(['"]([^'"]+)['"]\)/g)].map(match=>match[1]);
  for(const hook of new Set(hooks))assert.ok(html.includes('id="'+hook+'"'),hook+' must exist');
});
test('friendly-fire choice uses the selected player report',()=>{
  const p=page();p.run('feedHealthy=true;devices='+JSON.stringify([{...gun,friendlyFire:false},{...gun,id:2,friendlyFire:true}]));
  p.run('openSettings(1)');assert.equal(p.elements.get('friendlyFire').checked,false);
  p.run('openSettings(2)');assert.equal(p.elements.get('friendlyFire').checked,true);
});
test('pending game/update operations cannot open rule settings',()=>{
  const p=page();p.run('feedHealthy=true;devices='+JSON.stringify([gun])+';pending={action:"start"}');p.run('openSettings(1)');assert.notEqual(p.elements.get('settingsDialog')?.open,true);
});
test('demo team configuration is local and survives polling',async()=>{
  let calls=0;const p=page(async()=>{calls++;assert.fail('must not access hardware');});
  p.run('dataMode="demo";demo.control("stop");devices=demo.snapshot().devices;feedHealthy=true;openSettings(1)');
  p.run('byId("colorChoice").value=16;byId("teamChoice").value=3;byId("friendlyFire").checked=false');
  await p.run('saveSettings({preventDefault(){}})');
  const report=p.run('demo.snapshot().devices.find(d=>d.kind==="gun"&&d.id===1)');assert.equal(report.hue,16);assert.equal(report.team,3);assert.equal(report.friendlyFire,false);assert.equal(calls,0);
});
test('empty state has unknown score, not a made-up zero',()=>{
  const p=page();p.run('render()');assert.match(p.elements.get('players').innerHTML,/No gun reports/);assert.equal(p.elements.get('matchButton').disabled,true);assert.equal(p.elements.get('killCount').textContent,'—');
});
test('ready, partial and offline devices remain distinct',()=>{
  const p=page();p.run('feedHealthy=true; devices='+JSON.stringify([gun,{...gun,id:2,back:0},{...gun,id:3,online:false,scoreFresh:false}]));p.run('render()');
  assert.match(p.elements.get('players').innerHTML,/Partial link/);assert.match(p.elements.get('players').innerHTML,/Offline/);
  assert.equal(p.elements.get('gunsCount').textContent,2);assert.equal(p.elements.get('readyCount').textContent,1);
});
test('leaderboard uses score, then kills, then deaths; stale players are last',()=>{
  const order=rankPlayers([{...gun,id:1,score:50},{...gun,id:2,score:500},{...gun,id:3,score:900,online:false},{...gun,id:4,score:500,kills:5}]);
  assert.deepEqual(order.map(d=>d.id),[4,2,1,3]);
});
test('unknown score never sorts as zero or appears as zero',()=>{
  assert.equal(scoreKnown({...gun,score:null}),false);
  const p=page();p.run('devices='+JSON.stringify([{...gun,score:null,kills:null,deaths:null,scoreFresh:false}]));p.run('render()');
  assert.match(p.elements.get('players').innerHTML,/No score report/);assert.match(p.elements.get('playerDetail').innerHTML,/— \/ —/);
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
test('controls use POST, finite timeout, CSRF header and JSON acknowledgement',async()=>{
  let request;const p=page(async(url,options)=>{request={url,options};return {ok:true,json:async()=>({queued:true,match:12})};});
  await p.run('send(1,"start")');assert.equal(request.url,'/api/control');assert.equal(request.options.method,'POST');assert.equal(request.options.headers['X-LaserGame-Control'],'1');assert.equal(String(request.options.body),'player=1&action=start');
});
test('queued is not confirmed until matching reported state arrives',()=>{
  const pending={players:[1],action:'start',match:12};
  assert.equal(confirmed(pending,[gun]),false);
  assert.equal(confirmed(pending,[{...gun,playing:1,match:13}]),false);
  assert.equal(confirmed(pending,[{...gun,playing:1}]),true);
  assert.equal(confirmed({players:[1],action:'lights-off'},[gun]),false);
  assert.equal(confirmed({players:[1],action:'lights-off'},[{...gun,lights:0}]),true);
});
test('match confirmation is nonblocking and waits for reported equipment state',async()=>{
  const p=page(async(url)=>({ok:true,json:async()=>url==='/api/match'?{queued:true,action:'stop',players:[1],match:0}:{demo:false,hostPlayer:1,devices:[{...gun,playing:0}],events:[]}}));
  p.run('feedHealthy=true;devices='+JSON.stringify([{...gun,playing:1}]));p.run('render()');
  await p.elements.get('matchButton').handlers.click();
  assert.equal(p.elements.get('stopConfirm').hidden,false);
  await p.elements.get('confirmStop').handlers.click();
  assert.equal(p.elements.get('stopConfirm').hidden,true);
  assert.match(p.elements.get('notice').textContent,/Queued/);
  await p.run('poll()');
  assert.equal(p.elements.get('notice').textContent,'Confirmed by device reports');
});
test('stale target pairing is not reported as linked',()=>{
  assert.equal(deviceState({kind:'target',online:false,linked:1}),'Offline');
  const p=page();p.run('devices='+JSON.stringify([{kind:'target',protocol:5,id:2,mac:'32:32:32:32:50:02',position:'Back',online:true,linked:0,paired:1,gun:1,age:0}]));p.run('render()');assert.match(p.elements.get('targets').innerHTML,/Unpaired/);assert.match(p.elements.get('unpairedTargetOverview').innerHTML,/Target 2/);
});
test('legacy protocol is a visible update requirement',()=>{assert.equal(deviceState({...gun,protocol:3}),'Update firmware');});
test('uptime format is consistent and unknown values stay unknown',()=>{assert.equal(uptime(3661),'01:01:01');assert.equal(uptime(null),'—');});
test('player detail omits unknown last-seen ages and keeps known zero/offline ages',()=>{
  const p=page();p.run('selected=9;render()');
  assert.match(p.elements.get('playerDetail').innerHTML,/Not seen<\/span>/);
  assert.doesNotMatch(p.elements.get('playerDetail').innerHTML,/last seen/);
  for(const age of [null,undefined]){
    p.run('selected=1;devices='+JSON.stringify([{...gun,age}])+';render()');
    assert.doesNotMatch(p.elements.get('playerDetail').innerHTML,/last seen/);
  }
  p.run('devices='+JSON.stringify([gun])+';render()');
  assert.match(p.elements.get('playerDetail').innerHTML,/last seen 0s ago/);
  p.run('devices='+JSON.stringify([{...gun,online:false,age:8}])+';render()');
  assert.match(p.elements.get('playerDetail').innerHTML,/Offline · last seen 8s ago/);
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
test('all nine player slots have three independent signals',()=>{
  const roster=playerRoster([gun]);
  assert.equal(roster.length,9);assert.equal(roster[8].seen,false);
  assert.deepEqual(playerSignals(roster[0],[]).map(s=>s.state),['on','on','on']);
  assert.deepEqual(playerSignals(roster[8],[]).map(s=>s.state),['off','off','off']);
  const states=playerSignals({...gun,seen:true},[{kind:'target',protocol:5,id:2,finalized:true,gun:1,position:'Front',online:false,age:8},{kind:'target',protocol:5,id:3,finalized:true,gun:1,position:'Back',online:true,linked:false,age:0}]);
  assert.deepEqual(states.map(s=>s.state),['on','off','warn']);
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
  const p=page();p.run('connectionType="usb"');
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
  assert.equal(data.password,'');assert.ok(!('ssid' in data));assert.ok(!('hostPlayer' in data));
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
  const p=page(async()=>({ok:true,json:async()=>({demo:false,hostPlayer:1,origin:'http://192.168.1.14',devices:[gun]})}),true);
  await p.run('poll()');assert.equal(p.elements.get('hostAddress').textContent,'192.168.1.14');
});
test('update selection waits for current Main control readiness',()=>{
  const p=page();p.run('feedHealthy=true;devices='+JSON.stringify([{...gun,updateReady:true,sharedUpdateReady:true,controlReady:false}])+';requestUpdate()');
  assert.match(p.elements.get('updateDeviceChoices').innerHTML,/Syncing Main/);
  assert.match(p.elements.get('updateDeviceChoices').innerHTML,/disabled/);
  assert.equal(p.elements.get('prepareUpdates').disabled,true);
});
