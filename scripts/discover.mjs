import dgram from 'node:dgram';
import {networkInterfaces} from 'node:os';
import {spawn} from 'node:child_process';
import {promises as dns} from 'node:dns';
import {requestHost,validateHost} from './real-source.mjs';
export function mdnsInstances(text) {
  return [...new Set([...text.matchAll(/\bAdd\s+\d+\s+\d+\s+local\.\s+_lasergame\._tcp\.\s+lasergame-gun-([1-9]|1[0-5])(?:\s|$)/g)].map(m=>Number(m[1])))];
}
async function discoverBonjour() {
  if(process.platform!=='darwin')return [];
  const text=await new Promise(resolve=>{
    const child=spawn('dns-sd',['-B','_lasergame._tcp','local'],{stdio:['ignore','pipe','ignore']});let output='';
    const timer=setTimeout(()=>child.kill(),1300);
    child.stdout.on('data',chunk=>{if(output.length<65536)output+=chunk;});
    child.on('error',()=>{clearTimeout(timer);resolve('');});child.on('close',()=>{clearTimeout(timer);resolve(output);});
  });
  const results=[];
  for(const player of mdnsInstances(text)) {
    try {
      const address=await Promise.race([dns.lookup('lasergame-gun-'+player+'.local',{family:4}),new Promise((_,reject)=>setTimeout(()=>reject(new Error('Discovery timed out')),1500))]);
      const origin=validateHost('http://'+address.address),reply=await requestHost({origin},'/api/devices'),data=JSON.parse(reply.text);
      if(data.hostPlayer===player)results.push({player,main:data.mainPlayer,origin});
    }catch{}
  }
  return results;
}
export function broadcastAddresses(interfaces=networkInterfaces()) {
  const result=new Set();
  for(const entries of Object.values(interfaces))for(const entry of entries??[]) {
    if(entry.internal||entry.family!=='IPv4')continue;
    const ip=entry.address.split('.').map(Number),mask=entry.netmask.split('.').map(Number);
    result.add(ip.map((part,i)=>part|(255^mask[i])).join('.'));
  }
  return [...result];
}
export async function discoverGuns({addresses=broadcastAddresses(),timeout=1800}={}) {
  const socket=dgram.createSocket('udp4'),found=new Map();
  try {
    await new Promise((resolve,reject)=>{socket.once('error',reject);socket.bind(0,'0.0.0.0',resolve);});
    socket.setBroadcast(true);
    socket.on('message',(buffer,peer)=>{
      if(buffer.length>256)return;
      try{const data=JSON.parse(buffer.toString());
        if(data.protocol!==5||!Number.isInteger(data.player)||data.player<1||data.player>15||data.origin!=='http://'+peer.address)return;
        found.set(data.player,{player:data.player,main:data.main,origin:data.origin});
      }catch{}
    });
    for(const address of addresses)socket.send('LG5?',14766,address,()=>{});
    await new Promise(resolve=>setTimeout(resolve,timeout));
    if(!found.size)for(const gun of await discoverBonjour())found.set(gun.player,gun);
    return [...found.values()].sort((a,b)=>Number(b.main===b.player)-Number(a.main===a.player)||a.player-b.player);
  }finally{socket.close();}
}
