import {readFileSync, writeFileSync} from 'node:fs';
const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
if (html.includes(')DASHBOARD"')) throw new Error('Raw string terminator in HTML');
const generated = '#pragma once\n#include <Arduino.h>\n// Generated from web/index.html by scripts/embed-dashboard.mjs.\nstatic const char kDashboard[] PROGMEM = R"DASHBOARD(\n' + html.trimEnd() + '\n)DASHBOARD";\n';
const destination = new URL('../lib/LaserGame/dashboard.h', import.meta.url);
if (process.argv.includes('--check')) {
  if (readFileSync(destination, 'utf8') !== generated) throw new Error('Run node scripts/embed-dashboard.mjs');
} else writeFileSync(destination, generated);
