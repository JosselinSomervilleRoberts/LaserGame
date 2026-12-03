import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {ConnectionError} from './real-source.mjs';
import {verifyFirmwareBudget} from './firmware-budget.mjs';
export function firmwareImage(kind){
  if(!['gun','target'].includes(kind))throw new ConnectionError('INVALID_DEVICE','Choose gun or target firmware.');
  const role=kind==='gun'?'gun':'plastron';
  const path=fileURLToPath(new URL('../.pio/build/'+role+'/firmware.bin',import.meta.url));
  let image;try{image=readFileSync(path);}catch{throw new ConnectionError('FIRMWARE_MISSING','Build normal firmware first: uv run pio run -e '+role);}
  const marker=image.toString('latin1').match(new RegExp('LaserGame '+kind+' (\\d+)\\.(\\d+) protocol5'));
  const firmwareCode=marker?Number(marker[1])*100+Number(marker[2]):0;
  if(image.length<4096||image.length>900000||image[0]!==0xe9||firmwareCode<413||firmwareCode>65535||existsSync(path+'.signed'))throw new ConnectionError('INVALID_FIRMWARE','The role image is invalid, outdated or exceeds the image limit. Rebuild it.');
  if(!image.includes(Buffer.from('homeOtaV1'))||kind==='gun'&&!image.includes(Buffer.from('/api/home')))throw new ConnectionError('INVALID_FIRMWARE','Build direct home-OTA firmware before updating.');
  try{
    const policy=JSON.parse(readFileSync(new URL('../config/firmware-budgets.json',import.meta.url),'utf8'));
    if(policy.version!==1)throw new Error('Invalid policy');
    verifyFirmwareBudget(JSON.parse(readFileSync(path.replace(/firmware\.bin$/,'firmware-budget.json'),'utf8')),role,image,readFileSync(path.replace(/\.bin$/,'.elf')),policy.environments[role]);
  }catch(error){if(error.code==='FIRMWARE_BUDGET')throw error;throw new ConnectionError('FIRMWARE_BUDGET','Firmware memory check is missing or unreadable. Rebuild before uploading.');}
  return {path,role,bytes:image.length,firmwareCode,homeOtaV1:true,sha256:createHash('sha256').update(image).digest('hex'),buildIdentity:kind==='gun'?image.includes(Buffer.from('/api/builds')):image.includes(Buffer.from('Target build identity v1'))};
}
export function configuredPassword(){
  try{const text=readFileSync(new URL('../config/secrets.h',import.meta.url),'utf8');const match=text.match(/^\s*#define\s+LASERGAME_PASSWORD\s+("(?:[^"\\]|\\.)*")/m);if(match)return JSON.parse(match[1]);}catch{}
  return '';
}
