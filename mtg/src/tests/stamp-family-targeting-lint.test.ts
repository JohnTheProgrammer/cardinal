// ─── Stamp-family targeting law (dogfood batch 10) ────────────────────────────
// THE DISEASE: trigger-aim choices (the stamp-family pattern — a targeted
// triggered ability minted with `targetsPending`, its aim choice's
// resolveChoice calling stampTriggerTargets) hand-roll validateAnswer with
// only shape/type checks. The universal CR 115 targeting restrictions
// (shroud/hexproof/protection — targetingRestrictionError) were enforced at
// CAST_SPELL / ACTIVATE_ABILITY / resolution-time fizzle, but NOT at the aim
// choice, so the modal offered illegal targets and the pick fizzled silently
// at resolution. Bit live: Bristly Bill wearing his own Lightning Greaves
// (shroud) — landfall aim offered Bill, counter never arrived, no feedback.
//
// THE LAW: every choice template whose resolveChoice stamps targets
// (stamp-family membership is detected mechanically: in a synthetic state
// with no paired stack mint, stampTriggerTargets THROWS its loud no-pending
// error) must reject an enumerated answer that names a shrouded creature.
// The fix is one `targeted: true` on the choice def — liftInlineChoices
// layers targetingRestrictionError over validateAnswer centrally.
import { mtgDsl } from '../index.js';
import { makeState, readyCreature } from './harness.js';
import type { MtgCardInstance } from '../types.js';

describe('stamp-family aim choices enforce CR 115 targeting restrictions', () => {
    it('pool-wide: no stamp-family template validates a shrouded target', () => {
        // EVERY creature on the board is shrouded (a `shroudCounter` keyword
        // counter is a hasKeyword source per CR 122.3), so any target-bearing
        // enumerated answer names an illegal target and MUST fail
        // validateAnswer on a targeted template.
        const shroud = (c: MtgCardInstance) =>
            ({ ...c, counters: { ...c.counters, shroudCounter: true } });
        const state = makeState({
            battlefield: {
                player_1: [shroud(readyCreature('c1', 'llanowar_elves')), shroud(readyCreature('c2', 'monastery_swiftspear'))],
                player_2: [shroud(readyCreature('c3', 'heartfire_hero'))],
            },
        });
        const violations: string[] = [];
        for (const def of Object.values(mtgDsl.cards!)) {
            if (!def.types?.includes('choice')) continue;
            if (!def.enumerateAnswers || !def.validateAnswer || !def.resolveChoice) continue;
            const choice = { id: 'lint_choice', entityId: def.id, counters: { chooser: 'player_1' } } as unknown as MtgCardInstance;
            let answers: unknown[] = [];
            try { answers = def.enumerateAnswers(state, choice, 'player_1'); } catch { continue; }
            for (const a of answers) {
                const rec = a as Record<string, unknown>;
                const named = [
                    ...(typeof rec?.target === 'string' ? [rec.target] : []),
                    ...(Array.isArray(rec?.targets) ? (rec.targets as unknown[]).filter(t => typeof t === 'string') : []),
                ] as string[];
                if (!named.some(id => ['c1', 'c2', 'c3'].includes(id))) continue;
                let valid: true | string;
                try { valid = def.validateAnswer(state, choice, a, 'player_1'); } catch { continue; }
                if (valid !== true) continue; // rejected — the law holds
                // The answer names a shrouded creature AND validates. Is this
                // template stamp-family? Membership probe: resolveChoice in a
                // state with no paired mint throws stampTriggerTargets' loud
                // no-pending error if (and only if) it stamps.
                try {
                    def.resolveChoice(state, choice, a, 'player_1');
                } catch (e) {
                    if (e instanceof Error && e.message.includes('stampTriggerTargets')) {
                        violations.push(`${def.id} accepted shrouded target via ${JSON.stringify(a)}`);
                    }
                    continue;
                }
            }
        }
        expect(violations).toEqual([]);
    });
});
