import {validArena,playerName,killAccuracy} from './arena.mjs';

export function resultWinner(players,mode,teamPolicy='zero-is-solo'){
  if(!['zero-is-solo','all-teams'].includes(teamPolicy))return null;
  if(players.some(p=>!Number.isInteger(p.team)||p.team<0||p.team>15))return null;
  const metric=mode==='score'?'score':'lives';
  if(!players.length||players.some(p=>!Number.isInteger(p[metric])))return null;
  const sides=new Map();for(const p of players){const kind=teamPolicy==='all-teams'||p.team!==0?'team':'player',id=kind==='team'?p.team:p.id,key=kind+':'+id,s=sides.get(key)??{kind,id,value:0};s.value+=p[metric];sides.set(key,s);}
  const ranked=[...sides.values()].sort((a,b)=>b.value-a.value);
  if(mode==='lives'){const surviving=ranked.filter(side=>side.value>0);return surviving.length===1?{kind:surviving[0].kind,id:surviving[0].id}:null;}
  return ranked.length&&(!ranked[1]||ranked[0].value>ranked[1].value)?{kind:ranked[0].kind,id:ranked[0].id}:null;
}
export function mergeResult(previous,incoming){
  if(!previous)return incoming;if(previous.id!==incoming.id||previous.version!==incoming.version||previous.teamPolicy!==incoming.teamPolicy)return previous;
  const players=previous.players.map(p=>{const fresh=incoming.players.find(d=>d.id===p.id);if(!fresh)return p;const merged={...p};for(const key of ['score','kills','deaths','shots','lives','alive','enabled'])if(merged[key]===null&&fresh[key]!==null)merged[key]=fresh[key];return merged;});
  const outcomeComplete=(previous.outcomeComplete||incoming.outcomeComplete)&&players.every(p=>Number.isInteger(p.team)&&Number.isInteger(p[previous.mode==='score'?'score':'lives'])),statsComplete=players.every(p=>['kills','deaths','shots'].every(key=>Number.isInteger(p[key])));
  return {...previous,...(!previous.timeline&&incoming.timeline?{timeline:incoming.timeline}:{}),players,outcomeComplete:previous.outcomeComplete||outcomeComplete,statsComplete:previous.statsComplete||statsComplete,winner:outcomeComplete?resultWinner(players,previous.mode,previous.teamPolicy??'zero-is-solo'):previous.winner};
}
export function buildResult(snapshot,endedAt=new Date().toISOString()){
  const descriptor=snapshot.meta;
  if(descriptor?.teamPolicy!==undefined&&!['zero-is-solo','all-teams'].includes(descriptor.teamPolicy))return null;
  // A migrated arena's current catalogue is not the old round's end profile.
  // Only a matching frozen legacy result may be archived in that case.
  if(descriptor?.teamPolicy&&snapshot.arena?.teamPolicy&&descriptor.teamPolicy!==snapshot.arena.teamPolicy)return null;
  if(descriptor?.teamPolicy==='zero-is-solo'&&(snapshot.arena?.names?.length!==9||snapshot.arena?.teams?.length!==8))return null;
  if(descriptor?.descriptorKnown!==true||descriptor.gameEnded!==true||!/^[0-9a-f]{16}$/i.test(descriptor.gameId??'')||!['score','lives'].includes(descriptor.mode)||!Number.isInteger(snapshot.match)||snapshot.match<1||snapshot.match>65535||!Number.isInteger(descriptor.participantMask)||descriptor.participantMask<1||descriptor.participantMask>32767||!validArena(snapshot.arena))return null;
  const players=Array.from({length:snapshot.arena.names.length},(_,index)=>index+1).filter(id=>descriptor.participantMask&(1<<(id-1))).map(id=>{
    const d=snapshot.devices.find(d=>d.kind==='gun'&&d.id===id&&d.match===snapshot.match),fresh=d?.statusFresh!==false&&d?.online===true&&(d.playing===false||d.playing===0),score=d?.scoreFresh===true&&fresh;
    return {id,name:playerName({id},snapshot.arena),team:Number.isInteger(d?.team)&&d.team>=0&&d.team<snapshot.arena.teams.length?d.team:null,score:score&&Number.isInteger(d.score)?d.score:null,kills:score&&Number.isInteger(d.kills)?d.kills:null,deaths:score&&Number.isInteger(d.deaths)?d.deaths:null,shots:score&&d.shotsKnown===true&&Number.isInteger(d.shots)?d.shots:null,lives:fresh&&Number.isInteger(d.lives)?d.lives:null,alive:fresh&&(d.alive===true||d.alive===1)?true:fresh&&(d.alive===false||d.alive===0)?false:null,enabled:fresh&&typeof d.enabled==='boolean'?d.enabled:null};
  });
  const outcomeComplete=players.every(p=>Number.isInteger(p[descriptor.mode==='score'?'score':'lives'])&&snapshot.devices.some(d=>d.kind==='gun'&&d.id===p.id&&Number.isInteger(d.team)&&d.team>=0&&d.team<snapshot.arena.teams.length)),statsComplete=players.every(p=>['kills','deaths','shots'].every(key=>Number.isInteger(p[key])));
  const teamPolicy=descriptor.teamPolicy??'zero-is-solo',version=teamPolicy==='all-teams'?(snapshot.arena.names.length===15?3:2):1;
  return {version,...(version>=2?{teamPolicy}:{}),id:descriptor.gameId,match:snapshot.match,mode:descriptor.mode,demo:snapshot.demo===true,startedAt:null,endedAt,outcomeComplete,statsComplete,rules:structuredClone(snapshot.arena.rules),teams:structuredClone(snapshot.arena.teams),players,winner:outcomeComplete?resultWinner(players,descriptor.mode,teamPolicy):null};
}
export function resultHighlights(result){
  const usedNames=new Set(),usedIds=new Set(),highlights=[];
  const pick=(label,metric,format,info)=>{
    const candidates=result.players.map(player=>({player,value:metric(player)})).filter(row=>row.value!==null)
      .sort((a,b)=>(b.value-a.value)||a.player.id-b.player.id);
    if(!candidates.length)return;
    const tied=candidates.filter(row=>row.value===candidates[0].value);
    // Variety breaks a genuine tie only; it never awards a lower performance.
    const chosen=tied.find(row=>!usedNames.has(row.player.name))??tied.find(row=>!usedIds.has(row.player.id))??tied[0];
    usedNames.add(chosen.player.name);usedIds.add(chosen.player.id);
    highlights.push({label,name:chosen.player.name,value:format(chosen.value),...(info?{info}:{})});
  };
  const count=key=>player=>Number.isInteger(player[key])&&player[key]>=0?player[key]:null;
  pick('Top troublemaker',count('kills'),value=>value+' kills');
  pick('Sharp shooter',player=>killAccuracy({...player,shotsKnown:player.shots!==null}),value=>Math.round(value*100)+'% accuracy');
  pick('Regional manager',player=>Number.isInteger(player.kills)&&player.kills>=0&&Number.isInteger(player.deaths)&&player.deaths>=0
    ?player.deaths?player.kills/player.deaths:player.kills?Infinity:0:null,
    value=>(value===Infinity?'∞':value.toFixed(2))+' K/D','Best kills/deaths ratio. Assists are not recorded');
  pick('Human shield',count('deaths'),value=>value+' deaths');
  return highlights;
}
