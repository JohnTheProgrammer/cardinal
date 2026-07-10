// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

describe('City of Traitors — {T}: Add {C}{C}; sacrifice when you play another land', () => {
    it('taps for CC', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('city', 'city_of_traitors'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'city' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('CC');
    });

    it('is sacrificed when its controller plays another land', () => {
        // Hand-built board with the treachery trigger row seeded by hand (the
        // documented convention — a hand-built permanent skips
        // registerPrintedAbilities). Triggered abilities go on the stack
        // (CR 603.3), so drainStack resolves it.
        let s = makeState({
            hand: { player_1: [mtgCard('isl', 'island')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('city', 'city_of_traitors'), counters: { tapped: false } }], player_2: [] },
        });
        s = { ...s, effects: [
            ...(s.effects ?? []),
            { instanceId: 'treachery_city', sourceInstanceId: 'city', sourceTemplateId: 'city_of_traitors', kind: 'trigger', key: 'treachery', order: 0 },
        ] } as typeof s;
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'isl' }).state;
        s = drainStack(s); // the treachery trigger resolves off the stack
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'city')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'city')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'isl')).toBe(true); // the new land stays
    });

    it('does NOT sacrifice itself — a different player playing a land is irrelevant', () => {
        let s = makeState({
            activePlayerId: 'player_2',
            hand: { player_1: [], player_2: [mtgCard('mtn', 'mountain')] },
            battlefield: { player_1: [{ ...mtgCard('city', 'city_of_traitors'), counters: { tapped: false } }], player_2: [] },
        });
        s = { ...s, effects: [
            ...(s.effects ?? []),
            { instanceId: 'treachery_city', sourceInstanceId: 'city', sourceTemplateId: 'city_of_traitors', kind: 'trigger', key: 'treachery', order: 0 },
        ] } as typeof s;
        s = act(s, 'PLAY_LAND', 'player_2', { cardId: 'mtn' }).state;
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'city')).toBe(true);
    });
});
