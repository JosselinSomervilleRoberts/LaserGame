import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mdnsInstances} from '../scripts/discover.mjs';
test('Bonjour fallback reads only declared LaserGame service identities',()=>{
  const text='5:47:27 Add 2 11 local. _lasergame._tcp. lasergame-gun-5\n5:47:28 Add 2 11 local. _other._tcp. lasergame-gun-2\n5:47:29 Add 2 11 local. _lasergame._tcp. lasergame-gun-10\n5:47:30 Add 2 11 local. _lasergame._tcp. lasergame-gun-16\n';
  assert.deepEqual(mdnsInstances(text),[5,10]);
});
