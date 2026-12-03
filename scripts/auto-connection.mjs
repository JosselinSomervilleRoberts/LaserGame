import {networkInterfaces} from 'node:os';

export const CONNECTION_MODES = ['auto', 'usb', 'gun', 'home'];
export function joinedGunNetwork(interfaces = networkInterfaces()) {
  return Object.values(interfaces).flat().some(entry => entry && !entry.internal &&
    entry.family === 'IPv4' && /^192\.168\.4\.\d+$/.test(entry.address));
}
const failure = (code, message) => Object.assign(new Error(message), {code});
const accepts = (mode, kind) => mode === 'auto' || mode === kind;

// Transport selection is single-flight. This does not change OS Wi-Fi settings
// or reopen a failing serial plug on every timer; Refresh is a deliberate retry.
export class AutoConnection {
  constructor({ports, connect, discover, getRoute, healthy, disconnect,
    gunJoined = joinedGunNetwork, locked = () => false, retryMs = 5000,
    setTimer = setTimeout, clearTimer = clearTimeout, attemptMs = 20000} = {}) {
    Object.assign(this, {ports, connect, discover, getRoute, healthy, disconnect, gunJoined,
      locked, retryMs, setTimer, clearTimer, attemptMs});
    this.options = {mode: 'auto', confirmReset: false};
    this.generation = 0; this.active = false; this.pending = null; this.timer = null;
    this.state = 'idle'; this.error = null; this.needsConsent = false; this.failedUsb = new Set();
  }
  snapshot() {
    const route = this.getRoute();
    const state = this.state === 'connected' ? (this.active ? 'searching' : 'idle') : this.state;
    return {mode: this.options.mode, status: route && this.healthy() ? 'connected' : state,
      needsConsent: this.needsConsent, route: route && this.healthy() ? route : null,
      error: this.error};
  }
  noteVerifiedRoute(scope){
    if(scope&&this.options.expectedHostPlayer===scope.hostPlayer&&this.getRoute()?.hostPlayer===scope.hostPlayer&&
       Number.isInteger(scope.mainTerm)&&scope.mainTerm>=1&&scope.mainTerm<=0xffffffff)this.options.expectedMainTerm=scope.mainTerm;
    if(this.getRoute()&&this.healthy()){this.state='connected';this.error=null;}
  }
  configure(input = {}) {
    if (!CONNECTION_MODES.includes(input.mode ?? 'auto')) throw failure('INVALID_MODE', 'Choose Auto, USB, Gun Wi-Fi or Home Wi-Fi');
    if (this.locked()) throw failure('UPDATE_IN_PROGRESS', 'Finish the current command/update before changing source');
    if(input.expectedHostPlayer!==undefined&&(!Number.isInteger(input.expectedHostPlayer)||input.expectedHostPlayer<1||input.expectedHostPlayer>15||!Number.isInteger(input.expectedMainTerm)||input.expectedMainTerm<1||input.expectedMainTerm>0xffffffff))throw failure('INVALID_MAIN_SCOPE','Capture the selected Main and its exact generation');
    const next = {mode: input.mode ?? 'auto', origin: input.origin ?? '', port: input.port ?? '',
      password: input.password ?? '', confirmReset: input.confirmReset === true,
      ...(input.expectedHostPlayer!==undefined?{expectedHostPlayer:input.expectedHostPlayer,expectedMainTerm:input.expectedMainTerm}:{})};
    if (JSON.stringify(next) !== JSON.stringify(this.options)) {
      const previous=this.options;
      this.options = next; ++this.generation;
      const route = this.getRoute();
      const wifiChanged=route&&['home','gun'].includes(route.kind)&&(next.origin!==previous.origin||
        next.expectedHostPlayer!==previous.expectedHostPlayer||next.expectedMainTerm!==previous.expectedMainTerm);
      if (route && (!accepts(next.mode, route.kind)||wifiChanged)) this.disconnect();
    }
    this.active = true; this.error = null;
    if (input.refresh) this.failedUsb.clear();
    this.kick(); return this.snapshot();
  }
  refresh() {
    if (this.locked()) throw failure('UPDATE_IN_PROGRESS', 'Finish the current command/update before refreshing');
    this.active = true; this.failedUsb.clear(); this.error = null;
    this.kick(); return this.snapshot();
  }
  stop() {
    this.active = false; ++this.generation; this.clearTimer(this.timer); this.timer = null;
    this.state = 'idle'; this.error = null; this.needsConsent = false;
  }
  schedule() {
    this.clearTimer(this.timer);
    if (!this.active) return;
    const memoryBusy=['HOST_BUSY','HOST_MEMORY_LOW'].includes(this.error?.code);
    const delay=memoryBusy?Math.max(this.retryMs,20000):this.retryMs;
    this.timer = this.setTimer(() => { this.timer = null; this.kick(); }, delay);
    this.timer?.unref?.();
  }
  kick() {
    this.clearTimer(this.timer); this.timer = null;
    if (!this.active || this.pending) return this.pending;
    if (this.locked()) { this.schedule(); return null; }
    const generation = this.generation;
    this.state = this.getRoute() && this.healthy() ? 'connected' : 'searching';
    this.error = null;
    let expired = false, deadline;
    const valid = () => !expired && generation === this.generation && this.active && !this.locked();
    const timeout = new Promise((_, reject) => {
      deadline = this.setTimer(() => { expired = true; reject(failure('CONNECTION_TIMEOUT', 'Connection attempt timed out; use Refresh to retry now')); }, this.attemptMs);
    });
    const job = Promise.race([this.tryCandidates(generation, valid), timeout]).then(() => {
      if (valid() && this.getRoute() && this.healthy()) { this.state = 'connected'; this.error = null; }
    }).catch(error => {
      if (generation !== this.generation || !this.active) return;
      this.state = 'error';
      this.error = {code: error.code ?? 'CONNECTION_ERROR', message: error.message ?? 'Connection unavailable'};
    }).finally(() => {
      this.clearTimer(deadline);
      if (this.pending === job) this.pending = null;
      this.schedule();
    });
    this.pending = job; return job;
  }
  async tryCandidates(generation, valid) {
    const options = {...this.options};
    const usable=()=>this.healthy()&&(options.expectedHostPlayer===undefined||this.getRoute()?.hostPlayer===options.expectedHostPlayer);
    const current = () => this.active && generation === this.generation && !this.locked() && valid();
    const check = () => { if (!current()) throw failure('CONNECTION_CANCELLED', 'Connection selection changed'); };
    let lastError = null;
    const attemptedOrigins=new Set();
    const attempt = async candidate => {
      check();
      if(candidate.origin){if(attemptedOrigins.has(candidate.origin))return false;attemptedOrigins.add(candidate.origin);}
      try { await this.connect(candidate, current); check(); this.state = 'connected'; this.error = null; return true; }
      catch (error) { check(); lastError = error; return false; }
    };
    this.needsConsent = false;
    if (accepts(options.mode, 'usb')&&options.expectedHostPlayer===undefined) {
      let available = [];
      try { available = await this.ports(); }
      catch (error) { check(); lastError = error; if (options.mode === 'usb') throw error; }
      check();
      const keys = new Set(available.map(port => port.port + ':' + (port.connectionKey ?? 'unknown')));
      for (const key of this.failedUsb) if (!keys.has(key)) this.failedUsb.delete(key);
      if (available.length && !options.confirmReset) this.needsConsent = true;
      if (options.confirmReset) for (const port of available) {
        if (options.port && port.port !== options.port || port.record?.kind === 'target') continue;
        const key = port.port + ':' + (port.connectionKey ?? 'unknown');
        const route = this.getRoute();
        if (route?.kind === 'usb' && route.port === port.port && this.healthy()) return;
        if (this.failedUsb.has(key)) continue;
        // Latch before awaiting: timeout/cancellation may win the outer race.
        // Only a confirmed connection clears it; timers never reopen this plug.
        this.failedUsb.add(key);
        if (await attempt({mode: 'usb', port: port.port, password: options.password, confirmReset: true})) {
          this.failedUsb.delete(key);return;
        }
      }
    }
    if (accepts(options.mode, 'gun')) {
      if (this.getRoute()?.kind === 'gun' && usable()) return;
      if (options.mode === 'gun' || this.gunJoined()) {
        if (await attempt({mode: 'gun', origin: options.mode === 'gun' && options.origin ? options.origin : 'http://192.168.4.1',...(options.expectedHostPlayer!==undefined?{expectedHostPlayer:options.expectedHostPlayer,expectedMainTerm:options.expectedMainTerm}:{})})) return;
      }
    }
    if (accepts(options.mode, 'home')) {
      if (this.getRoute()?.kind === 'home' && usable()) return;
      if (options.origin && await attempt({mode: 'home', origin: options.origin,...(options.expectedHostPlayer!==undefined?{expectedHostPlayer:options.expectedHostPlayer,expectedMainTerm:options.expectedMainTerm}:{})})) return;
      const discovered = await this.discover(); check();
      for (const gun of discovered) if ((options.expectedHostPlayer===undefined||gun.player===options.expectedHostPlayer)&&await attempt({mode: 'home', origin: gun.origin, expectedHostPlayer: gun.player,...(options.expectedMainTerm!==undefined?{expectedMainTerm:options.expectedMainTerm}:{})})) return;
    }
    if (this.getRoute() && usable()) return;
    throw lastError ?? failure(this.needsConsent ? 'USB_RESET_CONFIRMATION' : 'NOT_CONNECTED',
      this.needsConsent ? 'USB detected; allow one serial reset in connection settings' : 'No available gun; check power and the selected Wi-Fi');
  }
}
