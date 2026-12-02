// Console-side samples only: no extra polling, radio packets or gun flash writes.
export const MAX_TIMELINE_SAMPLES=120;
const within=(v,lo,hi)=>Number.isInteger(v)&&v>=lo&&v<=hi;
const measured=(v,lo,hi)=>v===null||within(v,lo,hi);
const limits=[[0,15],[-2147483648,2147483647],[0,65535],[0,65535],[0,0xffffffff],[0,255]];
const assertTimeline=(ok)=>{if(!ok)throw new Error('Invalid match timeline');};
const escapeStats=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// Compact rows are [team, score, kills, deaths, shots, lives], in player-ID order.
// Keep the schema shared by the browser and laptop history validator.
export function validateTimeline(input,ids,endedAt=null,capacity=9){
  assertTimeline(input?.version===1&&within(input.stepMs,2000,86400000));
  assertTimeline(typeof input.startedAt==='string'&&input.startedAt.length<=40&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(input.startedAt)&&Number.isFinite(Date.parse(input.startedAt)));
  assertTimeline(Array.isArray(input.players)&&input.players.length>=1&&input.players.length<=capacity&&input.players.every((id,i)=>within(id,1,capacity)&&(!i||id>input.players[i-1]))&&input.players.join()===ids.join());
  assertTimeline(Array.isArray(input.samples)&&input.samples.length>=1&&input.samples.length<=MAX_TIMELINE_SAMPLES);
  let previous=-1;
  const samples=input.samples.map(sample=>{
    assertTimeline(Array.isArray(sample)&&sample.length===1+ids.length&&within(sample[0],0,86400000)&&sample[0]>previous);previous=sample[0];
    return [sample[0],...sample.slice(1).map(row=>{
      assertTimeline(Array.isArray(row)&&row.length===6&&row.every((v,i)=>measured(v,...(i===0?[0,capacity>9?15:7]:limits[i]))));
      return [...row];
    })];
  });
  assertTimeline(samples[0][0]===0);
  assertTimeline(!endedAt||Date.parse(input.startedAt)+previous<=Date.parse(endedAt)+1000);
  return {version:1,startedAt:new Date(input.startedAt).toISOString(),stepMs:input.stepMs,players:[...ids],samples};
}

export class MatchTimeline{
  constructor(){this.reset();}
  reset(){this.key=null;this.data=null;this.finished=false;this.lastGap=false;}
  observe(snapshot,now=Date.now(),source='real',preview=null){
    const d=snapshot.meta;
    const capacity=snapshot.controlVersion>=4?15:9;
    if(d?.descriptorKnown!==true||typeof d.gameEnded!=='boolean'||!/^[0-9a-f]{16}$/i.test(d.gameId??'')||!within(d.participantMask,1,(1<<capacity)-1)||!['score','lives'].includes(d.mode)||!['all-teams','zero-is-solo'].includes(d.teamPolicy)||!within(snapshot.match,1,65535))return false;
    const key=[source,d.gameId,snapshot.match,d.participantMask,d.mode,d.teamPolicy].join(':');
    if(this.key?.split(':')[0]===source&&this.key.split(':')[1]===d.gameId&&this.key!==key)return false;
    if(key!==this.key){
      if(d.gameEnded!==false)return false; // Never invent a past match from one final report.
      this.key=key;this.finished=false;this.start=now;this.lastGap=false;
      this.data={version:1,startedAt:new Date(now).toISOString(),stepMs:2000,players:Array.from({length:capacity},(_,i)=>i+1).filter(id=>d.participantMask&(1<<(id-1))),samples:[]};
      if(source==='demo'&&snapshot.demo===true&&preview){this.data=validateTimeline(preview,this.data.players,null,capacity);this.start=Date.parse(this.data.startedAt);}
    }
    if(this.finished)return false;
    const rows=this.data.players.map(id=>{
      const p=snapshot.devices?.find(p=>p.kind==='gun'&&p.id===id&&p.match===snapshot.match);
      const fresh=p?.online===true&&p.statusFresh!==false&&!p.monitoringPaused&&!p.usbUploading;
      const stats=fresh&&(p.statsFresh===true||(p.statsFresh!==false&&p.scoreFresh===true));
      const value=(ok,v,i)=>ok&&within(v,...limits[i])?v:null;
      return [value(fresh,p?.team,0),value(fresh&&p?.scoreFresh===true,p?.score,1),value(stats,p?.kills,2),value(stats,p?.deaths,3),value(stats&&p?.shotsKnown===true,p?.shots,4),value(fresh,p?.lives,5)];
    });
    const last=this.data.samples.at(-1),at=Math.max(0,Math.floor(now-this.start));
    let changed;
    if(d.gameEnded===true&&last&&last[0]===at){this.data.samples[this.data.samples.length-1]=[at,...rows];changed=true;}
    else changed=this.append(now,rows,d.gameEnded===true);
    this.lastGap=false;if(d.gameEnded===true)this.finished=true;
    return changed;
  }
  gap(now=Date.now()){
    if(!this.data||this.finished||this.lastGap)return false;
    this.lastGap=true;
    return this.append(now,this.data.players.map(()=>Array(6).fill(null)),true);
  }
  append(now,rows,force=false){
    const samples=this.data.samples,previous=samples.at(-1),at=Math.max(0,Math.floor(now-this.start));
    if(at>86400000||previous&&at<=previous[0]||previous&&!force&&at-previous[0]<this.data.stepMs)return false;
    if(samples.length>=MAX_TIMELINE_SAMPLES){
      // Uniform decimation retains the beginning and newest point, not only a
      // rolling tail. Prefer full-report gaps over neighbouring valid samples.
      const kept=[samples[0]];
      for(let i=1;i<samples.length-1;i+=2){
        const pair=samples.slice(i,i+2),point=pair.find(p=>p.slice(1).some(row=>row.every(v=>v===null)))??pair[0];kept.push(point);
      }
      kept.push(samples.at(-1));this.data.samples=kept;this.data.stepMs*=2;
    }
    this.data.samples.push([at,...rows]);
    // Leave space for the frozen result profile inside the existing 64-KiB cap.
    while(JSON.stringify(this.data).length>56000&&this.data.samples.length>2){
      const old=this.data.samples;this.data.samples=[old[0],...old.slice(1,-1).filter((_,i)=>i%2===0),old.at(-1)];this.data.stepMs*=2;
    }
    return true;
  }
  forGame(id){return this.key?.split(':')[1]===id&&this.data?structuredClone(this.data):null;}
}

export function statsTime(ms){const seconds=Math.floor(ms/1000);return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');}
const lineDashes=['','7 4','2 4','10 3 2 3','12 5','4 3 1 3','8 3 1 3 1 3','3 2','14 3 3 3'];
function totals(rows){
  const sum=i=>rows.every(row=>row[i]!==null)?rows.reduce((n,row)=>n+row[i],0):null;
  const kills=sum(2),shots=sum(4);
  return {score:sum(1),kills,deaths:sum(3),shots,lives:sum(5),accuracy:kills!==null&&shots>0?kills/shots*100:null};
}
export function timelineSeries(timeline,profile,scope='teams',selected='all'){
  if(!timeline||!['all-teams','zero-is-solo'].includes(profile.teamPolicy))return [];
  const player=id=>profile.players.find(p=>p.id===id)??{id,name:'G'+id},team=id=>{const t=profile.teams.find(t=>t.id===id)??{id,name:'Team '+id};return {...t,color:/^#[0-9a-f]{6}$/i.test(t.color??'')?t.color:'#a1a1a6'};};
  let groups;
  if(scope==='players')groups=timeline.players.map((id,index)=>{
    const latest=[...timeline.samples].reverse().map(s=>s[index+1][0]).find(id=>id!==null);
    return {key:'p:'+id,label:player(id).name+' · G'+String(id).padStart(2,'0'),color:team(latest).color,dash:lineDashes[index],index};
  });
  else{
    const keys=new Set();for(const sample of timeline.samples)sample.slice(1).forEach((row,i)=>{if(row[0]!==null)keys.add(profile.teamPolicy==='zero-is-solo'&&row[0]===0?'p:'+timeline.players[i]:'t:'+row[0]);});
    groups=[...keys].sort().map(key=>{const id=Number(key.slice(2));return {key,label:key[0]==='p'?player(id).name+' · Solo':team(id).name,color:key[0]==='p'?team(0).color:team(id).color,dash:''};});
  }
  return groups.filter(group=>selected==='all'||selected===group.key).map(group=>({...group,points:timeline.samples.map(sample=>{
    const rows=sample.slice(1);
    if(scope==='players')return {at:sample[0],...totals([rows[group.index]])};
    // Any unknown membership makes team totals unknown, not a partial sum.
    if(rows.some(row=>row[0]===null))return {at:sample[0],score:null,kills:null,deaths:null,shots:null,lives:null,accuracy:null};
    const members=rows.filter((row,i)=>group.key[0]==='p'?row[0]===0&&timeline.players[i]===Number(group.key.slice(2)):row[0]===Number(group.key.slice(2)));
    return {at:sample[0],...totals(members)};
  })}));
}

const formatStats=(v,metric)=>v===null?'—':metric==='accuracy'?v.toFixed(1)+'%':v.toLocaleString('en-US');
export function statsLegend(series){return series.map(s=>'<span class="stats-series"><svg viewBox="0 0 28 8" aria-hidden="true"><path d="M1 4h26" stroke="'+s.color+'" stroke-dasharray="'+s.dash+'"/></svg>'+escapeStats(s.label)+'</span>').join('');}
export function statsCharts(series,mode='score',selectedIndex=null){
  const metrics=[[mode==='lives'?'lives':'score',mode==='lives'?'Lives remaining':'Score'],['kills','Kills'],['deaths','Deaths'],['accuracy','Accuracy']];
  const count=series[0]?.points.length??0,last=series[0]?.points.at(-1)?.at??0,index=within(selectedIndex,0,count-1)?selectedIndex:count-1;
  return metrics.map(([metric,title])=>{
    const values=series.flatMap(s=>s.points.map(p=>p[metric])).filter(v=>v!==null),width=640,height=228,left=64,right=20,top=16,bottom=36,plotW=width-left-right,plotH=height-top-bottom;
    if(count<2||!values.length)return '<article class="stats-chart"><h3>'+title+'</h3><div class="stats-empty">'+(count<2?'Waiting for time samples':'No known reports for this metric')+'</div></article>';
    const minimum=Math.min(0,...values),maximum=Math.max(metric==='accuracy'?100:1,...values),rough=(maximum-minimum)/4,power=10**Math.floor(Math.log10(rough)),step=Math.max(1,[1,2,5,10].find(n=>n*power>=rough)*power),lo=Math.floor(minimum/step)*step,hi=Math.ceil(maximum/step)*step;
    const x=at=>left+at/Math.max(1,last)*plotW,y=v=>top+(hi-v)/(hi-lo)*plotH;
    let grid='';for(let v=lo;v<=hi;v+=step)grid+='<path class="stats-gridline" d="M'+left+' '+y(v)+'h'+plotW+'"/><text x="'+(left-12)+'" y="'+(y(v)+5)+'" text-anchor="end">'+(metric==='accuracy'?v+'%':Math.abs(v)>=1e6?(v/1e6)+'m':Math.abs(v)>=10000?(v/1000)+'k':v)+'</text>';
    for(const at of [0,last/2,last])grid+='<text x="'+x(at)+'" y="'+(height-12)+'" text-anchor="'+(at===0?'start':at===last?'end':'middle')+'">'+statsTime(at)+'</text>';
    const paths=series.map(s=>{
      let path='',active=false;for(let i=0;i<s.points.length;i++){const p=s.points[i],v=p[metric];if(v===null){active=false;continue;}
        if(!active)path+='M'+x(p.at).toFixed(2)+' '+y(v).toFixed(2);else path+='H'+x(p.at).toFixed(2)+'V'+y(v).toFixed(2);active=true;
      }
      const point=s.points[index];return '<path class="stats-line" d="'+path+'" stroke="'+s.color+'" stroke-dasharray="'+s.dash+'"/>'+(point?.[metric]!==null?'<circle cx="'+x(point.at)+'" cy="'+y(point[metric])+'" r="3" fill="'+s.color+'" stroke="none"/>':'');
    }).join('');
    const cursor='<path class="stats-cursor" d="M'+x(series[0].points[index].at)+' '+top+'v'+plotH+'"/>';
    const targets=series[0].points.map((p,i)=>{const start=i?(x(series[0].points[i-1].at)+x(p.at))/2:left,end=i+1<count?(x(p.at)+x(series[0].points[i+1].at))/2:width-right;return '<rect data-stats-index="'+i+'" x="'+start+'" y="'+top+'" width="'+(end-start)+'" height="'+plotH+'" fill="transparent" stroke="none"><title>'+statsTime(p.at)+' · '+series.map(s=>escapeStats(s.label)+': '+formatStats(s.points[i][metric],metric)).join(' · ')+'</title></rect>';}).join('');
    return '<article class="stats-chart"><h3>'+title+'</h3><svg class="stats-plot" viewBox="0 0 '+width+' '+height+'" role="img" aria-label="'+title+' by time; use Inspect time below for values">'+grid+paths+cursor+targets+'</svg></article>';
  }).join('');
}
export function statsDetail(series,index,mode='score'){
  const metric=mode==='lives'?'lives':'score';
  return '<div class="table-scroll"><table class="stats-values"><thead><tr><th>'+(series[0]?.key[0]==='t'?'Team':'Series')+'</th><th class="numeric">'+(metric==='lives'?'Lives':'Score')+'</th><th class="numeric">K / D</th><th class="numeric">Accuracy</th></tr></thead><tbody>'+series.map(s=>{const p=s.points[index];return '<tr><td>'+escapeStats(s.label)+'</td><td class="numeric">'+formatStats(p?.[metric]??null,metric)+'</td><td class="numeric">'+formatStats(p?.kills??null,'kills')+' / '+formatStats(p?.deaths??null,'deaths')+'</td><td class="numeric">'+formatStats(p?.accuracy??null,'accuracy')+'</td></tr>';}).join('')+'</tbody></table></div>';
}
