import {nameValue,colorValue,validRules,rulesEqual} from './control-wire.mjs';
import {DEFAULT_PLAYER_NAMES} from './equipment-config.mjs';

export const DEFAULT_NAMES=[...DEFAULT_PLAYER_NAMES];
// Independent gameplay floors, not the current gun/target release labels.
export const GAMEPLAY_MINIMUM={gun:412,target:412};
// Current Demo/new choices only. Reported catalogues and historical RGB stay exact.
export const DEFAULT_TEAMS=[['PINK','#ff00aa'],['RED','#ff0000'],['BLUE','#0000ff'],['GREEN','#00ff00'],['YELLOW','#ffff00'],['PURPLE','#ff00ff'],['ORANGE','#ff4000'],['CYAN','#00ffff'],['AQUA','#00ff80'],['LIME','#80ff00'],['AZURE','#0040ff'],['ROSE','#ff0040'],['GOLD','#ffc000'],['CORAL','#ff6040'],['VIOLET','#8000ff'],['WHITE','#ffffff']].map(([name,color],id)=>({id,name,color,lightsOff:false}));
export const DEFAULT_RULES={mode:'score',respawnMs:8000,reloadMs:2000,fireIntervalMs:120,ammoMax:40,lives:255,minutes:20,lights:true,friendlyFire:true,ammoUnlimited:false,holdToFire:false,disableShootingSound:false,disableKillConfirmationSound:false,irCorrection:true,unsafeIr:false,killFront:100,killBack:100,deathFront:-50,deathBack:-50};
export const presetRules=mode=>({...DEFAULT_RULES,mode,lives:mode==='lives'?5:255,minutes:mode==='lives'?0:20});
export const DEFAULT_PRESETS=[{id:'classic-score',name:'Classic score',rules:presetRules('score')},{id:'last-team',name:'Last team standing',rules:presetRules('lives')},{id:'quiet-score',name:'Quiet score',rules:{...presetRules('score'),disableShootingSound:true,disableKillConfirmationSound:true}},{id:'unlimited-ammo',name:'Unlimited ammo',rules:{...presetRules('score'),ammoUnlimited:true}}];
const rev=value=>Number.isInteger(value)&&value>=1&&value<=0xffffffff;
export function validArena(arena){
  try{return !!arena&&((arena.names?.length===9&&arena.teams?.length===8)||(arena.names?.length===15&&arena.teams?.length===16))&&arena.names.every(value=>nameValue(value)===value)&&arena.teams.every((team,id)=>team.id===id&&nameValue(team.name)===team.name&&colorValue(team.color)===team.color&&typeof team.lightsOff==='boolean')&&validRules(arena.rules)&&validRules(arena.defaults)&&['names','teams','rules','defaults'].every(key=>rev(arena.revisions?.[key]));}catch{return false;}
}
export function playerName(player,arena){return typeof player.name==='string'&&player.name?player.name:arena?.names?.[player.id-1]??DEFAULT_NAMES[player.id-1]??'PLAYER';}
export function playerTeam(player,arena){return Number.isInteger(player.team)&&player.team>=0&&player.team<(arena?.teams?.length??16)?arena?.teams?.[player.team]??null:null;}
export function setupSynced(player,arena){return validArena(arena)&&['names','teams','rules','defaults'].every(key=>player.setupRevs?.[key]===arena.revisions[key]);}
export function colorSynced(player,arena){return !!playerTeam(player,arena)&&player.setupRevs?.teams===arena?.revisions?.teams;}
export function rgbaTint(color,amount=.14){const raw=color.slice(1),rgb=[0,2,4].map(at=>parseInt(raw.slice(at,at+2),16));return 'rgb('+rgb.map((value,index)=>Math.round([25,25,27][index]*(1-amount)+value*amount)).join(' ')+')';}
export function lifeState(player,mode=null){if(player.receivingFirmware||player.updating)return 'transfer';if(!player.online||player.statusFresh===false)return 'offline';if(player.disabled===true)return 'disabled';if(player.paused===true)return 'paused';if(!player.playing)return 'idle';return player.alive===true||player.alive===1?'alive':mode==='score'||player.respawnsUnlimited===true||player.respawns>0||player.lives>0?'respawning':'out';}
export function gameRowStyle(player,arena){return lifeState(player)!=='offline'&&colorSynced(player,arena)?'--row-color:'+playerTeam(player,arena).color+';--row-surface:'+rgbaTint(playerTeam(player,arena).color,.18):'';}
export function kitReady42(player,devices,meta){
  const main=devices.find(d=>d.kind==='gun'&&d.id===meta.mainPlayer),minimum=meta.controlVersion>=4?(main?.firmwareCode>=412?412:main?.firmwareCode>=411?411:main?.firmwareCode>=410?410:main?.firmwareCode>=409?409:408):meta.controlVersion===3?(main?.firmwareCode>=407?407:main?.firmwareCode>=406?406:main?.firmwareCode>=405?405:main?.firmwareCode>=404?404:403):402;
  const gunMinimum=main?.firmwareCode>=413?GAMEPLAY_MINIMUM.gun:minimum,targetMinimum=main?.firmwareCode>=413?GAMEPLAY_MINIMUM.target:minimum;
  if(main?.lowPower===true||meta.lowPower===true||player.lowPower===true||minimum>=410&&(main?.lowPower!==false||player.lowPower!==false))return false;
  if(![2,3,4].includes(meta.controlVersion)||(meta.controlVersion>=3&&meta.arena?.teamPolicy!=='all-teams')||!main?.online||main.statusFresh===false||main.protocol!==5||!Number.isInteger(main.firmwareCode)||main.firmwareCode<gunMinimum||!player.online||player.statusFresh===false||player.protocol!==5||!Number.isInteger(player.firmwareCode)||player.firmwareCode<gunMinimum||player.disabled===true||player.teamConfirmed!==true||!setupSynced(player,meta.arena)||!player.front||!player.back||player.usbUploading||player.usbUnavailableTarget)return false;
  return ['Front','Back'].every(position=>devices.some(d=>d.kind==='target'&&d.gun===player.id&&d.position===position&&d.online&&d.statusFresh!==false&&d.finalized===true&&d.linked&&d.firmwareCode>=targetMinimum&&d.lowPower!==true&&(targetMinimum<410||d.lowPower===false)));
}
export function startReadinessReason(player,devices,meta){
  if(!player)return 'Not ready';
  if(kitReady42(player,devices,meta))return ''; // The canonical predicate alone determines eligibility.
  if(!player.online||player.statusFresh===false)return 'Offline';
  const main=devices.find(d=>d.kind==='gun'&&d.id===meta.mainPlayer);
  if(!main?.online||main.statusFresh===false)return 'Main offline';
  if(main.lowPower===true||meta.lowPower===true)return 'Main low power';
  if(player.lowPower===true)return 'Low power';
  // These label thresholds mirror existing old-frame acceptance, not release numbers.
  const minimum=meta.controlVersion>=4?(main.firmwareCode>=412?412:main.firmwareCode>=411?411:main.firmwareCode>=410?410:main.firmwareCode>=409?409:408):meta.controlVersion===3?(main.firmwareCode>=407?407:main.firmwareCode>=406?406:main.firmwareCode>=405?405:main.firmwareCode>=404?404:403):402;
  const gunMinimum=main.firmwareCode>=413?GAMEPLAY_MINIMUM.gun:minimum,targetMinimum=main.firmwareCode>=413?GAMEPLAY_MINIMUM.target:minimum;
  if(![2,3,4].includes(meta.controlVersion)||main.protocol!==5||player.protocol!==5)return 'Needs update';
  if(!Number.isInteger(main.firmwareCode)||!Number.isInteger(player.firmwareCode))return 'Firmware unknown';
  if(main.firmwareCode<gunMinimum||player.firmwareCode<gunMinimum)return 'Needs update';
  if(minimum>=410&&main.lowPower!==false)return 'Main power unknown';
  if(minimum>=410&&player.lowPower!==false)return 'Power unknown';
  if(player.usbUploading||player.usbUnavailableTarget)return 'Updating';
  if(player.disabled===true)return 'Disabled';
  if(player.teamConfirmed!==true)return 'Choose team';
  if(!setupSynced(player,meta.arena))return 'Sync settings';
  const positions=['Front','Back'],kit=positions.map(position=>devices.filter(d=>d.kind==='target'&&d.gun===player.id&&d.position===position));
  if(kit.every(members=>!members.length))return 'Targets missing';
  for(let index=0;index<kit.length;index++){
    const position=positions[index],members=kit[index];
    if(!members.length)return position+' missing';
    const fresh=members.filter(d=>d.online&&d.statusFresh!==false);
    if(!fresh.length)return position+' offline';
    if(fresh.some(d=>d.finalized===true&&d.linked&&d.firmwareCode>=targetMinimum&&d.lowPower!==true&&(targetMinimum<410||d.lowPower===false)))continue;
    const target=fresh.find(d=>d.finalized===true&&d.linked)??fresh[0];
    if(target.lowPower===true)return position+' low power';
    if(!Number.isInteger(target.firmwareCode))return 'Firmware unknown';
    if(target.firmwareCode<targetMinimum)return 'Needs update';
    if(targetMinimum>=410&&target.lowPower!==false)return position+' power unknown';
    if(target.finalized!==true||!target.linked)return 'Pairing incomplete';
  }
  if(!player.front&&!player.back)return 'Targets missing';
  if(!player.front)return 'Front missing';
  if(!player.back)return 'Back missing';
  return 'Not ready';
}
export function lowPowerStartReason(devices,meta,selected=null){
  const main=devices.find(d=>d.kind==='gun'&&d.id===meta.mainPlayer);
  if(main?.lowPower===true||meta.lowPower===true)return 'Low power is on';
  if(main?.firmwareCode>=410&&main.lowPower!==false)return 'Waiting for Main power state';
  const players=selected??devices.filter(d=>d.kind==='gun'&&d.online).map(d=>d.id),ids=new Set(players);
  const selectedDevices=devices.filter(d=>d.kind==='gun'?ids.has(d.id):d.kind==='target'&&ids.has(d.gun));
  if(selectedDevices.some(d=>d.lowPower===true))return 'Turn low power off for selected kits';
  if(main?.firmwareCode>=410&&selectedDevices.some(d=>d.online&&d.statusFresh!==false&&d.firmwareCode>=410&&d.lowPower!==false))return 'Waiting for equipment power state';
  return '';
}
export function gameValueKnown(d,match,mode='score'){
  return d.kind==='gun'&&d.match===match&&d.online&&d.statusFresh!==false&&!d.usbUploading&&!d.monitoringPaused&&(mode==='lives'?Number.isInteger(d.lives)&&d.lives>=0&&d.lives<=255:d.scoreFresh===true&&Number.isFinite(d.score));
}
export function gameStatsKnown(d,match){return d.kind==='gun'&&d.match===match&&d.online&&d.statusFresh!==false&&(d.statsFresh===true||(d.statsFresh!==false&&d.scoreFresh===true))&&Number.isInteger(d.kills)&&Number.isInteger(d.deaths);}
export function scopeGameReports(devices,descriptor,match){
  if(descriptor?.descriptorKnown!==true||!Number.isInteger(descriptor.participantMask)||descriptor.participantMask<1||descriptor.participantMask>32767)return devices;
  if(!Number.isInteger(match)||match<1||match>65535)return devices.filter(d=>d.kind!=='gun'||Number.isInteger(d.id)&&d.id>=1&&d.id<=15&&Boolean(descriptor.participantMask&(1<<(d.id-1))));
  const result=devices.filter(d=>d.kind!=='gun');
  for(let id=1;id<=15;id++)if(descriptor.participantMask&(1<<(id-1))){const d=devices.find(d=>d.kind==='gun'&&d.id===id&&d.match===match);result.push(d??{kind:'gun',id,match,reportMissing:true,seen:false,online:false,statusFresh:false,scoreFresh:false,statsFresh:false,team:null,lives:null,alive:null,playing:null,score:null,kills:null,deaths:null,shots:null,shotsKnown:false,ammo:null,ammoMax:null,front:0,back:0});}return result;
}
export function rankGamePlayers(devices,match,mode='score',policyKnown=true){
  if(!policyKnown)return devices.filter(d=>d.kind==='gun'&&d.match===match).sort((a,b)=>a.id-b.id);
  const known=d=>gameValueKnown(d,match,mode),key=mode==='lives'?'lives':'score';
  return devices.filter(d=>d.kind==='gun'&&d.match===match).sort((a,b)=>Number(known(b))-Number(known(a))||(known(a)?b[key]-a[key]||(gameStatsKnown(a,match)&&gameStatsKnown(b,match)?b.kills-a.kills||a.deaths-b.deaths:0):0)||a.id-b.id);
}
export function teamStandings(devices,arena,match,mode='score',teamPolicy='zero-is-solo'){
  if(!validArena(arena)||!match)return [];
  const policyKnown=['all-teams','zero-is-solo'].includes(teamPolicy),unknownTeam=!policyKnown||devices.some(d=>d.kind==='gun'&&d.match===match&&(!Number.isInteger(d.team)||d.team<0||d.team>=arena.teams.length));
  return arena.teams.filter(team=>!policyKnown||teamPolicy==='all-teams'||team.id!==0).map(team=>{
    const players=devices.filter(d=>d.kind==='gun'&&d.team===team.id&&d.match===match),reported=players.filter(d=>gameValueKnown(d,match,mode));
    const total=metric=>!unknownTeam&&players.length&&players.every(d=>gameValueKnown(d,match,metric))?players.reduce((sum,d)=>sum+d[metric==='lives'?'lives':'score'],0):null;
    const exact=key=>!unknownTeam&&players.length&&players.every(d=>gameStatsKnown(d,match))?players.reduce((sum,d)=>sum+d[key],0):null;
    return {...team,players:players.length,participantsKnown:!unknownTeam,reported:reported.length,score:total('score'),lives:total('lives'),kills:exact('kills'),deaths:exact('deaths'),shots:!unknownTeam&&players.length&&players.every(d=>d.online&&d.statusFresh!==false&&d.shotsKnown&&Number.isInteger(d.shots))?players.reduce((sum,d)=>sum+d.shots,0):null};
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
  if(pending.kind==='team')return devices.some(d=>d.kind==='gun'&&d.id===pending.player&&d.online&&d.statusFresh!==false&&d.teamConfirmed&&d.team===pending.team&&(pending.version>=3?Number.isInteger(d.adminRevision)&&d.adminRevision>=pending.revision&&d.setupRevs?.teams===pending.catalogueRevision&&arena.revisions.teams===pending.catalogueRevision:d.setupRevs?.teams===pending.revision));
  const key=pending.kind==='name'?'names':pending.kind==='teamEntry'?'teams':['rules','resetRules'].includes(pending.kind)?'rules':pending.kind==='defaults'?'defaults':null;
  if(!key||arena?.revisions?.[key]!==pending.revision||!pending.players.every(id=>devices.some(d=>d.kind==='gun'&&d.id===id&&d.online&&d.setupRevs?.[key]===pending.revision)))return false;
  if(pending.kind==='name')return arena.names[pending.player-1]===pending.name;
  if(pending.kind==='teamEntry')return arena.teams[pending.team].name===pending.name&&arena.teams[pending.team].color===pending.color&&arena.teams[pending.team].lightsOff===pending.lightsOff;
  return rulesEqual(pending.rules,arena[pending.kind==='defaults'?'defaults':'rules']);
}
export function killAccuracy(player){return player.shotsKnown!==false&&Number.isInteger(player.kills)&&Number.isInteger(player.shots)&&player.shots>0?player.kills/player.shots:null;}
export function kdRatio(player){return Number.isInteger(player.kills)&&Number.isInteger(player.deaths)?player.deaths?player.kills/player.deaths:player.kills?'∞':0:null;}
