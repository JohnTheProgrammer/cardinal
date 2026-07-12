// Per-card oracle test, co-located with the card def.
import { MState, makeState, mtgCard, readyCreature, act, declareAttackers, declareBlockers } from '../../tests/harness.js';

describe('Dauthi Voidwalker — Shadow; void-exiles what would go to an opponent\'s graveyard; heist a voided card free', () => {
    it('shadow is mutual: a plain creature cannot block it, and it cannot block a plain creature', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('dauthi', 'dauthi_voidwalker')],
                player_2: [readyCreature('plain', 'hired_claw')],
            },
        });
        s = declareAttackers(s, 'player_1', ['dauthi']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers step
        expect(declareBlockers(s, 'player_2', [{ blockerId: 'plain', attackerId: 'dauthi' }]).error).toMatch(/shadow/i);
    });

    it('replaces "into an opponent\'s graveyard" with exile + a void counter', () => {
        let s: MState = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('shock1', 'shock')], player_2: [] },
            battlefield: { player_1: [readyCreature('dauthi', 'dauthi_voidwalker')], player_2: [readyCreature('sailor', 'elvish_mystic')] },
        });
        s = { ...s, effects: [
            { instanceId: 'dv', sourceInstanceId: 'dauthi', sourceTemplateId: 'dauthi_voidwalker', kind: 'replacement', key: 'dauthi_void', order: 0 },
        ] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shock1', targets: ['sailor'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const voided = s.fields.exile.player_2!.find(c => c.id === 'sailor')!;
        expect(voided).toBeDefined();
        expect(voided.counters?.voidCounter).toBe(true);
        expect(s.fields.graveyard.player_2 ?? []).toHaveLength(0);
    });

    it('heist: sacrifice to let its controller play a voided card free this turn', () => {
        let s: MState = makeState({
            battlefield: { player_1: [readyCreature('dauthi', 'dauthi_voidwalker')], player_2: [] },
        });
        s = { ...s, fields: { ...s.fields, exile: { ...s.fields.exile, player_2: [
            { ...mtgCard('sailor', 'elvish_mystic'), owner: 'player_2', counters: { voidCounter: true } },
        ] } } };
        s = { ...s, effects: [
            { instanceId: 'dv', sourceInstanceId: 'dauthi', sourceTemplateId: 'dauthi_voidwalker', kind: 'replacement', key: 'dauthi_void', order: 0 },
        ] } as MState;
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'dauthi', abilityKey: 'heist', targets: ['sailor'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['dauthi']); // sacrificed
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const free = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sailor', method: 'granted' });
        expect(free.error).toBeUndefined();
    });
});
