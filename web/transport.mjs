// Native Android uses per-network HTTP. Browsers keep the same local proxy API.
export const isAndroid=typeof globalThis.LaserGameNative?.request==='function';
let nextId=0;
const pending=new Map();
if(isAndroid)globalThis.laserGameReply=(id,status,text)=>{
  const job=pending.get(id);if(!job)return;
  pending.delete(id);clearTimeout(job.timer);job.signal?.removeEventListener('abort',job.abort);
  job.resolve(new Response(text,{status,headers:{'Content-Type':'application/json'}}));
};
export function apiFetch(path,options={}){
  if(!isAndroid)return fetch(path,options);
  return new Promise((resolve,reject)=>{
    if(options.signal?.aborted){reject(new DOMException('Aborted','AbortError'));return;}
    if(pending.size>=4){reject(new Error('Requests still pending'));return;}
    const id=++nextId;
    const abort=()=>{const job=pending.get(id);if(!job)return;pending.delete(id);clearTimeout(job.timer);reject(new DOMException('Aborted','AbortError'));};
    const timer=setTimeout(()=>{pending.delete(id);options.signal?.removeEventListener('abort',abort);reject(new Error('Android connection timed out'));},75000);
    pending.set(id,{resolve,reject,timer,signal:options.signal,abort});
    options.signal?.addEventListener('abort',abort,{once:true});
    try{globalThis.LaserGameNative.request(id,path,options.method??'GET',String(options.body??''));}catch(error){abort();reject(error);}
  });
}
