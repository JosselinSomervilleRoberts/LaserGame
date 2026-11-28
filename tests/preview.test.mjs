import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPreviewServer} from '../scripts/preview.mjs';
async function server(t,demo=true){const s=createPreviewServer({demo});await new Promise(resolve=>s.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>s.close(resolve)));return 'http://127.0.0.1:'+s.address().port;}
const post=(url,data,headers={})=>fetch(url,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',...headers},body:new URLSearchParams(data)});
test('preview serves all local assets with no CDN',async t=>{const url=await server(t);for(const path of ['/','/style.css','/app.js','/model.mjs'])assert.equal((await fetch(url+path)).status,200);});
test('preview explicitly identifies demo and reports scores and diagnostics',async t=>{const url=await server(t);const data=await(await fetch(url+'/api/devices')).json();assert.equal(data.demo,true);assert.equal(data.hostPlayer,1);assert.ok(data.devices.some(d=>d.score>0));assert.ok(data.events.length);});
test('cross-origin simple form cannot send controls',async t=>{const url=await server(t);assert.equal((await post(url+'/api/control',{player:1,action:'stop'})).status,403);});
test('partial and offline guns cannot start',async t=>{const url=await server(t);for(const player of [4,5])assert.equal((await post(url+'/api/control',{player,action:'start'},{'X-LaserGame-Control':'1'})).status,409);});
test('stop then start match resets scores and assigns one shared new match',async t=>{
  const url=await server(t),headers={'X-LaserGame-Control':'1'};
  assert.equal((await post(url+'/api/match',{action:'stop'},headers)).status,202);
  const result=await(await post(url+'/api/match',{action:'start'},headers)).json();
  const data=await(await fetch(url+'/api/devices')).json();
  const players=data.devices.filter(d=>result.players.includes(d.id)&&d.kind==='gun');
  assert.ok(players.length>=2);assert.ok(players.every(d=>d.playing&&d.match===result.match&&d.score===0&&d.kills===0));
});
test('empty preview has no fabricated equipment or active control API',async t=>{const url=await server(t,false);assert.equal((await(await fetch(url+'/api/devices')).json()).devices.length,0);assert.equal((await post(url+'/api/control',{player:1,action:'start'},{'X-LaserGame-Control':'1'})).status,404);});
