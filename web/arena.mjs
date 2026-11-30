import {nameValue,colorValue,validRules} from './control-wire.mjs';

export const DEFAULT_NAMES=['MICHAEL','PAM','JIM','DWIGHT','TOBY','RYAN','KEVIN','CREED','ANGELA'];
export const DEFAULT_TEAMS=[['SOLO','#8d8d94'],['RED','#df665d'],['BLUE','#629fd9'],['GREEN','#68b984'],['YELLOW','#d9b45a'],['PURPLE','#ab86cc'],['ORANGE','#df9a5e'],['CYAN','#69bdc6']].map(([name,color],id)=>({id,name,color}));
export const DEFAULT_RULES={respawnMs:8000,reloadMs:2000,fireIntervalMs:100,ammoMax:40,healthMax:1,respawns:3,returns:255,minutes:20,lights:true,friendlyFire:true,hitFront:0,hitBack:0,killFront:100,killBack:100};
const rev=value=>Number.isInteger(value)&&value>=1&&value<=0xffffffff;
export function validArena(arena){
  try{return !!arena&&arena.names?.length===9&&arena.names.every(value=>nameValue(value)===value)&&arena.teams?.length===8&&arena.teams.every((team,id)=>team.id===id&&nameValue(team.name)===team.name&&colorValue(team.color)===team.color)&&validRules(arena.rules)&&['names','teams','rules'].every(key=>rev(arena.revisions?.[key]));}catch{return false;}
}
export function playerName(player,arena){return typeof player.name==='string'&&player.name?player.name:arena?.names?.[player.id-1]??DEFAULT_NAMES[player.id-1]??'PLAYER';}
export function playerTeam(player,arena){return Number.isInteger(player.team)&&player.team>=0&&player.team<=7?arena?.teams?.[player.team]??null:null;}
export function setupSynced(player,arena){return validArena(arena)&&['names','teams','rules'].every(key=>player.setupRevs?.[key]===arena.revisions[key]);}
export function colorSynced(player,arena){return !!playerTeam(player,arena)&&player.setupRevs?.teams===arena?.revisions?.teams;}
export function rgbaTint(color,amount=.14){const raw=color.slice(1),rgb=[0,2,4].map(at=>parseInt(raw.slice(at,at+2),16));return 'rgb('+rgb.map((value,index)=>Math.round([25,25,27][index]*(1-amount)+value*amount)).join(' ')+')';}
export function lifeState(player){if(player.receivingFirmware||player.updating)return 'transfer';if(!player.online||player.statusFresh===false)return 'offline';if(!player.playing)return 'idle';return player.alive===true||player.alive===1?'alive':player.respawns>0?'respawning':'out';}
export function gameRowStyle(player,arena){return lifeState(player)==='alive'&&colorSynced(player,arena)?'--row-color:'+playerTeam(player,arena).color+';--row-surface:'+rgbaTint(playerTeam(player,arena).color,.18):'';}
export function kitReady41(player,devices,meta){
  const main=devices.find(d=>d.kind==='gun'&&d.id===meta.mainPlayer);
  if(meta.controlVersion!==1||!main?.online||main.statusFresh===false||main.protocol!==5||!Number.isInteger(main.firmwareCode)||main.firmwareCode<401||!player.online||player.statusFresh===false||player.protocol!==5||!Number.isInteger(player.firmwareCode)||player.firmwareCode<401||player.teamConfirmed!==true||!setupSynced(player,meta.arena)||!player.front||!player.back||player.usbUploading||player.usbUnavailableTarget)return false;
  return ['Front','Back'].every(position=>devices.some(d=>d.kind==='target'&&d.gun===player.id&&d.position===position&&d.online&&d.statusFresh!==false&&d.finalized===true&&d.linked&&d.firmwareCode>=401));
}
export function rankGamePlayers(devices,match){
  const known=d=>d.match===match&&d.online&&d.scoreFresh&&Number.isFinite(d.score)&&Number.isInteger(d.kills)&&Number.isInteger(d.deaths);
  return devices.filter(d=>d.kind==='gun'&&d.match===match).sort((a,b)=>Number(known(b))-Number(known(a))||(known(a)?b.score-a.score||b.kills-a.kills||a.deaths-b.deaths:0)||a.id-b.id);
}
export function teamStandings(devices,arena,match){
  if(!validArena(arena)||!match)return [];
  return arena.teams.filter(team=>team.id!==0).map(team=>{
    const players=devices.filter(d=>d.kind==='gun'&&d.team===team.id&&d.match===match),reported=players.filter(d=>d.online&&d.scoreFresh&&Number.isFinite(d.score));
    return {...team,players:players.length,reported:reported.length,score:players.length&&reported.length===players.length?reported.reduce((sum,d)=>sum+d.score,0):null};
  }).filter(team=>team.players).sort((a,b)=>Number(b.score!==null)-Number(a.score!==null)||(a.score!==null?b.score-a.score:0)||a.id-b.id);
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
  const key=pending.kind==='name'?'names':pending.kind==='teamEntry'?'teams':pending.kind==='rules'?'rules':null;
  if(!key||arena?.revisions?.[key]!==pending.revision||!pending.players.every(id=>devices.some(d=>d.kind==='gun'&&d.id===id&&d.online&&d.setupRevs?.[key]===pending.revision)))return false;
  if(pending.kind==='name')return arena.names[pending.player-1]===pending.name;
  if(pending.kind==='teamEntry')return arena.teams[pending.team].name===pending.name&&arena.teams[pending.team].color===pending.color;
  return Object.keys(pending.rules).every(key=>arena.rules[key]===pending.rules[key]);
}
