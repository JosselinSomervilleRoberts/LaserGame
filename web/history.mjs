import {validArena,playerName,killAccuracy} from './arena.mjs';

export function resultWinner(players,mode){
  if(players.some(p=>!Number.isInteger(p.team)||p.team<0||p.team>7))return null;
  const metric=mode==='score'?'score':'lives';
  if(!players.length||players.some(p=>!Number.isInteger(p[metric])))return null;
  const sides=new Map();for(const p of players){const key=p.team?'team:'+p.team:'player:'+p.id,s=sides.get(key)??{kind:p.team?'team':'player',id:p.team||p.id,value:0};s.value+=p[metric];sides.set(key,s);}
  const ranked=[...sides.values()].sort((a,b)=>b.value-a.value);
  if(mode==='lives'){const surviving=ranked.filter(side=>side.value>0);return surviving.length===1?{kind:surviving[0].kind,id:surviving[0].id}:null;}
  return ranked.length&&(!ranked[1]||ranked[0].value>ranked[1].value)?{kind:ranked[0].kind,id:ranked[0].id}:null;
}
export function mergeResult(previous,incoming){
  if(!previous)return incoming;if(previous.id!==incoming.id)return previous;
  const players=previous.players.map(p=>{const fresh=incoming.players.find(d=>d.id===p.id);if(!fresh)return p;const merged={...p};for(const key of ['score','kills','deaths','shots','lives','alive','enabled'])if(merged[key]===null&&fresh[key]!==null)merged[key]=fresh[key];return merged;});
  const outcomeComplete=(previous.outcomeComplete||incoming.outcomeComplete)&&players.every(p=>Number.isInteger(p.team)&&Number.isInteger(p[previous.mode==='score'?'score':'lives'])),statsComplete=players.every(p=>['kills','deaths','shots'].every(key=>Number.isInteger(p[key])));
  return {...previous,players,outcomeComplete:previous.outcomeComplete||outcomeComplete,statsComplete:previous.statsComplete||statsComplete,winner:outcomeComplete?resultWinner(players,previous.mode):previous.winner};
}
export function buildResult(snapshot,endedAt=new Date().toISOString()){
  const descriptor=snapshot.meta;
  if(descriptor?.descriptorKnown!==true||descriptor.gameEnded!==true||!/^[0-9a-f]{16}$/i.test(descriptor.gameId??'')||!['score','lives'].includes(descriptor.mode)||!Number.isInteger(snapshot.match)||snapshot.match<1||snapshot.match>65535||!Number.isInteger(descriptor.participantMask)||descriptor.participantMask<1||descriptor.participantMask>511||!validArena(snapshot.arena))return null;
  const players=Array.from({length:9},(_,index)=>index+1).filter(id=>descriptor.participantMask&(1<<(id-1))).map(id=>{
    const d=snapshot.devices.find(d=>d.kind==='gun'&&d.id===id&&d.match===snapshot.match),fresh=d?.statusFresh!==false&&d?.online===true,score=d?.scoreFresh===true&&fresh;
    return {id,name:playerName({id},snapshot.arena),team:Number.isInteger(d?.team)&&d.team>=0&&d.team<=7?d.team:null,score:score&&Number.isInteger(d.score)?d.score:null,kills:score&&Number.isInteger(d.kills)?d.kills:null,deaths:score&&Number.isInteger(d.deaths)?d.deaths:null,shots:score&&d.shotsKnown===true&&Number.isInteger(d.shots)?d.shots:null,lives:fresh&&Number.isInteger(d.lives)?d.lives:null,alive:fresh&&(d.alive===true||d.alive===1)?true:fresh&&(d.alive===false||d.alive===0)?false:null,enabled:fresh&&typeof d.enabled==='boolean'?d.enabled:null};
  });
  const outcomeComplete=players.every(p=>Number.isInteger(p[descriptor.mode==='score'?'score':'lives'])&&snapshot.devices.some(d=>d.kind==='gun'&&d.id===p.id&&Number.isInteger(d.team)&&d.team>=0&&d.team<=7)),statsComplete=players.every(p=>['kills','deaths','shots'].every(key=>Number.isInteger(p[key])));
  return {version:1,id:descriptor.gameId,match:snapshot.match,mode:descriptor.mode,demo:snapshot.demo===true,startedAt:null,endedAt,outcomeComplete,statsComplete,rules:structuredClone(snapshot.arena.rules),teams:structuredClone(snapshot.arena.teams),players,winner:outcomeComplete?resultWinner(players,descriptor.mode):null};
}
export function resultHighlights(result){
  const candidates=result.players.filter(p=>Number.isInteger(p.kills));if(!candidates.length)return [];
  const most=[...candidates].sort((a,b)=>b.kills-a.kills||a.id-b.id)[0],exact=result.players.filter(p=>killAccuracy({...p,shotsKnown:p.shots!==null})!==null).sort((a,b)=>killAccuracy(b)-killAccuracy(a)||a.id-b.id);
  const deaths=result.players.filter(p=>Number.isInteger(p.deaths)).sort((a,b)=>b.deaths-a.deaths||a.id-b.id);
  return [{label:'Top troublemaker',name:most.name,value:most.kills+' kills'},...(exact.length?[{label:'Sharp shooter',name:exact[0].name,value:Math.round(killAccuracy(exact[0])*100)+'% accuracy'}]:[]),...(deaths.length?[{label:'Human shield',name:deaths[0].name,value:deaths[0].deaths+' deaths'}]:[])];
}
