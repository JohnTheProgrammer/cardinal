// Per-card oracle test for Narset, Parter of Veils. Oracle:
//   "Each opponent can't draw more than one card each turn.
//    −2: Look at the top four cards of your library. You may reveal a
//        noncreature, nonland card from among them and put it into your hand.
//        Put the rest on the bottom of your library in a random order."
import { MState, mtgCard, makeState, readyCreature, act, handIds, MtgCardInstance } from '../../tests/harness.js';

/** Hand-built battlefield planeswalker (printed loyalty, loyalty latch clear). */
const walker = (id: string, loyalty: number) =>
    ({ ...mtgCard(id, 'narset_parter_of_veils'), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;
/** The documented hand-built replacement row for the static draw limiter. */
const drawLimitRow = (src: string) =>
    ({ instanceId: `draw_limit_${src}`, sourceInstanceId: src, sourceTemplateId: 'narset_parter_of_veils', kind: 'replacement', key: 'draw_limit', order: 0 });

const loyaltyOf = (s: MState, id: string) => s.fields.battlefield.player_1!.find(c => c.id === id)!.counters!.loyalty;

/** Activate −2 and resolve it so the dig choice posts. */
function dig(s: MState): MState {
    s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'narset', abilityKey: 'part_veils' }).state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    return act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
}

describe('Narset, Parter of Veils — draw limiter + dig four', () => {
    it("draw_limit: an opponent's second single draw of the turn simply does not happen", () => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: '', player_2: 'CCUCCU' },
            deck: { player_1: [], player_2: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')] },
            battlefield: {
                player_1: [walker('narset', 5)],
                player_2: [readyCreature('sailor', 'spectral_sailor')],
            },
        });
        s = { ...s, effects: [drawLimitRow('narset')] } as MState;
        const drawOnce = (t: MState): MState => {
            t = act(t, 'ACTIVATE_ABILITY', 'player_2', { sourceId: 'sailor', abilityKey: 'draw' }).state;
            t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
            return act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        };
        s = drawOnce(s);
        expect(handIds(s, 'player_2')).toHaveLength(1); // first draw is free
        s = drawOnce(s);
        expect(handIds(s, 'player_2')).toHaveLength(1); // second draw replaced with nothing
        expect(s.counters.cards_drawn_this_turn.player_2).toBe(1);
    });

    it("BATCHED: an opponent's 'draw two' (Night's Whisper) is cut to ONE — the chain's second draw is replaced", () => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: '', player_2: 'CB' },
            deck: { player_1: [], player_2: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')] },
            hand: { player_1: [], player_2: [mtgCard('nw', 'nights_whisper')] },
            battlefield: { player_1: [walker('narset', 5)], player_2: [] },
        });
        s = { ...s, effects: [drawLimitRow('narset')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'nw' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // Night's Whisper resolves → draw two (chained)
        expect(handIds(s, 'player_2')).toHaveLength(1);   // only the first of the two draws happened
        expect(s.counters.cards_drawn_this_turn.player_2).toBe(1);
        expect(s.counters.health.player_2).toBe(18);      // still paid the 2 life
    });

    it("draw_limit only binds opponents: Narset's controller draws freely, and the limit is gone once Narset leaves", () => {
        // Controller (p1) draws unrestricted.
        let s = makeState({
            activePlayerId: 'player_1',
            floating: { player_1: 'CCCU', player_2: '' }, // {3}{U} for Spectral Sailor's draw
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            battlefield: { player_1: [walker('narset', 5), readyCreature('sailor', 'spectral_sailor')], player_2: [] },
        });
        s = { ...s, effects: [drawLimitRow('narset')] } as MState;
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sailor', abilityKey: 'draw' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.cards_drawn_this_turn.player_1).toBe(1); // controller unrestricted

        // With Narset absent from the battlefield the replacement is inert.
        let t = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: '', player_2: 'CCCUCCCU' }, // two {3}{U} draws
            deck: { player_1: [], player_2: [mtgCard('e1', 'island'), mtgCard('e2', 'island'), mtgCard('e3', 'island')] },
            battlefield: { player_1: [], player_2: [readyCreature('sailor', 'spectral_sailor')] },
            graveyard: { player_1: [walker('narset', 5) as MtgCardInstance], player_2: [] },
        });
        t = { ...t, effects: [drawLimitRow('narset')] } as MState;
        const drawTwice = (u: MState): MState => {
            for (let i = 0; i < 2; i++) {
                const a = act(u, 'ACTIVATE_ABILITY', 'player_2', { sourceId: 'sailor', abilityKey: 'draw' });
                if (a.error) throw new Error(a.error);
                u = act(a.state, 'EXCHANGE_PRIORITY', 'player_2').state;
                u = act(u, 'EXCHANGE_PRIORITY', 'player_1').state;
            }
            return u;
        };
        t = drawTwice(t);
        expect(t.counters.cards_drawn_this_turn.player_2).toBe(2); // no live Narset → no limit
    });

    it('−2 dig: refuses a creature/land pick, takes a noncreature-nonland, bottoms the rest, loyalty −2', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('c1', 'hired_claw'), mtgCard('s1', 'shock'),
                               mtgCard('l1', 'island'), mtgCard('deep', 'island')], player_2: [] },
            battlefield: { player_1: [walker('narset', 5)], player_2: [] },
        });
        s = dig(s);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'c1' } }).error).toMatch(/creature or land/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'l1' } }).error).toMatch(/creature or land/i);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 's1' } }).state;
        expect(handIds(s, 'player_1')).toEqual(['s1']);
        expect(s.fields.deck.player_1!.some(c => c.id === 's1')).toBe(false);
        expect(s.fields.deck.player_1!.map(c => c.id).sort()).toEqual(['c1', 'deep', 'l1']); // rest bottomed
        expect(loyaltyOf(s, 'narset')).toBe(3);
    });

    it('−2 dig decline (card: null): nothing to hand, all four bottomed, still costs 2 loyalty', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('c1', 'hired_claw'), mtgCard('s1', 'shock'),
                               mtgCard('l1', 'island'), mtgCard('deep', 'island')], player_2: [] },
            battlefield: { player_1: [walker('narset', 5)], player_2: [] },
        });
        s = dig(s);
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(handIds(s, 'player_1')).toHaveLength(0);
        expect(s.fields.deck.player_1!.map(c => c.id).sort()).toEqual(['c1', 'deep', 'l1', 's1']);
        expect(loyaltyOf(s, 'narset')).toBe(3);
    });

    it('totality: −2 with an empty library resolves harmlessly (no choice, still costs loyalty)', () => {
        let s = makeState({
            deck: { player_1: [], player_2: [] },
            battlefield: { player_1: [walker('narset', 5)], player_2: [] },
        });
        s = dig(s);
        expect(s.fields.pending_choices.some(c => c.entityId === 'narset_parter_of_veils_dig')).toBe(false);
        expect(loyaltyOf(s, 'narset')).toBe(3);
    });
});
