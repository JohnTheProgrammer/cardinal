// Proves the `graftsExiledAbilities` and `anyColorForAbilities` behavior flags
// are GENERIC: a synthetic card carrying them — with a DIFFERENT filter than
// Agatha's Soul Cauldron (its first client: creature/creature/plus1) — gets the
// cross-card ability-graft + any-color-for-abilities mechanic with ZERO core
// edits (no `agathas_soul_cauldron` entityId anywhere in actions.ts/utils.ts).
// See the debt-ledger bucket (b) in docs/patterns.md — acceptance evidence for
// retiring the Cauldron hardcodes. The synthetic engine grafts ARTIFACT donors
// to ARTIFACT recipients bearing a `charge` counter (ALL three filters distinct
// from Agatha), so a passing test can only mean the filters are read from the
// flag, not from a hardcoded card identity.
import { MState, mtgCard, makeState, readyCreature, act, availableActions, drainStack, mtgDsl, MtgCardDef, MtgCardInstance } from './harness.js';
import { modifyEntityCounter } from '@cardinal/engine/engine/index.js';

describe('graftsExiledAbilities + anyColorForAbilities flags (generic, no entityId)', () => {
    // The graft ENGINE: both flags, every filter distinct from Agatha's.
    const engine = (id: string) => ({ ...mtgCard(id, 'syn_graft_engine'), counters: { tapped: false } }) as MtgCardInstance;
    // A donor ARTIFACT card exiled and tagged with a specific engine instance.
    const donorExiled = (id: string, engineId: string) =>
        ({ ...mtgCard(id, 'syn_donor'), counters: { exiledWith: engineId } }) as MtgCardInstance;
    // A ready ARTIFACT recipient carrying a `charge` counter.
    const charged = (id: string) =>
        ({ ...mtgCard(id, 'syn_recip'), counters: { tapped: false, charge: 1 } }) as MtgCardInstance;

    beforeAll(() => {
        // ENGINE — filters ALL distinct from Agatha (creature/creature/plus1):
        // grafts ARTIFACT donors to ARTIFACT recipients with a `charge` counter,
        // and spends any color for ARTIFACT (not creature) ability activations.
        mtgDsl.cards!.syn_graft_engine = {
            id: 'syn_graft_engine', name: 'Synthetic Graft Engine', types: ['artifact'], manaCost: '2',
            anyColorForAbilities: { sourceTypes: ['artifact'] },
            graftsExiledAbilities: { donorTypes: ['artifact'], recipientTypes: ['artifact'], recipientCounter: 'charge' },
        };
        // DONOR — an artifact with a mana ability (producesMana ⇒ `graft_syn_donor_tap`)
        // and a non-mana {2}{U} activated ability that bumps the RECIPIENT's charge.
        // At resolution `inst` is the minted stack ability; its `source` counter
        // names the recipient permanent (the graft keeps the recipient as source).
        const zapEffect = (_s: unknown, inst: MtgCardInstance) =>
            [modifyEntityCounter({ entityId: inst.counters!.source as string, counterKey: 'charge', operation: 'add', value: 1 })];
        mtgDsl.cards!.syn_donor = {
            id: 'syn_donor', name: 'Synthetic Donor', types: ['artifact'], producesMana: 'U',
            abilities: { zap: { name: 'Synthetic Donor: zap', manaCost: '2U', resolveEffect: zapEffect } },
        } as MtgCardDef;
        // The lifted ability template (liftInlineAbilities already ran at import,
        // so a card injected here needs its template added by hand).
        mtgDsl.cards!.syn_donor_zap = {
            id: 'syn_donor_zap', name: 'Synthetic Donor: zap', types: ['ability'], manaCost: '2U', resolveEffect: zapEffect,
        } as MtgCardDef;
        // RECIPIENT — a plain artifact permanent (charge counter applied per-instance).
        mtgDsl.cards!.syn_recip = { id: 'syn_recip', name: 'Synthetic Recipient', types: ['artifact'], manaCost: '1' };
    });
    afterAll(() => {
        for (const k of ['syn_graft_engine', 'syn_donor', 'syn_donor_zap', 'syn_recip']) delete mtgDsl.cards![k];
    });

    // ── ENUMERATION offers the grafted ability (batched: two eligible recipients,
    //    one enumeration pass) and withholds it from an ineligible one ───────────
    it('enumeration offers a donor ability to every eligible recipient, gated by the FLAG filter (not Agatha creature/plus1)', () => {
        const s = makeState({
            floating: { player_1: 'RRR', player_2: '' },
            battlefield: { player_1: [engine('eng'), charged('r1'), charged('r2'), readyCreature('bear', 'grizzly_bears')], player_2: [] },
            exile: { player_1: [donorExiled('d1', 'eng')], player_2: [] },
        });
        // A creature with a +1/+1 counter (Agatha's recipient shape) is DISTINCT:
        // give the bear a plus1 to prove the artifact/charge filter — not creature/plus1 — decides.
        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        (bear.counters as Record<string, unknown>).plus1 = 1;

        const grafted = availableActions(mtgDsl, s, 'player_1')
            .filter(a => a.type === 'ACTIVATE_ABILITY' && (a.payload as { grantedFrom?: string }).grantedFrom === 'syn_donor')
            .map(a => (a.payload as { sourceId: string }).sourceId);
        // Both charged artifacts are offered the grafted `zap`; the counters-bearing
        // creature is NOT (wrong types + wrong counter for THIS engine's filter).
        expect(grafted).toContain('r1');
        expect(grafted).toContain('r2');
        expect(grafted).not.toContain('bear');
    });

    // ── GUARD enforces the flag's recipient filter + donor pool ─────────────────
    it('the guard rejects a grant to an ineligible recipient and an untagged donor', () => {
        const s = makeState({
            floating: { player_1: 'RRR', player_2: '' },
            battlefield: { player_1: [engine('eng'), charged('r1'), readyCreature('bear', 'grizzly_bears')], player_2: [] },
            exile: { player_1: [donorExiled('d1', 'eng')], player_2: [] },
        });
        (s.fields.battlefield.player_1!.find(c => c.id === 'bear')!.counters as Record<string, unknown>).plus1 = 1;
        // Creature-with-plus1 is not an artifact-with-charge → not a recipient here.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'bear', abilityKey: 'zap', grantedFrom: 'syn_donor', targets: [] }).error).toBeDefined();
        // A donor template not exiled with a live engine → rejected.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'r1', abilityKey: 'zap', grantedFrom: 'grizzly_bears', targets: [] }).error).toBeDefined();
    });

    // ── ACTIVATION resolves; clause-1 any-color pays a {2}{U} cost with red ─────
    it('a charged artifact activates the granted {2}{U} zap, paying entirely with red via anyColorForAbilities, and it resolves', () => {
        let s = makeState({
            floating: { player_1: 'RRR', player_2: '' }, // no blue — only anyColorForAbilities lets {2}{U} pay
            battlefield: { player_1: [engine('eng'), charged('r1')], player_2: [] },
            exile: { player_1: [donorExiled('d1', 'eng')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'r1', abilityKey: 'zap', grantedFrom: 'syn_donor', targets: [] });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.counters.floating_mana.player_1).toBe(''); // {2}{U} → {3}, all three red spent
        s = drainStack(s); // the granted zap resolves
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'r1')!.counters!.charge).toBe(2); // 1 → 2
    });

    // ── MANA graft: the recipient taps for the donor's mana ability ─────────────
    it('a charged artifact taps for the donor\'s granted mana ability (graft_syn_donor_tap → {U})', () => {
        let s = makeState({
            battlefield: { player_1: [engine('eng'), charged('r1')], player_2: [] },
            exile: { player_1: [donorExiled('d1', 'eng')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'r1', abilityKey: 'graft_syn_donor_tap' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.counters.floating_mana.player_1).toBe('U');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'r1')!.counters!.tapped).toBe(true);
    });

    // ── The graft is INERT without a live engine (proves it's flag-gated) ───────
    it('with no live graft-engine, an artifact-with-charge gets no granted ability', () => {
        const s = makeState({
            floating: { player_1: 'RRR', player_2: '' },
            battlefield: { player_1: [charged('r1')], player_2: [] }, // no engine
            exile: { player_1: [donorExiled('d1', 'dead_engine')], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'r1', abilityKey: 'zap', grantedFrom: 'syn_donor', targets: [] }).error).toBeDefined();
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'r1', abilityKey: 'graft_syn_donor_tap' }).error).toBeDefined();
        // Nothing landed on the stack — the activations never happened.
        expect(drainStack(s).fields.stack).toHaveLength(0);
    });
});
