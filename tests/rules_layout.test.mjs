import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('fire and ammo controls retain a single compact row on mobile', () => {
  const css=readFileSync(new URL('../web/style.css',import.meta.url),'utf8');
  const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
  assert.match(css,/\.firing-input\{grid-template-columns:48px repeat\(3,max-content\)/);
  assert.match(css,/\.ammo-settings\{grid-template-columns:repeat\(3,max-content\)/);
  assert.match(css,/\.ammo-settings input\[type=number\]\{width:64px/);
  assert.ok(!css.includes('.firing-input>label:nth-of-type'));
  assert.ok(!css.includes('.ammo-settings>.check-label{grid-column:1/-1'));
  const fire=html.slice(html.indexOf('<div class="fire-settings">'),html.indexOf('<div class="ammo-settings">'));
  for(const id of ['ruleFireInterval','holdToFire','disableShootingSound','disableKillConfirmationSound'])assert.equal(fire.split('id="'+id+'"').length,2);
  assert.match(fire,/aria-label="Disable kill confirmation sound"/);
});
