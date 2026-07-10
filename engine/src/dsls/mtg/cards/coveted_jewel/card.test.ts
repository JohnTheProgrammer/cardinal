// Per-card oracle test for Coveted Jewel. Shared driver + toolkit come from
// the MTG test harness (see src/dsls/mtg/tests/harness.ts).
import { MState, mtgCard, makeState, readyCreature, act, handIds, declareAttackers, declareBlockers, drainStack, MtgCardInstance } from '../../tests/harness.js';

const jewelAt = (s: MState, pid: string) => (s.fields.battlefield[pid] || []).find(c => c.id === 'jewel');
const stealRow = (jewelId = 'jewel') =>
    ({ instanceId: `steal_${jewelId}`, sourceInstanceId: jewelId, sourceTemplateId: 'coveted_jewel', key: 'steal', kind: 'trigger', order: 0 });

const resolveStack = (s: MState): MState => {
    for (let i = 0; i < 30 && s.fields.stack.length > 0; i++) {
        if (s.fields.pending_choices.length > 0) break;
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
};

// Drive combat from combat_attackers through damage with the given blocks.
const runCombat = (s: MState, attackers: string[], blocks: { blockerId: string; attackerId: string }[]): MState => {
    let t = declareAttackers(s, 'player_2', attackers).state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state; // → blockers
    t = declareBlockers(t, 'player_1', blocks).state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state; // → combat damage
    return drainStack(t);
};

describe('Coveted Jewel', () => {
    it('ETB: drawing three cards on entry', () => {
        let s = makeState({
            floating: { player_1: 'CCCCCC', player_2: '' },
            hand: { player_1: [mtgCard('jewel', 'coveted_jewel')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island'), mtgCard('d4', 'island')], player_2: [] },
        });
        s = resolveStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'jewel' }).state);
        s = drainStack(s); // the ETB trigger resolves off the stack (CR 603.3)
        expect(handIds(s, 'player_1').sort()).toEqual(['d1', 'd2', 'd3']);
    });

    it('{T}: adds three mana of one chosen color and taps the Jewel', () => {
        let s = makeState({ battlefield: { player_1: [{ ...mtgCard('jewel', 'coveted_jewel'), counters: { tapped: false } } as MtgCardInstance], player_2: [] } });
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'jewel', abilityKey: 'u' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.counters.floating_mana.player_1).toBe('UUU');
        expect(jewelAt(s, 'player_1')!.counters!.tapped).toBe(true);
    });

    it('BATCHED: two unblocked attackers steal the Jewel, draw 3 ONCE, and untap it', () => {
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'combat_attackers',
            deck: { player_1: [], player_2: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island'), mtgCard('d4', 'island')] },
            battlefield: {
                player_1: [{ ...mtgCard('jewel', 'coveted_jewel'), counters: { tapped: true } } as MtgCardInstance],
                player_2: [readyCreature('a1', 'grizzly_bears'), readyCreature('a2', 'grizzly_bears')],
            },
        });
        s = { ...s, effects: [...(s.effects ?? []), stealRow()] } as MState;
        s = runCombat(s, ['a1', 'a2'], []);
        expect(handIds(s, 'player_2').sort()).toEqual(['d1', 'd2', 'd3']); // drew exactly three (once)
        expect(jewelAt(s, 'player_2')).toBeDefined();   // control passed to the attacker
        expect(jewelAt(s, 'player_1')).toBeUndefined();
        expect(jewelAt(s, 'player_2')!.counters!.tapped).toBe(false); // untapped
    });

    it('a BLOCKED attacker does not steal the Jewel ("aren\'t blocked" rider)', () => {
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'combat_attackers',
            deck: { player_1: [], player_2: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')] },
            battlefield: {
                player_1: [{ ...mtgCard('jewel', 'coveted_jewel'), counters: { tapped: false } } as MtgCardInstance, readyCreature('wall', 'grizzly_bears')],
                player_2: [readyCreature('a1', 'grizzly_bears')],
            },
        });
        s = { ...s, effects: [...(s.effects ?? []), stealRow()] } as MState;
        s = runCombat(s, ['a1'], [{ blockerId: 'wall', attackerId: 'a1' }]);
        expect(jewelAt(s, 'player_1')).toBeDefined(); // still ours — the attacker was blocked
        expect(jewelAt(s, 'player_2')).toBeUndefined();
        expect(handIds(s, 'player_2')).toHaveLength(0); // no draw
    });

    it("the Jewel's OWN controller attacking does not trigger the steal (only an OPPONENT's attackers do)", () => {
        // player_1 controls the Jewel AND is the active/attacking player.
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')], player_2: [] },
            battlefield: {
                player_1: [{ ...mtgCard('jewel', 'coveted_jewel'), counters: { tapped: false } } as MtgCardInstance, readyCreature('a1', 'grizzly_bears')],
                player_2: [],
            },
        });
        s = { ...s, effects: [...(s.effects ?? []), stealRow()] } as MState;
        let t = declareAttackers(s, 'player_1', ['a1']).state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        t = declareBlockers(t, 'player_2', []).state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // → combat damage to player_2
        t = drainStack(t);
        expect(jewelAt(t, 'player_1')).toBeDefined(); // unchanged
        expect(handIds(t, 'player_1')).toHaveLength(0); // no steal draw
    });
});
