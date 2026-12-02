import {test} from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import {tmpdir} from 'node:os';
import {RulePresets, defaultPresets, validatePreset} from '../scripts/rule-presets.mjs';
import {createPreviewServer} from '../scripts/preview.mjs';

async function temporary(t) {
  const directory = await fs.mkdtemp(tmpdir() + '/lasergame-presets-');
  t.after(() => fs.rm(directory, {recursive: true, force: true}));
  return {path: directory + '/presets.json', directory};
}
test('Initial editable presets include both modes, quiet audio and unlimited ammo', () => {
  const data = defaultPresets();
  assert.equal(data.presets.length, 4);
  for (const preset of data.presets) {assert.deepEqual(validatePreset(preset), preset);assert.equal(preset.rules.irCorrection,true);assert.equal(preset.rules.unsafeIr,false);}
  assert.equal(data.presets[1].rules.mode, 'lives');
  assert.equal(data.presets[2].rules.disableShootingSound, true);
  assert.equal(data.presets[2].rules.disableKillConfirmationSound, true);
  assert.equal(data.presets[3].rules.ammoUnlimited, true);
});
test('Saved presets are serialized, edited by ID, deleted and do not reseed', async t => {
  const {path} = await temporary(t), store = new RulePresets({path});
  const input = {...defaultPresets().presets[0], id: 'custom', name: 'Evening game'};
  await Promise.all([store.change({action: 'save', preset: input}), store.change({action: 'delete', id: 'last-team'})]);
  await store.change({action: 'save', preset: {...input, name: 'Renamed game', rules: {...input.rules, reloadMs: 1000}}});
  const reopened = await new RulePresets({path}).read();
  assert.equal(reopened.presets.length, 4);
  assert.equal(reopened.presets.find(p => p.id === 'custom').rules.reloadMs, 1000);
  assert.ok(!reopened.presets.some(p => p.id === 'last-team'));
  assert.equal((await fs.stat(path)).mode & 0o777, 0o600);
});
test('Preset validation strips extras and rejects malformed rules, names and IDs', () => {
  const input = {...defaultPresets().presets[0], password: 'excluded', rules: {...defaultPresets().presets[0].rules, password: 'excluded'}};
  assert.ok(!JSON.stringify(validatePreset(input)).includes('excluded'));
  for (const changed of [{id: '../bad'}, {name: ''}, {name: 'a'.repeat(41)}, {name: 'bad\nname'}, {rules: {...input.rules, fireIntervalMs: 79}}, {rules: {...input.rules, disableShootingSound: 1}}]) {
    assert.throws(() => validatePreset({...input, ...changed}), {code: 'PRESETS_INVALID'});
  }
});
test('all IR decoder profiles survive local save/reopen without changing standard presets',async t=>{
  const {path}=await temporary(t),store=new RulePresets({path});
  for(const irDecoder of [0,1,2,3]){
    const base=defaultPresets().presets[irDecoder===3?1:0],rules={...base.rules,irDecoder,...(irDecoder===3?{unsafeIr:true}:{})};
    await store.change({action:'save',preset:{...base,id:'ir-'+irDecoder,rules}});
  }
  const data=await new RulePresets({path}).read();
  for(const irDecoder of [0,1,2,3]){const rules=data.presets.find(p=>p.id==='ir-'+irDecoder).rules;assert.equal(rules.irDecoder??0,irDecoder);if(!irDecoder)assert.equal('irDecoder' in rules,false);}
  assert.deepEqual(data.presets.slice(0,4),defaultPresets().presets);
});
test('Corrupt, duplicate, symlinked and oversized preset files are preserved', async t => {
  const {path, directory} = await temporary(t), store = new RulePresets({path});
  await fs.writeFile(path, 'broken');
  await assert.rejects(store.change({action: 'save', preset: defaultPresets().presets[0]}), {code: 'PRESETS_INVALID'});
  assert.equal(await fs.readFile(path, 'utf8'), 'broken');
  await fs.writeFile(path, JSON.stringify({version: 1, presets: [defaultPresets().presets[0], defaultPresets().presets[0]]}));
  await assert.rejects(store.read(), {code: 'PRESETS_INVALID'});
  const invalidUtf8 = Buffer.from(JSON.stringify(defaultPresets()));
  invalidUtf8[invalidUtf8.indexOf(Buffer.from('Classic'))] = 255;
  await fs.writeFile(path, invalidUtf8);
  await assert.rejects(store.read(), {code: 'PRESETS_INVALID'});
  await fs.writeFile(path, ' '.repeat(128 * 1024 + 1));
  await assert.rejects(store.read(), {code: 'PRESETS_INVALID'});
  const linked = directory + '/linked.json'; await fs.symlink(path, linked);
  await assert.rejects(new RulePresets({path: linked}).read(), {code: 'PRESETS_INVALID'});
});
test('Storage failures are explicit and cannot silently seed or discard existing files', async t => {
  const {directory} = await temporary(t), blocked = directory + '/parent';
  await fs.writeFile(blocked, 'preserve');
  const store = new RulePresets({path: blocked + '/presets.json'});
  await assert.rejects(store.change({action: 'save', preset: defaultPresets().presets[0]}), {code: 'PRESETS_STORAGE_FAILED'});
  assert.equal(await fs.readFile(blocked, 'utf8'), 'preserve');
});
test('Presets obey the count limit, reject missing deletes and recover after invalid requests', async t => {
  const {path} = await temporary(t), store = new RulePresets({path});
  const preset = defaultPresets().presets[0];
  await fs.writeFile(path, JSON.stringify({version: 1, presets: Array.from({length: 50}, (_, id) => ({...preset, id: 'p' + id}))}));
  await assert.rejects(store.change({action: 'save', preset: {...preset, id: 'extra'}}), {code: 'PRESETS_INVALID'});
  await assert.rejects(store.change({action: 'delete', id: 'missing'}), {code: 'PRESETS_INVALID'});
  assert.equal((await store.change({action: 'delete', id: 'p0'})).presets.length, 49);
});
test('Local preset API requires control intent but never opens USB or sends a gun command', async t => {
  const {path} = await temporary(t);
  const server = createPreviewServer({presets: new RulePresets({path}), listPorts: async () => [], openUsb: () => assert.fail('Preset storage must not open USB'), discover: async () => []});
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port + '/api/presets';
  assert.equal((await (await fetch(url)).json()).presets.length, 4);
  const body = JSON.stringify({action: 'save', preset: {...defaultPresets().presets[0], id: 'api', name: 'API preset'}});
  assert.equal((await fetch(url, {method: 'POST', body})).status, 403);
  const response = await fetch(url, {method: 'POST', headers: {'X-LaserGame-Control': '1', 'Content-Type': 'application/json'}, body});
  assert.equal(response.status, 200);
  assert.equal((await response.json()).presets.at(-1).name, 'API preset');
  const malformed = await fetch(url, {method: 'POST', headers: {'X-LaserGame-Control': '1'}, body: '{broken'});
  assert.equal(malformed.status, 400);
  assert.equal((await malformed.json()).error.code, 'PRESETS_INVALID');
  assert.equal((await fetch(url, {method: 'POST', headers: {'X-LaserGame-Control': '1'}, body: 'x'.repeat(2049)})).status, 413);
});
