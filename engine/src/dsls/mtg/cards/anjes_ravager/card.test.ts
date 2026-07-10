import { MState, mtgCard, makeState, readyCreature, act, declareAttackers, drainStack } from '../../tests/harness.js';

describe("Anje's Ravager — must-attack, discard-then-draw-3 on attack, madness", () => {
    const row = (iid: string, src: string, tpl: string, key: string) =>
        ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: tpl, kind: 'trigger', key, order: 0 });

    it('attacking discards the whole hand, then draws three', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            hand: { player_1: [mtgCard('h1', 'island'), mtgCard('h2', 'island')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'mountain'), mtgCard('d2', 'mountain'), mtgCard('d3', 'mountain')], player_2: [] },
            battlefield: { player_1: [readyCreature('ravager', 'anjes_ravager')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), row('rav_t', 'ravager', 'anjes_ravager', 'rampage')] } as MState;
        const res = declareAttackers(s, 'player_1', ['ravager']);
        expect(res.error).toBeUndefined();
        s = res.state;
        s = drainStack(s); // the attack trigger resolves off the stack (CR 603.3)
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['h1', 'h2']);
        expect(s.fields.hand.player_1!.map(c => c.id).sort()).toEqual(['d1', 'd2', 'd3']);
    });

    it('must attack each combat if able — declaring nothing is illegal while it can attack', () => {
        const s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('ravager', 'anjes_ravager')], player_2: [] },
        });
        expect(declareAttackers(s, 'player_1', []).error).toMatch(/must be declared/i);
    });

    it('a discarded Ravager detours through exile and casts for its madness cost {1}{R}', () => {
        let s = makeState({
            floating: { player_1: 'CCBR', player_2: '' }, // {1}{B} for Bitter Triumph + {1}{R} madness
            hand: { player_1: [mtgCard('bt', 'bitter_triumph'), mtgCard('ravager', 'anjes_ravager')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('sailor', 'spectral_sailor')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bt', targets: ['sailor'], method: 'discard', payment: { discard: ['ravager'] } }).state;
        expect(s.fields.exile.player_1!.map(c => c.id)).toContain('ravager'); // exiled, not graveyard
        expect(s.fields.pending_choices[0]!.entityId).toBe('madness_window');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cast: { cardId: 'ravager', method: 'madness' } } }).state;
        expect(s.fields.stack.map(c => c.id)).toContain('ravager'); // cast as the window resolved
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ravager resolves
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toContain('ravager');
    });
});
