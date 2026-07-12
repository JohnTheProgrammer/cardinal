// Per-card oracle test for Walking Ballista. Oracle:
//   This creature enters with X +1/+1 counters on it.
//   {4}: Put a +1/+1 counter on this creature.
//   Remove a +1/+1 counter from this creature: It deals 1 damage to any target.
// Cast for real (X is paid at cast, populating counters.x, and the enters-with-X
// counters land in the resolveSpell batch before the 0/0 state-based check).
import { MState, makeState, mtgCard, readyCreature, act, drainStack } from '../../tests/harness.js';

const onBf = (s: MState, pid: string, id: string) => (s.fields.battlefield[pid] || []).find(c => c.id === id);

describe('Walking Ballista — enters with X, grows, and pings', () => {
    it('enters with X +1/+1 counters (X=2 → a 2/2)', () => {
        let s = makeState({
            floating: { player_1: 'CCCC', player_2: '' },
            hand: { player_1: [mtgCard('wb', 'walking_ballista')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'wb', x: 2 }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(onBf(s, 'player_1', 'wb')!.counters!.plus1).toBe(2);
    });

    // TOTALITY / empty universe: X=0 enters as a 0/0 and dies to the SBA
    // immediately — no counters, so its ping ability can never be paid.
    it('X=0 enters as a 0/0 and is put into the graveyard by the state-based check', () => {
        let s = makeState({
            floating: { player_1: '', player_2: '' },
            hand: { player_1: [mtgCard('wb', 'walking_ballista')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'wb', x: 0 }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(onBf(s, 'player_1', 'wb')).toBeUndefined();
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'wb')).toBe(true);
    });

    it('{4}: put a +1/+1 counter on it', () => {
        let s = makeState({
            floating: { player_1: 'CCCCCC', player_2: '' },
            hand: { player_1: [mtgCard('wb', 'walking_ballista')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'wb', x: 1 }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(onBf(s, 'player_1', 'wb')!.counters!.plus1).toBe(1);
        const grow = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'wb', abilityKey: 'grow', payment: {} });
        expect(grow.error).toBeUndefined();
        s = act(grow.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // grow resolves
        expect(onBf(s, 'player_1', 'wb')!.counters!.plus1).toBe(2);
    });

    it('removes a counter to deal 1 damage — twice — then dies at 0/0 when the last counter goes', () => {
        // X=2: ping player_2 (2 counters → 1), ping a creature (1 → 0), then the
        // 0/0 dies. Two separate removals of the SAME counter-writer.
        let s = makeState({
            floating: { player_1: 'CCCC', player_2: '' },
            hand: { player_1: [mtgCard('wb', 'walking_ballista')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'wb', x: 2 }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(onBf(s, 'player_1', 'wb')!.counters!.plus1).toBe(2);

        // Ping #1 → player_2's face.
        const f1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'wb', abilityKey: 'fire', targets: ['player_2'], payment: {} });
        expect(f1.error).toBeUndefined();
        s = act(f1.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.health.player_2).toBe(19);
        expect(onBf(s, 'player_1', 'wb')!.counters!.plus1).toBe(1);

        // Ping #2 → the Grizzly Bears (removes the LAST counter → Ballista is 0/0).
        const f2 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'wb', abilityKey: 'fire', targets: ['bear'], payment: {} });
        expect(f2.error).toBeUndefined();
        s = act(f2.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves, then SBA
        s = drainStack(s);
        expect(onBf(s, 'player_1', 'wb')).toBeUndefined(); // 0/0 died
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'wb')).toBe(true);
    });

    it('the ping ability is uncostable once no +1/+1 counters remain', () => {
        // A 0/0 with no counters (hand-built): the removeSourceCounter cost fails.
        let s = makeState({
            battlefield: { player_1: [{ ...readyCreature('wb', 'walking_ballista'), counters: { tapped: false, summoningSickness: false, damage: 0, plus1: 0 } }], player_2: [] },
        });
        const fire = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'wb', abilityKey: 'fire', targets: ['player_2'], payment: {} });
        expect(fire.error).toBeDefined();
    });
});
