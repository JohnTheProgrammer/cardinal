// Per-card oracle test, co-located with the card def.
// Oracle: "As an additional cost to cast this spell, pay X life. All
// creatures get -X/-X until end of turn." This is a STAT MODIFIER, not a
// destroy effect — creatures die to the normal 0-toughness state-based
// action, which is NOT stopped by indestructible (CR 704.5f/702.12 — destroy
// is what indestructible stops, not "toughness <= 0"). Compare
// vicious_rivalry (a sibling "pay X life" card that IS a destroy effect and
// correctly routes through destroyPermanent so indestructible DOES save it).
import { makeState, mtgCard, readyCreature, act, drainStack, passUntil, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Toxic Deluge — pay X life, all creatures get -X/-X until end of turn', () => {
    it('pays X life as an additional cost and shrinks all creatures on both sides, killing those with toughness <= X', () => {
        let s = makeState({
            floating: { player_1: 'CCB', player_2: '' },
            hand: { player_1: [mtgCard('td', 'toxic_deluge')], player_2: [] },
            battlefield: { player_1: [readyCreature('bear1', 'grizzly_bears')], player_2: [readyCreature('bear2', 'grizzly_bears')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'td', x: 2 });
        expect(cast.error).toBeUndefined();
        expect(cast.state.counters.health.player_1).toBe(18); // paid 2 life up front
        s = drainStack(cast.state);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'bear1')).toBe(false); // 2/2 -> 0/0, dies
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bear2')).toBe(false);
    });

    it('an indestructible creature STILL dies to 0 toughness — this is a shrink, not a destroy effect', () => {
        let s = makeState({
            floating: { player_1: 'CCCCCCCCCCB', player_2: '' }, // {2}{B} = 3 mana units (C,C,B); extra unused
            hand: { player_1: [mtgCard('td', 'toxic_deluge')], player_2: [] },
            battlefield: { player_2: [readyCreature('etali', 'etali_primal_sickness')], player_1: [] }, // 11/11 indestructible
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'td', x: 11 });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'etali')).toBe(false); // indestructible does NOT save it
    });

    it('a creature that survives (toughness > X) reverts at end of turn — the shrink is untilEndOfTurn', () => {
        const deck = () => Array.from({ length: 10 }, (_, i) => mtgCard(`d${i}`, 'island'));
        let s = makeState({
            floating: { player_1: 'CCB', player_2: '' },
            hand: { player_1: [mtgCard('td', 'toxic_deluge')], player_2: [] },
            battlefield: { player_1: [readyCreature('wurm', 'worldspine_wurm')], player_2: [] }, // 15/15
            deck: { player_1: deck(), player_2: deck() },
        });
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'td', x: 1 }).state);
        const wurm = s.fields.battlefield.player_1!.find(c => c.id === 'wurm')!;
        expect(calculatePower(s, wurm)).toBe(14);
        expect(calculateToughness(s, wurm)).toBe(14);

        s = passUntil(s, 'main1', 'player_2');
        s = passUntil(s, 'main1', 'player_1'); // crosses cleanup — untilEndOfTurn expires
        const wurmAfter = s.fields.battlefield.player_1!.find(c => c.id === 'wurm')!;
        expect(calculatePower(s, wurmAfter)).toBe(15);
        expect(calculateToughness(s, wurmAfter)).toBe(15);
    });
});
