// Per-card oracle test for Relic of Sauron.
//  {T}: Add two mana in any combination of {U}, {B}, and/or {R}  (fixed pair keys)
//  {3}, {T}: Draw two cards, then discard a card.
import { MState, mtgCard, makeState, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const artifact = (id: string, entityId: string) =>
    ({ ...mtgCard(id, entityId), counters: { tapped: false } }) as MtgCardInstance;

describe('Relic of Sauron', () => {
    it('{T}: each fixed pair adds exactly two mana of the chosen colors and taps the artifact', () => {
        let s = makeState({
            floating: { player_1: '', player_2: '' },
            battlefield: { player_1: [artifact('relic', 'relic_of_sauron')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'relic', abilityKey: 'ur' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect((s.counters.floating_mana.player_1 ?? '').length).toBe(2); // two mana produced
        expect([...(s.counters.floating_mana.player_1 ?? '')].sort().join('')).toBe('RU'); // U + R
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'relic')!.counters!.tapped).toBe(true);
    });

    it('lore {3},{T}: draws two cards, then posts a mandatory discard', () => {
        let s = makeState({
            floating: { player_1: 'CCC', player_2: '' },
            hand: { player_1: [mtgCard('h1', 'shock')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')], player_2: [] },
            battlefield: { player_1: [artifact('relic', 'relic_of_sauron')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'relic', abilityKey: 'lore' });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        // Drew two (hand was 1 → 3), a discard choice is now pending.
        expect(s.fields.hand.player_1!.length).toBe(3);
        const toss = s.fields.pending_choices.find(c => c.entityId === 'relic_of_sauron_toss');
        expect(toss).toBeDefined();
        // Discard the drawn island.
        const sub = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'd1' } });
        expect(sub.error).toBeUndefined();
        s = sub.state;
        expect(s.fields.hand.player_1!.length).toBe(2);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'd1')).toBe(true);
    });

    it('the discard choice rejects a card not in your hand (validateAnswer)', () => {
        let s = makeState({
            floating: { player_1: 'CCC', player_2: '' },
            hand: { player_1: [], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            battlefield: { player_1: [artifact('relic', 'relic_of_sauron')], player_2: [] },
        });
        s = drainStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'relic', abilityKey: 'lore' }).state);
        expect(s.fields.pending_choices.some(c => c.entityId === 'relic_of_sauron_toss')).toBe(true);
        // Not in hand → rejected; a real hand card is accepted.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'nope' } }).error).toBeDefined();
        const ok = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'd1' } });
        expect(ok.error).toBeUndefined();
    });

    // Totality: after drawing two there is ALWAYS a card to discard, so the
    // mandatory toss choice is satisfiable even from an empty starting hand.
    it('totality — even an empty pre-lore hand can satisfy the discard (drew two)', () => {
        let s = makeState({
            floating: { player_1: 'CCC', player_2: '' },
            hand: { player_1: [], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            battlefield: { player_1: [artifact('relic', 'relic_of_sauron')], player_2: [] },
        });
        s = drainStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'relic', abilityKey: 'lore' }).state);
        expect(s.fields.hand.player_1!.length).toBe(2);
        const sub = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'd2' } });
        expect(sub.error).toBeUndefined();
        expect(sub.state.fields.hand.player_1!.length).toBe(1);
    });

    // Two Relics both tapped for mana in one turn — independent producers, no
    // pool collision (each appends its own two mana).
    it('BATCHED: two Relics each add their pair independently (four mana total)', () => {
        let s = makeState({
            floating: { player_1: '', player_2: '' },
            battlefield: { player_1: [artifact('r1', 'relic_of_sauron'), artifact('r2', 'relic_of_sauron')], player_2: [] },
        });
        const a = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'r1', abilityKey: 'bb' });
        expect(a.error).toBeUndefined();
        s = a.state;
        const b = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'r2', abilityKey: 'rr' });
        expect(b.error).toBeUndefined();
        s = b.state;
        expect((s.counters.floating_mana.player_1 ?? '').length).toBe(4);
        expect([...(s.counters.floating_mana.player_1 ?? '')].sort().join('')).toBe('BBRR');
        expect(s.fields.battlefield.player_1!.every(c => c.counters!.tapped)).toBe(true);
    });
});
