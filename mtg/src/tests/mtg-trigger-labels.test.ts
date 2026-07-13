// ─── Guard: simultaneous same-source triggers must read distinctly ──────────
// CR 603.3b lets a player ORDER their own triggered abilities that fire at the
// same time. The client renders that prompt (`order_triggers`) as one panel per
// trigger, labelled by the client's `labelOf` (games/mtg/choices.ts):
//
//     "<SourceName> — <descriptor>"
//
// where <descriptor> is, in priority order:
//   1. an OWN-MINTED ability's own name  (handle called mintAbilityOnStack/…),
//   2. the trigger's authored `label`,
//   3. a HUMANISED trigger key           ('etb_bottom' → 'Etb bottom').
//
// The dogfood bug ("Endurance shown twice with no info") is what happens when
// two triggers of ONE source render to the same string. It can only bite a card
// that fires 2+ triggers off a single event. This guard finds every such card
// from live data and forces each of its colliding triggers to be CLASSIFIED so
// a human has eyeballed how it reads. A new multi-trigger card fails the
// coverage test until it's registered — that's the regression net.
//
// Purely static: reads card defs, never runs the engine. No golden impact.

import { mtgDsl } from '../index.js';
import { getBehaviorByTemplateId } from '@cardinal/engine/engine/index.js';

// Mirror of the client's humanizeKey (games/mtg/choices.ts) — keep in sync.
const humanizeKey = (k: string): string => {
    const s = k.replace(/_/g, ' ').trim();
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
};

// A trigger whose handle mints its OWN stack object (an ability placed on the
// stack) renders via that ability's NAME, not the key/label. The mint-helper
// names are stable, so detecting the class from the handle source is reliable —
// unlike extracting the minted ability's NAME (shared helpers, computed ids),
// which we deliberately don't attempt. The render-class is all the guard needs.
const MINT = /mintAbilityOnStack|mintSpellCopiesOnStack|mintDelayedTrigger/;
const mintsOwnStackObject = (handle: unknown): boolean => MINT.test(String(handle ?? ''));

const asEvents = (on: unknown): string[] =>
    on === undefined ? ['<none>'] : Array.isArray(on) ? (on as string[]) : [on as string];

type Bucket = 'label' | 'self-named' | 'humanized-ok';

// ── THE REVIEW LEDGER ───────────────────────────────────────────────────────
// Every trigger that shares an `on` event with another trigger of the SAME card
// must appear here. Buckets:
//   'label'        — carries an authored `label`; renders "<Source> — <label>".
//                    Preferred whenever the humanised key would read poorly.
//   'self-named'   — handle mints its own ability; renders via that ability's
//                    name (e.g. evoke's "Evoke: sacrifice this creature").
//   'humanized-ok' — deferred, no label; renders "<Source> — <Humanised key>".
//                    Acknowledged as reading acceptably — a LABEL CANDIDATE if
//                    the humanised key reads badly ('Evoke doom', 'Etb seize').
const REVIEW: Record<string, Record<string, Bucket>> = {
    // Thalia's Lieutenant: both keys fire on PERMANENT_ENTERED but are DISJOINT
    // by construction — muster acts only on SELF entry, rally only on OTHER
    // Humans' entries; one event never fires both.
    thalias_lieutenant: { muster: 'humanized-ok', rally: 'humanized-ok' },
    emberheart_challenger: { prowess: 'self-named', valiant: 'humanized-ok' },
    solitude: { etb_exile: 'label', evoke_sac: 'self-named' },
    subtlety: { deflect: 'humanized-ok', evoke_sac: 'self-named' },
    uro: { titan_gift: 'label', escape_or_die: 'self-named' },
    phlage: { helix: 'humanized-ok', escape_or_die: 'self-named' },
    palace_jailer: { coronation: 'humanized-ok', jail: 'self-named' },
    fury: { rampage: 'self-named', evoke_doom: 'label' },
    grief: { etb_seize: 'label', evoke_sac: 'self-named' },
    overlord_of_the_balemurk: { dredge: 'humanized-ok', impend: 'humanized-ok' },
    vibrance: { blaze: 'humanized-ok', bloom: 'self-named', evoke_sac: 'self-named' },
    wistfulness: { uproot: 'humanized-ok', muse: 'self-named', evoke_sac: 'self-named' },
    endurance: { etb_bottom: 'label', evoke_sac: 'self-named' },
    overlord_of_the_mistmoors: { swarm: 'humanized-ok', impend: 'humanized-ok' },
    securitron_squadron: { squad: 'humanized-ok', upgrade: 'humanized-ok' },
    staff_of_the_storyteller: { first_tale: 'label', chronicle: 'humanized-ok' },
    twilight_diviner: { study: 'humanized-ok', echo: 'self-named' },
    thundertrap_trainer: { litter: 'self-named', scout: 'humanized-ok' },
    death_greeters_champion: { backup: 'humanized-ok', dashed: 'humanized-ok' },
    quantum_riddler: { warped: 'humanized-ok', riddle: 'humanized-ok' },
    omnath_locus_of_creation: { arrival: 'humanized-ok', landfall: 'humanized-ok' },
};

/** Live-data derivation: for each card, the set of trigger keys that share an
 *  `on` event with at least one sibling trigger (i.e. can fire simultaneously
 *  from the same source). This is the exact set the render guard must cover. */
function collidingTriggersByCard(): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    for (const [cardId, def] of Object.entries(mtgDsl.cards ?? {})) {
        const trigs = def.triggers ?? {};
        const keys = Object.keys(trigs);
        if (keys.length < 2) continue;
        const byEvent: Record<string, string[]> = {};
        for (const k of keys) for (const ev of asEvents(trigs[k]!.on)) (byEvent[ev] ??= []).push(k);
        const colliding = new Set<string>();
        for (const group of Object.values(byEvent)) if (group.length >= 2) group.forEach(k => colliding.add(k));
        if (colliding.size) out[cardId] = [...colliding].sort();
    }
    return out;
}

describe('MTG order_triggers label coverage', () => {
    const live = collidingTriggersByCard();

    test('every card with 2+ same-event triggers is registered (no unreviewed collisions)', () => {
        const problems: string[] = [];
        // New/changed collisions the ledger doesn't cover.
        for (const [cardId, keys] of Object.entries(live)) {
            const reg = REVIEW[cardId];
            if (!reg) { problems.push(`UNREGISTERED card '${cardId}': colliding triggers [${keys.join(', ')}] — add it to REVIEW.`); continue; }
            for (const k of keys) if (!(k in reg)) problems.push(`'${cardId}.${k}' can fire simultaneously with a sibling but is not in REVIEW.`);
            for (const k of Object.keys(reg)) if (!keys.includes(k)) problems.push(`'${cardId}.${k}' is in REVIEW but no longer collides — remove it.`);
        }
        // Stale ledger entries for cards that no longer collide at all.
        for (const cardId of Object.keys(REVIEW)) if (!(cardId in live)) problems.push(`STALE card '${cardId}' in REVIEW no longer has same-event triggers — remove it.`);
        expect(problems).toEqual([]);
    });

    test('each registered trigger matches its declared render bucket', () => {
        const problems: string[] = [];
        for (const [cardId, reg] of Object.entries(REVIEW)) {
            const trigs = mtgDsl.cards?.[cardId]?.triggers ?? {};
            for (const [key, bucket] of Object.entries(reg)) {
                const t = trigs[key];
                if (!t) { problems.push(`'${cardId}.${key}' in REVIEW has no such trigger.`); continue; }
                if (bucket === 'label' && !(typeof t.label === 'string' && t.label.trim())) {
                    problems.push(`'${cardId}.${key}' is bucketed 'label' but has no authored label.`);
                }
                if (bucket === 'self-named' && !mintsOwnStackObject(t.handle)) {
                    problems.push(`'${cardId}.${key}' is bucketed 'self-named' but its handle mints no ability (would render as a bare source name).`);
                }
                if (bucket === 'humanized-ok') {
                    if (typeof t.label === 'string' && t.label.trim()) problems.push(`'${cardId}.${key}' has a label — re-bucket it as 'label'.`);
                    if (!humanizeKey(key)) problems.push(`'${cardId}.${key}' humanises to an empty descriptor — needs a label or a real key.`);
                }
            }
        }
        expect(problems).toEqual([]);
    });

    test('triggers that fire together never share an identical descriptor', () => {
        const problems: string[] = [];
        const trigs = (id: string) => mtgDsl.cards?.[id]?.triggers ?? {};
        const descriptor = (cardId: string, key: string, bucket: Bucket): string =>
            bucket === 'label' ? `label:${(trigs(cardId)[key]!.label as string).trim().toLowerCase()}`
            : bucket === 'self-named' ? `self:${key}`            // distinct ability per key
            : `key:${humanizeKey(key).toLowerCase()}`;
        for (const [cardId, def] of Object.entries(mtgDsl.cards ?? {})) {
            const reg = REVIEW[cardId];
            if (!reg) continue;
            const byEvent: Record<string, string[]> = {};
            for (const [k, t] of Object.entries(def.triggers ?? {})) if (k in reg) for (const ev of asEvents(t.on)) (byEvent[ev] ??= []).push(k);
            for (const [ev, keys] of Object.entries(byEvent)) {
                if (keys.length < 2) continue;
                const seen = new Map<string, string>();
                for (const k of keys) {
                    const d = descriptor(cardId, k, reg[k]!);
                    if (seen.has(d)) problems.push(`'${cardId}' on ${ev}: '${k}' and '${seen.get(d)}' both render as "${d}".`);
                    else seen.set(d, k);
                }
            }
        }
        expect(problems).toEqual([]);
    });
});

// ─── order_triggers ENUMERATION (shared createOrderTriggersChoice hook) ──────
// The APNAP ordering choice carries `counters.groups` (not `counters.cards`/`n`),
// so the generic per-DSL fallback enumerator surfaces ZERO validateAnswer-passing
// answers — an enumeration stall for any player controlling 2+ simultaneous
// triggers. The shared template now authors enumerateAnswers; this guards that
// the MTG binding carries it and that every candidate it yields is a permutation
// validateAnswer accepts (identity always among them).
describe('MTG order_triggers enumeration', () => {
    const behavior = getBehaviorByTemplateId(mtgDsl, 'order_triggers') as unknown as {
        enumerateAnswers: (s: any, c: any, pid: string) => unknown[];
        validateAnswer: (s: any, c: any, a: unknown) => true | string;
    };
    // A synthetic order_triggers choice with N pre-computed groups (opaque here).
    const choiceWith = (n: number) => ({
        id: 'choice_order_triggers_x', entityId: 'order_triggers',
        counters: { chooser: 'p1', groups: JSON.stringify(Array.from({ length: n }, () => [])), rest: '[]' },
    });

    test('every enumerated answer is a full permutation validateAnswer accepts (identity included)', () => {
        expect(typeof behavior.enumerateAnswers).toBe('function');
        // n! candidates for N ≤ 4; identity + one rotation beyond.
        const expectedCount: Record<number, number> = { 1: 1, 2: 2, 3: 6, 4: 24, 5: 2, 8: 2 };
        for (const n of [1, 2, 3, 4, 5, 8]) {
            const choice = choiceWith(n);
            const answers = behavior.enumerateAnswers({}, choice, 'p1');
            expect(answers).toHaveLength(expectedCount[n]!);
            const identity = Array.from({ length: n }, (_, i) => i);
            expect(answers.some(a => JSON.stringify((a as { order: number[] }).order) === JSON.stringify(identity))).toBe(true);
            let bound = 0;
            for (const a of answers) {
                expect(bound++).toBeLessThan(30);
                expect(behavior.validateAnswer({}, choice, a)).toBe(true);
            }
        }
    });
});
