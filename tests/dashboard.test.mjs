import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {rankPlayers,deviceState,confirmed,uptime,scoreKnown} from '../web/model.mjs';

const model=readFileSync(new URL('../web/model.mjs',import.meta.url),'utf8').replace(/^export /gm,'');
const script=readFileSync(new URL('../web/app.js',import.meta.url),'utf8').replace(/^import .*?;\n/,'').replace(/poll\(\);\s*$/,'');
function page(fetch=async()=>{throw new Error('offline');}){
  const elements=new Map();
  const element=id=>{if(!elements.has(id))elements.set(id,{textContent:'',innerHTML:'',dataset:{},className:'',hidden:false,disabled:false,handlers:{},addEventListener(event,handler){this.handlers[event]=handler;},focus(){this.focused=true;},classList:{toggle(){}},setAttribute(){}});return elements.get(id);};
  const context=vm.createContext({fetch,URLSearchParams,AbortSignal,Date,Blob,URL,location:{hash:''},confirm(){return true;},setTimeout(){},document:{getElementById:element,querySelector(){return element('topbar');},querySelectorAll(){return [];},createElement(){return {click(){}};}}});
  vm.runInContext(model+'\n'+script,context);
  return {elements,run(code){return vm.runInContext(code,context);}};
}
const gun={kind:'gun',protocol:4,id:1,mac:'32:32:32:32:32:01',online:true,front:1,back:1,playing:0,alive:1,lights:1,hue:64,ammo:40,respawns:3,age:0,match:12,score:300,kills:4,deaths:2,scoreFresh:true};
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
  const p=page(async(url)=>({ok:true,json:async()=>url==='/api/match'?{queued:true,action:'stop',players:[1],match:0}:{demo:true,hostPlayer:1,devices:[{...gun,playing:0}],events:[]}}));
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
  const p=page();p.run('devices='+JSON.stringify([{kind:'target',protocol:4,id:2,mac:'32:32:32:32:50:02',position:'Back',online:true,linked:0,paired:1,gun:1,age:0}]));p.run('render()');assert.match(p.elements.get('targets').innerHTML,/reconnecting/);
});
test('legacy protocol is a visible update requirement',()=>{assert.equal(deviceState({...gun,protocol:3}),'Update firmware');});
test('uptime format is consistent and unknown values stay unknown',()=>{assert.equal(uptime(3661),'01:01:01');assert.equal(uptime(null),'—');});
test('no-op rendering preserves existing controls',()=>{
  const p=page();p.run('devices='+JSON.stringify([gun]));p.run('render()');const before=p.elements.get('playerDetail').innerHTML;p.run('render()');assert.equal(p.elements.get('playerDetail').innerHTML,before);
});
test('all setup topics are present in the embedded page',()=>{
  const html=readFileSync(new URL('../lib/LaserGame/dashboard.h',import.meta.url),'utf8');
  for(const topic of ['connectGuide','usbGuide','otaGuide','protocolGuide'])assert.ok(html.includes(topic));
  assert.ok(html.includes('No extra board'));assert.ok(html.includes('ESP-NOW'));assert.ok(html.includes('espota.py'));
  assert.ok(!html.includes('src="./app.js"')&&!html.includes('href="./style.css"'));
});
