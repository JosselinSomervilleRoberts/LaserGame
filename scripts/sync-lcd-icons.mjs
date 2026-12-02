import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
// Build-time mechanical generation only; no device, browser or network access.
export function syncLcdIcons({check=false}={}){
  const data=JSON.parse(readFileSync(resolve(root,'config/lcd-icons.json'),'utf8'));
  if(data.version!==1||data.icons?.length!==7)throw new Error('Expected seven LCD icons');
  for(const [index,icon]of data.icons.entries())if(icon.id!==['main','home','ap','link','disconnected','game','idle'][index]||
    !['label','meaning','position'].every(key=>typeof icon[key]==='string'&&icon[key].length<100)||
    icon.rows?.length!==8||icon.rows.some(row=>!Number.isInteger(row)||row<0||row>31))throw new Error('Invalid 5×8 LCD icon');
  const frames=data.icons[5].frames;
  if(frames?.length!==4||frames.some(rows=>rows.length!==8||rows.some(row=>!Number.isInteger(row)||row<0||row>31)))throw new Error('Invalid wheel frames');
  const marker='// Generated from config/lcd-icons.json. Do not edit.\n';
  const outputs=[['lib/LaserGame/lcd_icons.h',marker+'#pragma once\n#include <stdint.h>\n#ifdef ARDUINO\n#include <pgmspace.h>\n#define LASERGAME_LCD_FLASH PROGMEM\n#else\n#define LASERGAME_LCD_FLASH\n#endif\nnamespace lasergame {\nstatic const uint8_t kLcdIcons44[7][8] LASERGAME_LCD_FLASH = {\n'+data.icons.map(icon=>'  {'+icon.rows.join(', ')+'}').join(',\n')+'\n};\nstatic const uint8_t kLcdWheel46[4][8] LASERGAME_LCD_FLASH = {\n'+frames.map(rows=>'  {'+rows.join(', ')+'}').join(',\n')+'\n};\n}\n#undef LASERGAME_LCD_FLASH\n'],
    ['web/lcd-icons.mjs',marker+'export const LCD_ICONS = '+JSON.stringify(data.icons,null,2)+';\n']];
  for(const [path,text]of outputs){const absolute=resolve(root,path);let old;try{old=readFileSync(absolute,'utf8');}catch(error){if(error.code!=='ENOENT')throw error;}if(old===text)continue;if(check)throw new Error('Stale generated LCD icons: '+path);writeFileSync(absolute,text);}
  return data.icons;
}
if(process.argv[1]===fileURLToPath(import.meta.url))syncLcdIcons({check:process.argv.includes('--check')});
