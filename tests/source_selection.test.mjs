import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AutoConnection} from '../scripts/auto-connection.mjs';

function fixture(){let route={kind:'home',origin:'http://192.168.1.136',hostPlayer:7},disconnected=0;const candidates=[];
  const auto=new AutoConnection({ports:async()=>[],discover:async()=>[],gunJoined:()=>false,getRoute:()=>route,healthy:()=>!!route,
    disconnect:()=>{route=null;++disconnected;},connect:async candidate=>{candidates.push(candidate);route={kind:'home',origin:candidate.origin,hostPlayer:candidate.expectedHostPlayer??1};},
    setTimer:()=>({unref(){}}),clearTimer(){}});
  auto.options={mode:'home',origin:route.origin,confirmReset:false};
  return {auto,candidates,get route(){return route;},get disconnected(){return disconnected;}};
}
test('selecting another home origin replaces a healthy old route instead of retaining the wrong gun',async()=>{
  const f=fixture();f.auto.configure({mode:'home',origin:'http://192.168.1.176'});await f.auto.pending;
  assert.equal(f.disconnected,1);assert.equal(f.route.origin,'http://192.168.1.176');assert.equal(f.candidates.length,1);
});
test('an explicit same-host generation selection is revalidated, not bypassed by a healthy cached route',async()=>{
  const f=fixture();f.auto.configure({mode:'home',origin:f.route.origin,expectedHostPlayer:7,expectedMainTerm:38});await f.auto.pending;
  assert.equal(f.disconnected,1);assert.equal(f.candidates[0].expectedMainTerm,38);
});
test('only verified recovery of the selected host can advance a connection pin',()=>{
  const f=fixture();f.auto.options.expectedHostPlayer=7;f.auto.options.expectedMainTerm=35;
  f.auto.noteVerifiedRoute({hostPlayer:7,mainTerm:38});assert.equal(f.auto.options.expectedMainTerm,38);
  f.auto.noteVerifiedRoute({hostPlayer:1,mainTerm:40});assert.equal(f.auto.options.expectedHostPlayer,7);assert.equal(f.auto.options.expectedMainTerm,38);
});
