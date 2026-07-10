import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

// A hand-built board never runs registerPrintedAbilities, so Fastbond's
// PLAY_LAND-hooked trigger must be seeded as an effect row (mirrors the
// wave-9 She-Hulk / Bonecrusher Giant setup).
const triggerRow = (sourceId: string) =>
    ({ instanceId: `overreach_${sourceId}`, sourceInstanceId: sourceId, sourceTemplateId: 'fastbond',
       kind: 'trigger' as const, key: 'overreach', order: 0 });
const withTrigger = (s: MState, sourceId: string): MState =>
    ({ ...s, effects: [...(s.effects ?? []), triggerRow(sourceId)] } as MState);

describe('Fastbond', () => {
    it('lets you play a second land this turn, dealing 1 damage on the land beyond the first', () => {
        let s = makeState({
            battlefield: { player_1: [{ ...mtgCard('fb', 'fastbond'), counters: {} }], player_2: [] },
            hand: { player_1: [mtgCard('l1', 'island'), mtgCard('l2', 'mountain')], player_2: [] },
        });
        s = withTrigger(s, 'fb');
        const first = act(s, 'PLAY_LAND', 'player_1', { cardId: 'l1' });
        expect(first.error).toBeUndefined();
        s = drainStack(first.state); // no trigger fired, but harmless to drain
        expect(s.counters.health.player_1).toBe(20); // first land, no damage

        const second = act(s, 'PLAY_LAND', 'player_1', { cardId: 'l2' });
        expect(second.error).toBeUndefined(); // Fastbond permits the extra land drop
        s = drainStack(second.state); // the overreach trigger resolves off the stack
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'l2')).toBe(true);
        expect(s.counters.health.player_1).toBe(19); // 1 damage for the non-first land played
    });

    // REGRESSION: a fetched/searched land is not "played", so it must never
    // trigger Fastbond's self-damage even after two real land plays already
    // pushed lands_played_this_turn to 2+. This exercises the fix that moved
    // the trigger from a PERMANENT_ENTERED landfall approximation onto the
    // PLAY_LAND action itself.
    it('a fetched land (search onto the battlefield, not played) deals NO Fastbond damage', () => {
        let s = makeState({
            battlefield: { player_1: [
                { ...mtgCard('fb', 'fastbond'), counters: {} },
                { ...mtgCard('strand', 'flooded_strand'), counters: { tapped: false } },
            ], player_2: [] },
            hand: { player_1: [mtgCard('l1', 'island'), mtgCard('l2', 'mountain')], player_2: [] },
            deck: { player_1: [mtgCard('plains1', 'plains')], player_2: [] },
        });
        s = withTrigger(s, 'fb');
        // Play TWO real lands first — lands_played_this_turn reaches 2, which is
        // exactly the condition the old PERMANENT_ENTERED-based trigger used to
        // misread on a later fetch (the counter value alone, regardless of
        // whether THIS entry was played or fetched).
        s = drainStack(act(s, 'PLAY_LAND', 'player_1', { cardId: 'l1' }).state);
        expect(s.counters.health.player_1).toBe(20); // first land, no damage
        s = drainStack(act(s, 'PLAY_LAND', 'player_1', { cardId: 'l2' }).state);
        expect(s.counters.health.player_1).toBe(19); // second played land -> 1 damage
        expect(s.counters.lands_played_this_turn.player_1).toBe(2);

        // Crack the fetchland: search a Plains/Island onto the battlefield.
        // This is NOT a PLAY_LAND action, so it must not deal Fastbond damage
        // even though lands_played_this_turn is already 2.
        const healthBefore = s.counters.health.player_1 ?? 0;
        const fetch = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'strand', abilityKey: 'fetch' });
        expect(fetch.error).toBeUndefined();
        s = fetch.state;
        expect(s.counters.health.player_1).toBe(healthBefore - 1); // only the fetch's own life payment
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // fetch ability resolves -> search choice
        const pc = s.fields.pending_choices[0]!;
        expect(pc.entityId).toBe('fetch_land_search');
        const beforeSearch = s.counters.health.player_1;
        s = drainStack(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'plains1' } }).state);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'plains1')).toBe(true);
        expect(s.counters.health.player_1).toBe(beforeSearch); // NO Fastbond damage from the fetch
    });
});
