import {readFileSync, writeFileSync} from 'node:fs';
let html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../web/style.css', import.meta.url), 'utf8');
const model = readFileSync(new URL('../web/model.mjs', import.meta.url), 'utf8').replace(/^export /gm, '');
const app = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8').replace(/^import .*?;\n/, '');
html = html.replace('<link rel="stylesheet" href="./style.css">', '<style>\n' + css + '\n</style>');
html = html.replace('<script type="module" src="./app.js"></script>', '<script type="module">\n' + model + '\n' + app + '\n</script>');
if (html.includes(')DASHBOARD"')) throw new Error('Raw string terminator in HTML');
const generated = '#pragma once\n#include <Arduino.h>\n// Generated from web/index.html by scripts/embed-dashboard.mjs.\nstatic const char kDashboard[] PROGMEM = R"DASHBOARD(\n' + html.trimEnd() + '\n)DASHBOARD";\n';
const destination = new URL('../lib/LaserGame/dashboard.h', import.meta.url);
if (process.argv.includes('--check')) {
  if (readFileSync(destination, 'utf8') !== generated) throw new Error('Run node scripts/embed-dashboard.mjs');
} else writeFileSync(destination, generated);
