// Standalone MTG seat-playability fuzz campaign — long runs + census reports.
// (@cardinal/mtg member of the cross-workspace conformance system; the HS/GA
// campaign script lives in engine/scripts/seat-fuzz.mjs.)
//
//   npx tsx scripts/seat-fuzz.mjs [options]      (from mtg/)
//
// Options (all optional; defaults give a ~1-3 min campaign):
//   --step-cap N        per-match step cap                 (default 4000)
//   --mtg-slices N      # of different cube coverage decks (default 8)
//   --mtg-matches N     matches per slice                  (default 2)
//   --fast              probe only the CHOSEN offer (faster; PARITY on realized moves only)
//   --out DIR           report directory                   (default reports/)
//
// Writes <out>/seat-fuzz-<timestamp>.{json,md} and stable
// <out>/seat-fuzz-latest.{json,md}, and prints the headline to stdout.
// Determinism: seeds are derived from the spec, so a report is reproducible.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCampaign, renderMarkdown, toJson } from '@cardinal/engine/conformance/campaign.js';
import { mtgHarness } from '../src/conformance.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function arg(name, def) {
    const i = process.argv.indexOf(`--${name}`);
    if (i === -1) return def;
    const v = process.argv[i + 1];
    return v === undefined || v.startsWith('--') ? true : v;
}
const num = (name, def) => Number(arg(name, def));

const slices = num('mtg-slices', 8);
const perSlice = num('mtg-matches', 2);
const spec = {
    stepCap: num('step-cap', 4000),
    probeAll: process.argv.includes('--fast') ? false : true,
    matches: Array.from({ length: slices }, (_, slice) =>
        Array.from({ length: perSlice }, (_, m) => ({
            harness: mtgHarness(slice), seed: `mtg-s${slice}-m${m}`, meta: { mtgDeckIndex: slice },
        }))
    ).flat(),
};

const outDir = join(root, String(arg('out', 'reports')));
mkdirSync(outDir, { recursive: true });

console.log(`Running MTG seat-fuzz campaign: stepCap=${spec.stepCap} probeAll=${spec.probeAll} matches=${spec.matches.length}`);
const t0 = Date.now();
const census = runCampaign(spec);
const secs = ((Date.now() - t0) / 1000).toFixed(1);

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const md = renderMarkdown(census);
const json = toJson(census);
writeFileSync(join(outDir, `seat-fuzz-${stamp}.json`), json);
writeFileSync(join(outDir, `seat-fuzz-${stamp}.md`), md);
writeFileSync(join(outDir, 'seat-fuzz-latest.json'), json);
writeFileSync(join(outDir, 'seat-fuzz-latest.md'), md);

console.log(`\nCampaign finished in ${secs}s. Reports → ${outDir}/seat-fuzz-latest.{json,md}\n`);
console.log('Violations by class:', JSON.stringify(census.totalViolations));
for (const g of census.games) {
    console.log(`  ${g.game}: matches=${g.matches} terminal=${g.terminal} steps(mean)=${g.stepStats.mean} coverage=${g.coverage.exercised}/${g.coverage.appeared} (${g.coverage.pct}%)`);
}
