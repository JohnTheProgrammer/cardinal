// Per-card oracle test for Emry, Lurker of the Loch — affinity for artifacts
// (cost reduction), the ETB mill-4 trigger, and the {T} graveyard-cast grant.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, castingCost } from '../../tests/harness.js';

const resolve = (s: MState) => {
    const r1 = act(s, 'EXCHANGE_PRIORITY', 'player_1');
    expect(r1.error).toBeUndefined();
    const r2 = act(r1.state, 'EXCHANGE_PRIORITY', 'player_2');
    expect(r2.error).toBeUndefined();
    return r2.state;
};
const artifact = (id: string) => ({ ...mtgCard(id, 'zuran_orb'), counters: {} } as MState['fields']['battlefield'][string][number]);

describe('Emry, Lurker of the Loch', () => {
    it('affinity for artifacts reduces her cost by the number of artifacts you control', () => {
        const emry = mtgCard('e', 'emry_lurker_of_the_loch');
        const none = makeState({ battlefield: { player_1: [], player_2: [] } });
        expect(castingCost(none, emry, 'player_1')).toBe('2U'); // no artifacts → printed

        const two = makeState({ battlefield: { player_1: [artifact('a1'), artifact('a2')], player_2: [] } });
        expect(castingCost(two, emry, 'player_1')).toBe('U'); // two artifacts → {2} shaved off

        // Affinity never eats colored pips: three artifacts still leaves {U}.
        const three = makeState({ battlefield: { player_1: [artifact('a1'), artifact('a2'), artifact('a3')], player_2: [] } });
        expect(castingCost(three, emry, 'player_1')).toBe('U');
    });

    it('affinity is real at cast time: two artifacts let her come down for a single {U}', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('e', 'emry_lurker_of_the_loch')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island'), mtgCard('d4', 'island'), mtgCard('d5', 'island')], player_2: [] },
            battlefield: { player_1: [artifact('a1'), artifact('a2')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'e' });
        expect(cast.error).toBeUndefined();
        s = drainStack(resolve(cast.state));
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'e')).toBe(true);
    });

    it('ETB mills four (the top four of your library go to the graveyard, one batch)', () => {
        let s = makeState({
            floating: { player_1: 'UUU', player_2: '' },
            hand: { player_1: [mtgCard('e', 'emry_lurker_of_the_loch')], player_2: [] },
            deck: { player_1: ['m1', 'm2', 'm3', 'm4', 'm5'].map(id => mtgCard(id, 'island')), player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'e' });
        expect(cast.error).toBeUndefined();
        s = drainStack(resolve(cast.state));
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['m1', 'm2', 'm3', 'm4']);
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['m5']);
    });

    it('ETB mills only what is left when the library has fewer than four cards', () => {
        let s = makeState({
            floating: { player_1: 'UUU', player_2: '' },
            hand: { player_1: [mtgCard('e', 'emry_lurker_of_the_loch')], player_2: [] },
            deck: { player_1: [mtgCard('m1', 'island'), mtgCard('m2', 'island')], player_2: [] },
        });
        s = drainStack(resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'e' }).state));
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['m1', 'm2']);
        expect(s.fields.deck.player_1 ?? []).toHaveLength(0);
    });

    it('{T}: stamps a same-turn granted cast (printed cost) on a target artifact card in your graveyard', () => {
        let s = makeState({
            battlefield: { player_1: [readyCreature('e', 'emry_lurker_of_the_loch')], player_2: [] },
            graveyard: { player_1: [mtgCard('cauldron', 'agathas_soul_cauldron')], player_2: [] },
        });
        // A non-artifact / foreign-graveyard target is rejected.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'e', abilityKey: 'unearth', targets: ['nope'] }).error).toBeTruthy();

        const act1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'e', abilityKey: 'unearth', targets: ['cauldron'] });
        expect(act1.error).toBeUndefined();
        s = drainStack(resolve(act1.state));
        const card = s.fields.graveyard.player_1!.find(c => c.id === 'cauldron')!;
        expect(card.counters!.grantedCastMethod).toBe('granted');
        expect(card.counters!.grantedCastCost).toBe('2');   // "you still pay its costs" — the printed cost
        expect(card.counters!.grantedCastTurn).toBe(s.turnState.turnNumber);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'e')!.counters!.tapped).toBe(true);
    });

    it('BATCHED re-entry (Ephemerate blink): the mill trigger re-fires cleanly, no id collision', () => {
        let s = makeState({
            floating: { player_1: 'UUUW', player_2: '' },
            hand: { player_1: [mtgCard('e', 'emry_lurker_of_the_loch'), mtgCard('eph', 'ephemerate')], player_2: [] },
            deck: { player_1: ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9'].map(id => mtgCard(id, 'island')), player_2: [] },
        });
        s = drainStack(resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'e' }).state)); // mills m1..m4
        expect(s.fields.graveyard.player_1!).toHaveLength(4);
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'eph', targets: ['e'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(resolve(cast.state)); // blink → Emry re-enters → mills m5..m8 (drainStack throws on error)
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8']);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'e')).toBe(true);
    });
});
