// Per-card oracle test for the Human Knight token. Minted by Forth
// Eorlingas!: "Create X 2/2 red Human Knight creature tokens with trample and
// haste."
import { MState, mtgCard, makeState, act, drainStack, passUntil, declareAttackers, calculatePower, calculateToughness, hasKeyword, instanceColors, currentTypes, currentSubtypes } from '../../tests/harness.js';

describe('Human Knight token (minted by Forth Eorlingas!)', () => {
    it('X=2: creates two 2/2 red Human Knights with trample AND haste', () => {
        let s = makeState({
            floating: { player_1: 'CCRW', player_2: '' }, // {2}{R}{W} at X=2
            hand: { player_1: [mtgCard('fe', 'forth_eorlingas')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fe', x: 2 });
        expect(cast.error).toBeUndefined();
        let t = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(t);

        const knights = s.fields.battlefield.player_1!.filter(c => c.entityId === 'knight_token');
        expect(knights).toHaveLength(2);
        expect(new Set(knights.map(k => k.id)).size).toBe(2); // distinct ids
        knights.forEach(k => {
            expect(currentTypes(s, k)).toEqual(['creature']);
            expect(currentSubtypes(s, k)).toEqual(['Human', 'Knight']);
            expect(calculatePower(s, k)).toBe(2);
            expect(calculateToughness(s, k)).toBe(2);
            expect(hasKeyword(s, k, 'trample')).toBe(true);
            expect(hasKeyword(s, k, 'haste')).toBe(true);
            expect(instanceColors(k)).toEqual(['R']);
        });
    });

    it('haste actually lets a freshly-minted Knight attack the SAME turn it entered (summoning sickness bypassed)', () => {
        let s = makeState({
            floating: { player_1: 'CRW', player_2: '' }, // {1}{R}{W} at X=1
            hand: { player_1: [mtgCard('fe', 'forth_eorlingas')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fe', x: 1 });
        expect(cast.error).toBeUndefined();
        let t = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(t);
        const knight = s.fields.battlefield.player_1!.find(c => c.entityId === 'knight_token')!;
        expect(knight.counters?.summoningSickness).toBe(true); // freshly entered — would normally be sick

        s = passUntil(s, 'combat_attackers', 'player_1');
        const declare = declareAttackers(s, 'player_1', [knight.id]);
        expect(declare.error).toBeUndefined(); // haste lets it be declared despite summoning sickness
        s = declare.state;
        s = passUntil(s, 'combat_damage', 'player_1');
        s = drainStack(s);
        expect(s.counters.health.player_2).toBe(18); // 2 damage connected unblocked
    });
});
