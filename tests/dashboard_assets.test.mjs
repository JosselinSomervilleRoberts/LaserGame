import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,cpSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {checkDashboardAssets} from '../scripts/check-dashboard-assets.mjs';
test('native allowlist permits the real dashboard import closure including the pixel-icon modules',()=>{
  const assets=checkDashboardAssets();assert.ok(assets.includes('/lcd-icons.mjs'));assert.ok(assets.includes('/lcd-icon-view.mjs'));assert.ok(assets.includes('/timeline.mjs'));assert.equal(assets.length,14);
});
test('missing packaged imports and omitted native routes fail validation before APK assembly',t=>{
  const policy=readFileSync('android/app/src/main/java/com/lasergame/console/ApiPolicy.java','utf8');
  assert.throws(()=>checkDashboardAssets({policy:policy.replace('case "/lcd-icons.mjs":','')}),/Android blocks.*lcd-icons/);
  const assets=mkdtempSync(join(tmpdir(),'lasergame-assets-'));t.after(()=>rmSync(assets,{recursive:true,force:true}));cpSync('web',assets,{recursive:true});rmSync(join(assets,'lcd-icons.mjs'));
  assert.throws(()=>checkDashboardAssets({assets}),/Missing packaged.*lcd-icons/);
});
