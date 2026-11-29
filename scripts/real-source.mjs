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
  if(status===401||status===403)throw new ConnectionError('AUTH_FAILED','Access rejected. Join the gun Wi-Fi; password-free access requires firmware 3.5+. Older firmware requires its API password.');
  if(status===404)throw new ConnectionError('API_NOT_FOUND','This device does not expose /api/devices. Check the address and install the current API firmware.');
  if(status===503)throw new ConnectionError('HOST_BUSY','The gun API reports low memory or is busy. Wait a moment and retry.');
  if(status!==200)throw new ConnectionError('HTTP_ERROR','The gun API returned HTTP '+status+'.');
  let data;
  try{data=JSON.parse(text);}catch{throw new ConnectionError('INVALID_RESPONSE','The address returned something other than game API JSON. Check that it is the gun, not a router.');}
  if(data.demo!==false||data.protocol!==4||!Array.isArray(data.devices))throw new ConnectionError('PROTOCOL_MISMATCH','The source is not serving real protocol-v4 game data. Check the firmware and connection.');
}
export async function requestHost(config,path,{method='GET',body}={}) {
  let response;
  try {
    response=await fetch(config.origin+path,{method,redirect:'error',signal:AbortSignal.timeout(3000),headers:{...(config.password?{Authorization:'Basic '+Buffer.from('admin:'+config.password).toString('base64')}:{}),...(method==='POST'?{'Content-Type':'application/x-www-form-urlencoded','X-LaserGame-Control':'1'}:{})},body});
  } catch(error) {
    throw transportError(error);
  }
  let text;
  try{text=await readBounded(response);}catch(error){throw transportError(error);}
  if(path==='/api/devices')validateSnapshot(response.status,text);
  return {status:response.status,text};
}
