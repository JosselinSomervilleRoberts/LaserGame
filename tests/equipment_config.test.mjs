import {test} from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs,readFileSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {syncEquipment,validateEquipment} from '../scripts/sync-equipment.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const roster=()=>({version:1,guns:[{id:1,name:'MICHAEL'},{id:2,name:'PAM'},{id:3,name:'JIM'},
  {id:4,name:'DWIGHT'},{id:5,name:'TOBY'},{id:7,name:'RYAN'},{id:8,name:'KEVIN'},{id:9,name:'CREED'}]});
const outputPaths=['web/equipment-config.mjs','lib/LaserGame/equipment_defaults.h'];
async function fixture(t){
  const directory=await fs.mkdtemp(tmpdir()+'/lasergame-equipment-');
  t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  await fs.mkdir(join(directory,'config'));await fs.writeFile(join(directory,'config/guns.json'),JSON.stringify(roster()));
  return directory;
}
async function outputs(directory){return Promise.all(outputPaths.map(async path=>({
  path,text:await fs.readFile(join(directory,path),'utf8'),mtime:(await fs.stat(join(directory,path),{bigint:true})).mtimeNs
})));}

test('equipment JSON validates unique physical IDs and uppercase bounded names without accepting extra or secret fields',()=>{
  assert.deepEqual(validateEquipment(roster()),roster());
  for(const edit of [value=>value.version=2,value=>value.guns=[],value=>value.password='DO-NOT-ECHO',
    value=>value.guns[0].password='DO-NOT-ECHO',value=>value.guns[0].id=0,value=>value.guns[0].id=16,
    value=>value.guns[0].id=1.5,value=>value.guns[0].id='1',value=>value.guns[0].id=2,
    value=>value.guns[0].name='',value=>value.guns[0].name='LOWERcase',value=>value.guns[0].name='pam',
    value=>value.guns[0].name='TOOLONG8',value=>value.guns[0].name='A\nB',value=>value.guns[0].name='É',
    value=>value.guns[0].name='   ',value=>value.guns[0]=null]){
    const input=roster();edit(input);assert.throws(()=>validateEquipment(input),error=>{
      assert.equal(error.code,'INVALID_EQUIPMENT_CONFIG');assert.ok(!error.message.includes('DO-NOT-ECHO'));return true;
    });
  }
  const reordered=roster();reordered.guns.reverse();const before=structuredClone(reordered);
  assert.deepEqual(validateEquipment(reordered),roster());assert.deepEqual(reordered,before);
});

test('generation keeps eight configured IDs and all fifteen wire-name slots, and rewrites only changed output',async t=>{
  const directory=await fixture(t);await fs.writeFile(join(directory,'keep.txt'),'untouched');
  const first=await syncEquipment({root:directory});assert.deepEqual(first.changed,outputPaths);
  assert.deepEqual(first.guns.map(gun=>gun.id),[1,2,3,4,5,7,8,9]);
  assert.deepEqual(first.names,['MICHAEL','PAM','JIM','DWIGHT','TOBY','PLAYER6','RYAN','KEVIN','CREED','GUN10','GUN11','GUN12','GUN13','GUN14','GUN15']);
  const module=await import(pathToFileURL(join(directory,outputPaths[0])).href);
  assert.deepEqual(module.CONFIGURED_GUNS,roster().guns);assert.deepEqual(module.DEFAULT_PLAYER_NAMES,first.names);
  const before=await outputs(directory);assert.deepEqual((await syncEquipment({root:directory})).changed,[]);
  assert.deepEqual(await outputs(directory),before);
  const reordered=roster();reordered.guns.reverse();await fs.writeFile(join(directory,'config/guns.json'),JSON.stringify(reordered));
  assert.deepEqual((await syncEquipment({root:directory})).changed,[]);assert.deepEqual(await outputs(directory),before);
  reordered.guns.find(gun=>gun.id===7).name='ALICE';await fs.writeFile(join(directory,'config/guns.json'),JSON.stringify(reordered));
  await assert.rejects(syncEquipment({root:directory,check:true}),{code:'STALE_EQUIPMENT_DEFAULTS'});
  assert.deepEqual(await outputs(directory),before);await syncEquipment({root:directory});
  assert.ok((await fs.readFile(join(directory,outputPaths[0]),'utf8')).includes('ALICE'));
  assert.ok((await fs.readFile(join(directory,outputPaths[1]),'utf8')).includes('ALICE'));
  assert.equal(await fs.readFile(join(directory,'keep.txt'),'utf8'),'untouched');
  assert.deepEqual((await syncEquipment({root:directory,check:true})).changed,[]);
});

test('invalid or oversized input and unowned destinations fail before changing either generated file',async t=>{
  const directory=await fixture(t);await syncEquipment({root:directory});const before=await outputs(directory);
  const secret=roster();secret.guns[0].password='DO-NOT-ECHO';
  for(const text of [JSON.stringify(secret),'not JSON',' '.repeat(8193)]){
    await fs.writeFile(join(directory,'config/guns.json'),text);
    await assert.rejects(syncEquipment({root:directory}),error=>error.code==='INVALID_EQUIPMENT_CONFIG'&&!error.message.includes('DO-NOT-ECHO'));
    assert.deepEqual(await outputs(directory),before);
  }
  const valid=roster();valid.guns[0].name='NEW';await fs.writeFile(join(directory,'config/guns.json'),JSON.stringify(valid));
  await fs.writeFile(join(directory,outputPaths[1]),'user-owned header');
  await assert.rejects(syncEquipment({root:directory}),{code:'INVALID_EQUIPMENT_CONFIG'});
  assert.equal(await fs.readFile(join(directory,outputPaths[0]),'utf8'),before[0].text);
  assert.equal(await fs.readFile(join(directory,outputPaths[1]),'utf8'),'user-owned header');
});

test('concurrent generation publishes complete matching JS/header files and leaves no temporary outputs',async t=>{
  const directory=await fixture(t);await syncEquipment({root:directory});
  const next=roster();next.guns[7].name='NEW9';await fs.writeFile(join(directory,'config/guns.json'),JSON.stringify(next));
  await Promise.all(Array.from({length:6},()=>syncEquipment({root:directory})));
  assert.deepEqual((await syncEquipment({root:directory,check:true})).changed,[]);
  assert.deepEqual(await fs.readdir(join(directory,'web')),['equipment-config.mjs']);
  assert.deepEqual(await fs.readdir(join(directory,'lib/LaserGame')),['equipment_defaults.h']);
  const module=await import(pathToFileURL(join(directory,outputPaths[0])).href);
  assert.equal(module.DEFAULT_PLAYER_NAMES[8],'NEW9');assert.ok((await fs.readFile(join(directory,outputPaths[1]),'utf8')).includes('NEW9'));
});

test('firmware initial defaults consume generated names but stored AP42/AP41 custom names and legacy bytes remain untouched',()=>{
  mkdirSync(new URL('../.build/',import.meta.url),{recursive:true});
  const binary=fileURLToPath(new URL('../.build/test_equipment_defaults',import.meta.url));
  execFileSync(process.env.CXX??'c++',['-x','c++','-std=c++11','-Wall','-Wextra','-Werror','-pedantic','-fsanitize=undefined',
    '-I'+root+'lib/LaserGame','-o',binary,'-'],{input:`
#include <cassert>
#include <cstring>
#include "game_profile.h"
int main(){
  lasergame::ArenaSettings initial;
  for(uint8_t id=1;id<=lasergame::kPlayers;++id)assert(!strcmp(initial.playerName(id),lasergame::kEquipmentPlayerNames[id-1]));
  assert(lasergame::kPlayers==15&&sizeof(initial.data().names)==120);
  assert(initial.setPlayerName(9,"CUSTOM")&&initial.setPlayerName(6,"SAVED6"));
  uint8_t eeprom[768];memset(eeprom,0x5a,sizeof(eeprom));assert(initial.encodePersistent(eeprom,sizeof(eeprom)));
  for(size_t offset=0;offset<256;++offset)assert(eeprom[offset]==0x5a);
  lasergame::ArenaSettings reboot;assert(reboot.decodePersistent(eeprom,sizeof(eeprom)));
  assert(!strcmp(reboot.playerName(9),"CUSTOM")&&!strcmp(reboot.playerName(6),"SAVED6"));
  uint8_t profile[248];initial.encode(profile);memcpy(eeprom+256,"AP41",4);memcpy(eeprom+260,profile,168);
  uint8_t legacy[32]={};lasergame::profileWrite32(legacy,8000);lasergame::profileWrite32(legacy+4,2000);lasergame::profileWrite16(legacy+8,100);
  legacy[10]=40;legacy[11]=1;legacy[12]=3;legacy[13]=2;legacy[14]=20;legacy[15]=3;
  lasergame::profileWrite16(legacy+20,100);lasergame::profileWrite16(legacy+22,100);memcpy(eeprom+428,legacy,32);
  for(uint8_t i=0;i<3;++i)lasergame::profileWrite32(eeprom+460+4*i,1);
  lasergame::profileWrite32(eeprom+472,lasergame::profileCrc(eeprom+260,212));
  lasergame::ArenaSettings migrated;assert(migrated.migrateInitialProfile(eeprom,sizeof(eeprom)));
  assert(!strcmp(migrated.playerName(9),"CUSTOM")&&!strcmp(migrated.playerName(6),"SAVED6"));
  for(size_t offset=0;offset<256;++offset)assert(eeprom[offset]==0x5a);
}
`});
  execFileSync(binary);
});

test('Make, CLI check mode and PlatformIO generation run before builds without hardware operations',()=>{
  const make=readFileSync(new URL('../Makefile',import.meta.url),'utf8');
  assert.ok(make.indexOf('$(NODE) scripts/sync-equipment.mjs')<make.indexOf('$(CXX)'));
  assert.match(readFileSync(new URL('../platformio.ini',import.meta.url),'utf8'),/extra_scripts\s*=\s*pre:scripts\/sync_equipment\.py/);
  execFileSync(process.execPath,[fileURLToPath(new URL('../scripts/sync-equipment.mjs',import.meta.url)),'--check'],{cwd:tmpdir()});
  const wrapper=readFileSync(new URL('../scripts/sync_equipment.py',import.meta.url),'utf8');
  execFileSync('uv',['run','--locked','python','-c',`
import shlex
class Environment:
    def __init__(self,status=0): self.status=status; self.calls=0
    def subst(self,key):
        assert key == '$PROJECT_DIR'
        return '/tmp/equipment project with spaces'
    def Execute(self,command):
        assert shlex.split(command) == ['/tmp/node binary','/tmp/equipment project with spaces/scripts/'+('sync-equipment.mjs' if self.calls==0 else 'sync-lcd-icons.mjs')]
        self.calls += 1
        return self.status
env = Environment()
exec(${JSON.stringify(wrapper)}, {'Import': lambda name: None, 'env': env})
assert env.calls == 2
try:
    exec(${JSON.stringify(wrapper)}, {'Import': lambda name: None, 'env': Environment(1)})
except RuntimeError:
    pass
else:
    raise AssertionError('A failed generator must stop the firmware build')
`],{cwd:root,env:{...process.env,NODE:'/tmp/node binary'}});
});
