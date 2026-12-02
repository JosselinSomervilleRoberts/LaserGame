import {createHash} from 'node:crypto';
import {ConnectionError} from './real-source.mjs';

export function verifyFirmwareBudget(report,environment,image,elf,budget){
  const fail=()=>{throw new ConnectionError('FIRMWARE_BUDGET','Firmware memory check is missing, stale or failed. Rebuild before uploading.');};
  const integer=value=>Number.isSafeInteger(value)&&value>=0;
  if(!report||report.version!==1||report.environment!==environment||report.passed!==true||!budget||
      !integer(budget.ramBytes)||!integer(budget.flashBytes)||budget.ramBytes===0||budget.flashBytes===0||
      report.budget?.ramBytes!==budget.ramBytes||report.budget?.flashBytes!==budget.flashBytes||
      report.sha256!==createHash('sha256').update(image).digest('hex')||
      report.elfSha256!==createHash('sha256').update(elf).digest('hex')||report.flashBytes!==image.length||
      !integer(report.ramBytes)||report.ramBytes>budget.ramBytes||image.length>budget.flashBytes)fail();
  const sections=report.sections;
  if(!sections||typeof sections!=='object'||Array.isArray(sections)||
      !['.data','.rodata','.bss'].every(key=>Object.hasOwn(sections,key))||
      Object.entries(sections).some(([key,value])=>!['.data','.rodata','.bss','.noinit'].includes(key)||!integer(value))||
      Object.values(sections).reduce((sum,value)=>sum+value,0)!==report.ramBytes)fail();
  return report;
}
