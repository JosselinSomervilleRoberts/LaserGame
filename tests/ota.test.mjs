import {test} from 'node:test';
import assert from 'node:assert/strict';
import {firmwareImage} from '../scripts/ota-source.mjs';

test('home OTA cannot select initializers, another platform or an arbitrary role path',()=>{
  for(const kind of ['gun_init','plastron_init','../gun','esp32',null,0])assert.throws(()=>firmwareImage(kind),{code:'INVALID_DEVICE'});
});
