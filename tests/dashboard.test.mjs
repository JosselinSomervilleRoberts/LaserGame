import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1].replace(/poll\(\);\s*$/, '');
function page(fetch = async () => {throw new Error('offline');}) {
  const elements = new Map();
  const context = vm.createContext({fetch, URLSearchParams, AbortSignal, Date,
    setTimeout() {}, confirm() {return true;}, document:{getElementById(id) {
      if (!elements.has(id)) elements.set(id, {textContent:'',innerHTML:'',className:'',disabled:false,addEventListener(){}});
      return elements.get(id);
    }}});
  vm.runInContext(script, context);
  return {context, elements, run(code) {return vm.runInContext(code, context);}};
}
const gun = {kind:'gun',id:1,mac:'32:32:32:32:32:01',online:true,front:1,back:1,playing:0,alive:1,lights:1,hue:64,ammo:40,age:0};
test('empty state is honest and controls are disabled', () => {
  const p = page(); p.run('render()');
  assert.equal(p.elements.get('stopAll').disabled, true);
  assert.match(p.elements.get('players').innerHTML, /No guns online/);
  assert.equal(p.elements.get('gunsCount').textContent, 0);
});
test('ready, partial and offline links are distinct', () => {
  const p = page();
  p.run('feedHealthy = true; devices = ' + JSON.stringify([gun,{...gun,id:2,back:0},{...gun,id:3,online:false}]));
  p.run('render()');
  const cards = p.elements.get('players').innerHTML;
  assert.match(cards, />Ready</); assert.match(cards, />Partial link</); assert.match(cards, />Offline</);
  assert.equal(p.elements.get('gunsCount').textContent, 2);
  assert.equal(p.elements.get('readyCount').textContent, 1);
  assert.match(cards, /data-player="2" data-action="start" disabled/);
});
test('radio strings cannot inject markup', () => {
  const p = page();
  p.run('feedHealthy = true; devices = ' + JSON.stringify([{...gun,mac:'<img src=x onerror=evil()>"'}])); p.run('render()');
  assert.doesNotMatch(p.elements.get('players').innerHTML, /<img/);
  assert.match(p.elements.get('players').innerHTML, /&lt;img/);
});
test('lost gateway immediately invalidates old online state', async () => {
  const p = page(); p.run('feedHealthy = true; devices = ' + JSON.stringify([gun]));
  await p.run('poll()');
  assert.equal(p.elements.get('gunsCount').textContent, 0);
  assert.match(p.elements.get('feed').textContent, /stale/);
  assert.match(p.elements.get('players').innerHTML, />Offline</);
});
test('live API controls use POST, bounded wait and CSRF header', async () => {
  let request;
  const p = page(async (url, options) => {request={url,options};return {ok:true,text:async()=> 'Queued'};});
  assert.equal(await p.run('send(1, "stop")'), 'Queued');
  assert.equal(request.url, '/api/control');
  assert.equal(request.options.method, 'POST');
  assert.equal(request.options.headers['X-LaserGame-Control'], '1');
  assert.equal(String(request.options.body), 'player=1&action=stop');
});
test('targets show presence separately from pairing', () => {
  const p = page();
  p.run('devices = ' + JSON.stringify([{kind:'target',id:2,mac:'32:32:32:32:50:02',position:'Back',online:true,linked:0,paired:1,gun:1,age:0}])); p.run('render()');
  assert.match(p.elements.get('targets').innerHTML, /Online/);
  assert.match(p.elements.get('targets').innerHTML, /reconnecting/);
});
