import { MState, mtgCard, makeState, act, drainStack, calculatePower, calculateToughness, hasKeyword } from '../../tests/harness.js';

describe('Bloodbraid Challenger — cascade, haste, Escape {3}{R}{G} + exile three', () => {
    it('is a 4/3 Elf Berserker with haste', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('bc', 'bloodbraid_challenger'), counters: { tapped: false, summoningSickness: true, damage: 0 } }], player_2: [] } });
        const bc = s.fields.battlefield.player_1!.find(c => c.id === 'bc')!;
        expect(calculatePower(s, bc)).toBe(4);
        expect(calculateToughness(s, bc)).toBe(3);
        expect(hasKeyword(s, bc, 'haste')).toBe(true);
    });

    it('escape is unavailable from hand — only from the graveyard', () => {
        const s = makeState({
            floating: { player_1: 'CCCRG', player_2: '' },
            hand: { player_1: [mtgCard('bc', 'bloodbraid_challenger')], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'island'), mtgCard('g2', 'island'), mtgCard('g3', 'island')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bc', method: 'escape' }).error).toMatch(/graveyard/i);
    });

    it('escapes from the graveyard for {3}{R}{G} + exiling three other graveyard cards', () => {
        let s = makeState({
            floating: { player_1: 'CCCRG', player_2: '' },
            hand: { player_1: [], player_2: [] },
            graveyard: { player_1: [mtgCard('bc', 'bloodbraid_challenger'), mtgCard('g1', 'island'), mtgCard('g2', 'island'), mtgCard('g3', 'island')], player_2: [] },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bc', method: 'escape', payment: { exileFromGraveyard: ['g1', 'g2', 'g3'] } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.exile.player_1!.map(c => c.id).sort()).toEqual(['g1', 'g2', 'g3']);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'bc')).toBe(false);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'bc')).toBe(true);
    });
});


describe('Cascade — the during-resolution window (no divergence)', () => {
    it('declining the cascade confirm bottoms the hit and kills the permission', () => {
        let s = makeState({
            floating: { player_1: 'RRRGG', player_2: '' },
            hand: { player_1: [mtgCard('bb', 'bloodbraid_challenger')], player_2: [] },
            deck: { player_1: [mtgCard('hit', 'sol_ring'), mtgCard('deep', 'island')], player_2: [] },
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bb' });
        if (r.error) throw new Error(r.error);
        s = r.state;
        const pc = (s.fields.pending_choices ?? []).find(c => c.entityId === 'cascade')!;
        expect(pc).toBeDefined();
        const sub = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: pc.id, answer: { cast: false } });
        if (sub.error) throw new Error(sub.error);
        s = drainStack(sub.state);
        // The declined hit BOTTOMED (CR 702.85a: cast it now or bottom it) —
        // there is no exiled card and no lingering 'granted' permission.
        expect((s.fields.exile.player_1 ?? []).map(c => c.id)).not.toContain('hit');
        expect(s.fields.deck.player_1!.map(c => c.id)).toContain('hit');
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'hit', method: 'granted' }).error).toBeTruthy();
    });
});
