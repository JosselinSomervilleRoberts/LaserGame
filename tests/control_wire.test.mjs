import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
test('packed controls validate shape, bounds, CRC and request IDs',()=>{
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});
  const binary=fileURLToPath(new URL('../.build/test_control_wire41',import.meta.url));
  const source=`
#include <cassert>
#include <cstring>
#include <limits>
#include "control_wire.h"
using namespace lasergame;
int main(){
 assert(controlCrc41(reinterpret_cast<const uint8_t*>("123456789"),9)==0xcbf43926);
 uint8_t data[148]={},payload[32]={};ControlView41 view;
 const uint8_t targets[]={1,1,0,0,0,1,1,0,1,1};
 const size_t sizes[]={8,1,12,32,4,3,1,3,1,29};
 for(uint8_t op=1;op<=10;++op){
  size_t size=encodeControl41(data,sizeof(data),123,op,targets[op-1],98,payload,sizes[op-1]);
  assert(size==sizes[op-1]+20&&decodeControl41(data,size,view));
  assert(view.request==123&&view.expectedRevision==98&&view.operation==op&&view.target==targets[op-1]);
  for(size_t bit=0;bit<size*8;++bit){data[bit/8]^=1<<(bit%8);assert(!decodeControl41(data,size,view));data[bit/8]^=1<<(bit%8);}
  assert(!decodeControl41(data,size-1,view));
 }
 assert(!decodeControl41(nullptr,20,view));assert(!decodeControl41(data,SIZE_MAX,view));
 assert(!encodeControl41(data,1,1,1,1,0,payload,8));assert(!encodeControl41(data,sizeof(data),0,1,1,0,payload,8));
 assert(!encodeControl41(data,sizeof(data),1,1,0,0,payload,8));assert(!controlShape41(11,1,1));
 assert(!encodeControl41(data,sizeof(data),1,4,0,0,payload,SIZE_MAX));
 uint8_t ack[20];encodeAck41(ack,123,202,AckOk41,9);
 assert(!memcmp(ack,"LGA\\1",4)&&controlRead32(ack+4)==123&&controlRead16(ack+8)==202);
 assert(controlRead32(ack+12)==9&&controlRead32(ack+16)==controlCrc41(ack,16));
}
`;
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined','-Ilib/LaserGame','-o',binary,'-'],{input:source});
  execFileSync(binary);
  assert.ok(true);
});
