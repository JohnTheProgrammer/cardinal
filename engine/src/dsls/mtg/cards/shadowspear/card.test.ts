import { makeState, mtgCard, readyCreature, act, drainStack, hasKeyword, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Shadowspear — equip +1/+1 trample lifelink; {1}: strip hexproof/indestructible', () => {
    it('equips onto a creature you control, granting +1/+1, trample, and lifelink', () => {
        let s = makeState({
            floating: { player_1: '12' },
            hand: { player_1: [mtgCard('sp', 'shadowspear')] },
            battlefield: { player_1: [readyCreature('elf', 'llanowar_elves')], player_2: [] },
        });
        // Real cast, so registerPrintedAbilities wires the equipped_boost row.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sp' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves onto battlefield
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'sp')).toBe(true);

        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sp', abilityKey: 'equip', targets: ['elf'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // equip resolves
        const sp = s.fields.battlefield.player_1!.find(c => c.id === 'sp')!;
        expect(sp.counters?.attachedTo).toBe('elf');
        const elf = s.fields.battlefield.player_1!.find(c => c.id === 'elf')!;
        expect(calculatePower(s, elf)).toBe(2); // 1 base + 1
        expect(calculateToughness(s, elf)).toBe(2);
        expect(hasKeyword(s, elf, 'trample')).toBe(true);
        expect(hasKeyword(s, elf, 'lifelink')).toBe(true);
    });

    it("{1}: opponents' permanents lose hexproof AND indestructible until end of turn, but not your own", () => {
        let s = makeState({
            floating: { player_1: '12' },
            hand: { player_1: [mtgCard('sp', 'shadowspear')] },
            battlefield: {
                player_1: [{ ...mtgCard('mine', 'sylvan_caryatid'), counters: { tapped: false, summoningSickness: false, damage: 0, indestructibleCounter: true } }],
                player_2: [{ ...mtgCard('foe', 'sylvan_caryatid'), counters: { tapped: false, summoningSickness: false, damage: 0, indestructibleCounter: true } }],
            },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sp' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // sp on battlefield

        const foeBefore = s.fields.battlefield.player_2!.find(c => c.id === 'foe')!;
        expect(hasKeyword(s, foeBefore, 'hexproof')).toBe(true);
        expect(hasKeyword(s, foeBefore, 'indestructible')).toBe(true);

        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sp', abilityKey: 'unveil' });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        s = drainStack(s);

        const foe = s.fields.battlefield.player_2!.find(c => c.id === 'foe')!;
        expect(hasKeyword(s, foe, 'hexproof')).toBe(false);
        expect(hasKeyword(s, foe, 'indestructible')).toBe(false);

        const mine = s.fields.battlefield.player_1!.find(c => c.id === 'mine')!;
        expect(hasKeyword(s, mine, 'hexproof')).toBe(true);
        expect(hasKeyword(s, mine, 'indestructible')).toBe(true);
    });
});
