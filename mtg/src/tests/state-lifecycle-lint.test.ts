// ─── State-lifecycle lint — THE STATE LAW, mechanized ────────────────────────
// (2026-07-12 design discussion; patterns.md §7 "state altitude ladder".)
// Cards may READ shared game state and make MONOTONE writes (add); only
// central chokepoints (cleanup, entry, the boundary sweep) may reset; and
// set/clear semantics on shared counters belong to a small, documented family.
// Two axes, both source-shape lints:
//
//   SWEPT   every per-turn/pending PLAYER counter declared in index.ts must
//           have a reset in phases.ts — an orphan tally silently accretes
//           across turns and every card reading it goes subtly wrong.
//   NO-SET  card code (hooks.ts / card.ts) never `set`s a shared player
//           counter unless that counter's semantics are set-safe:
//           idempotent turn-stamps (damage_prevention_off_turn), terminal
//           results (winner/game_over), or permanent brands (cant_gain_life).
//           Everything else is a lifecycle claim a card must not make —
//           use a def-flag scan, an effect row, or a monotone add instead.

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const srcDir = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Counters whose SET semantics are safe for card code (see header). Adding
 *  here requires the same justification discipline as blindIds — say why the
 *  counter is idempotent, terminal, or a deliberate permanent brand. */
const SET_SAFE_COUNTERS = new Set([
    'damage_prevention_off_turn', // idempotent turn-stamp: same-turn sets collide harmlessly
    'winner',                     // terminal — the game ends with it
    'game_over',                  // terminal
    'cant_gain_life',             // permanent brand BY DESIGN (Screaming Nemesis)
]);

describe('state-lifecycle lint — the state law, mechanized', () => {
    it('SWEPT: every per-turn/pending player counter has a phases.ts reset', () => {
        const indexSrc = readFileSync(join(srcDir, 'index.ts'), 'utf8');
        const phasesSrc = readFileSync(join(srcDir, 'phases.ts'), 'utf8');
        const perTurn = [...indexSrc.matchAll(/\{ id: '(\w+)'[^}]*perPlayer: true[^}]*\}/g)]
            .map(m => m[1]!)
            .filter(id => /_this_turn$|^pending_/.test(id));
        expect(perTurn.length).toBeGreaterThan(3); // the extractor itself must keep working
        const orphans = perTurn.filter(id => !phasesSrc.includes(`counterId: '${id}'`));
        expect(orphans).toEqual([]);
    });

    it('NO-SET: card code never sets a shared player counter outside the set-safe family', () => {
        const cardsDir = join(srcDir, 'cards');
        const offenders: string[] = [];
        for (const dir of readdirSync(cardsDir, { withFileTypes: true })) {
            if (!dir.isDirectory()) continue;
            for (const file of ['hooks.ts', 'card.ts']) {
                const p = join(cardsDir, dir.name, file);
                if (!existsSync(p)) continue;
                const src = readFileSync(p, 'utf8');
                for (const m of src.matchAll(/modifyCounter\(\{([\s\S]{0,240}?)\}\)/g)) {
                    if (!m[1]!.includes("operation: 'set'")) continue;
                    const counter = /counterId: '(\w+)'/.exec(m[1]!)?.[1] ?? '(unparsed)';
                    if (!SET_SAFE_COUNTERS.has(counter)) offenders.push(`${dir.name}/${file}: set ${counter}`);
                }
            }
        }
        expect(offenders).toEqual([]);
    });
});
