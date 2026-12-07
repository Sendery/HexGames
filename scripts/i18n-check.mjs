// Translation check.
//   npm run i18n:check                       -> every language: keys used in the code that it is missing
//   node scripts/i18n-check.mjs --verbose    -> also list dictionary keys never used literally
//   node scripts/i18n-check.mjs --keys       -> print every key (to start a new language)
// Keys are found in t('...') and tr('...') calls. Some keys are dynamic (category, status, turn unit
// names translated with t(variable)); they live in the dictionaries but are not used literally.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCES = ['App.tsx', 'Root.tsx', 'components', 'services'];
const files = [];
const walk = (p) => {
  const full = path.join(root, p);
  if (!fs.existsSync(full)) return;
  if (fs.statSync(full).isDirectory()) fs.readdirSync(full).forEach((f) => walk(path.join(p, f)));
  else if (/\.tsx?$/.test(full)) files.push(full);
};
SOURCES.forEach(walk);

const unescape = (s) => s.replace(/\\(.)/g, '$1');
const used = new Set();
const callRe = /\b(?:t|tr)\(\s*'((?:\\.|[^'\\])*)'/g;
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(callRe)) used.add(unescape(m[1]));
}

if (process.argv.includes('--keys')) {
  console.log(JSON.stringify([...used].sort(), null, 2));
  process.exit(0);
}

const dictDir = path.join(root, 'i18n');
const keyRe = /^\s*('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|[A-Za-z_$][\w$]*)\s*:/gm;
let failed = false;
for (const file of fs.readdirSync(dictDir).filter((f) => /^[a-z]{2}(-[A-Z]{2})?\.ts$/.test(f))) {
  const src = fs.readFileSync(path.join(dictDir, file), 'utf8');
  const body = src.slice(src.indexOf('= {'));
  const keys = new Set(
    [...body.matchAll(keyRe)].map((m) => (/^['"]/.test(m[1]) ? unescape(m[1].slice(1, -1)) : m[1]))
  );
  const missing = [...used].filter((k) => !keys.has(k));
  const unused = [...keys].filter((k) => !used.has(k));
  console.log(`${file}: ${keys.size} keys, ${missing.length} missing, ${unused.length} not used literally (dynamic)`);
  missing.forEach((k) => console.log(`  MISSING  ${JSON.stringify(k)}`));
  if (process.argv.includes('--verbose')) unused.forEach((k) => console.log(`  dynamic  ${JSON.stringify(k)}`));
  if (missing.length) failed = true;
}
process.exit(failed ? 1 : 0);
