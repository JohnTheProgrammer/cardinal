// Per-card oracle test for Urza, Lord High Artificer. Oracle:
//   When Urza enters, create a 0/0 colorless Construct artifact creature token
//     with "This token gets +1/+1 for each artifact you control."
//   Tap an untapped artifact you control: Add {U}.
//   {5}: Shuffle your library, then exile the top card. Until end of turn, you
//     may play that card without paying its mana cost.
import { MState, mtgCard, makeState, readyCreature, act, drainStack,
    calculatePower, calculateToughness, MtgCardInstance } from '../../tests/harness.js';

const artifact = (id: string, entityId = 'expedition_map') =>
    ({ ...mtgCard(id, entityId), counters: { tapped: false } }) as MtgCardInstance;
const construct = (s: MState, pid = 'player_1') =>
    s.fields.battlefield[pid]!.find(c => c.entityId === 'urza_construct_token');

describe('Urza, Lord High Artificer', () => {
    it('ETB: creates a Construct whose power scales with artifacts you control', () => {
        let s = makeState({
            floating: { player_1: 'UUUU', player_2: '' }, // 2UU
            hand: { player_1: [mtgCard('u', 'urza_lord_high_artificer')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'u' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Urza resolves → ETB fires
        s = drainStack(s); // the etb_construct trigger resolves off the stack

        expect(s.fields.battlefield.player_1!.some(c => c.id === 'u')).toBe(true);
        const tok = construct(s)!;
        expect(tok).toBeDefined();
        // Only artifacts in play are Urza (NOT an artifact) and the token itself → 1/1.
        expect(calculatePower(s, tok)).toBe(1);
        expect(calculateToughness(s, tok)).toBe(1);

        // Add another artifact → the token's CDA tracks it live → 2/2.
        s = { ...s, fields: { ...s.fields, battlefield: { ...s.fields.battlefield,
            player_1: [...s.fields.battlefield.player_1!, artifact('map')] } } };
        expect(calculatePower(s, construct(s)!)).toBe(2);
        expect(calculateToughness(s, construct(s)!)).toBe(2);
    });

    it('mana ability: taps ANOTHER artifact for {U} and leaves Urza untapped (noTap)', () => {
        let s = makeState({
            battlefield: { player_1: [readyCreature('u', 'urza_lord_high_artificer'), artifact('map')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'u', abilityKey: 'artifice', tapCost: 'map' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.counters.floating_mana.player_1).toBe('U');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'map')!.counters!.tapped).toBe(true);  // artifact tapped
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'u')!.counters!.tapped).toBe(false);    // Urza spared
    });

    it('BATCHED mana: tapping two artifacts yields two {U} in the pool', () => {
        let s = makeState({
            battlefield: { player_1: [readyCreature('u', 'urza_lord_high_artificer'), artifact('m1'), artifact('m2')], player_2: [] },
        });
        let r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'u', abilityKey: 'artifice', tapCost: 'm1' });
        expect(r.error).toBeUndefined();
        r = act(r.state, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'u', abilityKey: 'artifice', tapCost: 'm2' });
        expect(r.error).toBeUndefined();
        expect(r.state.counters.floating_mana.player_1).toBe('UU');
    });

    it('mana ability rejects a tapped / non-artifact source', () => {
        let s = makeState({
            battlefield: { player_1: [readyCreature('u', 'urza_lord_high_artificer'),
                readyCreature('bear', 'grizzly_bears'), { ...artifact('map'), counters: { tapped: true } }], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'u', abilityKey: 'artifice', tapCost: 'bear' }).error).toBeTruthy();
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'u', abilityKey: 'artifice', tapCost: 'map' }).error).toBeTruthy();
    });

    it('{5} gamble: shuffles, exiles the top card, and grants a free play of it this turn', () => {
        let s = makeState({
            floating: { player_1: 'CCCCC', player_2: '' },
            battlefield: { player_1: [readyCreature('u', 'urza_lord_high_artificer')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'lightning_bolt')], player_2: [] }, // single card → shuffle is a no-op, top is d1
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'u', abilityKey: 'gamble' });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        // The one library card is exiled and stamped free-to-play this turn.
        expect(s.fields.exile.player_1!.some(c => c.id === 'd1')).toBe(true);
        expect(s.fields.deck.player_1).toHaveLength(0);
        const exiled = s.fields.exile.player_1!.find(c => c.id === 'd1')!;
        expect(exiled.counters!.grantedCastCost).toBe('0');
        expect(exiled.counters!.impulsePlayableBy).toBe('player_1');
    });

    it('{5} gamble on an empty library: exiles nothing, no crash', () => {
        let s = makeState({
            floating: { player_1: 'CCCCC', player_2: '' },
            battlefield: { player_1: [readyCreature('u', 'urza_lord_high_artificer')], player_2: [] },
            deck: { player_1: [], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'u', abilityKey: 'gamble' });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.exile.player_1 || []).toHaveLength(0);
    });
});
