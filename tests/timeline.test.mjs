import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MatchTimeline,validateTimeline,timelineSeries,statsCharts,statsDetail,MAX_TIMELINE_SAMPLES} from '../web/timeline.mjs';
const started=Date.parse('2026-12-01T10:00:00.000Z');
const profile={mode:'score',teamPolicy:'all-teams',teams:Array.from({length:8},(_,id)=>({id,name:'TEAM'+id,color:'#aa44ff'})),players:[{id:1,name:'MICHAEL'},{id:2,name:'PAM'}]};
function snapshot(){return {match:42,meta:{descriptorKnown:true,gameEnded:false,gameId:'0100000100000001',mode:'score',teamPolicy:'all-teams',participantMask:3},devices:[1,2].map(id=>({kind:'gun',id,match:42,online:true,statusFresh:true,scoreFresh:true,statsFresh:true,team:1,score:100,kills:id===1?2:1,deaths:1,shots:id===1?4:10,shotsKnown:true,lives:null}))};}
test('samples reuse reports, obey cadence, preserve unknowns and cannot change match identity',()=>{
  const c=new MatchTimeline(),s=snapshot();assert.equal(c.observe(s,started),true);assert.equal(c.observe(s,started+1000),false);s.devices[0].score=-50;s.devices[1].shotsKnown=false;assert.equal(c.observe(s,started+2000),true);
  const t=c.forGame(s.meta.gameId);assert.equal(t.samples.length,2);assert.equal(t.samples[1][1][1],-50);assert.equal(t.samples[1][2][4],null);assert.equal(c.forGame('other'),null);
  assert.equal(c.observe({...s,meta:{...s.meta,participantMask:1}},started+4000),false);assert.equal(c.data.players.length,2);
  c.gap(started+3000);c.observe(s,started+6000);const charts=statsCharts(timelineSeries(c.data,profile));assert.ok((charts.match(/M/g)??[]).length>4);assert.equal(c.data.samples[2][1].every(v=>v===null),true);
  s.meta.gameEnded=true;c.observe(s,started+7000);assert.equal(c.finished,true);assert.equal(c.data.samples.at(-1)[0],7000);assert.equal(c.observe(s,started+9000),false);c.reset();assert.equal(c.observe(s,started+10000),false);
});
test('team totals use sample-time membership and weighted known accuracy, with no partial sums',()=>{
  const c=new MatchTimeline(),s=snapshot();c.observe(s,started);s.devices[1].team=2;c.observe(s,started+2000);s.devices[1].online=false;c.observe(s,started+4000);
  const series=timelineSeries(c.data,profile);assert.equal(series.length,2);const one=series.find(s=>s.key==='t:1');assert.equal(one.points[0].score,200);assert.equal(one.points[0].accuracy,3/14*100);assert.equal(one.points[1].score,100);assert.equal(one.points[2].score,null);
  assert.equal(timelineSeries(c.data,profile,'players','p:1')[0].points[2].score,100);assert.equal(timelineSeries(c.data,profile,'teams','t:2')[0].points[1].accuracy,10);
  const zero=structuredClone(c.data);zero.samples[0][1][4]=zero.samples[0][2][4]=0;assert.equal(timelineSeries(zero,profile)[0].points[0].accuracy,null);
  const solo=snapshot();solo.devices.forEach(p=>p.team=0);const old=new MatchTimeline();old.observe(solo,started);assert.equal(timelineSeries(old.data,{...profile,teamPolicy:'zero-is-solo'}).length,2);assert.equal(timelineSeries(old.data,profile).length,1);
});
test('long sessions remain bounded, retain the start and terminal point, and round-trip strict validation',()=>{
  const c=new MatchTimeline(),s=snapshot();for(let i=0;i<6000;i++)c.observe(s,started+i*2000);s.meta.gameEnded=true;c.observe(s,started+12000001);const t=c.data;assert.ok(t.samples.length<=MAX_TIMELINE_SAMPLES);assert.equal(t.samples[0][0],0);assert.equal(t.samples.at(-1)[0],12000001);assert.ok(t.stepMs>2000);assert.deepEqual(validateTimeline(t,[1,2],new Date(started+12000001).toISOString()),t);
  for(const mutate of [t=>t.version=2,t=>t.players.reverse(),t=>t.samples[1][0]=0,t=>t.samples[0][1][0]=8,t=>t.samples[0][1][2]=-1,t=>t.samples[0][2].push(0),t=>t.samples.push(...Array(121).fill(t.samples[0])),t=>t.startedAt='tomorrow']){const bad=structuredClone(t);mutate(bad);assert.throws(()=>validateTimeline(bad,[1,2]));}
  const worst={...t,samples:Array.from({length:120},(_,i)=>[i*2000,...Array.from({length:9},()=>[7,-2147483648,65535,65535,4294967295,255])]),players:[1,2,3,4,5,6,7,8,9]};assert.ok(Buffer.byteLength(JSON.stringify(worst))<60000);
});
test('charts show stepped samples, gaps, accessible values and escaped labels without unsafe colours',()=>{
  const c=new MatchTimeline(),s=snapshot();c.observe(s,started);c.observe(s,started+2000);const bad={...profile,players:[{id:1,name:'<img>'},{id:2,name:'PAM'}],teams:profile.teams.map(t=>({...t,color:'" onload="evil'}))};const series=timelineSeries(c.data,bad,'players');assert.equal(series[0].color,'#a1a1a6');assert.notEqual(series[0].dash,series[1].dash);
  const html=statsCharts(series,'score',0)+statsDetail(series,0);assert.match(html,/role="img"/);assert.match(html,/data-stats-index="0"/);assert.match(html,/&lt;img&gt;/);assert.doesNotMatch(html,/<img>|onload=/);assert.match(statsCharts(series,'lives'),/Lives remaining/);
});
test('terminal values at the same millisecond replace the last sample without duplicate timestamps',()=>{
  const c=new MatchTimeline(),s=snapshot();c.observe(s,started);s.devices[0].score=500;s.meta.gameEnded=true;c.observe(s,started);assert.equal(c.data.samples.length,1);assert.equal(c.data.samples[0][1][1],500);assert.equal(c.finished,true);assert.deepEqual(validateTimeline(c.data,[1,2],new Date(started).toISOString()),c.data);
});
