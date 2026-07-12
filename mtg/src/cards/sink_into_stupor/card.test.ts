import { makeState, mtgCard, readyCreature, act, drainStack } from '../../tests/harness.js';

describe("Sink into Stupor — bounce target spell or a nonland permanent an opponent controls // Soporific Springs (land back)", () => {
    it("bounces an opponent's nonland permanent to hand", () => {
        let s = makeState({
            floating: { player_1: '1UU' },
            hand: { player_1: [mtgCard('sis', 'sink_into_stupor')] },
            battlefield: { player_1: [], player_2: [readyCreature('sailor', 'spectral_sailor')] },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sis', targets: ['sailor'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.battlefield.player_2).toHaveLength(0);
        expect(s.fields.hand.player_2!.some(c => c.id === 'sailor')).toBe(true);
    });

    it('bounces a spell on the stack to its owner\'s hand', () => {
        let s = makeState({
            floating: { player_1: '1UU' },
            hand: { player_1: [mtgCard('sis', 'sink_into_stupor')] },
            stack: [mtgCard('shk', 'shock')], // owner defaults via mtgCard (no owner field) — set explicitly below
        });
        // Stamp an owner/controller onto the stacked spell (mirrors real cast bookkeeping).
        s = { ...s, fields: { ...s.fields, stack: [{ ...mtgCard('shk', 'shock'), owner: 'player_2', counters: { controller: 'player_2' } } as unknown as typeof s.fields.stack[number]] } };
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sis', targets: ['shk'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.stack).toHaveLength(0);
        expect(s.fields.hand.player_2!.some(c => c.id === 'shk')).toBe(true);
    });

    it("rejects a nonland permanent you control (not an opponent's) and rejects a land", () => {
        let s = makeState({
            floating: { player_1: '1UU' },
            hand: { player_1: [mtgCard('sis', 'sink_into_stupor')] },
            battlefield: {
                player_1: [readyCreature('mine', 'spectral_sailor')],
                player_2: [{ ...mtgCard('sw', 'swamp'), counters: { tapped: false } }],
            },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'sis', targets: ['mine'] }).error).toBeDefined();
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'sis', targets: ['sw'] }).error).toBeDefined();
    });

    it('the land back face (Soporific Springs) taps for U, paying 3 life to enter untapped', () => {
        let s = makeState({
            health: { player_1: 20, player_2: 20 },
            hand: { player_1: [mtgCard('sis', 'sink_into_stupor')] },
        });
        const res = act(s, 'PLAY_LAND', 'player_1', { cardId: 'sis', face: 'back' });
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'sis')!;
        expect(land.entityId).toBe('soporific_springs');
        expect(s.fields.pending_choices[0]!.entityId).toBe('shockland_entry');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: true } }).state;
        expect(s.counters.health.player_1).toBe(17);
        const land2 = s.fields.battlefield.player_1!.find(c => c.id === 'sis')!;
        expect(land2.counters?.tapped).toBe(false);
    });
});
