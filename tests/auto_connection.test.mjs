import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AutoConnection,joinedGunNetwork} from '../scripts/auto-connection.mjs';

function setup(overrides={}) {
  let route=null;const calls=[],timers=[];
  const auto=new AutoConnection({ports:async()=>[{port:'mock',connectionKey:'plug1'}],
    connect:async(candidate,current)=>{calls.push(candidate.mode);assert.ok(current());route={...candidate,kind:candidate.mode,transport:candidate.mode==='usb'?'usb':'wifi'};},
    discover:async()=>[{origin:'http://192.168.1.10'}],getRoute:()=>route,healthy:()=>!!route,
    disconnect:()=>{route=null;},gunJoined:()=>true,
    setTimer:(callback,ms)=>{const timer={callback,ms,unref(){}};timers.push(timer);return timer;},clearTimer:()=>{},...overrides});
  return {auto,calls,timers,get route(){return route;},drop(){route=null;}};
}
test('Auto selects USB first only after reset consent; otherwise joined gun precedes home',async()=>{
  const one=setup();one.auto.configure({mode:'auto',confirmReset:true});await one.auto.pending;
  assert.deepEqual(one.calls,['usb']);assert.equal(one.auto.snapshot().status,'connected');one.auto.stop();
  const two=setup();two.auto.configure({mode:'auto'});await two.auto.pending;
  assert.deepEqual(two.calls,['gun']);assert.equal(two.auto.snapshot().needsConsent,true);two.auto.stop();
});
test('Explicit home never opens serial or probes gun, and unknown SSIDs remain absent',async()=>{
  const state=setup({ports:async()=>assert.fail('Home must not enumerate/open USB')});
  state.auto.configure({mode:'home'});await state.auto.pending;
  assert.deepEqual(state.calls,['home']);assert.equal(state.auto.snapshot().route.ssid,undefined);state.auto.stop();
});
test('A failing USB plug is not reopened by timer retries; explicit Refresh permits one attempt',async()=>{
  let opens=0;const state=setup({connect:async()=>{opens++;throw Object.assign(new Error('No gun API'),{code:'USB_TIMEOUT'});}});
  state.auto.configure({mode:'usb',confirmReset:true});await state.auto.pending;assert.equal(opens,1);
  state.auto.kick();await state.auto.pending;assert.equal(opens,1);
  state.auto.refresh();await state.auto.pending;assert.equal(opens,2);state.auto.stop();
});
test('Selection attempts are single-flight, cancelled by mode change and bounded by a deadline',async()=>{
  let release,connects=0;const state=setup({connect:async(_,current)=>{connects++;await new Promise(r=>release=r);if(!current())throw new Error('cancelled');}});
  state.auto.configure({mode:'usb',confirmReset:true});await Promise.resolve();
  const first=state.auto.pending;assert.equal(state.auto.kick(),first);assert.equal(connects,1);
  state.auto.configure({mode:'home'});release();await first;assert.equal(state.auto.snapshot().route,null);
  state.auto.kick();await Promise.resolve();const timeout=state.timers.filter(t=>t.ms===20000).at(-1);timeout.callback();await state.auto.pending;
  assert.equal(state.auto.snapshot().error.code,'CONNECTION_TIMEOUT');state.auto.stop();
});
test('Commands/firmware jobs lock source selection and USB tooling failure still permits Auto fallback',async()=>{
  const locked=setup({locked:()=>true});assert.throws(()=>locked.auto.configure({mode:'auto'}),{code:'UPDATE_IN_PROGRESS'});assert.equal(locked.calls.length,0);
  const fallback=setup({ports:async()=>{throw new Error('tools unavailable');}});fallback.auto.configure({mode:'auto'});await fallback.auto.pending;
  assert.deepEqual(fallback.calls,['gun']);fallback.auto.stop();
});
test('Only a joined private gun subnet is inferred, never an arbitrary home SSID',()=>{
  assert.equal(joinedGunNetwork({en0:[{internal:false,family:'IPv4',address:'192.168.4.210'}]}),true);
  assert.equal(joinedGunNetwork({en0:[{internal:false,family:'IPv4',address:'192.168.1.5'}]}),false);
});
test('memory pressure has a cooldown and does not probe the same origin twice; Refresh remains immediate',async()=>{
  let attempts=0;const state=setup({gunJoined:()=>false,connect:async()=>{attempts++;throw Object.assign(new Error('Host memory low'),{code:'HOST_BUSY'});}});
  state.auto.configure({mode:'home',origin:'http://192.168.1.10'});await state.auto.pending;
  assert.equal(attempts,1);assert.equal(state.timers.at(-1).ms,20000);
  state.auto.refresh();await state.auto.pending;assert.equal(attempts,2);state.auto.stop();
});
