import {readFileSync} from 'node:fs';
import {resolve,posix} from 'node:path';
import {fileURLToPath} from 'node:url';
const project=fileURLToPath(new URL('../',import.meta.url));
// Check the files actually copied into the APK, not just a hand-maintained list
// in a unit test. No browser, network or equipment access occurs here.
export function checkDashboardAssets({assets=resolve(project,'web'),policy}={}){
  const java=policy??readFileSync(resolve(project,'android/app/src/main/java/com/lasergame/console/ApiPolicy.java'),'utf8');
  const method=java.slice(java.indexOf('static String assetType'),java.indexOf('static boolean allowed'));
  const allowed=new Set([...method.matchAll(/case "(\/[^"\n]*)":/g)].map(match=>match[1]));
  const visited=new Set(),queue=['/'];
  const add=(value,from)=>{
    if(!value.startsWith('.')&&!value.startsWith('/'))throw new Error('Non-local dashboard import: '+value);
    queue.push(posix.normalize(value.startsWith('/')?value:posix.join(posix.dirname(from),value)));
  };
  while(queue.length){const path=queue.shift();if(visited.has(path))continue;
    if(!allowed.has(path))throw new Error('Android blocks required dashboard asset: '+path);
    let text;try{text=readFileSync(resolve(assets,path==='/'?'index.html':path.slice(1)),'utf8');}catch(error){throw new Error('Missing packaged dashboard asset: '+path,{cause:error});}
    visited.add(path);
    if(path==='/'){
      for(const match of text.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/g))add(match[1],'/');
      for(const match of text.matchAll(/<link\b[^>]*\bhref=["']([^"']+)["']/g))add(match[1],'/');
    }else if(/\.(?:js|mjs)$/.test(path)){
      for(const match of text.matchAll(/(?:^|\n)\s*(?:import|export)\s+(?:[^;'"()]+\s+from\s+)?['"]([^'"]+)['"]/g))add(match[1],path);
      for(const match of text.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g))add(match[1],path);
    }
  }
  return [...visited];
}
if(process.argv[1]===fileURLToPath(import.meta.url))console.log('Android dashboard import closure: '+checkDashboardAssets({assets:process.argv[2]}).length+' assets verified');
