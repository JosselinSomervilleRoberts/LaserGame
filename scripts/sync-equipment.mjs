import {promises as fs} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';

const PROJECT_ROOT=fileURLToPath(new URL('../',import.meta.url));
const MARKER='// Generated from config/guns.json. Do not edit.\n';
const MAX_BYTES=8192;
const invalid=message=>Object.assign(new Error(message),{code:'INVALID_EQUIPMENT_CONFIG'});
const keys=(value,wanted)=>value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).sort().join(',')===wanted;

export function validateEquipment(input){
  if(!keys(input,'guns,version')||input.version!==1||!Array.isArray(input.guns)||
     input.guns.length<1||input.guns.length>15)throw invalid('Use version 1 and one to fifteen gun records only');
  const seen=new Set();
  const guns=input.guns.map(gun=>{
    if(!keys(gun,'id,name')||!Number.isInteger(gun.id)||gun.id<1||gun.id>15||seen.has(gun.id)||
       typeof gun.name!=='string'||!/^[A-Z0-9 _-]{1,7}$/.test(gun.name)||!gun.name.trim())
      throw invalid('Each gun needs a unique ID 1–15 and an uppercase name of 1–7 characters');
    seen.add(gun.id);return {id:gun.id,name:gun.name};
  }).sort((a,b)=>a.id-b.id);
  return {version:1,guns};
}
async function readBounded(path,{optional=false}={}){
  let handle;
  try{
    const info=await fs.lstat(path);
    if(!info.isFile()||info.isSymbolicLink()||info.size>MAX_BYTES)throw invalid('Equipment files must be bounded regular files');
    handle=await fs.open(path,'r');const bytes=Buffer.alloc(MAX_BYTES+1);let used=0;
    while(used<bytes.length){const {bytesRead}=await handle.read(bytes,used,bytes.length-used,used);if(!bytesRead)break;used+=bytesRead;}
    if(used>MAX_BYTES)throw invalid('Equipment file exceeds 8192 bytes');
    return bytes.subarray(0,used).toString('utf8');
  }catch(error){if(optional&&error.code==='ENOENT')return null;throw error;}
  finally{await handle?.close();}
}
async function writeGenerated(path,text){
  await fs.mkdir(dirname(path),{recursive:true});const temporary=path+'.tmp-'+randomUUID();
  try{await fs.writeFile(temporary,text,{flag:'wx',mode:0o644});await fs.rename(temporary,path);}
  finally{await fs.unlink(temporary).catch(error=>{if(error.code!=='ENOENT')throw error;});}
}

// Generates defaults only: this never contacts equipment or edits stored profiles.
export async function syncEquipment({root=PROJECT_ROOT,check=false}={}){
  const directory=resolve(root);let parsed;
  try{parsed=JSON.parse(await readBounded(join(directory,'config/guns.json')));}
  catch(error){if(error.code==='INVALID_EQUIPMENT_CONFIG'||error.code==='ENOENT')throw error;throw invalid('Invalid equipment JSON');}
  const roster=validateEquipment(parsed),names=Array.from({length:15},(_,slot)=>slot<9?'PLAYER'+(slot+1):'GUN'+(slot+1));
  for(const gun of roster.guns)names[gun.id-1]=gun.name;
  const outputs=[
    {path:'web/equipment-config.mjs',text:MARKER+
      'export const CONFIGURED_GUNS = '+JSON.stringify(roster.guns,null,2)+';\n'+
      'export const DEFAULT_PLAYER_NAMES = '+JSON.stringify(names)+';\n'},
    {path:'lib/LaserGame/equipment_defaults.h',text:MARKER+'#pragma once\n'+
      '#if defined(ESP8266) || defined(ARDUINO_ARCH_ESP8266)\n#include <pgmspace.h>\n#define LASERGAME_EQUIPMENT_STORAGE PROGMEM\n#else\n#define LASERGAME_EQUIPMENT_STORAGE\n#endif\n\nnamespace lasergame {\n'+
      'constexpr char kEquipmentPlayerNames42[15][8] LASERGAME_EQUIPMENT_STORAGE = {\n'+names.map(name=>'  '+JSON.stringify(name)).join(',\n')+
      '\n};\nstatic_assert(sizeof(kEquipmentPlayerNames42) == 120, "Equipment name slots changed");\n}\n#undef LASERGAME_EQUIPMENT_STORAGE\n'}
  ];
  const changed=[];
  for(const output of outputs){
    const old=await readBounded(join(directory,output.path),{optional:true});
    if(old!==null&&!old.startsWith(MARKER))throw invalid('Refusing to overwrite an unowned generated output');
    if(old!==output.text)changed.push(output);
  }
  if(check&&changed.length)throw Object.assign(new Error('Run node scripts/sync-equipment.mjs to refresh generated equipment defaults'),{code:'STALE_EQUIPMENT_DEFAULTS'});
  for(const output of changed)if(!check)await writeGenerated(join(directory,output.path),output.text);
  return {guns:roster.guns,names,changed:changed.map(output=>output.path)};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{
    if(process.argv.slice(2).some(argument=>argument!=='--check'))throw invalid('Only --check is supported');
    const result=await syncEquipment({check:process.argv.includes('--check')});
    if(result.changed.length)console.log('Updated equipment defaults ('+result.changed.length+' files)');
  }catch(error){console.error(error.code??'EQUIPMENT_SYNC_FAILED',error.message);process.exitCode=1;}
}
