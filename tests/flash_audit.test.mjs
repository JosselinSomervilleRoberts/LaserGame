import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
test('flash audit forwards writes unchanged and bounds EEPROM-only tracing',()=>{
  const header=readFileSync(new URL('../lib/LaserGame/flash_audit.h',import.meta.url),'utf8').replace('#pragma once','');
  const source=readFileSync(new URL('../lib/LaserGame/flash_audit.cpp',import.meta.url),'utf8')
    .replace('#include "flash_audit.h"','').replace('#include <Arduino.h>','').replace('#include <spi_flash.h>','');
  const fixture=`
#include <cassert>
#include <cstdint>
#define IRAM_ATTR
enum SpiFlashOpResult {Good=0,Failure=2};
uint32_t actualAddress=0,actualSize=0;uint16_t actualSector=0;uint32_t* actualData=nullptr;
int writes=0,erases=0;SpiFlashOpResult actualResult=Good;
extern "C" SpiFlashOpResult __real_spi_flash_write(uint32_t a,uint32_t* d,uint32_t n){actualAddress=a;actualData=d;actualSize=n;++writes;return actualResult;}
extern "C" SpiFlashOpResult __real_spi_flash_erase_sector(uint16_t s){actualSector=s;++erases;return actualResult;}
${header}
${source}
int main(){
 using namespace lasergame;uint32_t data=123;FlashAuditEvent e;
 assert(__wrap_spi_flash_write(0x3fc000,&data,256)==Good&&!popFlashAudit(e));
 assert(actualAddress==0x3fc000&&actualSize==256&&actualData==&data&&data==123);
 assert(__wrap_spi_flash_write(0x3fb000,&data,256)==Good&&popFlashAudit(e));
 assert(e.operation==2&&e.size==256&&e.address==0x3fb000&&e.phase==0&&e.result==Good);
 beginFlashAudit();actualResult=Failure;
 assert(__wrap_spi_flash_erase_sector(0x3fb)==Failure&&popFlashAudit(e));
 assert(e.operation==1&&e.size==4096&&e.phase==1&&e.result==Failure&&actualSector==0x3fb);
 __wrap_spi_flash_erase_sector(0x3fc);assert(!popFlashAudit(e)&&erases==2);
 __wrap_spi_flash_write(0x3fafff,&data,2);assert(popFlashAudit(e)&&e.address==0x3fafff);
 __wrap_spi_flash_write(0x3fafff,&data,1);assert(!popFlashAudit(e));
 for(int i=0;i<30;++i)__wrap_spi_flash_write(0x3fb000,&data,512);
 int count=0;while(popFlashAudit(e)){assert(e.size==512);++count;}
 assert(count==15&&droppedFlashAudit()==15&&writes==34);
}
`;
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});
  const binary=fileURLToPath(new URL('../.build/test_flash_audit',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-o',binary,'-'],{input:fixture});
  execFileSync(binary);
  assert.doesNotMatch(source,/Serial|EEPROM\.|malloc|new |yield\(/);
});
