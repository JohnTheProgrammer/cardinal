import { MState, mtgCard, makeState, readyCreature, act, drainStack, declareAttackers } from '../../tests/harness.js';

describe('Tamiyo, Inquisitive Student — attack-investigate + third-draw transform', () => {
    it('investigates (creates a Clue) when she attacks', () => {
        let s: MState = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('tam', 'tamiyo_inquisitive_student')], player_2: [] },
        });
        s = { ...s, effects: [{ instanceId: 'inv_tam', sourceInstanceId: 'tam', sourceTemplateId: 'tamiyo_inquisitive_student', kind: 'trigger', key: 'investigate', order: 0 }] } as MState;

        const attack = declareAttackers(s, 'player_1', ['tam']);
        expect(attack.error).toBeUndefined();
        s = drainStack(attack.state);

        const clues = (s.fields.battlefield.player_1 || []).filter(c => c.entityId === 'clue_token');
        expect(clues).toHaveLength(1);
    });

    it('transforms into Tamiyo, Seasoned Scholar (loyalty 2 planeswalker) on the controller\'s third draw this turn — not the first or second', () => {
        let s: MState = makeState({
            floating: { player_1: 'UUU', player_2: '' },
            hand: { player_1: [mtgCard('o1', 'opt'), mtgCard('o2', 'opt'), mtgCard('o3', 'opt')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')], player_2: [] },
            battlefield: { player_1: [readyCreature('tam', 'tamiyo_inquisitive_student')], player_2: [] },
        });
        s = { ...s, effects: [{ instanceId: 'awk_tam', sourceInstanceId: 'tam', sourceTemplateId: 'tamiyo_inquisitive_student', kind: 'trigger', key: 'awakening', order: 0 }] } as MState;

        const castOptAndScryKeep = (state: MState, optId: string) => {
            let t = act(state, 'CAST_SPELL', 'player_1', { cardId: optId }).state;
            t = drainStack(t, (st, pc) => pc.entityId === 'opt_scry'
                ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { toBottom: false } }).state : null);
            return t;
        };

        s = castOptAndScryKeep(s, 'o1'); // draw #1 — Tamiyo stays a creature
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'tam')!.types).toContain('creature');

        s = castOptAndScryKeep(s, 'o2'); // draw #2 — still a creature
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'tam')!.types).toContain('creature');

        s = castOptAndScryKeep(s, 'o3'); // draw #3 — transforms
        s = drainStack(s);

        const tam = s.fields.battlefield.player_1!.find(c => c.id === 'tam');
        expect(tam).toBeDefined();
        expect(tam!.entityId).toBe('tamiyo_seasoned_scholar');
        expect(tam!.types).toContain('planeswalker');
        expect(tam!.counters?.loyalty).toBe(2);
    });
});
