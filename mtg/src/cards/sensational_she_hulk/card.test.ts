// Per-card oracle test for The Sensational She-Hulk (co-located with card.ts).
// Oracle: Reach, trample; your opponents can't cast spells during your turn;
// whenever a creature you control is dealt damage, you may have She-Hulk deal
// that much to any target — only once each turn. Driver from the harness.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, declareAttackers, declareBlockers } from '../../tests/harness.js';

const gammaRow = (iid: string, src: string, order: number) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'sensational_she_hulk', kind: 'trigger', key: 'gamma_smash', order });

describe("The Sensational She-Hulk — opponent-lockout + gamma smash", () => {
    it("opponents can't cast during her controller's turn (but can on their own; her controller is unaffected)", () => {
        let s = makeState({
            activePlayerId: 'player_1', priority: 'player_1',
            floating: { player_1: 'R', player_2: 'R' },
            hand: { player_1: [mtgCard('mine', 'lightning_bolt')], player_2: [mtgCard('bolt', 'lightning_bolt')] },
            battlefield: { player_1: [readyCreature('sh', 'sensational_she_hulk')], player_2: [] },
        });
        // Her controller can cast on their own turn.
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'mine', targets: ['player_2'] }).error).toBeUndefined();
        // The opponent, given priority during player_1's turn, cannot.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // priority → player_2
        expect(act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] }).error).toMatch(/cast/i);

        // On the opponent's OWN turn the lock is gone.
        let t = makeState({
            activePlayerId: 'player_2', priority: 'player_2',
            floating: { player_1: '', player_2: 'R' },
            hand: { player_2: [mtgCard('bolt', 'lightning_bolt')], player_1: [] },
            battlefield: { player_1: [readyCreature('sh', 'sensational_she_hulk')], player_2: [] },
        });
        expect(act(t, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] }).error).toBeUndefined();
    });

    it('gamma smash: a creature you control taking damage lets She-Hulk return that much to any target', () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_2',
            floating: { player_1: '', player_2: 'R' },
            hand: { player_2: [mtgCard('bolt', 'lightning_bolt')], player_1: [] },
            battlefield: { player_1: [readyCreature('sh', 'sensational_she_hulk'), readyCreature('frog', 'psychic_frog')], player_2: [] },
        });
        s = { ...s, effects: [gammaRow('g', 'sh', 0)] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['frog'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state, (st, pc) => pc.entityId === 'sensational_she_hulk_smash'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'player_2' } }).state : null);
        expect(s.counters.health.player_2).toBe(17); // 3 damage returned to player_2
    });

    it('the "may" decline arm returns no damage', () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_2',
            floating: { player_1: '', player_2: 'R' },
            hand: { player_2: [mtgCard('bolt', 'lightning_bolt')], player_1: [] },
            battlefield: { player_1: [readyCreature('sh', 'sensational_she_hulk'), readyCreature('frog', 'psychic_frog')], player_2: [] },
        });
        s = { ...s, effects: [gammaRow('g', 'sh', 0)] } as MState;
        s = drainStack(act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['frog'] }).state,
            (st, pc) => pc.entityId === 'sensational_she_hulk_smash'
                ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } }).state : null);
        expect(s.counters.health.player_2).toBe(20); // declined → no gamma damage
    });

    it('only once each turn: a second creature taking damage the same turn does not fire again', () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_2',
            floating: { player_1: '', player_2: 'RR' },
            hand: { player_2: [mtgCard('b1', 'lightning_bolt'), mtgCard('b2', 'lightning_bolt')], player_1: [] },
            battlefield: { player_1: [readyCreature('sh', 'sensational_she_hulk'),
                readyCreature('f1', 'psychic_frog'), readyCreature('f2', 'tempest_djinn')], player_2: [] },
        });
        s = { ...s, effects: [gammaRow('g', 'sh', 0)] } as MState;
        let smashCount = 0;
        const handle = (st: MState, pc: { entityId: string }) => pc.entityId === 'sensational_she_hulk_smash'
            ? (smashCount++, act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'player_2' } }).state) : null;
        s = drainStack(act(s, 'CAST_SPELL', 'player_2', { cardId: 'b1', targets: ['f1'] }).state, handle);
        s = drainStack(act(s, 'CAST_SPELL', 'player_2', { cardId: 'b2', targets: ['f2'] }).state, handle);
        expect(smashCount).toBe(1);
        expect(s.counters.health.player_2).toBe(17); // exactly one 3-damage blast
    });

    // Oracle: "Do this only once each turn." When two of your creatures are
    // dealt damage in ONE batch (combat damage — spec §4.1a), the gamma_smash
    // trigger uses coalesceBatch (CR 603.2a) so the simultaneous batch collapses
    // to a single firing; the `activations_gamma` latch caps it across separate
    // batches. Result: exactly ONE gamma smash per turn under a simultaneous
    // batch.
    it('BATCHED once-per-turn: two of your creatures dealt combat damage at once still fires only once', () => {
        // Both attackers are dealt damage in the single combat-damage batch.
        // The `activations_gamma` latch must hold across simultaneous firings.
        let s = makeState({
            activePlayerId: 'player_1', priority: 'player_1', phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('sh', 'sensational_she_hulk'),
                    readyCreature('a1', 'psychic_frog'), readyCreature('a2', 'psychic_frog')],
                player_2: [readyCreature('b1', 'psychic_frog'), readyCreature('b2', 'psychic_frog')],
            },
        });
        s = { ...s, effects: [gammaRow('g', 'sh', 0)] } as MState;
        s = declareAttackers(s, 'player_1', ['a1', 'a2']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        s = declareBlockers(s, 'player_2', [{ blockerId: 'b1', attackerId: 'a1' }, { blockerId: 'b2', attackerId: 'a2' }]).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → combat damage (both attackers hit simultaneously)
        let smashCount = 0;
        s = drainStack(s, (st, pc) => pc.entityId === 'sensational_she_hulk_smash'
            ? (smashCount++, act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } }).state) : null);
        expect(smashCount).toBe(1); // once each turn, even under a simultaneous batch
    });
});
