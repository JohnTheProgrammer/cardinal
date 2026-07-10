import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';

/**
 * Source-level engine invariants — cheap grep-style checks that keep
 * structural rules from regressing silently. These are deliberately blunt:
 * they read the engine source as text, because the rules they enforce are
 * about what the code is allowed to MENTION, not what it computes.
 */
describe('engine core invariants', () => {
    const read = (rel: string) =>
        readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

    test('engine reducers never read turnState (actions.ts)', () => {
        // The reducer registry (and everything else in actions.ts — guards,
        // constructors, validateDsl) must be clock-independent: per-player
        // addressing is explicit payload data, never inferred from whose turn
        // it is. Only the phase machinery (engine.ts) may touch the clock.
        const source = read('../engine/actions.ts');
        expect(source.includes('state.turnState')).toBe(false);
    });

    test("the engine interprets no 'first_player' sentinel", () => {
        // Turn order is game policy: a player-typed counter that should start
        // at "the first player" is bound by the DSL's onSetup, not by the
        // engine interpreting a magic string at init.
        for (const file of ['../engine/engine.ts', '../engine/actions.ts', '../engine/utility.ts', '../engine/view.ts', '../engine/types.ts']) {
            expect(read(file).includes("'first_player'")).toBe(false);
        }
    });
});
