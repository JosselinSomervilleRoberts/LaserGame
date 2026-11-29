import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const script=readFileSync(new URL('../web/transport.mjs',import.meta.url),'utf8').replace(/^export /gm,'');
test('Android requests use only the native bridge, never cellular fetch',async()=>{
  let call;const context=vm.createContext({Response,DOMException,setTimeout,clearTimeout,fetch:()=>assert.fail('must not fetch'),LaserGameNative:{request:(...args)=>{call=args;}}});
  vm.runInContext(script,context);
  const promise=vm.runInContext('apiFetch("/api/devices")',context);
  assert.equal(call[1],'/api/devices');
  context.laserGameReply(call[0],200,'{"demo":false}');
  assert.equal((await(await promise).json()).demo,false);
});
test('aborted native response cannot complete an old request',async()=>{
  let call;const controller=new AbortController();const context=vm.createContext({Response,DOMException,setTimeout,clearTimeout,signal:controller.signal,LaserGameNative:{request:(...args)=>call=args}});
  vm.runInContext(script,context);
  const promise=vm.runInContext('apiFetch("/api/devices",{signal})',context);controller.abort();
  await assert.rejects(promise,{name:'AbortError'});context.laserGameReply(call[0],200,'{}');
  assert.equal(vm.runInContext('pending.size',context),0);
});
test('native shell keeps internet routing separate and remote content blocked',()=>{
  const java=readFileSync(new URL('../android/app/src/main/java/com/lasergame/console/MainActivity.java',import.meta.url),'utf8');
  assert.match(java,/network\.openConnection/);assert.doesNotMatch(java,/bindProcessToNetwork\(/);
  assert.match(java,/removeCapability\(NetworkCapabilities.NET_CAPABILITY_INTERNET\)/);
  assert.match(java,/setAllowFileAccess\(false\)/);assert.match(java,/setInstanceFollowRedirects\(false\)/);
  assert.match(java,/ApiPolicy.allowed\(path, method\)/);
  assert.match(java,/connectivity\.getAllNetworks\(\)/);assert.doesNotMatch(java,/WifiNetworkSpecifier/);
  assert.doesNotMatch(java,/setRequestProperty\("Authorization"/);
});
