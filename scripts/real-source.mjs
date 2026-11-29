export class ConnectionError extends Error {
  constructor(code,message) { super(message); this.code=code; }
}
function transportError(error) {
  if(error instanceof ConnectionError)return error;
  const code=error.cause?.code??error.code;
  if(error.name==='TimeoutError'||error.name==='AbortError'||code==='ETIMEDOUT'||code==='UND_ERR_CONNECT_TIMEOUT')return new ConnectionError('TIMEOUT','The gun API did not respond within 3 seconds. Join its LaserGame Wi-Fi network first, keep the gun powered, then retry.');
  if(code==='ECONNREFUSED')return new ConnectionError('CONNECTION_REFUSED','The address is reachable but its API port is closed. Check the gun firmware and API startup.');
  return new ConnectionError('NETWORK_UNREACHABLE','Cannot reach the gun Wi-Fi API. Join its LaserGame Wi-Fi network and check the address.');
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
export function validateSnapshot(status,text) {
  if(status===401||status===403)throw new ConnectionError('AUTH_FAILED','Access rejected. Join the protected gun/home network and install firmware 4.0; this app uses password-free game access.');
  if(status===404)throw new ConnectionError('API_NOT_FOUND','This device does not expose /api/devices. Check the address and install the current API firmware.');
  if(status===503)throw new ConnectionError('HOST_BUSY','The gun API reports low memory or is busy. Wait a moment and retry.');
  if(status!==200)throw new ConnectionError('HTTP_ERROR','The gun API returned HTTP '+status+'.');
  let data;
  try{data=JSON.parse(text);}catch{throw new ConnectionError('INVALID_RESPONSE','The address returned something other than game API JSON. Check that it is the gun, not a router.');}
  if(data.demo!==false||data.protocol!==5||!Array.isArray(data.devices))throw new ConnectionError('PROTOCOL_MISMATCH','The source is not serving real protocol-v5 game data. Check the firmware and connection.');
  if(data.mainReady!==undefined&&typeof data.mainReady!=='boolean')throw new ConnectionError('INVALID_RESPONSE','Invalid Main discovery readiness flag');
  if(data.devices.length>32)throw new ConnectionError('RESPONSE_TOO_LARGE','The gun returned more than 32 devices');
  for(const device of data.devices){
    const maximum=device.kind==='gun'?9:device.kind==='target'?254:0;
    const prefix=device.kind==='gun'?'32':'50';
    if(!Number.isInteger(device.id)||device.id<1||device.id>maximum||device.mac!=='32:32:32:32:'+prefix+':'+device.id.toString(16).padStart(2,'0'))
      throw new ConnectionError('INVALID_RESPONSE','A device report has an invalid identity');
  }
  return data;
}
export function snapshotPages(data){
  const pages=data.pages??1;
  if(!Number.isInteger(pages)||pages<1||pages>4||(data.page!==undefined&&data.page!==0))throw new ConnectionError('INVALID_RESPONSE','Invalid snapshot page count or first page');
  if(pages>1&&(!Number.isInteger(data.hostPlayer)||data.hostPlayer<1||data.hostPlayer>9||!Number.isInteger(data.mainTerm)||data.mainTerm<1||data.devices.length>8))throw new ConnectionError('INVALID_RESPONSE','Invalid paginated source identity');
  return pages;
}
export function mergeSnapshotPage(data,next,page){
  if(next.page!==page||next.pages!==data.pages||next.hostPlayer!==data.hostPlayer||next.mainPlayer!==data.mainPlayer||next.mainTerm!==data.mainTerm)
    throw new ConnectionError('SOURCE_CHANGED','Gun identity or main changed while reading reports');
  if(next.devices.length>8||data.devices.length+next.devices.length>32)throw new ConnectionError('RESPONSE_TOO_LARGE','Invalid snapshot page size');
  const seen=new Set(data.devices.map(device=>device.mac));
  for(const device of next.devices){if(seen.has(device.mac))throw new ConnectionError('SOURCE_CHANGED','Device registry changed while reading reports');seen.add(device.mac);}
  data.devices.push(...next.devices);
}
async function requestOne(config,path,{method='GET',body}={}) {
  let response;
  const imageBegin=method==='POST'&&path==='/api/image'&&config.password&&new URLSearchParams(body).has('kind');
  try {
    response=await fetch(config.origin+path,{method,redirect:'error',signal:AbortSignal.timeout(imageBegin?30000:3000),headers:{...(config.password?{Authorization:'Basic '+Buffer.from('admin:'+config.password).toString('base64')}:{}),...(method==='POST'?{'Content-Type':'application/x-www-form-urlencoded','X-LaserGame-Control':'1'}:{})},body});
  } catch(error) {
    if(imageBegin&&['TimeoutError','AbortError'].includes(error.name))throw new ConnectionError('CACHE_TIMEOUT','Main did not finish cache initialization within 30 seconds. The request was not repeated; inspect Main before retrying.');
    throw transportError(error);
  }
  let text;
  try{text=await readBounded(response);}catch(error){throw transportError(error);}
  if(path==='/api/devices')validateSnapshot(response.status,text);
  return {status:response.status,text};
}
export async function requestHost(config,path,options={}) {
  const result=await requestOne(config,path,options);
  if(path!=='/api/devices')return result;
  const data=JSON.parse(result.text),pages=snapshotPages(data);
  for(let page=1;page<pages;page++){
    const reply=await requestOne(config,'/api/devices/'+page);
    const next=validateSnapshot(reply.status,reply.text);mergeSnapshotPage(data,next,page);
  }
  const text=JSON.stringify(data);
  if(Buffer.byteLength(text)>65536)throw new ConnectionError('RESPONSE_TOO_LARGE','Combined snapshot exceeded 64 KB');
  return {...result,text};
}
