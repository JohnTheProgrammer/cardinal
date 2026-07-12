// Per-card oracle test, co-located with the card def. Shared driver helpers
// come from the MTG test harness; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

// A hand-built board never runs registerPrintedAbilities, so Mole Man's
// Landfall trigger must be seeded as an effect row (mirrors the wave-9/
// Fastbond pattern) when it's used as the cross-check card below.
const landfallRow = (sourceId: string) =>
    ({ instanceId: `burrow_${sourceId}`, sourceInstanceId: sourceId, sourceTemplateId: 'mole_man', kind: 'trigger' as const, key: 'burrow', order: 0 });
const withLandfall = (s: MState, sourceId: string): MState =>
    ({ ...s, effects: [...(s.effects ?? []), landfallRow(sourceId)] } as MState);

describe('Misty Rainforest', () => {
    const untappedLand = (id: string) => ({ ...mtgCard(id, 'misty_rainforest'), counters: { tapped: false } });

    it('{T}, pay 1 life, sacrifice: searches for a Forest or Island and puts it onto the battlefield untapped, then shuffles', () => {
        let s: MState = makeState({
            health: { player_1: 20, player_2: 20 },
            battlefield: { player_1: [untappedLand('fetch')], player_2: [] },
            deck: { player_1: [mtgCard('sw', 'swamp'), mtgCard('fo', 'forest'), mtgCard('mt', 'mountain')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'fetch', abilityKey: 'fetch' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.health.player_1).toBe(19); // 1 life paid (cost, at activation)
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'fetch')).toBe(true); // sacrificed (cost, at activation)
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'fetch')).toBe(false);

        // The ability itself is on the stack — the search choice posts on its
        // RESOLUTION, not at activation (CR 602.2).
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves -> posts the search choice
        const pc = s.fields.pending_choices.find(c => c.entityId === 'fetch_land_search');
        expect(pc).toBeDefined();
        const ans = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'fo' } });
        expect(ans.error).toBeUndefined();
        s = ans.state;
        const found = s.fields.battlefield.player_1!.find(c => c.id === 'fo');
        expect(found).toBeDefined();
        expect(found!.counters?.tapped).not.toBe(true); // fetchlands (this era) enter untapped
        expect(s.fields.deck.player_1!.some(c => c.id === 'fo')).toBe(false); // left the library (shuffled away)
    });

    it('cannot fetch a Swamp or Mountain — only Forest/Island match the search filter; the decline arm is still legal', () => {
        let s: MState = makeState({
            battlefield: { player_1: [untappedLand('fetch')], player_2: [] },
            deck: { player_1: [mtgCard('sw', 'swamp'), mtgCard('mt', 'mountain')], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'fetch', abilityKey: 'fetch' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves -> posts the search choice
        const bad = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'sw' } });
        expect(bad.error).toBeDefined();
        // Decline arm (CR 701.19 "fail to find") must still be legal — the totality law.
        const decline = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: null } });
        expect(decline.error).toBeUndefined();
        expect(decline.state.fields.deck.player_1).toHaveLength(2); // nothing fetched, library intact (post-shuffle)
    });

    // The fetch pays its own tap+sac+life cost and is NOT a PLAY_LAND action,
    // so it must never consume the turn's land drop or set any "played a
    // land" flag — it can be cracked even after the real land drop is spent.
    it('does not consume the land drop — a real land can still be played the same turn', () => {
        let s: MState = makeState({
            battlefield: { player_1: [untappedLand('fetch')], player_2: [] },
            hand: { player_1: [mtgCard('isl', 'island')], player_2: [] },
            deck: { player_1: [mtgCard('fo', 'forest')], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'fetch', abilityKey: 'fetch' }).state;
        expect(s.counters.lands_played_this_turn.player_1).toBe(0); // the fetch itself never bumps it
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'fo' } }).state;
        expect(s.counters.lands_played_this_turn.player_1).toBe(0); // still untouched after the search resolves
        const play = act(s, 'PLAY_LAND', 'player_1', { cardId: 'isl' });
        expect(play.error).toBeUndefined(); // the land drop for the turn is still available
        expect(play.state.counters.lands_played_this_turn.player_1).toBe(1);
    });

    // REGRESSION GUARD: "play a land" (an action) is distinct from "a land
    // enters" (an event) — a fetched land is never PLAYED, but Landfall keys
    // off entering the battlefield, so it must still fire from a fetch. Mole
    // Man's Landfall trigger is the cross-check (the opposite direction of the
    // Fastbond regression, which proves a played-land trigger must NOT fire
    // on a fetch).
    it('a fetched land still triggers Landfall — fetching is not "playing" a land, but it IS a land entering', () => {
        let s: MState = makeState({
            battlefield: { player_1: [untappedLand('fetch'), { ...mtgCard('mm', 'mole_man'), counters: { tapped: false, summoningSickness: false, damage: 0 } }], player_2: [] },
            deck: { player_1: [mtgCard('fo', 'forest')], player_2: [] },
        });
        s = withLandfall(s, 'mm');
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'fetch', abilityKey: 'fetch' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // fetch ability resolves -> search choice
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'fo' } }).state;
        // Landfall's mint sits on the stack (CR 603.3) — pass priority to resolve it.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const tokens = s.fields.battlefield.player_1!.filter(c => c.entityId === 'moloid_token');
        expect(tokens).toHaveLength(1);
    });
});
