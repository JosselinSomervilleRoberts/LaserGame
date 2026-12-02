import {test} from 'node:test';
import assert from 'node:assert/strict';
import {targetKits} from '../web/model.mjs';
const target=(id,siblingId,extra={})=>({kind:'target',id,siblingId,online:false,statusFresh:false,position:null,...extra});
test('physical sibling kits remain grouped offline or unassigned without guessing consecutive IDs',()=>{
  const kits=targetKits([target(17,42,{position:'Front'}),target(42,17,{position:'Back'}),target(18,null)]);
  assert.equal(kits.length,2);assert.deepEqual(kits[0].members.map(d=>d.id),[17,42]);assert.equal(kits[0].owner,null);assert.equal(kits[0].online,0);assert.equal(kits[1].siblingKnown,false);
});
test('one reported sibling ID supplies a missing placeholder, never an invented position or online flag',()=>{
  const kits=targetKits([target(7,90,{position:'Front'})]);assert.equal(kits.length,1);assert.equal(kits[0].members[1].id,90);assert.equal(kits[0].members[1].position,null);assert.equal(kits[0].members[1].online,false);
});
test('one-sided sibling reports group the existing unknown sibling regardless of ID or arrival order',()=>{
  for(const input of [
    [target(5,null,{position:'Front',online:true}),target(6,5,{position:'Back',online:true})],
    [target(6,5,{position:'Back',online:true}),target(5,null,{position:'Front',online:true})],
    [target(17,42,{position:'Front'}),target(42,null,{position:'Back'})],
  ]){
    const kits=targetKits(input);assert.equal(kits.length,1);assert.equal(kits[0].siblingKnown,true);
    assert.equal(kits[0].members.length,2);assert.equal(kits[0].owner,null);
    assert.equal(kits[0].online,input.filter(t=>t.online).length);
    assert.equal(input.filter(t=>t.siblingId===null).length,1); // Never rewrite an unknown source field.
  }
});
test('reverse sibling claims cannot absorb a conflicting source or an equal-position target',()=>{
  for(const input of [
    [target(5,null),target(6,5),target(7,6)],
    [target(5,null),target(6,5),target(7,5)],
    [target(5,null,{position:'Front'}),target(6,5,{position:'Front'})],
  ]){
    const kits=targetKits(input);assert.equal(kits.length,input.length);
    assert.ok(kits.every(k=>k.members.length===1));
  }
});
test('conflicting sibling identity is not silently paired and gun association is separate',()=>{
  const conflict=targetKits([target(17,42),target(42,8)]);assert.equal(conflict.length,2);assert.ok(conflict.every(k=>k.conflict));
  const kits=targetKits([target(17,42,{gun:8,finalized:true}),target(42,17,{gun:8,finalized:true})]);assert.equal(kits[0].owner,8);assert.equal(kits[0].online,0);
});
