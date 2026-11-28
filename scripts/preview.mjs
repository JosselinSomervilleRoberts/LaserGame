// Local preview. Fixtures and controls never talk to radio hardware.
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
export function fixtures() {
  const base={kind:'gun',protocol:4,online:true,front:1,back:1,playing:1,alive:1,lights:1,hue:0,ammo:34,respawns:3,age:0,match:2201,scoreFresh:true,statusFresh:true,uptime:843,rx:3142,drops:0,heap:31800,gap:72};
  const guns=[
    {...base,id:1,hue:64,score:1150,kills:14,deaths:5},
    {...base,id:2,hue:160,score:950,kills:12,deaths:5,ammo:21},
    {...base,id:3,hue:224,score:450,kills:7,deaths:5,ammo:8,alive:0,respawns:2},
    {...base,id:4,hue:32,score:250,kills:4,deaths:3,playing:0,back:0,drops:2,gap:348},
    {...base,id:5,hue:0,score:-50,kills:1,deaths:3,online:false,scoreFresh:false,statusFresh:false,age:18,uptime:null,rx:null,drops:null,heap:null,gap:null}
  ].map(d=>({...d,mac:'32:32:32:32:32:'+d.id.toString(16).padStart(2,'0')}));
  const targets=[{id:19,gun:1,position:'Front'},{id:20,gun:1,position:'Back'},{id:21,gun:2,position:'Front'},{id:22,gun:2,position:'Back'},{id:23,gun:4,position:'Front'},{id:24,gun:4,position:'Back',linked:0}].map(d=>({kind:'target',protocol:4,online:true,linked:1,paired:1,age:0,uptime:812,rx:2498,drops:0,heap:34000,gap:23,...d,mac:'32:32:32:32:50:'+d.id.toString(16).padStart(2,'0')}));
  return [...guns,...targets];
}
export function createPreviewServer({demo=false}={}) {
  const devices=demo?fixtures():[], started=Date.now();
  let session=2201;
  const events=[{at:834000,from:'32:32:32:32:50:14',id:10,value:0x02110012},{at:832000,from:'32:32:32:32:32:02',id:73,match:2201,value:12},{at:829000,from:'32:32:32:32:32:01',id:30,match:2201,value:1}];
  const assets={'/':['index.html','text/html'],'/style.css':['style.css','text/css'],'/app.js':['app.js','text/javascript'],'/model.mjs':['model.mjs','text/javascript']};
  return createServer(async(request,response)=>{
    response.setHeader('Cache-Control','no-store');
    if(request.method==='GET'&&assets[request.url]){
      const [name,type]=assets[request.url];response.setHeader('Content-Type',type);response.end(readFileSync(new URL('../web/'+name,import.meta.url)));return;
    }
    if(request.url==='/api/devices'&&request.method==='GET'){
      response.setHeader('Content-Type','application/json');
      response.end(JSON.stringify({demo:true,hostPlayer:1,protocol:4,match:session,uptime:843+Math.floor((Date.now()-started)/1000),heap:31800,rx:3142,queued:2860,delivered:2858,sendErrors:0,deliveryErrors:2,malformed:0,overflow:0,serviceGap:72,registryDrops:0,events,devices}));return;
    }
    const api=request.url==='/api/control'||request.url==='/api/match';
    if(api&&request.method==='POST'&&demo){
      if(request.headers['x-lasergame-control']!=='1'){response.writeHead(403);response.end('Missing control header');return;}
      let body='';
      for await(const chunk of request){body+=chunk;if(body.length>256){response.writeHead(413);response.end('Request too large');return;}}
      const params=new URLSearchParams(body),action=params.get('action');
      if(!['start','stop','lights-on','lights-off'].includes(action)){response.writeHead(400);response.end('Unknown action');return;}
      let selected;
      if(request.url==='/api/match'){
        if(action!=='start'&&action!=='stop'){response.writeHead(400);response.end('Unknown action');return;}
        if(action==='start'&&devices.some(d=>d.kind==='gun'&&d.online&&d.playing)){response.writeHead(409);response.end('Stop the current match first');return;}
        selected=devices.filter(d=>d.kind==='gun'&&d.online&&(action==='start'?(d.front&&d.back):d.playing));
        if(action==='start')++session;
      }else{
        const player=params.get('player');
        if(!/^[1-9]$/.test(player??'')){response.writeHead(400);response.end('Invalid player');return;}
        selected=devices.filter(d=>d.kind==='gun'&&String(d.id)===player&&d.online&&(action!=='start'||(d.front&&d.back)));
        if(action==='start')session=devices.find(d=>d.kind==='gun'&&d.online&&d.playing)?.match??session+1;
      }
      if(!selected.length){response.writeHead(409);response.end('Gun not ready');return;}
      for(const d of selected){
        if(action==='start'){if(d.match!==session){d.score=d.kills=d.deaths=0;}d.playing=1;d.match=session;d.scoreFresh=true;}
        else if(action==='stop')d.playing=0;
        else d.lights=action==='lights-on'?1:0;
      }
      response.writeHead(202,{'Content-Type':'application/json'});
      response.end(JSON.stringify({queued:true,action,match:action==='start'?session:0,players:selected.map(d=>d.id)}));return;
    }
    response.writeHead(404);response.end('Not found');
  });
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  createPreviewServer({demo:process.argv.includes('--demo')}).listen(8766,'127.0.0.1',()=>console.log('LaserGame preview · http://127.0.0.1:8766 · no radio hardware'));
}
