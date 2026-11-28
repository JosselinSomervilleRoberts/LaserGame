export function validateHost(text,{allowLoopback=false}={}) {
  let url;
  try{url=new URL(text);}catch{throw new Error('Use the host gun HTTP address');}
  const parts=url.hostname.split('.');
  if(parts.length!==4||parts.some(p=>!/^\d+$/.test(p)||Number(p)>255))throw new Error('Use a private IPv4 address');
  const [a,b]=parts.map(Number);
  const privateIP=a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(allowLoopback&&a===127);
  if(!privateIP||url.protocol!=='http:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash||(!allowLoopback&&url.port&&url.port!=='80'))throw new Error('Only the private host gun HTTP address is allowed');
  return url.origin;
}
export async function readBounded(response) {
  const reader=response.body.getReader();let text='',length=0;const decoder=new TextDecoder();
  try{for(;;){const {value,done}=await reader.read();if(done)break;length+=value.length;if(length>65536)throw new Error('Host response too large');text+=decoder.decode(value,{stream:true});}}
  catch(error){await reader.cancel();throw error;}
  finally{reader.releaseLock();}
  return text;
}
export async function requestHost(config,path,{method='GET',body}={}) {
  const response=await fetch(config.origin+path,{method,redirect:'error',signal:AbortSignal.timeout(3000),headers:{Authorization:'Basic '+Buffer.from('admin:'+config.password).toString('base64'),...(method==='POST'?{'Content-Type':'application/x-www-form-urlencoded','X-LaserGame-Control':'1'}:{})},body});
  const text=await readBounded(response);
  if(path==='/api/devices'&&response.ok){const data=JSON.parse(text);if(data.demo!==false||data.protocol!==4||!Array.isArray(data.devices))throw new Error('Host is not serving real protocol-v4 data');}
  return {status:response.status,text};
}
