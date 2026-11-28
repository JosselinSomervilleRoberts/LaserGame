// Local UI preview only. --demo uses explicit fixtures, never real equipment.
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
const demo = process.argv.includes('--demo');
const devices = demo ? [
  {kind:'gun',id:1,mac:'32:32:32:32:32:01',online:true,front:1,back:1,playing:1,alive:1,lights:1,hue:64,ammo:34,respawns:3,age:0},
  {kind:'gun',id:2,mac:'32:32:32:32:32:02',online:true,front:1,back:0,playing:0,alive:1,lights:1,hue:160,ammo:40,respawns:3,age:0},
  {kind:'gun',id:3,mac:'32:32:32:32:32:03',online:false,front:0,back:0,playing:0,alive:1,lights:0,hue:224,ammo:0,respawns:0,age:18},
  {kind:'target',id:19,mac:'32:32:32:32:50:13',online:true,position:'Front',linked:1,paired:1,gun:1,age:0},
  {kind:'target',id:20,mac:'32:32:32:32:50:14',online:true,position:'Back',linked:1,paired:1,gun:1,age:0},
  {kind:'target',id:21,mac:'32:32:32:32:50:15',online:true,position:'Front',linked:1,paired:1,gun:2,age:0},
  {kind:'target',id:22,mac:'32:32:32:32:50:16',online:true,position:'Back',linked:0,paired:1,gun:2,age:0}
] : [];
createServer(async (request, response) => {
  response.setHeader('Cache-Control','no-store');
  if (request.url === '/' && request.method === 'GET') {
    response.setHeader('Content-Type','text/html');
    response.end(readFileSync(new URL('../web/index.html',import.meta.url)));
  } else if (request.url === '/api/devices' && request.method === 'GET') {
    response.setHeader('Content-Type','application/json');
    response.end(JSON.stringify({demo:true,uptime:Math.floor(process.uptime()),sendErrors:0,malformed:0,overflow:0,devices}));
  } else if (request.url === '/api/control' && request.method === 'POST' && demo) {
    if (request.headers['x-lasergame-control'] !== '1') {response.writeHead(403);response.end('Missing control header');return;}
    let body = '';
    for await (const chunk of request) {body += chunk;if (body.length > 256) {response.writeHead(413);response.end();return;}}
    const input = new URLSearchParams(body);
    const gun = devices.find(d => d.kind === 'gun' && String(d.id) === input.get('player') && d.online);
    const action = input.get('action');
    if (!gun || !['start','stop','lights-on','lights-off'].includes(action) || (action === 'start' && !(gun.front && gun.back))) {
      response.writeHead(409);response.end('Demo gun unavailable or action invalid');return;
    }
    if (action === 'start') gun.playing = 1;
    else if (action === 'stop') gun.playing = 0;
    else gun.lights = action === 'lights-on' ? 1 : 0;
    response.writeHead(202);response.end('Demo state updated. No radio command was sent.');
  } else {response.writeHead(404);response.end('Not found');}
}).listen(8766,'127.0.0.1',()=>console.log('UI preview: http://127.0.0.1:8766 · demo fixtures: ' + demo));
