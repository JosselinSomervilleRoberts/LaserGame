// Versioned compact monitoring. Unknown state remains unknown; read-only legacy frames stay valid.
import * as controls from '../web/control-wire.mjs';
export const MONITOR_MIME = 'application/vnd.lasergame.monitor';
export const MONITOR_HEADER_BYTES = 136, MONITOR_DEVICE_BYTES = 56, MONITOR_EVENT_BYTES = 21;
export const MONITOR_MAX_BYTES = 3050, MONITOR_V2_MAX_BYTES = 4062, MONITOR_V3_MAX_BYTES = 4994,
             MONITOR_V4_MAX_BYTES = 4998, MONITOR_V5_MAX_BYTES = 5910;
export class MonitorWireError extends Error {
  constructor(message) {
    super(message);
    this.code = 'INVALID_RESPONSE';
  }
}
const check = (condition, message) => {
  if (!condition) throw new MonitorWireError(message);
};
const crc32 = bytes => {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (~crc) >>> 0;
};
function rules42(bytes) {
  // Monitoring and Apply must interpret the same 32-byte rules, including the
  // 4.9 decoder byte. Keep monitor failures in the existing response error type.
  try { return controls.rulesFromBytes(bytes); }
  catch { throw new MonitorWireError('Invalid game rules in monitor'); }
}
export function decodeMonitor(value) {
  const bytes = value instanceof ArrayBuffer ? new Uint8Array(value) : value;
  check(
      bytes instanceof Uint8Array && bytes.length >= 136 && bytes.length <= MONITOR_V5_MAX_BYTES,
      'Invalid monitor frame size');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length), u8 = at => v.getUint8(at),
        u16 = at => v.getUint16(at, true), u32 = at => v.getUint32(at, true),
        i32 = at => v.getInt32(at, true);
  const mac = (at, upper = false) =>
      Array.from(bytes.subarray(at, at + 6), byte => byte.toString(16).padStart(2, '0'))
          .join(':')[upper ? 'toUpperCase' : 'toLowerCase']();
  const ip = at => Array.from(bytes.subarray(at, at + 4)).join('.');
  check(
      u8(0) === 76 && u8(1) === 71 && u8(2) === 77 && u8(3) >= 1 && u8(3) <= 5,
      'Wrong monitor magic/version');
  const version = u8(3), modern = version >= 2, latest = version >= 3, current = version >= 4, expanded=version===5,powerAware=expanded&&u16(14)>=410,toolsAware=expanded&&u16(14)>=411,
        players=expanded?15:9,teamsCount=expanded?16:8,maskLimit=expanded?32767:511,
        header = current ? 168 : latest ? 164 : 136,
        record = latest ? 96 :
      modern            ? 76 :
                          56,
        profileSize = expanded ? 392 : latest ? 248 :
      modern                 ? 212 :
                               0;
  check(
      bytes.length >= header &&
          bytes.length <= (expanded ? 5910 : current ? 4998 : latest     ? 4994 :
                               modern ? 4062 :
                                        3050),
      'Invalid versioned monitor size');
  if (latest) check(u32(bytes.length - 4) === crc32(bytes.subarray(0, -4)), 'Invalid monitor CRC');
  const count = u8(6), events = u8(7), relayLen = u8(124), cacheLen = u8(125),
        homeLen = latest ? u8(149) : 0, apLen = latest ? u8(150) : 0, flags = u16(12),
        cacheFlags = u8(116);
  check(
      count <= (expanded?48:40) && events <= 20 && relayLen <= 127 && cacheLen <= 127 && homeLen <= 32 &&
          apLen <= 32,
      'Invalid monitor counts');
  check(
      u16(4) === bytes.length && u16(126) === profileSize &&
          bytes.length ===
              header + count * record + events * 21 + relayLen + cacheLen + homeLen + apLen +
                  profileSize + (latest ? 4 : 0),
      'Monitor record lengths do not match');
  check(
      !(flags & ~15) && !(cacheFlags & ~3) && !u8(95) && (modern ? u16(134) <= 255 : !u16(134)),
      'Nonzero reserved monitor bits');
  check(
      u8(8) >= 1 && u8(8) <= players && u8(9) >= 1 && u8(9) <= players && u8(10) >= 1 && u8(10) <= 13 &&
          u8(11) === 5 && u32(16) !== 0 &&
          u16(14) >= (expanded ? 408 : current ? 403 : latest     ? 402 :
                          modern ? 401 :
                                   400) &&
          u8(23) <= 3,
      'Invalid monitor identity/protocol');
  check(
      u8(94) <= 5 && u32(24) <= 0xffffff && u32(96) <= 0xffffff && u32(120) <= 0xffffff &&
          u32(100) <= u32(104) && u32(108) <= u32(112),
      'Invalid monitor progress/token');
  const updateKind = u8(117), updateId = u8(118), updateState = u8(119), updateToken = u32(120);
  check(
      updateToken ?
          ((updateKind === 1 || updateKind === 2) && updateId >= 1 &&
           updateId <= (updateKind === 1 ? players : 254) && updateState >= 1 && updateState <= 5) :
          !updateKind && !updateId && !updateState,
      'Invalid maintenance state');
  const text = (at, length) => {
    try {
      return new TextDecoder('utf-8', {fatal: true, ignoreBOM: true})
          .decode(bytes.subarray(at, at + length));
    } catch {
      throw new MonitorWireError('Malformed UTF-8 monitor text');
    }
  };
  const strings = header + count * record + events * 21, ssidAt = strings + relayLen + cacheLen,
        profileAt = ssidAt + homeLen + apLen;
  const firmware = u16(14), data = {
    apiVersion: 1,
    compactMonitor: true,
    firmware: Math.floor(firmware / 100) + '.' + firmware % 100,
    radioIdentity: {transportRole: u8(23), station: mac(128, true), ap: mac(88, true)},
    httpEnabled: !!(flags & 4),
    httpRequests: u32(72),
    httpReplies: u32(76),
    mainReady: !!(flags & 1),
    lastFlashToken: u32(24),
    mainPlayer: u8(9),
    mainTerm: u32(16),
    channel: u8(10),
    home: {connected: !!(flags & 2), ip: ip(80)},
    authMode: 'wifi',
    usbApiVersion: 1,
    ap: {ip: ip(84), dhcp: !!(flags & 8), clients: u8(22)},
    demo: false,
    hostPlayer: u8(8),
    page: 0,
    pages: 1,
    protocol: 5,
    relay: {
      token: u32(96),
      state: u8(94),
      sent: u32(100),
      bytes: u32(104),
      error: text(strings, relayLen)
    },
    cache: {
      receiving: !!(cacheFlags & 1),
      initializing: !!(cacheFlags & 2),
      error: text(strings + relayLen, cacheLen),
      received: u32(108),
      total: u32(112)
    },
    match: u16(20),
    uptime: u32(28),
    heap: u32(32),
    rx: u32(36),
    queued: u32(40),
    delivered: u32(44),
    sendErrors: u32(48),
    deliveryErrors: u32(52),
    malformed: u32(56),
    overflow: u32(60),
    serviceGap: u32(64),
    registryDrops: u32(68),
    devices: [],
    events: [],
    update: null,
    setup: {known:false,busy:null,failed:null,errorCode:null,mask:null,requestId:null},
    ...(!latest ? {meta:{teamPolicy:'zero-is-solo'}} : {})
  };
  if (modern) {
    const names = [], teams = [];
    try {
      for (let i = 0; i < players; i++)
        names.push(controls.readNameField(bytes.slice(profileAt + i * 8, profileAt + i * 8 + 8)));
      for (let id = 0; id < teamsCount; id++) {
        const at = profileAt + players*8 + id * 12;
        check(latest ? !(u8(at + 11) & ~1) : !u8(at + 11), 'Invalid team flags');
        teams.push({
          id,
          name: controls.readNameField(bytes.slice(at, at + 8)),
          color: '#' +
              Array.from(bytes.slice(at + 8, at + 11), byte => byte.toString(16).padStart(2, '0'))
                  .join(''),
          ...(latest ? {lightsOff: !!(u8(at + 11) & 1)} : {})
        });
      }
      const rulesAt=players*8+teamsCount*12,revAt = profileAt + (latest ? rulesAt+64 : 200),
            revisions = {names: u32(revAt), teams: u32(revAt + 4), rules: u32(revAt + 8)};
      if (latest) revisions.defaults = u32(revAt + 12);
      check(Object.values(revisions).every(value => value !== 0), 'Invalid profile revisions');
      const legacyRules = controls.rulesFromBytes41 ?? controls.rulesFromBytes;
      const rules = latest ? rules42(bytes.slice(profileAt + rulesAt, profileAt + rulesAt+32)) :
                             legacyRules(bytes.slice(profileAt + 168, profileAt + 200));
      data.arena = {
        names,
        teams,
        teamPolicy:'zero-is-solo',
        rules,
        ...(latest ? {defaults: rules42(bytes.slice(profileAt + rulesAt+32, profileAt + rulesAt+64))} : {}),
        revisions
      };
      data.controlVersion = expanded ? 4 : current ? 3 : latest ? 2 : 1;
      data.clockEpoch = u16(134);
    } catch (error) {
      throw new MonitorWireError(error.message);
    }
  }
  if (latest) {
    const adminFlags = u16(140), descriptor = u8(143), known = !!(descriptor & 1),
          adminKnown = !!(adminFlags & 2), revision = u32(136), low = u32(152), high = u32(156),
          mask = u16(160);
    check(
        !(adminFlags & ~3) && !(descriptor & ~3) && (!(descriptor & 2) || known) && u8(142) <= 1 &&
            u8(148) === (expanded?4:current ? 3 : 2) && (current || !u8(151) && !u16(162)) && mask <= maskLimit && revision <= 0xffffff &&
            (!adminKnown || revision !== 0) &&
            (known ? ((high >>> 24) >= 1 && (high >>> 24) <= players && (low & 0xffffff) !== 0 &&
                      (((high & 0xffffff) * 256) + (low >>> 24)) !== 0 && mask !== 0) :
                     low === 0 && high === 0 && mask === 0) &&
            (data.home.connected || homeLen === 0) && u32(144) === data.arena.revisions.rules,
        'Invalid game descriptor/administration');
    const policy=current?u8(151):0;
    check(known||!(policy&2),'Unknown descriptor policy');
    if(current){
      const setupKnown=!!(policy&4),busy=!!(policy&8),failed=!!(policy&16),error=policy>>>5,pending=u16(162),requestId=u32(164);
      check(pending<=maskLimit&&error<=6&&!(busy&&failed)&&
        (setupKnown ? (busy ? error===0&&pending>0&&requestId>0 : failed ? error>0&&pending>0&&requestId>0 : error===0&&pending===0) : !(policy&248)&&pending===0&&requestId===0),'Invalid setup state');
      data.setup={known:setupKnown,busy:setupKnown?busy:null,failed:setupKnown?failed:null,errorCode:setupKnown?error:null,mask:setupKnown?pending:null,requestId:setupKnown?requestId:null};
    }
    data.arena.teamPolicy=policy&1?'all-teams':'zero-is-solo';
    data.meta = {
      descriptorKnown: known,
      gameId: known ? high.toString(16).padStart(8, '0') + low.toString(16).padStart(8, '0') : null,
      gameEnded: known ? !!(descriptor & 2) : null,
      participantMask: known ? mask : null,
      mode: known ? (u8(142) ? 'lives' : 'score') : null,
      rulesRevision: u32(144),
      teamPolicy:current&&!known?null:policy&2?'all-teams':'zero-is-solo'
    };
    data.globalAdmin = {
      known: adminKnown,
      revision: adminKnown ? revision : null,
      paused: adminKnown ? !!(adminFlags & 1) : null
    };
    data.home.ssid = homeLen ? text(ssidAt, homeLen) : null;
    data.ap.ssid = apLen ? text(ssidAt + homeLen, apLen) : null;
  }
  const seen = new Set();
  for (let index = 0; index < count; index++) {
    const at = header + index * record, kind = u8(at), id = u8(at + 1), bits = u16(at + 4),
          status = u32(at + 16), known = !!(bits & 0x4000), fresh = !!(bits & 2);
    check(
        (kind === 1 || kind === 2) && id >= 1 && id <= (kind === 1 ? players : 254) &&
            !seen.has(kind + ':' + id),
        'Invalid/duplicate monitor device');
    seen.add(kind + ':' + id);
    check(
        (expanded?u8(at+3)<=(toolsAware?31:powerAware?7:1):!u8(at+3)) && !u8(at + 11) && (latest || !(bits & 0x8000)) && (!fresh || known) &&
            (!(bits & 64) || (bits & 32)) && (!(bits & 512) || (bits & 256)),
        'Invalid device flags');
    if (known)
      check(
          kind === 1 ?
              ((status >>> (expanded?17:16)) & (expanded?127:255)) <= (modern ? 99 : 50) :
              (toolsAware?(!(status&32768)?!(status>>>24):(status>>>24)%16===0)&&(!(status&16384)||!!(status&8192)):!(status & (powerAware?0xff00e000:0xff00f000))) && (status & 255) % (expanded?16:32) === 0 && ((status >>> 16) & 255) <= players,
          'Invalid telemetry');
    const d = {
      mac: '32:32:32:32:' + (kind === 1 ? '32' : '50') + ':' + id.toString(16).padStart(2, '0'),
      kind: kind === 1 ? 'gun' : 'target',
      id,
      online: !!(bits & 1),
      age: known ? u32(at + 12) / 1000 : null,
      hue: status & 255,
      protocol: u8(at + 2),
      match: u16(at + 8),
      statusFresh: fresh,
      updateReady: !!(bits & 2048),
      sharedUpdateReady: !!(bits & 4096),
      controlReady: !!(bits & 1024),
      firmwareCode: u16(at + 6),
      uptime: bits & 16 ? u32(at + 20) : null,
      rx: bits & 4 ? u32(at + 24) : null,
      drops: bits & 4 ? u32(at + 28) : null,
      heap: bits & 8 ? u32(at + 32) : null,
      gap: bits & 8 ? u32(at + 36) : null
    };
    if(expanded&&(u8(at+3)&1))d.kitControls49=true;
    if(powerAware)d.lowPower=d.firmwareCode>=410&&d.online&&fresh&&(u8(at+3)&4)?!!(u8(at+3)&2):null;
    if(toolsAware)d.testMode=d.firmwareCode>=411&&d.online&&fresh&&(u8(at+3)&16)?!!(u8(at+3)&8):null;
    if (kind === 1) {
      Object.assign(d, {
        team: latest && !known ? null : (status >>> 13) & (expanded?15:7),
        remainingMs: bits & 128 ? u32(at + 40) : null,
        front: fresh && !!(status & 256) ? 1 : 0,
        back: fresh && !!(status & 512) ? 1 : 0,
        playing: latest && !fresh      ? null :
            fresh && !!(status & 1024) ? 1 :
                                         0,
        alive: latest && !fresh        ? null :
            fresh && !!(status & 2048) ? 1 :
                                         0,
        lights: status & 4096 ? 1 : 0,
        ammo: fresh ? (status >>> (expanded?17:16)) & (expanded?127:255) : null,
        respawns: fresh ? status >>> 24 : null,
        score: bits & 32 ? i32(at + 44) : null,
        kills: bits & 32 ? u16(at + 48) : null,
        deaths: bits & 32 ? u16(at + 50) : null,
        scoreFresh: !!(bits & 64)
      });
      if (!latest && (bits & 256)) {
        const r = u32(at + 52);
        Object.assign(d, {
          usedBaseReturns: bits & 512 ? u8(at + 10) : null,
          friendlyFire: !!(bits & 8192),
          rules: {
            respawns: r & 255,
            returns: (r >>> 8) & 255,
            respawn: (r >>> 16) & 255,
            minutes: r >>> 24
          }
        });
      }
    } else {
      Object.assign(d, {
        finalized: known ? !!(status & 2048) : null,
        linked: fresh && !!(status & 256) ? 1 : 0,
        position: known ? (status & 512 ? 'Back' : 'Front') : null,
        paired: known ? (status & 1024 ? 1 : 0) : null,
        gun: known ? (status >>> 16) & 255 : null
      });
      if(toolsAware){d.idleHue=d.firmwareCode>=411&&d.online&&fresh&&(status&32768)?status>>>24:null;d.testDark=d.testMode===true&&fresh?!!(status&16384):null;}
    }
    if (modern) {
      const state = u8(at + 58), stateKnown = !!(state & 8), stateFresh = !!(state & 1);
      check(
          (latest || !(state & ~31)) && (!stateFresh || stateKnown) &&
              (latest ? !u8(at + 56) : true) &&
              (!stateKnown ||
               ((latest || u8(at + 56) <= 9) && u8(at + 57) >= 1 && u8(at + 57) <= 99)),
          'Invalid action state');
      Object.assign(d, {
        actionKnown: stateKnown,
        actionFresh: stateFresh,
        ...(!latest ? {health: stateFresh ? u8(at + 56) : null} : {}),
        ammoMax: stateFresh ? u8(at + 57) : null,
        actionMs: stateFresh ? u32(at + 60) : null,
        reloading: stateFresh && !!(state & 2),
        teamConfirmed: stateKnown ? !!(state & 4) : null,
        hasSavedKit: stateKnown ? !!(state & 16) : null,
        clockEpoch: u8(at + 59),
        setupRevs: {
          names: u32(at + 64),
          teams: u32(at + 68),
          rules: u32(at + 72),
          ...(latest ? {defaults: u32(at + 76)} : {})
        }
      });
      if (kind === 1)
        Object.assign(d, {
          name: data.arena.names[id - 1],
          teamName: d.team === null ? null : data.arena.teams[d.team].name,
          color: d.team === null ? null : data.arena.teams[d.team].color
        });
      if (latest) {
        check(!(u8(at + 10) & ~7) && u32(at + 80) <= 0xffffff, 'Invalid local administration');
        Object.assign(d, {
          cheats: stateKnown ? u8(at + 10) : null,
          disabled: stateKnown ? !!(state & 32) : null,
          paused: stateKnown ? !!(state & 64) : null,
          enabled: stateKnown ? !(state & 32) : null,
          adminRevision: stateKnown ? u32(at + 80) : null,
          shotsKnown: !!(state & 128),
          shots: state & 128 ? u32(at + 84) : null
        });
        const metadata = !!(bits & 0x8000),
              zero = bytes.slice(at + 88, at + 96).every(byte => byte === 0);
        check(
            metadata ? (!(u8(at + 88) & 1) && (u32(at + 88) !== 0 || u16(at + 92) !== 0) &&
                        (kind === 1 ? !u8(at + 94) && !u8(at + 95) :
                                      u8(at + 94) >= 1 && u8(at + 94) <= 254 &&
                                 u8(at + 94) !== id && u8(at + 95) >= 1 && u8(at + 95) <= 2)) :
                       zero,
            'Invalid factory/sibling metadata');
        d.factoryMac = metadata ? mac(at + 88, true) : null;
        d.sibling = metadata && kind === 2 ? u8(at + 94) : null;
        // Position is also explicit in target telemetry. Missing factory-MAC
        // metadata must not hide an otherwise known front/back link.
        if (kind === 2 && metadata) d.position = u8(at + 95) === 1 ? 'Front' : 'Back';
        if (kind === 1) {
          const same = data.meta.descriptorKnown && d.match === data.match,
                lives = data.meta.mode === 'lives', budget = status >>> 24,
                left = budget + (status & 2048 ? 1 : 0);
          check(!(same && fresh && lives && left > 255), 'Invalid remaining lives');
          d.lives = same && fresh && lives ? left : null;
          d.respawns = same && fresh && !lives ? budget : null;
          d.respawnsUnlimited = same && fresh ? !lives && budget === 255 : null;
        }
      }
    }
    data.devices.push(d);
  }
  if (latest)
    for (const d of data.devices) {
      if (d.kind !== 'target' || d.sibling === null) continue;
      const other = data.devices.find(o => o.kind === 'target' && o.id === d.sibling);
      if (other?.sibling !== undefined && other?.sibling !== null)
        check(
            other.sibling === d.id && other.position !== d.position,
            'Nonreciprocal sibling metadata');
    }
  for (let index = 0; index < events; index++) {
    const at = header + count * record + index * 21;
    data.events.push({
      from: mac(at),
      id: u8(at + 6),
      match: u16(at + 7),
      at: u32(at + 9),
      value: u32(at + 13),
      term: u32(at + 17)
    });
  }
  if (updateToken) {
    const kind = updateKind === 1 ? 'gun' : 'target';
    data.update = {
      token: updateToken,
      state: ['none', 'queued', 'accepted', 'busy', 'disabled', 'timeout'][updateState],
      kind,
      id: updateId,
      ap: 'lasergame-' + kind + '-' + updateId
    };
  }
  if(data.devices.some(d=>d.kind==='gun'&&d.id===data.mainPlayer&&d.online&&d.statusFresh&&d.kitControls49))data.kitControls49=true;
  if(powerAware)data.lowPower=data.devices.find(d=>d.kind==='gun'&&d.id===data.mainPlayer)?.lowPower??null;
  if(toolsAware)data.testMode=data.devices.find(d=>d.kind==='gun'&&d.id===data.mainPlayer)?.testMode??null;
  return data;
}
