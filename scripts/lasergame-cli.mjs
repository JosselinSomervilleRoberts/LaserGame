#!/usr/bin/env node
import {validateHost,requestHost,gameControlReady43} from './real-source.mjs';
import {CONTROL_MIME,ACK_MIME,namedCommand,decodeCommand,decodeAck} from '../web/control-wire.mjs';
import {syncEquipment} from './sync-equipment.mjs';
import {kitReady42} from '../web/arena.mjs';

// Same API/packed encoder as the UI: no hidden device mutations or serial open.
// Read commands are safe without confirmation; admin commands require --confirm.
const args=process.argv.slice(2);
function option(name){const index=args.indexOf(name);if(index<0)return undefined;const value=args[index+1];args.splice(index,2);return value;}
const origin=validateHost(option('--url')??'http://127.0.0.1:8766',{allowLoopback:true});
const confirmed=args.includes('--confirm');if(confirmed)args.splice(args.indexOf('--confirm'),1);
const allowUsb=args.includes('--allow-usb-reset');if(allowUsb)args.splice(args.indexOf('--allow-usb-reset'),1);
const command=args.shift()??'status';
const local=new URL(origin).hostname==='127.0.0.1';
const direct={origin};
async function request(path,method='GET',body){
  if(!local&&method==='GET'&&path==='/api/devices')return JSON.parse((await requestHost(direct,path)).text);
  const packed=body instanceof Uint8Array;
  const response=await fetch(origin+path,{method,redirect:'error',signal:AbortSignal.timeout(path==='/api/connect'?45000:10000),
    headers:method==='POST'?{'X-LaserGame-Control':'1','Content-Type':packed?CONTROL_MIME:'application/json'}:{},
    body:body===undefined?undefined:packed?body:JSON.stringify(body)});
  const limit=path==='/api/history'?5*1024*1024:path==='/api/presets'?128*1024:65536,reader=response.body.getReader();let size=0;const pieces=[];
  try{for(;;){const value=await reader.read();if(value.done)break;size+=value.value.length;if(size>limit)throw new Error('Response too large');pieces.push(value.value);}}
  catch(error){await reader.cancel();throw error;}
  finally{reader.releaseLock();}
  const bytes=Buffer.concat(pieces.map(p=>Buffer.from(p))),mime=(response.headers.get('content-type')??'').split(';')[0];
  let result;
  if(mime===ACK_MIME)result=decodeAck(bytes,4);
  else{try{result=JSON.parse(bytes);}catch{throw new Error('Unexpected API response');}}
  if(!response.ok)throw new Error(result.error?.message??result.message??'HTTP '+response.status);
  return result;
}
function requireConfirmation(){if(!confirmed)throw new Error('Use --confirm for an admin/connection action. Nothing was sent.');}
async function admin(kind,parameters={},snapshot){
  requireConfirmation();const data=snapshot??await request('/api/devices');
  if(!gameControlReady43(data))throw new Error('Firmware 4.8 with the fifteen-player policy is required; no command was sent');
  if(kind==='match'&&parameters.action==='start'&&data.devices?.some(d=>d.kind==='gun'&&d.id===data.mainPlayer&&d.firmwareCode>=404)){
    const participants=data.devices.filter(d=>d.kind==='gun'&&kitReady42(d,data.devices,data)).reduce((mask,d)=>mask|(1<<(d.id-1)),0);
    if(!participants)throw new Error('No ready participants; no command was sent');
    parameters={...parameters,participants,match:0};
  }
  const bytes=namedCommand(kind,{version:4,mainPlayer:data.mainPlayer,mainTerm:data.mainTerm,match:data.match??0,...parameters}),ticket=decodeCommand(bytes),ack=await request('/api/command','POST',bytes);
  if(ack.requestId!==ticket.requestId||ack.version!==3||ack.code!==0)throw new Error('Command was not confirmed; it was not repeated');
  return {ack,confirmation:'Accepted. Verify the reported revision/state with status; an ACK is not proof of every device.'};
}
try{
  let result;
  if(command==='status')result=await request(local?'/api/source':'/api/devices');
  else if(command==='inventory'||command==='logs'||command==='debug'){
    if(local)result=await request('/api/debug/'+({inventory:'inventory',logs:'log',debug:'bundle'}[command]));
    else{const snapshot=await request('/api/devices');result=command==='inventory'?snapshot.devices:command==='logs'?snapshot.events:snapshot;}
  }
  else if(command==='history')result=await request('/api/history');
  else if(command==='presets'){
    if(!args.length)result=await request('/api/presets');
    else{
      requireConfirmation();
      if(args[0]==='save')result=await request('/api/presets','POST',{action:'save',preset:JSON.parse(args[1])});
      else if(args[0]==='delete')result=await request('/api/presets','POST',{action:'delete',id:args[1]});
      else throw new Error('Use presets, presets save JSON --confirm, or presets delete ID --confirm');
    }
  }
  else if(command==='rules'||command==='defaults'){
    const data=await request('/api/devices');
    if(!args.length)result=data.arena?.[command];
    else result=await admin(command,{rules:JSON.parse(args[0]),expectedRevision:data.arena?.revisions?.[command]??0},data);
  }else if(command==='free-for-all'){
    requireConfirmation();const data=await request('/api/devices'),roster=await syncEquipment();
    if(data.meta?.gameEnded===false||data.devices?.some(d=>d.kind==='gun'&&d.online&&d.playing))throw new Error('Stop the game before setup');
    if(data.setup?.known!==true||data.setup.busy)throw new Error('Wait for settled Main setup status');
    const ids=args[0]?args[0].split(',').map(Number):roster.guns.map(gun=>gun.id);
    if(!ids.length||ids.length>15||new Set(ids).size!==ids.length||ids.some(id=>!Number.isInteger(id)||id<1||id>15))throw new Error('Select one to fifteen unique gun IDs');
    for(const id of ids){const gun=data.devices.find(d=>d.kind==='gun'&&d.id===id);
      if(!gun?.online||gun.statusFresh===false||gun.firmwareCode<408||!Number.isInteger(gun.adminRevision)||gun.adminRevision<1||gun.controlReady!==true)throw new Error('Gun '+id+' is not fresh and ready for setup');}
    result=await admin('freeForAll',{assignments:ids.sort((a,b)=>a-b).map((player,team)=>({player,team})),expectedRevision:data.arena?.revisions?.teams??0},data);
  }else if(command==='connect'){
    requireConfirmation();result=await request('/api/connect','POST',{mode:args[0]??'auto',confirmReset:allowUsb});
  }else if(command==='refresh'){
    requireConfirmation();result=await request('/api/refresh','POST',{confirmReset:allowUsb});
  }else if(['start','stop','pause','resume'].includes(command))result=await admin('match',{action:command});
  else if(command==='sync')result=await admin('match',{action:'synchronize'});
  else if(command==='cheats-reset')result=await admin('match',{action:'clear-cheats'});
  else if(['kill','revive','disable','enable','disconnect','lights-on','lights-off'].includes(command)){
    const player=Number(args[0]);if(!Number.isInteger(player)||player<1||player>15)throw new Error('Player ID must be 1..15');
    result=await admin('player',{player,action:command});
  }else if(command==='cheats')result=await admin('cheats',{player:Number(args[0]),cheats:Number(args[1])});
  else if(command==='reset-rules'){
    const data=await request('/api/devices');result=await admin('resetRules',{expectedRevision:data.arena?.revisions?.rules??0},data);
  }else throw new Error('Commands: status, inventory, logs, debug, history, presets [save JSON|delete ID], rules, defaults, connect, refresh, start, stop, pause, resume, sync, free-for-all [IDs], cheats-reset, kill/revive/disable/enable ID, lights-on/off ID, cheats ID MASK, reset-rules');
  console.log(JSON.stringify(result,null,2));
}catch(error){console.error(error.message);process.exitCode=1;}
