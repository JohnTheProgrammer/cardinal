// Engine-purity guard (the review tripwire): the shipped engine core — game/
// and session/ — must stay card-game-AGNOSTIC. Nothing there may import a
// concrete game or the card-game framework (dsls/). If this test goes red, an
// engine-core change reached into game-specific territory and needs review.
//
// Scope note: simulation/ is deliberately EXCLUDED — it is test/tooling code
// (not part of the engine's public API, imported only by the test suite) and is
// game-coupled by design. The purity boundary is the shipped core.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const CORE_DIRS = ['engine', 'session'];

function tsFiles(dir: string): string[] {
    const out: string[] = [];
    for (const e of readdirSync(dir)) {
        const p = join(dir, e);
        if (statSync(p).isDirectory()) out.push(...tsFiles(p));
        else if (p.endsWith('.ts')) out.push(p);
    }
    return out;
}

// match `from '...dsls/...'` / `import('...dsls/...')` in import positions
const OFFENDING = /(?:from|import)\s*\(?\s*['"][^'"]*\bdsls\/[^'"]*['"]/;

describe('engine core purity (game/ + session/ import no concrete game / dsl framework)', () => {
    for (const d of CORE_DIRS) {
        const files = tsFiles(join(srcRoot, d));
        test.each(files.map((f) => [f.slice(srcRoot.length + 1), f]))('%s imports no dsls/', (_label, file) => {
            const src = readFileSync(file, 'utf8');
            const offenders = src
                .split('\n')
                .filter((l) => OFFENDING.test(l))
                .map((l) => l.trim());
            expect(offenders).toEqual([]);
        });
    }
});
