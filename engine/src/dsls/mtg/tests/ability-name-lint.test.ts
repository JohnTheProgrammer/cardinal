// ─── Ability / trigger / choice display-name lint ─────────────────────────────
//
// Dogfooding the MTG client surfaced low-quality display names on stack
// objects and pending-choice prompts: raw internal authoring KEYS leaking
// through ('Wistfulness: muse_do' — the card forgot to give its `muse_do`
// ability an explicit `name`, so it fell back to `${card.name}: ${key}` and
// the snake_case key rode straight into the UI). This sweep pins that bug
// class shut FOREVER, for the whole card pool, at author time.
//
// ── Where names are minted (read src/dsls/mtg/index.ts + types.ts before
//    touching this file) ──
//   `liftInlineAbilities` / `liftInlineChoices` / `liftChannelAbilities`
//   compile every card's inline `abilities` / `choices` / `channel` map into
//   a standalone `types:['ability'|'choice']` template (id `<cardId>_<key>`)
//   at module init, BEFORE any test runs. Each lifted template's `name` is
//   `ability.name ?? \`${card.name}: ${key}\`` — i.e. an author who omits
//   `name` gets a fallback that is ALWAYS prefixed with the card's name, but
//   ALSO always contains the raw key verbatim. That fallback is exactly the
//   mechanism that produced 'Wistfulness: muse_do'.
//
//   By the time `mtgDsl` is imported here, the lift has already run — so
//   iterating `mtgDsl.cards` picks up every ability/choice template with its
//   FINAL resolved name, no game simulation required (pure data, fast).
//
// ── The rule (see STEP 2 of the issue for the full menu; this is what's
//    actually enforced, and why) ──
//   For every `types:['ability']` or `types:['choice']` template (every
//   stack-mintable ability and every postable choice in the pool):
//     (a) EXISTS — name is a non-empty, non-whitespace string.
//     (b) NO UNDERSCORES — a raw snake_case authoring key can never appear
//         in a display string. This is the hard, 100%-reliable, zero-false-
//         positive check: authors write keys in snake_case, nobody writes
//         a legitimate display string with an underscore in it. This is
//         the check that catches the ACTUAL bug class dogfooding found —
//         17 current instances, e.g. 'Wistfulness: muse_do',
//         'Ragavan, Nimble Pilferer: pilfer_resolve' (fixed alongside this
//         test; see the commit that added this file).
//     (c) NOT THE RAW KEY — name must not literally equal the internal key
//         (defends the handful of top-level, non-lifted `types:['ability']`
//         templates — e.g. `cycling_draw` — that carry their OWN top-level
//         `name` field with no fallback safety net at all).
//     (d) NOT A LAZY DE-SNAKING — name must not equal the trivial
//         `key.replace(/_/g, ' ')` transform (an author "fixing" (b) by
//         mechanically swapping underscores for spaces without writing an
//         actual description would slip past (b)/(c) alone).
//
//   What this DELIBERATELY does NOT enforce: a blanket "must start with the
//   card's full name" rule. A full census of the pool (see the PR/commit
//   description) shows the codebase has TWO other well-established,
//   legitimate, self-identifying naming idioms that a strict prefix check
//   would flag as false positives across ~45 existing entries:
//     - Official MTG keyword-ability labels quoting the printed line
//       verbatim ('Crew 4', 'Saddle 3', 'Eternalize {2}{G}{G}',
//       'Level 2 ({3}{U}): …', 'Annihilator 6: …', 'Boast — …') — exactly
//       CR 702's own vocabulary, self-identifying to any MTG player without
//       a card-name prefix, and how real MTG UIs (Arena) label them too.
//     - Planeswalker loyalty abilities using the walker's FIRST NAME instead
//       of the full legendary name ('Chandra +1: …', 'Jace 0: …') — a
//       consistent, deliberate convention across every multi-ability
//       planeswalker in the pool.
//     - Mid-resolution CHOICE prompts that quote the spell's OWN oracle
//       line instead of repeating its name ('Scry 2: keep some on top…',
//       'Discard a card') — posted immediately while that spell's name is
//       already on screen as the resolving stack object, so the choice
//       text describes the DECISION, not re-identifies the source.
//   Inventing a card-name-prefix heuristic loose enough to admit all of
//   these (nickname substrings, keyword allow-lists, …) would be unsound —
//   it would either miss real future violations or false-positive on
//   legitimate future cards using a keyword not yet in an allow-list. So
//   per the issue's own guidance ("enforce the weaker but still meaningful
//   (a)-(c) universally … if some legitimate names quote oracle text
//   instead"), (a)-(d) above are what's mechanically enforced; true
//   vagueness (e.g. the Elspeth, Storm Slayer −3 ability, which read
//   'destroy a big creature' before this pass — see the fix alongside this
//   test) was hand-reviewed once across the whole pool and is left to code
//   review going forward, since natural-language "does this identify the
//   card" quality can't be soundly linted without unacceptable false
//   positive/negative rates.
//
//   Also swept, same (a)-(d) rule, since they're author-supplied display
//   strings with no fallback safety net: `modal.options[key].name`,
//   `optionalCosts.options[key].name`, and `alternateCosts[key].name`.
//   These don't themselves mint a stack object (the enclosing SPELL does),
//   but they ARE what a client shows a player choosing a mode/kicker, so
//   the same underscore-leak bug class applies to them.

import { mtgDsl } from './harness.js';

type AnyCardDef = Record<string, unknown> & { id: string; name: string; types: string[] };

const allCards = mtgDsl.cards as unknown as Record<string, AnyCardDef>;

/** Cards NOT produced by a lift (i.e. real playable cards/permanents/spells,
 *  never `types:['ability']` / `['choice']`) — the pool of possible "base
 *  cards" a lifted template's id might be `<baseId>_<key>` of. */
const baseCardIds = new Set(
    Object.keys(allCards).filter(id => {
        const t = allCards[id]!.types;
        return !t.includes('ability') && !t.includes('choice');
    })
);

/** Recovers the base card id a lifted ability/choice template id was minted
 *  from (`abilityTemplateId`/`choiceTemplateId`: `${cardId}_${key}`) — the
 *  LONGEST matching base id, so a base id that itself contains underscores
 *  resolves unambiguously. Returns undefined for a template with no known
 *  base (a shared, non-lifted top-level ability/choice like `cycling_draw`). */
function baseCardOf(templateId: string): string | undefined {
    let best: string | undefined;
    for (const id of baseCardIds) {
        if (templateId !== id && templateId.startsWith(id + '_') && (best === undefined || id.length > best.length)) {
            best = id;
        }
    }
    return best;
}

interface NameCheck { where: string; name: string | undefined; key: string }

/** (a)-(d) against one authored display string. Returns a defect reason, or
 *  null if the name is clean. */
function nameDefect(check: NameCheck): string | null {
    const { name, key } = check;
    if (!name || name.trim() === '') return 'missing/empty name';
    if (name.includes('_')) return `raw snake_case key leaked into display name: '${name}'`;
    if (name === key) return `name is literally the raw key '${key}'`;
    if (name === key.replace(/_/g, ' ')) return `name is just the key with underscores swapped for spaces: '${name}'`;
    return null;
}

describe('ability/trigger/choice display-name lint', () => {
    it('every lifted ability/choice template has a clean display name', () => {
        const violations: { id: string; name: string; defect: string }[] = [];
        for (const [id, def] of Object.entries(allCards)) {
            if (!(def.types.includes('ability') || def.types.includes('choice'))) continue;
            const base = baseCardOf(id);
            const key = base ? id.slice(base.length + 1) : id;
            const defect = nameDefect({ where: id, name: def.name, key });
            if (defect) violations.push({ id, name: def.name ?? '', defect });
        }
        expect(violations).toEqual([]);
    });

    it('every modal-mode / optional-cost / alternate-cost sub-label has a clean display name', () => {
        const violations: { id: string; kind: string; key: string; name: string; defect: string }[] = [];
        for (const [id, def] of Object.entries(allCards)) {
            const modal = def['modal'] as { options: Record<string, { name?: string }> } | undefined;
            if (modal) {
                for (const [key, opt] of Object.entries(modal.options)) {
                    const defect = nameDefect({ where: id, name: opt.name, key });
                    if (defect) violations.push({ id, kind: 'modal', key, name: opt.name ?? '', defect });
                }
            }
            const optionalCosts = def['optionalCosts'] as { options: Record<string, { name?: string }> } | undefined;
            if (optionalCosts) {
                for (const [key, opt] of Object.entries(optionalCosts.options)) {
                    const defect = nameDefect({ where: id, name: opt.name, key });
                    if (defect) violations.push({ id, kind: 'optionalCosts', key, name: opt.name ?? '', defect });
                }
            }
            const alternateCosts = def['alternateCosts'] as Record<string, { name?: string }> | undefined;
            if (alternateCosts) {
                for (const [key, opt] of Object.entries(alternateCosts)) {
                    const defect = nameDefect({ where: id, name: opt.name, key });
                    if (defect) violations.push({ id, kind: 'alternateCosts', key, name: opt.name ?? '', defect });
                }
            }
        }
        expect(violations).toEqual([]);
    });

    it('sanity: the sweep actually reaches a meaningful slice of the pool', () => {
        const liftedCount = Object.values(allCards).filter(d => d.types.includes('ability') || d.types.includes('choice')).length;
        // ~548 at authoring time; a generous floor so the sweep can't silently
        // start iterating an empty/broken card registry.
        expect(liftedCount).toBeGreaterThan(200);
    });
});
