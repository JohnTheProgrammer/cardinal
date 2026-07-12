// ─── Pioneer land-cycle factories (painland / slowland / checkland / temple) ─
// Reference tests for the four factories added for the Pioneer meta-deck
// ingest (shared/lands.ts). One test per factory locks the cycle's behavior;
// every instance is a pure `$card` card.json and needs no test of its own
// (the AUTO-tier policy: factory verified once, instances are data).
import { mtgCard, makeState, act, drainStack, MtgCardInstance } from './harness.js';

const artifact = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

describe('painland (Brushland cycle)', () => {
    it('adds {C} for free; a colored tap deals 1 damage to you', () => {
        let s = makeState({ battlefield: { player_1: [artifact('brush', 'brushland', {})], player_2: [] } });
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'brush', abilityKey: 'c' }).state;
        expect(s.counters.floating_mana.player_1).toBe('C');
        expect(s.counters.health.player_1).toBe(20); // colorless is painless

        let t = makeState({ battlefield: { player_1: [artifact('wastes', 'llanowar_wastes', {})], player_2: [] } });
        t = act(t, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'wastes', abilityKey: 'b' }).state;
        expect(t.counters.floating_mana.player_1).toBe('B');
        expect(t.counters.health.player_1).toBe(19); // the pain rider
    });

    it('pain mana is never auto-planned (hidden-resource rule)', () => {
        // A hand spell + only a painland: the planner must NOT silently spend
        // life — colored payment requires an explicit activation first.
        const s = makeState({
            hand: { player_1: [mtgCard('bird', 'birds_of_paradise')], player_2: [] },
            battlefield: { player_1: [artifact('brush', 'brushland', {})], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bird' }).error).toContain('not enough mana');
    });
});

describe('slowland (Deserted Beach cycle)', () => {
    it('enters tapped with fewer than two other lands, untapped with two', () => {
        let s = makeState({ hand: { player_1: [mtgCard('beach', 'deserted_beach')], player_2: [] } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'beach' }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'beach')!.counters?.tapped).toBe(true);

        let t = makeState({
            hand: { player_1: [mtgCard('beach2', 'deserted_beach')], player_2: [] },
            battlefield: { player_1: [artifact('i1', 'island', {}), artifact('i2', 'island', {})], player_2: [] },
        });
        t = act(t, 'PLAY_LAND', 'player_1', { cardId: 'beach2' }).state;
        expect(t.fields.battlefield.player_1!.find(c => c.id === 'beach2')!.counters?.tapped).toBeFalsy();
    });
});

describe('checkland (Glacial Fortress cycle)', () => {
    it('enters tapped without a matching basic type, untapped with one', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('fort', 'glacial_fortress')], player_2: [] },
            battlefield: { player_1: [artifact('m1', 'mountain', {})], player_2: [] },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'fort' }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'fort')!.counters?.tapped).toBe(true);

        let t = makeState({
            hand: { player_1: [mtgCard('fort2', 'glacial_fortress')], player_2: [] },
            // Tundra carries the Island subtype — the check reads basic TYPES, not names.
            battlefield: { player_1: [artifact('tun', 'tundra', {})], player_2: [] },
        });
        t = act(t, 'PLAY_LAND', 'player_1', { cardId: 'fort2' }).state;
        expect(t.fields.battlefield.player_1!.find(c => c.id === 'fort2')!.counters?.tapped).toBeFalsy();
    });

    it("an opponent's basics don't satisfy the check", () => {
        let s = makeState({
            hand: { player_1: [mtgCard('fort3', 'glacial_fortress')], player_2: [] },
            battlefield: { player_1: [], player_2: [artifact('isl', 'island', {})] },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'fort3' }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'fort3')!.counters?.tapped).toBe(true);
    });
});

describe('temple (Theros scry-temple cycle)', () => {
    it('enters tapped and posts a scry 1 the controller can resolve either way', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('temple', 'temple_of_malady')], player_2: [] },
            deck: { player_1: [mtgCard('top', 'island'), mtgCard('under', 'mountain')], player_2: [] },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'temple' }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'temple')!.counters?.tapped).toBe(true);
        s = drainStack(s); // the scry trigger resolves off the stack
        const choice = s.fields.pending_choices?.[0];
        expect(choice).toBeDefined();
        // Bottom the top card: the deck order flips.
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: choice!.id, answer: { toTop: [], toBottom: ['top'] } }).state;
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['under', 'top']);
    });
});
