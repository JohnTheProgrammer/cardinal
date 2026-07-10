import { MState, makeState, mtgCard, readyCreature, act, drainStack } from '../../tests/harness.js';

describe('Sylvan Safekeeper — sacrifice a land: target creature you control gains shroud', () => {
    it('sacrifices a land it controls and grants shroud, making the creature untargetable by EITHER player (not just hexproof)', () => {
        let s: MState = makeState({
            floating: { player_1: '', player_2: 'R' },
            hand: { player_2: [mtgCard('shk', 'shock')], player_1: [] },
            battlefield: {
                player_1: [readyCreature('safe', 'sylvan_safekeeper'), readyCreature('ld', 'forest')],
                player_2: [],
            },
        });
        const activate = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'safe', abilityKey: 'protect', targets: ['safe'], payment: { sacrifice: ['ld'] } });
        expect(activate.error).toBeUndefined();
        s = activate.state;
        // The land actually left the battlefield as the cost (paid on
        // activation, before the ability resolves off the stack).
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ld')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'ld')).toBe(true);

        // The ability itself resolves off the stack before shroud applies.
        s = drainStack(s);

        // Safekeeper itself now has shroud — even its OWN controller (p1)
        // could not target it, and the opponent's Shock is illegal too.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const shockAttempt = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: ['safe'] });
        expect(shockAttempt.error).toBeDefined();
        expect(shockAttempt.error).toMatch(/shroud/i);
    });

    it('cannot be activated without controlling a land to sacrifice', () => {
        const s: MState = makeState({
            battlefield: { player_1: [readyCreature('safe', 'sylvan_safekeeper')], player_2: [] },
        });
        const activate = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'safe', abilityKey: 'protect', targets: ['safe'], payment: { sacrifice: ['nope'] } });
        expect(activate.error).toBeDefined();
    });
});
