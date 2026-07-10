import { MState, makeState, mtgCard, act, drainStack, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Skullclamp — equipped creature gets +1/-1; whenever it dies, draw two cards; Equip {1}', () => {
    it('equips onto a 2/2, becoming 3/1', () => {
        let s = makeState({
            floating: { player_1: '11' },
            hand: { player_1: [mtgCard('sc', 'skullclamp')] },
            battlefield: { player_1: [{ ...mtgCard('bear', 'grizzly_bears'), counters: { tapped: false, summoningSickness: false, damage: 0 } }], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sc' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'sc')).toBe(true);

        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sc', abilityKey: 'equip', targets: ['bear'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        expect(calculatePower(s, bear)).toBe(3);
        expect(calculateToughness(s, bear)).toBe(1);
    });

    it('equipping a 1-toughness creature kills it via SBA, drawing two cards off the death trigger', () => {
        let s = makeState({
            floating: { player_1: '11' },
            hand: { player_1: [mtgCard('sc', 'skullclamp')] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')] },
            battlefield: { player_1: [{ ...mtgCard('elf', 'llanowar_elves'), counters: { tapped: false, summoningSickness: false, damage: 0 } }], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sc' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;

        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sc', abilityKey: 'equip', targets: ['elf'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // equip resolves -> 1/0 -> SBA death
        s = drainStack(s); // harvest trigger resolves off the stack

        expect(s.fields.graveyard.player_1!.some(c => c.id === 'elf')).toBe(true);
        expect(s.fields.hand.player_1).toHaveLength(2);
    });

    it('a creature dying WITHOUT the clamp attached does not trigger the draw', () => {
        let s = makeState({
            floating: { player_1: '1R' },
            hand: { player_1: [mtgCard('sc', 'skullclamp'), mtgCard('shk', 'shock')] },
            battlefield: {
                player_1: [],
                player_2: [{ ...mtgCard('sailor', 'spectral_sailor'), counters: { tapped: false, summoningSickness: false, damage: 0 } }],
            },
        });
        // Cast skullclamp for real so its harvest trigger row exists, but never equip it.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sc' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'sc')).toBe(true);

        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['sailor'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // shock kills the unequipped sailor
        s = drainStack(s);

        expect(s.fields.graveyard.player_2!.some(c => c.id === 'sailor')).toBe(true);
        expect(s.fields.hand.player_1).toHaveLength(0); // no draw — clamp wasn't attached to it
    });
});
