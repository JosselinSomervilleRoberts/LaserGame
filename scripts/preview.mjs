// Local UI server. Real credentials stay in memory and are never logged/exported.
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {validateHost,requestHost} from './real-source.mjs';
export function createPreviewServer({allowLoopback=false}={}) {
  let real=null;
  const assets={'/':['index.html','text/html'],'/style.css':['style.css','text/css'],'/app.js':['app.js','text/javascript'],'/model.mjs':['model.mjs','text/javascript'],'/demo.mjs':['demo.mjs','text/javascript']};
  return createServer(async(request,response)=>{
    response.setHeader('Cache-Control','no-store');
    const path=new URL(request.url,'http://localhost').pathname;
    const reply=(status,body,type='text/plain')=>{response.writeHead(status,{'Content-Type':type});response.end(body);};
    if(request.method==='GET'&&assets[path]){const [name,type]=assets[path];reply(200,readFileSync(new URL('../web/'+name,import.meta.url)),type);return;}
    if(path==='/api/source'&&request.method==='GET'){reply(200,JSON.stringify({preview:true,connected:!!real,origin:real?.origin??null}),'application/json');return;}
    const modifying=request.method==='POST';
    if(modifying&&request.headers['x-lasergame-control']!=='1'){reply(403,'Missing control header');return;}
    let body='';
    if(modifying){for await(const chunk of request){body+=chunk;if(body.length>512){reply(413,'Request too large');return;}}}
    if(path==='/api/connect'&&modifying){
      real=null;
      try {
        const input=JSON.parse(body);
        if(typeof input.password!=='string'||input.password.length<1||input.password.length>63)throw new Error('Enter the configured API password');
        const candidate={origin:validateHost(input.url,{allowLoopback}),password:input.password};
        const result=await requestHost(candidate,'/api/devices');
        if(result.status!==200)throw new Error('Host authentication failed');
        real=candidate;reply(200,JSON.stringify({connected:true,origin:real.origin}),'application/json');
      }catch{reply(502,'Cannot connect: check host Wi-Fi, address, password and firmware');}
      return;
    }
    if(path==='/api/disconnect'&&modifying){real=null;reply(200,'Disconnected');return;}
    const allowed=(path==='/api/devices'&&request.method==='GET')||(['/api/control','/api/match','/api/maintenance'].includes(path)&&modifying);
    if(!allowed){reply(404,'Not found');return;}
    if(!real){reply(503,'No real connection: connect to the host gun first');return;}
    try{const result=await requestHost(real,path,{method:request.method,body:modifying?body:undefined});reply(result.status,result.text,'application/json');}
    catch{reply(502,'Host unavailable: stay on its Wi-Fi and check the equipment');}
  });
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  createPreviewServer().listen(8766,'127.0.0.1',()=>console.log('LaserGame UI · http://127.0.0.1:8766 · demo is client-side; real mode needs a host connection'));
}
