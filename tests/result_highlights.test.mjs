import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resultHighlights} from '../web/history.mjs';

const player=(id,values={})=>({id,name:'PLAYER'+id,kills:10,deaths:2,shots:20,...values});
test('highlight ties prefer a different name without changing the winning metric',()=>{
  const highlights=resultHighlights({players:[4,3,2,1].map(id=>player(id))});
  assert.deepEqual(highlights.map(h=>h.name),['PLAYER1','PLAYER2','PLAYER3','PLAYER4']);
  assert.deepEqual(highlights.map(h=>h.value),['10 kills','50% accuracy','5.00 K/D','2 deaths']);
});
test('unique best players can repeat; variety must not award worse performance',()=>{
  const highlights=resultHighlights({players:[player(1,{kills:20,deaths:1}),player(2,{kills:10,deaths:2})]});
  assert.deepEqual(highlights.map(h=>h.name),['PLAYER1','PLAYER1','PLAYER1','PLAYER2']);
});
test('K/D uses actual counts including zero deaths, and makes no assist/KDA claim',()=>{
  const highlights=resultHighlights({players:[player(1,{kills:3,deaths:0}),player(2,{kills:10,deaths:1})]});
  const best=highlights.find(h=>h.label==='Regional manager');
  assert.equal(best.name,'PLAYER1');assert.equal(best.value,'∞ K/D');
  assert.match(best.info,/Assists are not recorded/);
});
test('unknown fields are independent and never fabricate an accuracy or ratio',()=>{
  const highlights=resultHighlights({players:[player(1,{kills:null,deaths:3,shots:null}),player(2,{kills:2,deaths:null,shots:0})]});
  assert.deepEqual(highlights.map(h=>h.label),['Top troublemaker','Human shield']);
  assert.equal(highlights[1].name,'PLAYER1');
  assert.deepEqual(resultHighlights({players:[player(1,{kills:null,deaths:null,shots:null})]}),[]);
});
test('duplicate display names prefer an unused tied name, not a worse player',()=>{
  const highlights=resultHighlights({players:[player(1,{name:'PAM'}),player(2,{name:'PAM'}),player(3,{name:'JIM'})]});
  assert.equal(highlights[0].name,'PAM');assert.equal(highlights[1].name,'JIM');
});
