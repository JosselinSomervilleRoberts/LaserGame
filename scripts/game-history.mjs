import {promises as fs} from 'node:fs';
import {dirname} from 'node:path';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {validRules} from '../web/control-wire.mjs';
import {validateTimeline} from '../web/timeline.mjs';

const MAX_GAMES = 200, MAX_BYTES = 5 * 1024 * 1024, MAX_RESULT = 65536;
const integer = (value, low, high) => Number.isInteger(value) && value >= low && value <= high;
const optional = (value, low, high) => value === null || integer(value, low, high);
const name = value => typeof value === 'string' && /^[A-Z0-9 _-]{1,7}$/.test(value);
const RULE_FIELDS = ['mode', 'respawnMs', 'reloadMs', 'fireIntervalMs', 'ammoMax', 'lives', 'minutes',
  'lights', 'friendlyFire', 'ammoUnlimited', 'holdToFire', 'disableShootingSound', 'disableKillConfirmationSound', 'irCorrection', 'unsafeIr', 'killFront', 'killBack', 'deathFront', 'deathBack'];
const invalid = message => Object.assign(new Error(message), {code: 'INVALID_HISTORY'});
const requireValue = (condition, message) => { if (!condition) throw invalid(message); };
function iso(value, nullable = false) {
  if (nullable && value === null) return null;
  requireValue(typeof value === 'string' && value.length <= 40 && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value)), 'Invalid history date');
  return new Date(value).toISOString();
}

// Scores and lives determine the outcome. Unknown shot counts affect highlight
// statistics only, never turn a known winner into an invented/incomplete score.
export function resultWinner(players, mode, complete, teamPolicy='zero-is-solo') {
  if (!complete) return null;
  if(!['zero-is-solo','all-teams'].includes(teamPolicy))return null;
  const sides = new Map();
  for (const player of players) {
    if (!integer(player.team, 0, teamPolicy==='all-teams'?15:7)) return null;
    const kind = teamPolicy==='all-teams'||player.team!==0 ? 'team' : 'player';
    const id = kind==='team' ? player.team : player.id;
    const key = `${kind}:${id}`, value = mode === 'score' ? player.score : player.lives;
    if (!Number.isFinite(value)) return null;
    const side = sides.get(key) ?? {kind, id, value: 0};
    side.value += value; sides.set(key, side);
  }
  const ranked = [...sides.values()].sort((a, b) => b.value - a.value);
  if (mode === 'lives') {
    const survivors = ranked.filter(side => side.value > 0);
    return survivors.length === 1 ? {kind: survivors[0].kind, id: survivors[0].id} : null;
  }
  if (!ranked.length || ranked.length > 1 && ranked[0].value === ranked[1].value) return null;
  return {kind: ranked[0].kind, id: ranked[0].id};
}

export function validateResult(input) {
  requireValue(input && [1,2,3].includes(input.version) && input.demo === false && typeof input.id === 'string' &&
    /^[a-zA-Z0-9:_-]{1,96}$/.test(input.id) && integer(input.match, 1, 65535) && ['score', 'lives'].includes(input.mode), 'Invalid history identity');
  const expanded=input.version===3,teamPolicy=input.version>=2?'all-teams':'zero-is-solo';
  const playersMax=expanded?15:9,teamsMax=expanded?16:8;
  requireValue(input.version>=2?input.teamPolicy==='all-teams':input.teamPolicy===undefined||input.teamPolicy==='zero-is-solo','Invalid history team policy');
  // Early 4.2 drafts used the same zero/reserved bit before hold-to-fire was
  // exposed. Absence in that local record means false, not an invented setting.
  const rules=input.rules&&{...input.rules,holdToFire:input.rules.holdToFire??false,
    disableShootingSound:input.rules.disableShootingSound??false,disableKillConfirmationSound:input.rules.disableKillConfirmationSound??false,irCorrection:input.rules.irCorrection??false,unsafeIr:input.rules.unsafeIr??false};
  requireValue(validRules(rules) && rules.mode === input.mode, 'Invalid result rules');
  requireValue(typeof input.outcomeComplete === 'boolean' && typeof input.statsComplete === 'boolean', 'Invalid result completeness');
  requireValue(Array.isArray(input.teams) && input.teams.length === teamsMax, 'Invalid result teams');
  const teams = input.teams.map((team, id) => {
    requireValue(team?.id === id && name(team.name) && /^#[0-9a-f]{6}$/.test(team.color) && typeof team.lightsOff === 'boolean', 'Invalid result team');
    return {id, name: team.name, color: team.color, lightsOff: team.lightsOff};
  });
  requireValue(Array.isArray(input.players) && input.players.length >= 1 && input.players.length <= playersMax, 'Invalid participant list');
  const seen = new Set();
  const players = input.players.map(player => {
    requireValue(player && integer(player.id, 1, playersMax) && !seen.has(player.id) && name(player.name) &&
      (player.team === null || integer(player.team, 0, teamsMax-1)), 'Invalid result player');
    requireValue(optional(player.score, -2147483648, 2147483647) && optional(player.kills, 0, 65535) && optional(player.deaths, 0, 65535) &&
      optional(player.shots, 0, 0xffffffff) && optional(player.lives, 0, 255) &&
      (player.alive === null || typeof player.alive === 'boolean') && (player.enabled === null || typeof player.enabled === 'boolean'), 'Invalid result measurements');
    seen.add(player.id);
    return {id: player.id, name: player.name, team: player.team, score: player.score, kills: player.kills,
      deaths: player.deaths, shots: player.shots, lives: player.lives, alive: player.alive, enabled: player.enabled};
  }).sort((a, b) => a.id - b.id);
  requireValue(!input.outcomeComplete || players.every(p => p.team !== null && (input.mode === 'score' ? p.score !== null : p.lives !== null)), 'Incomplete outcome cannot claim complete');
  requireValue(!input.statsComplete || players.every(p => p.kills !== null && p.deaths !== null && p.shots !== null), 'Incomplete statistics cannot claim complete');
  const winner = resultWinner(players, input.mode, input.outcomeComplete,teamPolicy);
  requireValue(winner === null ? input.winner === null : input.winner?.kind === winner.kind && input.winner?.id === winner.id, 'Winner is inconsistent with the recorded outcome');
  const startedAt = iso(input.startedAt, true), endedAt = iso(input.endedAt);
  requireValue(!startedAt || Date.parse(endedAt) >= Date.parse(startedAt), 'Result ends before its start');
  let timeline;
  if(input.timeline!==undefined&&input.timeline!==null){try{timeline=validateTimeline(input.timeline,players.map(p=>p.id),endedAt,playersMax);}catch{throw invalid('Invalid match timeline');}}
  // Construct only approved fields. Credentials or arbitrary client extras are
  // never carried into a stored result or export.
  return {version: input.version,...(input.version>=2?{teamPolicy}:{}), id: input.id, match: input.match, mode: input.mode, demo: false,
    startedAt, endedAt, outcomeComplete: input.outcomeComplete, statsComplete: input.statsComplete,
    rules: Object.fromEntries(RULE_FIELDS.map(key => [key, rules[key]])), teams, players, winner,
    ...(timeline?{timeline}:{})};
}

export class GameHistory {
  constructor({path = new URL('../.local/games.json', import.meta.url)} = {}) { this.path = path; this.pending = Promise.resolve(); }
  async read() {
    let text;
    try {
      const info = await fs.lstat(this.path);
      if (!info.isFile() || info.isSymbolicLink() || info.size > MAX_BYTES) throw invalid('History file is not a bounded regular file');
      text = await fs.readFile(this.path, 'utf8');
    } catch (error) { if (error.code === 'ENOENT') return {version: 1, games: []}; throw error; }
    let data; try { data = JSON.parse(text); } catch { throw invalid('History file is corrupt; preserve it for recovery'); }
    requireValue(data.version === 1 && Array.isArray(data.games) && data.games.length <= MAX_GAMES, 'Invalid history file');
    const games = data.games.map(validateResult);
    requireValue(new Set(games.map(game => game.id)).size === games.length, 'Duplicate game IDs in history');
    return {version: 1, games};
  }
  append(input) {
    const operation = this.pending.then(async () => {
      requireValue(Buffer.byteLength(JSON.stringify(input)) <= MAX_RESULT, 'Result exceeded 64 KiB');
      const next = validateResult(input), data = await this.read();
      const index = data.games.findIndex(game => game.id === next.id);
      if (index >= 0) {
        const previous = data.games[index];
        requireValue(previous.version===next.version && previous.teamPolicy===next.teamPolicy && previous.match === next.match && previous.mode === next.mode &&
          previous.players.map(p => p.id).join() === next.players.map(p => p.id).join(), 'Game ID was reused for another match');
        requireValue(!previous.statsComplete || next.statsComplete, 'Complete statistics cannot regress');
        if (previous.outcomeComplete && (!next.outcomeComplete || JSON.stringify(previous.winner) !== JSON.stringify(next.winner))) throw invalid('A complete outcome cannot regress');
        const players=previous.players.map(player=>{
          const incoming=next.players.find(candidate=>candidate.id===player.id),merged={...player};
          for(const key of ['team','score','kills','deaths','shots','lives','alive','enabled'])if(merged[key]===null&&incoming[key]!==null)merged[key]=incoming[key];
          return merged;
        });
        const outcomeComplete=previous.outcomeComplete||next.outcomeComplete;
        const statsComplete=previous.statsComplete||next.statsComplete;
        // Terminal identity/profile/date and known measurements are immutable.
        // A later report may only fill nulls, then recompute that frozen outcome.
        const enriched=validateResult({...previous,...(!previous.timeline&&next.timeline?{timeline:next.timeline}:{}),players,outcomeComplete,statsComplete,
          winner:resultWinner(players,previous.mode,outcomeComplete,previous.teamPolicy??'zero-is-solo')});
        if(JSON.stringify(enriched)===JSON.stringify(previous))return {saved:false,game:previous};
        data.games[index] = enriched;
      } else data.games.unshift(next);
      data.games.sort((a, b) => Date.parse(b.endedAt) - Date.parse(a.endedAt));
      data.games = data.games.slice(0, MAX_GAMES);
      let text = JSON.stringify(data);
      while (Buffer.byteLength(text) > MAX_BYTES && data.games.length > 1) { data.games.pop(); text = JSON.stringify(data); }
      const path = this.path instanceof URL ? fileURLToPath(this.path) : this.path;
      await fs.mkdir(dirname(path), {recursive: true});
      const temporary = path + '.tmp-' + randomUUID();
      await fs.writeFile(temporary, text, {flag: 'wx', mode: 0o600});
      await fs.rename(temporary, path);
      return {saved: true, game: data.games.find(game=>game.id===next.id)};
    });
    this.pending = operation.catch(() => {});
    return operation;
  }
}
