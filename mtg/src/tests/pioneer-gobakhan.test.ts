// ─── Invasion of Gobakhan — the pool's first battle ─────────────────────────
// Tests authored from the oracle text, independently of the implementation.
import { mtgCard, makeState, act, drainStack, passUntil, declareAttackers, readyCreature, MtgCardInstance, hasKeyword } from './harness.js';

describe('Invasion of Gobakhan // Lightshield Array', () => {
    it('enters with 3 defense, seizes a card (taxed), falls to attackers, and flips', () => {
        let s = makeState({
            floating: { player_1: 'CW', player_2: '' },
            hand: { player_1: [mtgCard('gob', 'invasion_of_gobakhan')], player_2: [mtgCard('their_shock', 'shock'), mtgCard('their_land', 'island')] },
            battlefield: { player_1: [readyCreature('big', 'sunspine_lynx')], player_2: [] },
        });
        let r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gob' });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        const gob = () => s.fields.battlefield.player_1!.find(c => c.id === 'gob');
        expect(gob()!.counters?.defense).toBe(3);

        // ETB: look at their hand, exile the nonland (the land is illegal).
        const seize = (s.fields.pending_choices ?? [])[0]!;
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: seize.id, answer: { card: 'their_land' } }).error).toContain('land');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: seize.id, answer: { card: 'their_shock' } }).state;
        const seized = s.fields.exile.player_2!.find(c => c.id === 'their_shock')!;
        expect(seized).toBeDefined();
        expect(seized.counters?.costPenalty).toBe(2);

        // Assault the Siege: our 5/4 attacks OUR battle; damage strips defense.
        s = passUntil(s, 'combat_attackers', 'player_1');
        r = declareAttackers(s, 'player_1', ['big'], { big: 'gob' });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        s = passUntil(s, 'main2', 'player_1');
        s = drainStack(s);
        // 5 damage vs 3 defense: defeated — exiled, recast transformed, and
        // resolved back onto the battlefield as the Array (same instance id).
        expect(gob()!.entityId).toBe('lightshield_array');
    });

    it('Lightshield Array honors attackers and shields the team', () => {
        let s = makeState({
            battlefield: {
                player_1: [mtgCard('array', 'lightshield_array'), readyCreature('bear', 'grizzly_bears')],
                player_2: [],
            },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), { instanceId: 'arr_row', sourceInstanceId: 'array', sourceTemplateId: 'lightshield_array', kind: 'trigger' as const, key: 'honors', order: 0 }] };
        s = passUntil(s, 'combat_attackers', 'player_1');
        let r = declareAttackers(s, 'player_1', ['bear']);
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'bear')!.counters?.plus1).toBe(1);

        // The sacrifice bulwark.
        r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'array', abilityKey: 'bulwark' });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('array');
        expect(hasKeyword(s, s.fields.battlefield.player_1!.find(c => c.id === 'bear')!, 'indestructible')).toBe(true);
        expect(hasKeyword(s, s.fields.battlefield.player_1!.find(c => c.id === 'bear')!, 'hexproof')).toBe(true);
    });
});
