// Per-card oracle test for Goblin Welder. Oracle:
//   {T}: Choose target artifact a player controls and target artifact card in
//   that player's graveyard. If both targets are still legal as this ability
//   resolves, that player simultaneously sacrifices the artifact and returns
//   the artifact card to the battlefield.
import { MState, mtgCard, makeState, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

const resolveAll = (s: MState) => drainStack(s);

describe('Goblin Welder — swap an artifact on battlefield for one in that graveyard', () => {
    it('welds your own artifact: sacrifices it and returns the graveyard artifact', () => {
        let s = makeState({
            battlefield: { player_1: [onField('w', 'goblin_welder'), onField('bf', 'mind_stone')], player_2: [] },
            graveyard: { player_1: [mtgCard('gy', 'sol_ring')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'w', abilityKey: 'weld', targets: ['bf', 'gy'] });
        expect(res.error).toBeUndefined();
        s = resolveAll(res.state);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'gy')).toBe(true);   // returned
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'bf')).toBe(true);     // sacrificed
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'bf')).toBe(false);
    });

    it('can target an artifact a DIFFERENT player controls (their bf + their graveyard)', () => {
        let s = makeState({
            battlefield: { player_1: [onField('w', 'goblin_welder')], player_2: [onField('bf', 'mind_stone')] },
            graveyard: { player_1: [], player_2: [mtgCard('gy', 'sol_ring')] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'w', abilityKey: 'weld', targets: ['bf', 'gy'] });
        expect(res.error).toBeUndefined();
        s = resolveAll(res.state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'gy')).toBe(true);  // that player returns it
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bf')).toBe(true);
    });

    it('rejects when the battlefield target is not an artifact', () => {
        const s = makeState({
            battlefield: { player_1: [onField('w', 'goblin_welder'), onField('bf', 'grizzly_bears')], player_2: [] },
            graveyard: { player_1: [mtgCard('gy', 'sol_ring')], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'w', abilityKey: 'weld', targets: ['bf', 'gy'] }).error).toBeDefined();
    });

    it('rejects when the graveyard card is not an artifact', () => {
        const s = makeState({
            battlefield: { player_1: [onField('w', 'goblin_welder'), onField('bf', 'mind_stone')], player_2: [] },
            graveyard: { player_1: [mtgCard('gy', 'grizzly_bears')], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'w', abilityKey: 'weld', targets: ['bf', 'gy'] }).error).toBeDefined();
    });

    it('rejects when the graveyard artifact is not in the battlefield artifact\'s owner\'s graveyard', () => {
        // bf artifact is player_1's; graveyard card sits in player_2's graveyard.
        const s = makeState({
            battlefield: { player_1: [onField('w', 'goblin_welder'), onField('bf', 'mind_stone')], player_2: [] },
            graveyard: { player_1: [], player_2: [mtgCard('gy', 'sol_ring')] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'w', abilityKey: 'weld', targets: ['bf', 'gy'] }).error).toBeDefined();
    });

    // The swap is ONE batch: sacrificing an artifact CREATURE goes through the
    // CREATURE_DIED path while the returned artifact enters and re-runs its ETB.
    it('sacrificing an artifact creature dies, and the returned artifact\'s ETB fires in the same batch', () => {
        let s = makeState({
            battlefield: { player_1: [onField('w', 'goblin_welder'), onField('strix', 'baleful_strix')], player_2: [] },
            graveyard: { player_1: [mtgCard('gy', 'baleful_strix')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'w', abilityKey: 'weld', targets: ['strix', 'gy'] });
        expect(res.error).toBeUndefined();
        s = resolveAll(res.state);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'strix')).toBe(true);   // sacrificed creature is dead
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'gy')).toBe(true);    // returned strix
        expect(s.counters.cards_drawn_this_turn.player_1).toBe(1);                     // its ETB "draw a card" fired
    });

    // BATCHED: two Welders each perform a distinct swap; both land without id
    // collision and each owner ends with the reanimated artifact.
    it('two Welders swap two artifacts in the same turn', () => {
        let s = makeState({
            battlefield: { player_1: [
                onField('w1', 'goblin_welder'), onField('w2', 'goblin_welder'),
                onField('bf1', 'mind_stone'), onField('bf2', 'mind_stone'),
            ], player_2: [] },
            graveyard: { player_1: [mtgCard('gy1', 'sol_ring'), mtgCard('gy2', 'sol_ring')], player_2: [] },
        });
        const r1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'w1', abilityKey: 'weld', targets: ['bf1', 'gy1'] });
        expect(r1.error).toBeUndefined();
        const r2 = act(r1.state, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'w2', abilityKey: 'weld', targets: ['bf2', 'gy2'] });
        expect(r2.error).toBeUndefined();
        s = resolveAll(r2.state);
        expect(s.fields.battlefield.player_1!.filter(c => c.id === 'gy1' || c.id === 'gy2')).toHaveLength(2);
        expect(s.fields.graveyard.player_1!.filter(c => c.id === 'bf1' || c.id === 'bf2')).toHaveLength(2);
    });
});
