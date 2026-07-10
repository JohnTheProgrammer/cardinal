// Per-card oracle test, co-located with the card def.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, calculatePower, calculateToughness, instanceColors } from '../../tests/harness.js';

// makeState hand-places instances and bypasses registerPrintedAbilities, so
// Mole Man's printed landfall trigger row must be seeded manually (mirrors
// icetill_explorer's card.test.ts pattern) for the hand-built-state tests.
const triggerRow = (sourceId: string) =>
    ({ instanceId: `burrow_${sourceId}`, sourceInstanceId: sourceId, sourceTemplateId: 'mole_man',
       kind: 'trigger' as const, key: 'burrow', order: 0 });
const withTrigger = (s: MState, sourceId: string): MState =>
    ({ ...s, effects: [...(s.effects ?? []), triggerRow(sourceId)] } as MState);

describe('Mole Man, Moloid Master — play lands from graveyard + landfall Moloid maker', () => {
    it('can play a land straight from the graveyard', () => {
        const s = makeState({
            battlefield: { player_1: [readyCreature('mm', 'mole_man')], player_2: [] },
            graveyard: { player_1: [mtgCard('l1', 'island')], player_2: [] },
        });
        const res = act(s, 'PLAY_LAND', 'player_1', { cardId: 'l1' });
        expect(res.error).toBeUndefined();
        expect(res.state.fields.battlefield.player_1!.some(c => c.id === 'l1')).toBe(true);
        expect(res.state.fields.graveyard.player_1!.some(c => c.id === 'l1')).toBe(false);
    });

    it('landfall: playing a land you control creates a 1/1 green Moloid token', () => {
        let s = makeState({
            battlefield: { player_1: [readyCreature('mm', 'mole_man')], player_2: [] },
            hand: { player_1: [mtgCard('l1', 'forest')], player_2: [] },
        });
        s = withTrigger(s, 'mm');
        const play = act(s, 'PLAY_LAND', 'player_1', { cardId: 'l1' });
        expect(play.error).toBeUndefined();
        s = drainStack(play.state); // the landfall trigger resolves off the stack (CR 603.3)
        const tokens = s.fields.battlefield.player_1!.filter(c => c.entityId === 'moloid_token');
        expect(tokens).toHaveLength(1);
        expect(calculatePower(s, tokens[0]!)).toBe(1);
        expect(calculateToughness(s, tokens[0]!)).toBe(1);
        expect(instanceColors(tokens[0]!)).toEqual(['G']);
    });

    // REGRESSION GUARD: landfall keys off a land ENTERING the battlefield, not
    // off the "play a land" action — those are different events. A search-and-
    // put-onto-the-battlefield effect (a fetchland, never "played") must still
    // trigger landfall. Cross-checked from misty_rainforest's own test too.
    it('a land put onto the battlefield by a non-play effect (fetch) still triggers landfall', () => {
        let s = makeState({
            battlefield: { player_1: [
                readyCreature('mm', 'mole_man'),
                { ...mtgCard('fetch', 'misty_rainforest'), counters: { tapped: false } },
            ], player_2: [] },
            deck: { player_1: [mtgCard('fo', 'forest')], player_2: [] },
        });
        s = withTrigger(s, 'mm');
        const activate = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'fetch', abilityKey: 'fetch' });
        expect(activate.error).toBeUndefined();
        s = activate.state;
        // The fetch ability itself sits on the stack — pass priority to
        // resolve it before the search choice posts (CR 602.2).
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'fo' } }).state;
        s = drainStack(s); // landfall's mint resolves off the stack too
        const tokens = s.fields.battlefield.player_1!.filter(c => c.entityId === 'moloid_token');
        expect(tokens).toHaveLength(1); // the fetched Forest still triggered landfall
    });

    it('landfall does not fire for a land entering under an OPPONENT\'s control', () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_2',
            battlefield: { player_1: [readyCreature('mm', 'mole_man')], player_2: [] },
            hand: { player_1: [], player_2: [mtgCard('l1', 'island')] },
        });
        s = withTrigger(s, 'mm');
        const play = act(s, 'PLAY_LAND', 'player_2', { cardId: 'l1' });
        expect(play.error).toBeUndefined();
        s = drainStack(play.state);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'moloid_token')).toBe(false);
    });

    // BATCHED (simultaneity law, spec §4.1a — "single-firing tests missed 6/6
    // historical simultaneity bugs"): TWO lands entering in ONE settle batch
    // must mint TWO distinct Moloids, not collide. Nissa, Who Shakes the
    // World's -8 puts "any number" of Forests onto the battlefield in a SINGLE
    // resolveChoice call — a real vehicle for two PERMANENT_ENTERED events
    // computed off one snapshot. (Regression: the printed `burrow` trigger used
    // to mint the token directly in the reflexive handler WITHOUT the firing's
    // `uniq: index` disambiguator — the exact collision class
    // `mintCreatureTokens`'s doc comment warns about, and the one
    // tireless_tracker's own header comment calls out by name. Fixed in card.ts.)
    it('two lands entering in one batch (Nissa -8, two Forests) mint two Moloids without colliding', () => {
        let s = makeState({
            battlefield: {
                player_1: [
                    readyCreature('mm', 'mole_man'),
                    { ...mtgCard('nissa', 'nissa_who_shakes_the_world'), counters: { loyalty: 8 } },
                ],
                player_2: [],
            },
            deck: { player_1: [mtgCard('f1', 'forest'), mtgCard('f2', 'forest'), mtgCard('sw', 'swamp')], player_2: [] },
        });
        s = withTrigger(s, 'mm');
        const ult = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'nissa', abilityKey: 'cataclysm' });
        expect(ult.error).toBeUndefined();
        s = ult.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Nissa's -8 resolves → posts the fetch_forests choice
        const pc = s.fields.pending_choices.find(c => c.entityId === 'nissa_who_shakes_the_world_fetch_forests');
        expect(pc).toBeDefined();
        const answer = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cards: ['f1', 'f2'] } });
        expect(answer.error).toBeUndefined(); // no ADD_EFFECT/mint-id collision
        s = answer.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'f1')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'f2')).toBe(true);
        s = drainStack(s); // both landfall mints resolve off the stack
        const tokens = s.fields.battlefield.player_1!.filter(c => c.entityId === 'moloid_token');
        expect(tokens).toHaveLength(2);
        expect(new Set(tokens.map(t => t.id)).size).toBe(2); // distinct ids — no collision/merge
    });
});
