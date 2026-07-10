// Generate/refresh docs/mtg-cube-ledger.md from docs/mtg-cards-list.txt +
// docs/mtg-oracle.json: one row per listed card (NO SILENT DROPS), with a
// coarse wave assignment (docs/mtg-cube-plan.md) inferred from oracle data.
// Run: node scripts/generate-cube-ledger.mjs
//
// PRESERVES HAND EDITS: if the ledger already exists, its Wave and Status
// columns win over the heuristics — this script only adds missing rows and
// refreshes the Type column. Wave triage passes edit the .md directly.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const demojibake = (s) => (s.includes('Ã') ? Buffer.from(s, 'latin1').toString('utf8') : s);

const rows = readFileSync(join(root, 'docs/mtg-cards-list.txt'), 'utf8')
  .split('\n').map((l) => l.trim()).filter(Boolean)
  .map((l) => l.split('\t')).filter((p) => p.length >= 2)
  .map(([section, name]) => ({ section, name: demojibake(name.trim()) }));

const oracle = JSON.parse(readFileSync(join(root, 'docs/mtg-oracle.json'), 'utf8'));

// Cards already implemented in the pre-cube pool (src/dsls/mtg/cards.ts).
const PRE_CUBE = new Set(['Burst Lightning', 'Faerie Mastermind', 'Screaming Nemesis']);

function guessWave(c) {
  if (!c) return 'TBD';
  const text = (c.oracle_text ?? '') + (c.card_faces ?? []).map((f) => f.oracle_text).join('\n');
  const kw = new Set(c.keywords ?? []);
  const t = c.type_line ?? '';
  if (c.name === "Urza's Saga") return '8';
  if (['adventure', 'split', 'modal_dfc', 'transform', 'saga', 'class'].includes(c.layout)) return '8';
  if (/extra turn/i.test(text) || kw.has('Storm') || /\bmonarch\b/i.test(text) || kw.has('Companion')) return '10';
  if (t.includes('Planeswalker')) return '9';
  if (t.includes('Land')) {
    if (/becomes? a .*creature/i.test(text)) return '6';
    if (/search your library/i.test(text)) return '3';
    return '4';
  }
  if (['Flashback', 'Escape', 'Delve', 'Madness', 'Unearth', 'Retrace'].some((k) => kw.has(k))) return '5';
  if (t.includes('Equipment') || t.includes('Vehicle')) return '7';
  if (/search your library/i.test(text)) return '3';
  return 'TBD';
}

// Parse existing ledger's hand-curated Wave/Status.
const LEDGER = join(root, 'docs/mtg-cube-ledger.md');
const prior = {};
if (existsSync(LEDGER)) {
  for (const line of readFileSync(LEDGER, 'utf8').split('\n')) {
    const m = line.match(/^\| (.+?) \| .+? \| .+? \| (.+?) \| (.+?) \|$/);
    if (m && m[1] !== 'Card') prior[m[1]] = { wave: m[2], status: m[3] };
  }
}

let md = `# MTG Cube Ledger

One row per card in \`docs/mtg-cards-list.txt\` — the no-silent-drops
checklist for \`docs/mtg-cube-plan.md\`. Wave/Status are hand-curated at wave
triage (this generator preserves them; it only adds rows / refreshes types).
Status values: \`todo\` · \`done\` · \`cut: <reason>\`.

| Card | Section | Type | Wave | Status |
| --- | --- | --- | --- | --- |
`;

const counts = {};
for (const { section, name } of rows) {
  const c = oracle[name];
  const p = prior[name];
  const wave = p?.wave ?? guessWave(c);
  const status = p?.status ?? (PRE_CUBE.has(name) ? 'done (pre-cube pool)' : 'todo');
  const type = c ? (c.type_line ?? '').replace(/\|/g, '/') : '**UNRESOLVED**';
  md += `| ${name} | ${section} | ${type} | ${wave} | ${status} |\n`;
  counts[wave] = (counts[wave] ?? 0) + 1;
}

md += `\n_Wave distribution: ${Object.entries(counts).sort().map(([w, n]) => `${w}: ${n}`).join(', ')}._\n`;
writeFileSync(LEDGER, md);
console.log(`wrote ${LEDGER} (${rows.length} rows)`, counts);
