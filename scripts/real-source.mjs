import {decodeMonitor,MONITOR_MIME} from './monitor-wire.mjs';
import {CONTROL_MIME,ACK_MIME,decodeCommand,decodeAck,ACK_MESSAGES} from '../web/control-wire.mjs';
import {BUILDS_MIME,decodeBuilds} from './build-wire.mjs';
import {request as httpRequest} from 'node:http';

export class ConnectionError extends Error {
  constructor(code,message) { super(message); this.code=code; }
}
export function gameControlReady43(data){
  if(data?.controlVersion!==4||data.arena?.teamPolicy!=='all-teams'||data.mainReady!==true)return false;
  if(!Number.isInteger(data.hostPlayer)||data.hostPlayer<1||data.hostPlayer>15||!Number.isInteger(data.mainPlayer)||data.mainPlayer<1||data.mainPlayer>15)return false;
  const version=typeof data.firmware==='string'&&/^(\d+)\.(\d{1,2})$/.exec(data.firmware);
  if(data.firmware!==undefined&&!version)return false;
  const host=data.devices?.find(d=>d.kind==='gun'&&d.id===data.hostPlayer);
  const code=version?Number(version[1])*100+Number(version[2]):host?.firmwareCode;
  if(!Number.isInteger(code)||code<408||code>65535||data.arena?.names?.length!==15||data.arena?.teams?.length!==16)return false;
  if(data.hostPlayer===data.mainPlayer)return true;
  const main=data.devices?.find(d=>d.kind==='gun'&&d.id===data.mainPlayer);
  return !!main?.online&&main.statusFresh!==false&&main.protocol===5&&Number.isInteger(main.firmwareCode)&&main.firmwareCode>=408&&main.firmwareCode<=65535;
}
function transportError(error) {
  if(error instanceof ConnectionError)return error;
  const code=error.cause?.code??error.code;
  if(error.name==='TimeoutError'||error.name==='AbortError'||code==='ETIMEDOUT'||code==='UND_ERR_CONNECT_TIMEOUT')return new ConnectionError('TIMEOUT','The gun API timed out. Check its power and the selected home or LaserGame network.');
  if(code==='ECONNREFUSED')return new ConnectionError('CONNECTION_REFUSED','The address is reachable but its API port is closed. Check the gun firmware and API startup.');
  return new ConnectionError('NETWORK_UNREACHABLE','Cannot reach the gun API. Check the address and the selected home or LaserGame network.');
}
export function validateHost(text,{allowLoopback=false}={}) {
  let url;
  try{url=new URL(text);}catch{throw new ConnectionError('INVALID_ADDRESS','Use the host gun HTTP address, for example http://192.168.4.1');}
  const parts=url.hostname.split('.');
  if(parts.length!==4||parts.some(p=>!/^\d+$/.test(p)||Number(p)>255))throw new ConnectionError('INVALID_ADDRESS','Use a private IPv4 address');
  const [a,b]=parts.map(Number);
  const privateIP=a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(allowLoopback&&a===127);
  if(!privateIP||url.protocol!=='http:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash||(!allowLoopback&&url.port&&url.port!=='80'))throw new ConnectionError('INVALID_ADDRESS','Use the private HTTP base address only, without a path or embedded password');
  return url.origin;
}
export async function readBounded(response) {
  const reader=response.body.getReader();let text='',length=0;const decoder=new TextDecoder();
  try{for(;;){const {value,done}=await reader.read();if(done)break;length+=value.length;if(length>65536)throw new ConnectionError('RESPONSE_TOO_LARGE','The host returned more than 64 KB instead of a bounded game API response.');text+=decoder.decode(value,{stream:true});}}
  catch(error){await reader.cancel();throw error;}
  finally{reader.releaseLock();}
  return text;
}
export async function readBoundedBytes(response){
  const reader=response.body.getReader(),chunks=[];let length=0;
  try{for(;;){const {value,done}=await reader.read();if(done)break;length+=value.byteLength;if(length>65536)throw new ConnectionError('RESPONSE_TOO_LARGE','The host returned more than 64 KB instead of a bounded game API response');chunks.push(Buffer.from(value));}}
  catch(error){await reader.cancel();throw error;}
  finally{reader.releaseLock();}
  return Buffer.concat(chunks,length);
}
export function validateSnapshot(status,text) {
  if(status===401||status===403)throw new ConnectionError('AUTH_FAILED','Access rejected. Join the protected gun/home network and install firmware 4.0; this app uses password-free game access.');
  if(status===404)throw new ConnectionError('API_NOT_FOUND','This device does not expose /api/devices. Check the address and install the current API firmware.');
  if(status!==200){
    let error;try{error=JSON.parse(text).error;}catch{}
    if(error&&typeof error.code==='string'&&/^[A-Z][A-Z0-9_]{0,63}$/.test(error.code)&&typeof error.message==='string')throw new ConnectionError(error.code,error.message);
  }
  if(status===503)throw new ConnectionError('HOST_BUSY','The gun API reports low memory or is busy. Wait a moment and retry.');
  if(status!==200)throw new ConnectionError('HTTP_ERROR','The gun API returned HTTP '+status+'.');
  let data;
  try{data=JSON.parse(text);}catch{throw new ConnectionError('INVALID_RESPONSE','The address returned something other than game API JSON. Check that it is the gun, not a router.');}
  if(data.demo!==false||data.protocol!==5||!Array.isArray(data.devices))throw new ConnectionError('PROTOCOL_MISMATCH','The source is not serving real protocol-v5 game data. Check the firmware and connection.');
  if(data.mainReady!==undefined&&typeof data.mainReady!=='boolean')throw new ConnectionError('INVALID_RESPONSE','Invalid Main discovery readiness flag');
  const expanded=data.controlVersion===4,players=expanded?15:9,capacity=expanded?48:40;
  if(data.devices.length>capacity)throw new ConnectionError('RESPONSE_TOO_LARGE','The gun returned more than '+capacity+' devices');
  for(const device of data.devices){
    const maximum=device.kind==='gun'?players:device.kind==='target'?254:0;
    const prefix=device.kind==='gun'?'32':'50';
    if(!Number.isInteger(device.id)||device.id<1||device.id>maximum||device.mac!=='32:32:32:32:'+prefix+':'+device.id.toString(16).padStart(2,'0'))
      throw new ConnectionError('INVALID_RESPONSE','A device report has an invalid identity');
  }
  return data;
}
export function snapshotPages(data){
  const pages=data.pages??1;
  const maximum=data.controlVersion===4?6:5;
  if(!Number.isInteger(pages)||pages<1||pages>maximum||(data.page!==undefined&&data.page!==0))throw new ConnectionError('INVALID_RESPONSE','Invalid snapshot page count or first page');
  if(pages>1&&(!Number.isInteger(data.hostPlayer)||data.hostPlayer<1||data.hostPlayer>15||!Number.isInteger(data.mainTerm)||data.mainTerm<1||data.devices.length>8))throw new ConnectionError('INVALID_RESPONSE','Invalid paginated source identity');
  return pages;
}
export function mergeSnapshotPage(data,next,page){
  if(next.page!==page||next.pages!==data.pages||next.hostPlayer!==data.hostPlayer||next.mainPlayer!==data.mainPlayer||next.mainTerm!==data.mainTerm)
    throw new ConnectionError('SOURCE_CHANGED','Gun identity or main changed while reading reports');
  const maximum=data.controlVersion===4?48:40;
  if(next.devices.length>8||data.devices.length+next.devices.length>maximum)throw new ConnectionError('RESPONSE_TOO_LARGE','Invalid snapshot page size');
  const seen=new Set(data.devices.map(device=>device.mac));
  for(const device of next.devices){if(seen.has(device.mac))throw new ConnectionError('SOURCE_CHANGED','Device registry changed while reading reports');seen.add(device.mac);}
  data.devices.push(...next.devices);
}
async function requestOne(config,path,{method='GET',body,headers={}}={}) {
  let response;
  const command=path==='/api/command'&&method==='POST'?decodeCommand(body):null;
  if(command?.version>=3&&config.mainPlayer!==undefined&&(command.mainPlayer!==config.mainPlayer||command.mainTerm!==config.mainTerm))
    throw new ConnectionError('SOURCE_CHANGED','Main changed before dispatch; nothing was sent');
  const imageBegin=method==='POST'&&path==='/api/image'&&config.password&&new URLSearchParams(body).has('kind');
  const cacheWrite=method==='POST'&&config.password&&['/api/image','/api/chunk','/api/blob'].includes(path);
  const dispatchWrite=method==='POST'&&config.password&&['/api/dispatch','/api/home'].includes(path);
  if(cacheWrite||dispatchWrite){
    // One minimal, non-pooled TCP transaction per committed chunk. No chunked
    // request framing, compression negotiation or implicit socket reuse.
    const bytes=Buffer.isBuffer(body)?body:Buffer.from(body??'');
    try{return await new Promise((resolve,reject)=>{
      const request=httpRequest(config.origin+path,{method:'POST',agent:false,signal:AbortSignal.timeout(imageBegin?30000:12000),headers:{Authorization:'Basic '+Buffer.from('admin:'+config.password).toString('base64'),'X-LaserGame-Control':'1','Content-Type':'application/x-www-form-urlencoded',...headers,'Content-Length':String(bytes.length),Connection:'close'}},response=>{
        const chunks=[];let length=0;
        response.on('data',chunk=>{length+=chunk.length;if(length>65536){response.destroy();reject(new ConnectionError('RESPONSE_TOO_LARGE','Update reply exceeds 64 KB'));return;}chunks.push(chunk);});
        response.on('error',reject);response.on('aborted',()=>reject(new Error('Update reply interrupted')));
        response.on('end',()=>resolve({status:response.statusCode,text:Buffer.concat(chunks).toString('utf8')}));
      });
      request.on('socket',socket=>socket.setNoDelay(true));request.on('error',reject);request.end(bytes);
    });}catch(error){if(imageBegin&&error.name==='AbortError')throw new ConnectionError('CACHE_TIMEOUT','Main cache initialization timed out; no request was repeated');throw transportError(error);}
  }
  try {
    response=await fetch(config.origin+path,{method,redirect:'error',signal:AbortSignal.timeout(command?7000:imageBegin?30000:cacheWrite?12000:['/api/monitor','/api/devices','/api/result'].includes(path)?8000:3000),headers:{...(config.password?{Authorization:'Basic '+Buffer.from('admin:'+config.password).toString('base64')}:{}),...(method==='POST'?{'Content-Type':command?CONTROL_MIME:'application/x-www-form-urlencoded','X-LaserGame-Control':'1'}:{}),...headers},body});
  } catch(error) {
    if(imageBegin&&['TimeoutError','AbortError'].includes(error.name))throw new ConnectionError('CACHE_TIMEOUT','Main did not finish cache initialization within 30 seconds. The request was not repeated; inspect Main before retrying.');
    throw transportError(error);
  }
  if(command){
    const mime=(response.headers.get('Content-Type')??'').split(';')[0].trim().toLowerCase();
    if(mime!==ACK_MIME){await response.body?.cancel();throw new ConnectionError(response.status===404?'UPGRADE_REQUIRED':'INVALID_RESPONSE','The gun did not return a matching versioned command acknowledgement');}
    let ack;try{ack=decodeAck(await readBoundedBytes(response),command.version);}catch(error){throw new ConnectionError('INVALID_RESPONSE',error.message);}
    if(ack.requestId!==command.requestId||ack.status!==response.status)throw new ConnectionError('INVALID_RESPONSE','Command acknowledgement did not match the request');
    return {status:ack.status,text:JSON.stringify({...ack,...(ack.code?{error:{code:'ACK_'+ack.code,message:ACK_MESSAGES[ack.code]}}:{})})};
  }
  if((path==='/api/builds'||path.startsWith('/api/builds?'))&&method==='GET'&&response.status===200){
    if((response.headers.get('Content-Type')??'').split(';')[0]!==BUILDS_MIME){await response.body?.cancel();throw new ConnectionError('INVALID_BUILD_REPORT','Wrong build report content type');}
    return {status:200,text:JSON.stringify(decodeBuilds(await readBoundedBytes(response)))};
  }
  if((path==='/api/monitor'||path==='/api/result')&&method==='GET'&&response.status===200){
    const mime=(response.headers.get('Content-Type')??'').split(';')[0].trim().toLowerCase();
    if(mime!==MONITOR_MIME){await response.body?.cancel();throw new ConnectionError('INVALID_RESPONSE','The compact monitor returned the wrong content type');}
    let bytes;try{bytes=await readBoundedBytes(response);}catch(error){throw transportError(error);}
    let data;try{data=decodeMonitor(bytes);}catch(error){throw new ConnectionError('INVALID_RESPONSE',error.message);}
    if(path==='/api/result'&&(!data.meta?.gameEnded||!data.meta?.gameId||![2,3,4].includes(data.controlVersion)))throw new ConnectionError('INVALID_RESPONSE','Stored result is not an ended versioned game');
    const text=JSON.stringify(data);validateSnapshot(response.status,text);
    return {status:response.status,text};
  }
  let text;
  try{text=await readBounded(response);}catch(error){throw transportError(error);}
  if(path==='/api/devices'||path==='/api/monitor'&&response.status!==404)validateSnapshot(response.status,text);
  return {status:response.status,text};
}
export async function requestHost(config,path,options={}) {
  const monitoring=path==='/api/devices'&&(options.method??'GET')==='GET';
  const compactRequested=monitoring&&config.compactMonitor!==false;
  let fallback=false,result;
  if(compactRequested){
    result=await requestOne(config,'/api/monitor',options);
    if(result.status===404){config.compactMonitor=false;fallback=true;result=await requestOne(config,path,options);}
  }else result=await requestOne(config,path,options);
  if(path!=='/api/devices')return result;
  const data=JSON.parse(result.text),pages=snapshotPages(data);
  if(compactRequested&&Number.isInteger(config.player)&&data.hostPlayer!==config.player)throw new ConnectionError('SOURCE_CHANGED','The compact monitor gun identity changed');
  for(let page=1;page<pages;page++){
    const reply=await requestOne(config,'/api/devices/'+page);
    const next=validateSnapshot(reply.status,reply.text);mergeSnapshotPage(data,next,page);
  }
  const text=JSON.stringify(data);
  if(Buffer.byteLength(text)>65536)throw new ConnectionError('RESPONSE_TOO_LARGE','Combined snapshot exceeded 64 KB');
  config.controlVersion=[1,2,3,4].includes(data.controlVersion)?data.controlVersion:0;
  config.mainPlayer=data.mainPlayer;config.mainTerm=data.mainTerm;
  if(monitoring&&!fallback&&data.compactMonitor===true){
    if(!Number.isInteger(data.hostPlayer)||data.hostPlayer<1||data.hostPlayer>15||!Number.isInteger(data.mainPlayer)||data.mainPlayer<1||data.mainPlayer>15||!Number.isInteger(data.mainTerm)||data.mainTerm<1||data.mainTerm>0xffffffff)throw new ConnectionError('INVALID_RESPONSE','Compact capability has no valid host/Main identity');
    if(Number.isInteger(config.player)&&config.player!==data.hostPlayer)throw new ConnectionError('SOURCE_CHANGED','The monitor gun identity changed');
    config.compactMonitor=true;if(config.player===undefined)config.player=data.hostPlayer;
  }
  return {...result,text};
}
