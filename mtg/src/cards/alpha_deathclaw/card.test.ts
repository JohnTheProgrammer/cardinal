// Per-card oracle test, co-located with the card def. Shared driver helpers
// come from the MTG test harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, calculatePower, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

const withCounters = (id: string, entityId: string, counters: Record<string, unknown>) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

describe('Alpha Deathclaw — enter/becomes-monstrous destroy + Monstrosity 4', () => {
    it('Menace and trample are printed', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('claw', 'alpha_deathclaw')], player_2: [] } });
        const claw = s.fields.battlefield.player_1![0]!;
        expect(hasKeyword(s, claw, 'menace')).toBe(true);
        expect(hasKeyword(s, claw, 'trample')).toBe(true);
    });

    it('ETB: destroy target permanent (a chosen opposing permanent)', () => {
        let s = makeState({
            floating: { player_1: 'CCCCBG', player_2: '' }, // {4}{B}{G}
            hand: { player_1: [mtgCard('claw', 'alpha_deathclaw')], player_2: [] },
            battlefield: { player_2: [readyCreature('victim', 'tempest_djinn')], player_1: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'claw' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Alpha resolves → ETB posts the maul choice
        expect(s.fields.pending_choices[0]?.entityId).toBe('alpha_deathclaw_maul_target');
        const pick = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'victim' } });
        expect(pick.error).toBeUndefined();
        s = drainStack(pick.state); // maul ability resolves off the stack
        expect(s.fields.battlefield.player_2 ?? []).toHaveLength(0);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'victim')).toBe(true);
    });

    it('TOTALITY: with only Alpha on the battlefield, "destroy target permanent" must target Alpha itself', () => {
        // "destroy target permanent" has no "another" clause — Alpha is a legal
        // target for its own ETB, so the choice always has a satisfiable answer.
        let s = makeState({
            floating: { player_1: 'CCCCBG', player_2: '' },
            hand: { player_1: [mtgCard('claw', 'alpha_deathclaw')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'claw' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const pc = s.fields.pending_choices[0]!;
        expect(pc.entityId).toBe('alpha_deathclaw_maul_target');
        // The only enumerated answer is Alpha itself.
        const opts = (s.fields.battlefield.player_1 ?? []).map(c => c.id);
        expect(opts).toEqual(['claw']);
        s = drainStack(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'claw' } }).state);
        expect(s.fields.battlefield.player_1 ?? []).toHaveLength(0);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'claw')).toBe(true);
    });

    it('Monstrosity 4 adds four +1/+1 counters, latches monstrous, and re-triggers the destroy', () => {
        let s = makeState({
            floating: { player_1: 'CCCCCBG', player_2: '' }, // {5}{B}{G}
            battlefield: { player_1: [readyCreature('claw', 'alpha_deathclaw')], player_2: [readyCreature('rock', 'tempest_djinn')] },
        });
        const act1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'claw', abilityKey: 'monstrosity', targets: [], payment: {} });
        expect(act1.error).toBeUndefined();
        s = drainStack(act1.state);
        const claw = s.fields.battlefield.player_1!.find(c => c.id === 'claw')!;
        expect(claw.counters!.monstrous).toBe(true);
        expect(claw.counters!.plus1).toBe(4);
        expect(calculatePower(s, claw)).toBe(10); // 6/6 → 10/10
        expect(s.fields.pending_choices[0]?.entityId).toBe('alpha_deathclaw_maul_target'); // "becomes monstrous" destroy
        s = drainStack(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'rock' } }).state);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'rock')).toBe(true);
    });

    it('Monstrosity is once-only: an already-monstrous Alpha cannot be re-activated', () => {
        const s = makeState({
            floating: { player_1: 'CCCCCBG', player_2: '' },
            battlefield: { player_1: [withCounters('claw', 'alpha_deathclaw', { tapped: false, summoningSickness: false, damage: 0, monstrous: true })], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'claw', abilityKey: 'monstrosity', targets: [], payment: {} });
        expect(res.error).toContain('already monstrous');
    });

    it('the ETB maul and the monstrosity maul are distinct firings — both destroy their own chosen target', () => {
        // The two "destroy target permanent" abilities are disambiguated by a
        // `uniq` (ETB firing index vs. the monstrosity ability id), so the second
        // firing does not overwrite or fizzle the first's pending target.
        let s = makeState({
            floating: { player_1: 'CCCCBG', player_2: '' },
            hand: { player_1: [mtgCard('claw', 'alpha_deathclaw')], player_2: [] },
            battlefield: { player_2: [readyCreature('a', 'tempest_djinn'), readyCreature('b', 'spectral_sailor')], player_1: [] },
        });
        // ETB: destroy 'a'.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'claw' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.pending_choices[0]?.entityId).toBe('alpha_deathclaw_maul_target');
        s = drainStack(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'a' } }).state);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'a')).toBe(true);
        // Now become monstrous: destroy 'b'.
        s = { ...s, counters: { ...s.counters, floating_mana: { player_1: 'CCCCCBG', player_2: '' } } } as MState;
        const mon = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'claw', abilityKey: 'monstrosity', targets: [], payment: {} });
        expect(mon.error).toBeUndefined();
        s = drainStack(mon.state); // monstrosity ability resolves → posts the "becomes monstrous" maul choice
        expect(s.fields.pending_choices[0]?.entityId).toBe('alpha_deathclaw_maul_target');
        s = drainStack(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'b' } }).state);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'b')).toBe(true);
        expect(s.fields.battlefield.player_2 ?? []).toHaveLength(0); // both destroyed independently
    });
});
