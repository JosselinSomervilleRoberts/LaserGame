import {nameValue,colorValue,validRules} from './control-wire.mjs';

export const DEFAULT_NAMES=['MICHAEL','PAM','JIM','DWIGHT','TOBY','RYAN','KEVIN','CREED','ANGELA'];
export const DEFAULT_TEAMS=[['SOLO','#8d8d94'],['RED','#df665d'],['BLUE','#629fd9'],['GREEN','#68b984'],['YELLOW','#d9b45a'],['PURPLE','#ab86cc'],['ORANGE','#df9a5e'],['CYAN','#69bdc6']].map(([name,color],id)=>({id,name,color,lightsOff:false}));
export const DEFAULT_RULES={mode:'score',respawnMs:8000,reloadMs:2000,fireIntervalMs:120,ammoMax:40,lives:255,minutes:20,lights:true,friendlyFire:true,ammoUnlimited:false,holdToFire:false,disableShootingSound:false,disableKillConfirmationSound:false,killFront:100,killBack:100,deathFront:-50,deathBack:-50};
export const presetRules=mode=>({...DEFAULT_RULES,mode,lives:mode==='lives'?5:255,minutes:mode==='lives'?0:20});
export const DEFAULT_PRESETS=[{id:'classic-score',name:'Classic score',rules:presetRules('score')},{id:'last-team',name:'Last team standing',rules:presetRules('lives')},{id:'quiet-score',name:'Quiet score',rules:{...presetRules('score'),disableShootingSound:true,disableKillConfirmationSound:true}},{id:'unlimited-ammo',name:'Unlimited ammo',rules:{...presetRules('score'),ammoUnlimited:true}}];
const rev=value=>Number.isInteger(value)&&value>=1&&value<=0xffffffff;
export function validArena(arena){
  try{return !!arena&&arena.names?.length===9&&arena.names.every(value=>nameValue(value)===value)&&arena.teams?.length===8&&arena.teams.every((team,id)=>team.id===id&&nameValue(team.name)===team.name&&colorValue(team.color)===team.color&&typeof team.lightsOff==='boolean')&&validRules(arena.rules)&&validRules(arena.defaults)&&['names','teams','rules','defaults'].every(key=>rev(arena.revisions?.[key]));}catch{return false;}
}
export function playerName(player,arena){return typeof player.name==='string'&&player.name?player.name:arena?.names?.[player.id-1]??DEFAULT_NAMES[player.id-1]??'PLAYER';}
export function playerTeam(player,arena){return Number.isInteger(player.team)&&player.team>=0&&player.team<=7?arena?.teams?.[player.team]??null:null;}
export function setupSynced(player,arena){return validArena(arena)&&['names','teams','rules','defaults'].every(key=>player.setupRevs?.[key]===arena.revisions[key]);}
export function colorSynced(player,arena){return !!playerTeam(player,arena)&&player.setupRevs?.teams===arena?.revisions?.teams;}
export function rgbaTint(color,amount=.14){const raw=color.slice(1),rgb=[0,2,4].map(at=>parseInt(raw.slice(at,at+2),16));return 'rgb('+rgb.map((value,index)=>Math.round([25,25,27][index]*(1-amount)+value*amount)).join(' ')+')';}
export function lifeState(player){if(player.receivingFirmware||player.updating)return 'transfer';if(!player.online||player.statusFresh===false)return 'offline';if(player.disabled===true)return 'disabled';if(player.paused===true)return 'paused';if(!player.playing)return 'idle';return player.alive===true||player.alive===1?'alive':player.respawns>0||player.lives>0?'respawning':'out';}
export function gameRowStyle(player,arena){return lifeState(player)!=='offline'&&colorSynced(player,arena)?'--row-color:'+playerTeam(player,arena).color+';--row-surface:'+rgbaTint(playerTeam(player,arena).color,.18):'';}
export function kitReady42(player,devices,meta){
  const main=devices.find(d=>d.kind==='gun'&&d.id===meta.mainPlayer);
  if(meta.controlVersion!==2||!main?.online||main.statusFresh===false||main.protocol!==5||!Number.isInteger(main.firmwareCode)||main.firmwareCode<402||!player.online||player.statusFresh===false||player.protocol!==5||!Number.isInteger(player.firmwareCode)||player.firmwareCode<402||player.disabled===true||player.teamConfirmed!==true||!setupSynced(player,meta.arena)||!player.front||!player.back||player.usbUploading||player.usbUnavailableTarget)return false;
  return ['Front','Back'].every(position=>devices.some(d=>d.kind==='target'&&d.gun===player.id&&d.position===position&&d.online&&d.statusFresh!==false&&d.finalized===true&&d.linked&&d.firmwareCode>=402));
}
export function gameValueKnown(d,match,mode='score'){
  return d.kind==='gun'&&d.match===match&&d.online&&d.statusFresh!==false&&!d.usbUploading&&!d.monitoringPaused&&(mode==='lives'?Number.isInteger(d.lives)&&d.lives>=0&&d.lives<=255:d.scoreFresh===true&&Number.isFinite(d.score));
}
export function gameStatsKnown(d,match){return d.kind==='gun'&&d.match===match&&d.online&&d.statusFresh!==false&&(d.statsFresh===true||(d.statsFresh!==false&&d.scoreFresh===true))&&Number.isInteger(d.kills)&&Number.isInteger(d.deaths);}
export function rankGamePlayers(devices,match,mode='score'){
  const known=d=>gameValueKnown(d,match,mode),key=mode==='lives'?'lives':'score';
  return devices.filter(d=>d.kind==='gun'&&d.match===match).sort((a,b)=>Number(known(b))-Number(known(a))||(known(a)?b[key]-a[key]||(gameStatsKnown(a,match)&&gameStatsKnown(b,match)?b.kills-a.kills||a.deaths-b.deaths:0):0)||a.id-b.id);
}
export function teamStandings(devices,arena,match,mode='score'){
  if(!validArena(arena)||!match)return [];
  return arena.teams.filter(team=>team.id!==0).map(team=>{
    const players=devices.filter(d=>d.kind==='gun'&&d.team===team.id&&d.match===match),reported=players.filter(d=>gameValueKnown(d,match,mode));
    const total=metric=>players.length&&players.every(d=>gameValueKnown(d,match,metric))?players.reduce((sum,d)=>sum+d[metric==='lives'?'lives':'score'],0):null;
    const exact=key=>players.length&&players.every(d=>gameStatsKnown(d,match))?players.reduce((sum,d)=>sum+d[key],0):null;
    return {...team,players:players.length,reported:reported.length,score:total('score'),lives:total('lives'),kills:exact('kills'),deaths:exact('deaths'),shots:players.length&&players.every(d=>d.online&&d.statusFresh!==false&&d.shotsKnown&&Number.isInteger(d.shots))?players.reduce((sum,d)=>sum+d.shots,0):null};
  }).filter(team=>team.players).sort((a,b)=>{const key=mode==='lives'?'lives':'score';return Number(b[key]!==null)-Number(a[key]!==null)||(a[key]!==null?b[key]-a[key]:0)||a.id-b.id;});
}
export function matchClock(devices,meta){
  const candidates=devices.filter(d=>d.kind==='gun'&&d.online&&d.statusFresh!==false&&d.playing&&d.match===meta.match&&Number.isFinite(d.remainingMs)&&d.remainingMs>=0);
  const epoch=Math.max(0,...candidates.map(d=>d.clockEpoch??0)),current=candidates.filter(d=>(d.clockEpoch??0)===epoch),latest=current.find(d=>d.id===meta.mainPlayer)??current[0];
  return latest?{remainingMs:latest.remainingMs,epoch:latest.clockEpoch??0,match:latest.match}:null;
}
export function formatClock(ms){if(!Number.isFinite(ms))return '—';const seconds=Math.ceil(Math.max(0,ms)/1000);return Math.floor(seconds/60).toString().padStart(2,'0')+':'+(seconds%60).toString().padStart(2,'0');}
export function settingsConfirmed(pending,devices,meta){
  if(meta.mainPlayer!==pending.mainPlayer||meta.mainTerm!==pending.mainTerm)return false;
  const arena=meta.arena;
  if(pending.kind==='team')return devices.some(d=>d.kind==='gun'&&d.id===pending.player&&d.online&&d.statusFresh!==false&&d.teamConfirmed&&d.team===pending.team&&d.setupRevs?.teams===pending.revision);
  const key=pending.kind==='name'?'names':pending.kind==='teamEntry'?'teams':['rules','resetRules'].includes(pending.kind)?'rules':pending.kind==='defaults'?'defaults':null;
  if(!key||arena?.revisions?.[key]!==pending.revision||!pending.players.every(id=>devices.some(d=>d.kind==='gun'&&d.id===id&&d.online&&d.setupRevs?.[key]===pending.revision)))return false;
  if(pending.kind==='name')return arena.names[pending.player-1]===pending.name;
  if(pending.kind==='teamEntry')return arena.teams[pending.team].name===pending.name&&arena.teams[pending.team].color===pending.color&&arena.teams[pending.team].lightsOff===pending.lightsOff;
  return Object.keys(pending.rules).every(key=>arena[pending.kind==='defaults'?'defaults':'rules'][key]===pending.rules[key]);
}
export function killAccuracy(player){return player.shotsKnown!==false&&Number.isInteger(player.kills)&&Number.isInteger(player.shots)&&player.shots>0?player.kills/player.shots:null;}
export function kdRatio(player){return Number.isInteger(player.kills)&&Number.isInteger(player.deaths)?player.deaths?player.kills/player.deaths:player.kills?'∞':0:null;}
