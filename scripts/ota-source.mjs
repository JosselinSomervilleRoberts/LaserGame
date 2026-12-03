import {spawn} from 'node:child_process';
import {readFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {requestHost,validateHost,ConnectionError} from './real-source.mjs';
import {verifyFirmwareBudget} from './firmware-budget.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
export function firmwareImage(kind){
  if(!['gun','target'].includes(kind))throw new ConnectionError('INVALID_DEVICE','Choose gun or target firmware.');
  const role=kind==='gun'?'gun':'plastron';
  const path=fileURLToPath(new URL('../.pio/build/'+role+'/firmware.bin',import.meta.url));
  let image;try{image=readFileSync(path);}catch{throw new ConnectionError('FIRMWARE_MISSING','Build normal firmware first: uv run pio run -e '+role);}
  const marker=image.toString('latin1').match(new RegExp('LaserGame '+kind+' (\\d+)\\.(\\d+) protocol5'));
  const firmwareCode=marker?Number(marker[1])*100+Number(marker[2]):0;
  if(image.length<4096||image.length>900000||image[0]!==0xe9||firmwareCode<400||firmwareCode>65535||existsSync(path+'.signed'))throw new ConnectionError('INVALID_FIRMWARE','The role image is invalid, outdated or exceeds the cache limit. Rebuild it.');
  if(kind==='gun'&&!image.includes(Buffer.from('/api/relay')))throw new ConnectionError('INVALID_FIRMWARE','Main image lacks lightweight relay status. Rebuild current gun firmware before updating.');
  try{
    const policy=JSON.parse(readFileSync(new URL('../config/firmware-budgets.json',import.meta.url),'utf8'));
    if(policy.version!==1)throw new Error('Invalid policy');
    verifyFirmwareBudget(JSON.parse(readFileSync(path.replace(/firmware\.bin$/,'firmware-budget.json'),'utf8')),role,image,readFileSync(path.replace(/\.bin$/,'.elf')),policy.environments[role]);
  }catch(error){if(error.code==='FIRMWARE_BUDGET')throw error;throw new ConnectionError('FIRMWARE_BUDGET','Firmware memory check is missing or unreadable. Rebuild before uploading.');}
  return {path,role,bytes:image.length,firmwareCode,homeOtaV1:image.includes(Buffer.from('homeOtaV1')),sha256:createHash('sha256').update(image).digest('hex'),scopedTelemetryV1:image.includes(Buffer.from('protocol5 scopedTelemetryV1')),scopedTelemetryV2:image.includes(Buffer.from('scopedTelemetryV2')),arena15V1:image.includes(Buffer.from('arena15V1')),irTiming49:image.includes(Buffer.from('irTiming49')),healthScope49:image.includes(Buffer.from('healthScope49')),dispatchMemory49:image.includes(Buffer.from('dispatchMemory49')),kitControls49:image.includes(Buffer.from('kitControls49')),mainLease410:image.includes(Buffer.from('mainLease410')),lowPowerControl410:image.includes(Buffer.from('lowPowerControl410')),metadataReconcile410:kind==='gun'&&image.includes(Buffer.from('metadataReconcile410')),deviceTools411:image.includes(Buffer.from('deviceTools411')),gunOnlyPower412:kind==='gun'&&image.includes(Buffer.from('gunOnlyPower412')),otaLifecycleV1:kind==='gun'&&image.includes(Buffer.from('otaLifecycleV1')),buildIdentity:kind==='gun'?image.includes(Buffer.from('/api/builds')):image.includes(Buffer.from('Target build identity v1'))};
}
export function configuredPassword(){
  try{const text=readFileSync(new URL('../config/secrets.h',import.meta.url),'utf8');const match=text.match(/^\s*#define\s+LASERGAME_PASSWORD\s+("(?:[^"\\]|\\.)*")/m);if(match)return JSON.parse(match[1]);}catch{}
  return '';
}
export async function verifyMaintenance(config,kind,id){
  const response=await requestHost(config,'/');
  if(response.status===401||response.status===403)throw new ConnectionError('OTA_AUTH_FAILED','The maintenance password was rejected.');
  let descriptor;try{descriptor=JSON.parse(response.text);}catch{throw new ConnectionError('WRONG_NETWORK','Join the selected device maintenance Wi-Fi first.');}
  const identity=descriptor.hostname??descriptor.ap;
  if(response.status!==200||descriptor.mode!=='maintenance'||identity!=='lasergame-'+kind+'-'+id||descriptor.otaPort!==8266)throw new ConnectionError('WRONG_DEVICE','The maintenance API does not match the selected device. No firmware was sent.');
}
export class OtaUploads {
  constructor({verify=verifyMaintenance,image=firmwareImage,launch=spawn}={}){this.verify=verify;this.image=image;this.launch=launch;this.job=null;this.process=null;}
  status(){return this.job??{state:'idle'};}
  async start(input){
    if(['checking','uploading'].includes(this.job?.state))throw new ConnectionError('OTA_BUSY','One upload is already in progress.');
    if(!['gun','target'].includes(input.kind)||!Number.isInteger(input.id)||input.id<1||input.id>(input.kind==='gun'?15:254)||input.confirmed!==true)throw new ConnectionError('INVALID_DEVICE','Confirm a valid selected device before uploading.');
    const password=input.password||configuredPassword();
    if(typeof password!=='string'||!password.length||password.length>63)throw new ConnectionError('OTA_PASSWORD_REQUIRED','Enter the OTA password, or configure it privately on this laptop.');
    this.job={state:'checking',kind:input.kind,id:input.id,progress:0,ap:'lasergame-'+input.kind+'-'+input.id};
    try{
      const image=this.image(input.kind);
      const ip=input.ip??'192.168.4.1';
      validateHost('http://'+ip);
      await this.verify({origin:'http://'+ip,password},input.kind,input.id);
      this.job={...this.job,state:'uploading',bytes:image.bytes,sha256:image.sha256};
      const process=this.launch('uv',['run','--locked','python',fileURLToPath(new URL('./ota_upload.py',import.meta.url))],{cwd:root,stdio:['pipe','pipe','ignore']});
      this.process=process;
      const timeout=setTimeout(()=>{this.job={...this.job,state:'failed',error:'Upload timed out. It was not repeated; check the device before retrying.'};process.kill();},180000);
      let acknowledged=false;
      createInterface({input:process.stdout}).on('line',line=>{try{const data=JSON.parse(line);if(Number.isFinite(data.progress))this.job.progress=Math.max(0,Math.min(100,data.progress));if(data.done===true)acknowledged=true;}catch{}});
      const finish=code=>{clearTimeout(timeout);this.process=null;if(this.job.state==='failed')return;const good=acknowledged&&code===0;this.job={...this.job,state:good?'complete':'failed',error:good?null:'No successful OTA result. Check power/network before retrying; no automatic repeat.'};};
      process.on('close',finish);process.on('error',()=>finish(1));process.stdin.on('error',()=>finish(1));
      process.stdin.end(JSON.stringify({image:image.path,password,ip})+'\n');
      return this.status();
    }catch(error){this.job={...this.job,state:'failed',error:error.message};throw error;}
  }
  close(){if(this.process){this.job={...this.job,state:'failed',error:'Uploader closed; check the device before retrying.'};this.process.kill();this.process=null;}}
}
