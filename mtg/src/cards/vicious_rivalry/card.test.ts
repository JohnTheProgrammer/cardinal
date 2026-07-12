// Per-card oracle test, co-located with the card def.
// Oracle: {2}{B}{G} Sorcery — "As an additional cost to cast this spell, pay
// X life. Destroy all artifacts and creatures with mana value X or less."
import { mtgCard, makeState, readyCreature, act } from '../../tests/harness.js';

describe('Vicious Rivalry', () => {
    it('destroys creatures and artifacts with mana value <= X, spares higher-MV permanents, and pays X life', () => {
        const s = makeState({
            floating: { player_1: 'CCBG', player_2: '' }, // {2}{B}{G}
            health: { player_1: 20, player_2: 20 },
            hand: { player_1: [mtgCard('vr', 'vicious_rivalry')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('mine', 'elvish_mystic')], // MV 1
                player_2: [
                    { ...mtgCard('map', 'expedition_map'), counters: { tapped: false } }, // artifact, MV 1
                    readyCreature('titan', 'triplicate_titan'), // MV 9, survives
                ],
            },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'vr', x: 1 });
        expect(cast.error).toBeUndefined();
        let t = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(t.fields.battlefield.player_1!.some(c => c.id === 'mine')).toBe(false); // destroyed (MV1<=1)
        expect(t.fields.graveyard.player_1!.some(c => c.id === 'mine')).toBe(true);
        expect(t.fields.battlefield.player_2!.some(c => c.id === 'map')).toBe(false); // destroyed (MV1<=1)
        expect(t.fields.graveyard.player_2!.some(c => c.id === 'map')).toBe(true);
        expect(t.fields.battlefield.player_2!.some(c => c.id === 'titan')).toBe(true); // MV9 > X=1, survives
        expect(t.counters.health.player_1).toBe(19); // paid X=1 life
    });

    // REGRESSION: the card previously hand-rolled a raw CREATURE_DIED action
    // for creatures instead of routing through the shared destroyPermanent
    // helper, silently bypassing CR 702.12 (destroy does nothing to an
    // indestructible permanent). destroyPermanent (used by wrath_of_god /
    // damnation) already enforces this — Vicious Rivalry must too.
    it('does NOT destroy an indestructible creature with mana value <= X', () => {
        const s = makeState({
            floating: { player_1: 'CCBG', player_2: '' },
            hand: { player_1: [mtgCard('vr', 'vicious_rivalry')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('etali', 'etali_primal_sickness')] }, // MV 0, indestructible
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'vr', x: 5 });
        expect(cast.error).toBeUndefined();
        let t = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(t.fields.battlefield.player_2!.some(c => c.id === 'etali')).toBe(true); // untouched
    });

    it('X=0 destroys nothing above mana value 0 and leaves noncreature/nonartifact permanents alone', () => {
        const s = makeState({
            floating: { player_1: 'CCBG', player_2: '' },
            hand: { player_1: [mtgCard('vr', 'vicious_rivalry')], player_2: [] },
            battlefield: {
                player_1: [{ ...mtgCard('isl', 'island'), counters: { tapped: false } }], // land, never affected
                player_2: [readyCreature('bear', 'elvish_mystic')], // MV 1 > X=0
            },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'vr', x: 0 });
        expect(cast.error).toBeUndefined();
        let t = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(t.fields.battlefield.player_1!.some(c => c.id === 'isl')).toBe(true);
        expect(t.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(true);
        expect(t.counters.health.player_1).toBe(20); // X=0, no life paid
    });
});
