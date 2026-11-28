export const colors = ['#d08680','#d4b878','#a8bf83','#83b298','#85b9bb','#88a8d4','#b29cce','#cb9fba'];
export const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const gunLabel = id => 'Gun ' + String(id).padStart(2,'0');
export const ready = d => !!d.online && d.statusFresh !== false && !!d.front && !!d.back && d.protocol === 4;
export const scoreKnown = d => Number.isFinite(d.score) && Number.isInteger(d.kills) && Number.isInteger(d.deaths);
export const number = n => Number.isFinite(n) ? n.toLocaleString('en-US') : '—';
export const activeMatch = devices => devices.find(d => d.kind === 'gun' && d.online && d.playing && d.match)?.match ?? 0;
export const currentScore = (d,match) => d.online && d.scoreFresh && scoreKnown(d) && (!match || d.match === match);
export const uptime = n => Number.isFinite(n) ? Math.floor(n/3600).toString().padStart(2,'0') + ':' + Math.floor(n/60%60).toString().padStart(2,'0') + ':' + Math.floor(n%60).toString().padStart(2,'0') : '—';
export function rankPlayers(devices,match=activeMatch(devices)) {
  return devices.filter(d => d.kind === 'gun').sort((a,b) => {
    const af = currentScore(a,match), bf = currentScore(b,match);
    if (af !== bf) return af ? -1 : 1;
    if (af) return b.score - a.score || b.kills - a.kills || a.deaths - b.deaths || a.id - b.id;
    return a.id - b.id;
  });
}
export function deviceState(d) {
  if (!d.online) return 'Offline';
  if (d.protocol !== 4) return 'Update firmware';
  if (d.statusFresh === false) return 'Status stale';
  if (d.kind === 'target') return d.linked ? 'Linked' : d.paired ? 'Reconnecting' : 'Unpaired';
  if (!ready(d)) return 'Partial link';
  if (!d.playing) return 'Idle';
  return d.alive ? 'Playing' : d.respawns > 0 ? 'Respawning' : 'Out';
}
export function confirmed(pending, devices) {
  if (!pending.players.length) return false;
  return pending.players.every(id => {
    const d = devices.find(d => d.kind === 'gun' && d.id === id);
    if (!d || !d.online) return false;
    if (pending.action === 'start') return !!d.playing && d.match === pending.match;
    if (pending.action === 'stop') return !d.playing;
    return !!d.lights === (pending.action === 'lights-on');
  });
}
export const messages = {1:'Pair front',2:'Pair accepted',3:'Invite rear',4:'Reconnect',5:'Heartbeat',6:'Heartbeat reply',7:'Probe',8:'Probe reply',10:'Hit',15:'Pair rear',16:'Target state',18:'Hit ack',30:'Game control',40:'Respawns',41:'Base returns',42:'Respawn time',43:'Game duration',44:'Lights',50:'Unpair',60:'Eliminate',73:'Kill credit'};
