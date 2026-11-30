import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('initial-flash entry points consistently use the guarded uploader',()=>{
  for(const path of ['AGENTS.md','README.md','docs/maintenance.md','web/index.html']){
    const text=readFileSync(new URL('../'+path,import.meta.url),'utf8');
    assert.match(text,/scripts\/flash_checked\.py/,path);
    assert.match(text,/--role gun/,path);
    assert.match(text,/--role target/,path);
    assert.doesNotMatch(text,/pio run -e (?:gun|plastron) -t upload/,path);
    assert.match(text,/before.*boot|bootloader/,path);
    assert.match(text,/complete/,path);
  }
  const protocol=readFileSync(new URL('../docs/protocol.md',import.meta.url),'utf8');
  assert.match(protocol,/maintenance\.md/);
  assert.match(protocol,/incompatible legacy gun round/);
});
