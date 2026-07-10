// Per-card oracle test for Legion Extruder. Oracle:
//   When this artifact enters, it deals 2 damage to any target.
//   {2}, {T}, Sacrifice another artifact: Create a 3/3 colorless Golem
//   artifact creature token.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const artifactPerm = (id: string, entityId: string) =>
    ({ ...mtgCard(id, entityId), counters: { tapped: false, summoningSickness: false, damage: 0 } }) as MtgCardInstance;

/** Drive the stack, answering the Extruder `aim` choice via `target`. Bounded. */
function drive(s: MState, target: string | null): MState {
    for (let i = 0; i < 40; i++) {
        const pc = s.fields.pending_choices[0];
        if (pc) {
            if (pc.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
                continue;
            }
            if (pc.entityId === 'legion_extruder_aim' && target) {
                const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { target } });
                if (r.error) throw new Error(r.error);
                s = r.state; continue;
            }
            break;
        }
        if (s.fields.stack.length > 0) {
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error);
            s = r.state; continue;
        }
        break;
    }
    return s;
}

describe('Legion Extruder', () => {
    it('ETB: dealt through a real cast, deals 2 damage to a chosen player', () => {
        let s = makeState({
            floating: { player_1: 'RR' }, // {1}{R}
            hand: { player_1: [mtgCard('le', 'legion_extruder')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'le' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Extruder resolves → enters → ETB trigger
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'le')).toBe(true);
        s = drive(s, 'player_2');
        expect(s.counters.health.player_2).toBe(18);
    });

    it('ETB: 2 damage kills a 2/2 creature target', () => {
        let s = makeState({
            floating: { player_1: 'RR' },
            hand: { player_1: [mtgCard('le', 'legion_extruder')] },
            battlefield: { player_2: [readyCreature('bear', 'grizzly_bears')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'le' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drive(s, 'bear');
        expect(s.fields.battlefield.player_2 ?? []).toHaveLength(0);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bear')).toBe(true);
    });

    it('fabricate: {2},{T}, sacrifice ANOTHER artifact → creates a 3/3 Golem token', () => {
        let s = makeState({
            floating: { player_1: 'CC' }, // {2}
            battlefield: { player_1: [artifactPerm('le', 'legion_extruder'), artifactPerm('fodder', 'sol_ring')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'le', abilityKey: 'fabricate', payment: { sacrifice: ['fodder'] } });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'fodder')).toBe(true); // sacrificed
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'golem_3_3_token')).toBe(true);
    });

    it('fabricate: cannot sacrifice ITSELF (other:true) and cannot activate with no other artifact', () => {
        const s = makeState({
            floating: { player_1: 'CC' },
            battlefield: { player_1: [artifactPerm('le', 'legion_extruder')], player_2: [] },
        });
        // Sacrificing itself is illegal (must be ANOTHER artifact).
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'le', abilityKey: 'fabricate', payment: { sacrifice: ['le'] } }).error).toBeTruthy();
        // No other artifact to sac at all → illegal.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'le', abilityKey: 'fabricate', payment: { sacrifice: [] } }).error).toBeTruthy();
    });

    it('BATCHED: two Extruders each ETB-zap the same creature for 2, accumulating 4 marked damage', () => {
        // Casting the first resolves+enters (its ETB posts an aim choice we
        // answer immediately); then the second. The two zaps land independently
        // — each minted with the choice id as its uniq — accumulating to 4 on
        // the 6/6, which survives.
        let s = makeState({
            floating: { player_1: 'RRRR' },
            hand: { player_1: [mtgCard('l1', 'legion_extruder'), mtgCard('l2', 'legion_extruder')] },
            battlefield: { player_2: [readyCreature('wall', 'archon_of_cruelty')] }, // big enough to survive 2, not 4
        });
        // Extruder #1
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'l1' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drive(s, 'wall');
        const after1 = s.fields.battlefield.player_2!.find(c => c.id === 'wall');
        expect(after1).toBeDefined();
        expect(after1!.counters!.damage).toBe(2); // took 2, alive
        // Extruder #2
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'l2' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drive(s, 'wall');
        // 2 + 2 = 4 marked → the second zap alone won't kill archon (6/6), so it survives at 4.
        const wall = s.fields.battlefield.player_2!.find(c => c.id === 'wall')!;
        expect(wall.counters!.damage).toBe(4);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'legion_extruder')).toHaveLength(2);
    });
});
