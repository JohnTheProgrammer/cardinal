// Per-card oracle test for Headliner Scarlett. Haste; ETB locks the opponent's
// creatures out of blocking this turn (set fixed at resolution — CR 611.2c);
// upkeep impulse-exiles the top card face down, playable this turn.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, passUntil, declareAttackers, declareBlockers, mtgDsl, MtgCardInstance } from '../../tests/harness.js';

describe('Headliner Scarlett', () => {
    it('has haste (printed)', () => {
        expect(mtgDsl.cards!.headliner_scarlett!.haste).toBe(true);
    });

    // BATCHED modifier-writer: one ETB registers no_block on EVERY opponent
    // creature present, in one settle pass. Both must be locked out of blocking.
    it("ETB locks ALL the opponent's current creatures out of blocking (batched)", () => {
        let s = makeState({
            floating: { player_1: 'RRRR', player_2: '' },
            hand: { player_1: [mtgCard('scar', 'headliner_scarlett')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('b1', 'grizzly_bears'), readyCreature('b2', 'grizzly_bears')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'scar' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = drainStack(act(s, 'EXCHANGE_PRIORITY', 'player_2').state);
        expect((s.effects ?? []).filter(e => e.key === 'no_block' && (e.targetId === 'b1' || e.targetId === 'b2'))).toHaveLength(2);

        // Combat: neither can block Scarlett (she has haste).
        s = passUntil(s, 'combat_attackers', 'player_1');
        s = declareAttackers(s, 'player_1', ['scar']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        expect(declareBlockers(s, 'player_2', [{ blockerId: 'b1', attackerId: 'scar' }]).error).toMatch(/can't block/i);
        expect(declareBlockers(s, 'player_2', [{ blockerId: 'b2', attackerId: 'scar' }]).error).toMatch(/can't block/i);
    });

    it('the set of blocked creatures is fixed at resolution — a creature that arrives later can still block', () => {
        let s = makeState({
            floating: { player_1: 'RRRR', player_2: '' },
            hand: { player_1: [mtgCard('scar', 'headliner_scarlett')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('early', 'grizzly_bears')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'scar' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = drainStack(act(s, 'EXCHANGE_PRIORITY', 'player_2').state);
        expect((s.effects ?? []).some(e => e.key === 'no_block' && e.targetId === 'early')).toBe(true);
        // A creature that enters AFTER the ETB is not in the locked set.
        s = { ...s, fields: { ...s.fields, battlefield: { ...s.fields.battlefield,
            player_2: [...s.fields.battlefield.player_2!, readyCreature('late', 'grizzly_bears')] } } } as MState;
        expect((s.effects ?? []).some(e => e.key === 'no_block' && e.targetId === 'late')).toBe(false);

        s = passUntil(s, 'combat_attackers', 'player_1');
        s = declareAttackers(s, 'player_1', ['scar']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(declareBlockers(s, 'player_2', [{ blockerId: 'early', attackerId: 'scar' }]).error).toMatch(/can't block/i);
        expect(declareBlockers(s, 'player_2', [{ blockerId: 'late', attackerId: 'scar' }]).error).toBeUndefined(); // late one blocks fine
    });

    it('upkeep impulse-exiles the top card face down, and the controller may play it this turn', () => {
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'end',
            deck: { player_1: [mtgCard('top', 'lightning_bolt'), mtgCard('d2', 'island')], player_2: [mtgCard('q1', 'mountain'), mtgCard('q2', 'mountain')] },
            battlefield: { player_1: [readyCreature('scar', 'headliner_scarlett'), { ...mtgCard('mtn', 'mountain'), counters: { tapped: false } }], player_2: [readyCreature('foe', 'grizzly_bears')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), { instanceId: 'showtime_scar', sourceInstanceId: 'scar', sourceTemplateId: 'headliner_scarlett', kind: 'trigger', key: 'showtime', order: 0 } as unknown as MtgCardInstance] } as MState;
        s = passUntil(s, 'upkeep', 'player_1'); // cross into player_1's upkeep → UPKEEP_BEGAN
        s = drainStack(s);
        const exiled = (s.fields.exile.player_1 || []).find(c => c.id === 'top');
        expect(exiled).toBeDefined();
        expect(exiled!.counters!.impulsePlayableBy).toBe('player_1');
        expect(exiled!.counters!.impulseTurn).toBe(s.turnState.turnNumber);
        // Move to main1 and actually play the exiled Bolt this turn.
        s = passUntil(s, 'main1', 'player_1');
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'top', targets: ['foe'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.fields.exile.player_1!.some(c => c.id === 'top')).toBe(false); // left exile onto the stack
    });

    it('upkeep with an empty library exiles nothing (empty-universe)', () => {
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'end',
            deck: { player_1: [], player_2: [mtgCard('q1', 'mountain'), mtgCard('q2', 'mountain')] },
            battlefield: { player_1: [readyCreature('scar', 'headliner_scarlett')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), { instanceId: 'showtime_scar', sourceInstanceId: 'scar', sourceTemplateId: 'headliner_scarlett', kind: 'trigger', key: 'showtime', order: 0 } as unknown as MtgCardInstance] } as MState;
        s = passUntil(s, 'upkeep', 'player_1');
        s = drainStack(s);
        expect(s.fields.exile.player_1 ?? []).toHaveLength(0);
    });
});
