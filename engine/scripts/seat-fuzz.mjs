// Standalone seat-playability fuzz campaign — long runs + census reports.
//
//   npx tsx scripts/seat-fuzz.mjs [options]
//
// Options (all optional; defaults give a ~1-3 min campaign):
//   --step-cap N        per-match step cap                 (default 4000)
//   --mtg-slices N      # of different cube coverage decks (default 8)
//   --mtg-matches N     matches per slice                  (default 2)
//   --hs-matches N      Hearthstone matches                (default 12)
//   --ga-matches N      Grand Archive matches              (default 8)
//   --fast              probe only the CHOSEN offer (faster; PARITY on realized moves only)
//   --out DIR           report directory                   (default reports/)
//
// Writes <out>/seat-fuzz-<timestamp>.{json,md} and stable
// <out>/seat-fuzz-latest.{json,md}, and prints the headline to stdout.
// Determinism: seeds are derived from the spec, so a report is reproducible.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCampaign, renderMarkdown, toJson } from '../src/conformance/campaign.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function arg(name, def) {
    const i = process.argv.indexOf(`--${name}`);
    if (i === -1) return def;
    const v = process.argv[i + 1];
    return v === undefined || v.startsWith('--') ? true : v;
}
const num = (name, def) => Number(arg(name, def));

const spec = {
    stepCap: num('step-cap', 4000),
    probeAll: process.argv.includes('--fast') ? false : true,
    mtg: { deckSlices: num('mtg-slices', 8), matchesPerSlice: num('mtg-matches', 2) },
    hearthstone: { matches: num('hs-matches', 12) },
    grandArchive: { matches: num('ga-matches', 8) },
};

const outDir = join(root, String(arg('out', 'reports')));
mkdirSync(outDir, { recursive: true });

console.log('Running seat-fuzz campaign:', JSON.stringify(spec));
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
    console.log(
        `\n[${g.game}] matches=${g.matches} terminal=${g.terminal} capped=${g.hitStepCap} stopped=${g.stopped}` +
        ` steps(min/mean/max)=${g.stepStats.min}/${g.stepStats.mean}/${g.stepStats.max}`,
    );
    console.log('  violations:', JSON.stringify(g.violationCounts));
    console.log(`  coverage: ${g.coverage.exercised}/${g.coverage.appeared} (${g.coverage.pct}%) cards cast/activated`);
    console.log(`  distinct offer shapes: ${g.shapes.length}`);
}
