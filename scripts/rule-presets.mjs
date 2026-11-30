import {promises as fs} from 'node:fs';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {DEFAULT_PRESETS} from '../web/arena.mjs';
import {rulesBytes, rulesFromBytes} from '../web/control-wire.mjs';

const MAX_PRESETS = 50, MAX_BYTES = 128 * 1024;
const invalid = message => Object.assign(new Error(message), {code: 'PRESETS_INVALID'});
const storageFailed = () => Object.assign(new Error('Preset storage failed; previous presets are preserved'), {code: 'PRESETS_STORAGE_FAILED'});

export function defaultPresets() {
  return {version: 1, presets: structuredClone(DEFAULT_PRESETS)};
}

export function validatePreset(preset) {
  if (!preset || typeof preset.id !== 'string' || !/^[a-zA-Z0-9_-]{1,48}$/.test(preset.id) ||
      typeof preset.name !== 'string' || !preset.name.trim() || preset.name.length > 40 || /[\x00-\x1f\x7f]/.test(preset.name)) {
    throw invalid('Use a preset name of 1–40 characters');
  }
  let rules;
  // The same bounded rule codec validates local presets and on-device commands.
  // Round-tripping keeps credentials and arbitrary extras out of stored files.
  try { rules = rulesFromBytes(rulesBytes(preset.rules)); }
  catch { throw invalid('Invalid preset rules'); }
  return {id: preset.id, name: preset.name.trim(), rules};
}

export class RulePresets {
  constructor({path = new URL('../.local/presets.json', import.meta.url)} = {}) {
    this.path = path instanceof URL ? fileURLToPath(path) : path;
    this.pending = Promise.resolve();
  }
  async read() {
    let raw;
    try {
      const stat = await fs.lstat(this.path);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_BYTES) throw invalid('Presets must be a bounded regular file');
      const bytes = await fs.readFile(this.path);
      try { raw = new TextDecoder('utf-8', {fatal: true}).decode(bytes); }
      catch { throw invalid('Presets file contains invalid UTF-8'); }
    } catch (error) {
      if (error.code === 'ENOENT') return defaultPresets();
      if (error.code === 'PRESETS_INVALID') throw error;
      throw storageFailed();
    }
    let data;
    try { data = JSON.parse(raw); }
    catch { throw invalid('Presets file is corrupt; preserve it for recovery'); }
    if (data?.version !== 1 || !Array.isArray(data.presets) || data.presets.length > MAX_PRESETS) throw invalid('Invalid presets file');
    const presets = data.presets.map(validatePreset);
    if (new Set(presets.map(preset => preset.id)).size !== presets.length) throw invalid('Duplicate preset IDs');
    return {version: 1, presets};
  }
  change(input) {
    const operation = this.pending.then(async () => {
      if (!input || !['save', 'delete'].includes(input.action)) throw invalid('Unknown preset action');
      const data = await this.read();
      if (input.action === 'save') {
        const preset = validatePreset(input.preset), index = data.presets.findIndex(item => item.id === preset.id);
        if (index < 0) {
          if (data.presets.length >= MAX_PRESETS) throw invalid('At most 50 presets can be saved');
          data.presets.push(preset);
        } else data.presets[index] = preset;
      } else {
        if (typeof input.id !== 'string' || !/^[a-zA-Z0-9_-]{1,48}$/.test(input.id)) throw invalid('Invalid preset ID');
        const index = data.presets.findIndex(item => item.id === input.id);
        if (index < 0) throw invalid('Preset no longer exists');
        data.presets.splice(index, 1);
      }
      const text = JSON.stringify(data);
      if (Buffer.byteLength(text) > MAX_BYTES) throw invalid('Presets exceed 128 KiB');
      const temporary = this.path + '.tmp-' + randomUUID();
      let owned = false;
      try {
        await fs.mkdir(dirname(this.path), {recursive: true});
        const file = await fs.open(temporary, 'wx', 0o600);
        owned = true;
        try { await file.writeFile(text); }
        finally { await file.close(); }
        await fs.rename(temporary, this.path);
      } catch { throw storageFailed(); }
      finally {
        if (owned) await fs.unlink(temporary).catch(() => {});
      }
      return data;
    });
    this.pending = operation.catch(() => {});
    return operation;
  }
}
