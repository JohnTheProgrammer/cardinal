// Per-card oracle test, co-located with the card def. Pest Token has no
// printable oracle of its own (Scryfall token stub) — its stats/text are
// cross-verified against the card that mints it, Pest Infestation ("Create
// twice X 1/1 black and green Pest creature tokens with 'When this token
// dies, you gain 1 life.'").
import { makeState, mtgCard, act, calculatePower, calculateToughness, instanceColors, currentSubtypes } from '../../tests/harness.js';

describe('Pest — 1/1 black and green, dies → controller gains 1 life', () => {
    const onField = (id: string, entityId: string) => ({ ...mtgCard(id, entityId), counters: {} });

    it('is a 1/1 black-and-green Pest (base characteristics, minted via Pest Infestation)', () => {
        let s = makeState({
            floating: { player_1: 'GGGGG', player_2: '' }, // XXG, X=1
            hand: { player_1: [mtgCard('pi', 'pest_infestation')], player_2: [] },
            battlefield: { player_1: [], player_2: [onField('rock', 'mind_stone')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'pi', x: 1, targets: ['rock'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const pest = s.fields.battlefield.player_1!.find(c => c.entityId === 'pest_token')!;
        expect(pest).toBeDefined();
        expect(calculatePower(s, pest)).toBe(1);
        expect(calculateToughness(s, pest)).toBe(1);
        expect(instanceColors(pest).sort()).toEqual(['B', 'G']);
        expect(currentSubtypes(s, pest)).toEqual(['Pest']);
    });

    it('dying gains its CONTROLLER (not whoever killed it) exactly 1 life', () => {
        let s = makeState({
            floating: { player_1: 'GGGGG', player_2: 'R' },
            hand: { player_1: [mtgCard('pi', 'pest_infestation')], player_2: [mtgCard('bolt', 'lightning_bolt')] },
            battlefield: { player_1: [], player_2: [onField('rock', 'mind_stone')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'pi', x: 1, targets: ['rock'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const pest = s.fields.battlefield.player_1!.find(c => c.entityId === 'pest_token')!;
        expect(s.counters.health.player_1).toBe(20);
        // Opponent (player_2) kills p1's Pest with a bolt (priority is back
        // with p1 after Pest Infestation resolves — pass it to p2 first).
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: [pest.id] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // bolt resolves, kills the 1-toughness Pest
        for (let i = 0; i < 20 && s.fields.stack.length > 0; i++) {
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            expect(r.error).toBeUndefined();
            s = r.state;
        }
        expect(s.fields.battlefield.player_1!.some(c => c.id === pest.id)).toBe(false);
        // A token that leaves the battlefield ceases to exist (CR 111.7) — it
        // does NOT linger in the graveyard; only the trigger's life gain sticks.
        expect(s.fields.graveyard.player_1!.some(c => c.id === pest.id)).toBe(false);
        expect(s.counters.health.player_1).toBe(21); // the Pest's OWN controller (p1) gains, not p2 who killed it
        expect(s.counters.health.player_2).toBe(20);
    });
});
