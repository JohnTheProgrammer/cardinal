// Per-card oracle test for Manifold Mouse:
//   Offspring {2}.
//   At the beginning of combat on your turn, target Mouse you control gains your
//   choice of double strike or trample until end of turn.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, passUntil, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

const combatRow = (iid: string, src: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'manifold_mouse', key: 'combat_mode', kind: 'trigger', order: 0 });
const mouse = (id: string): MtgCardInstance =>
    ({ ...mtgCard(id, 'manifold_mouse'), counters: { source: id, tapped: false, summoningSickness: false, damage: 0 } });

// Advance to combat_start and resolve the combat_mode trigger, answering the
// pending choice with `answer` (or leaving it if answer is null).
const toCombatChoice = (s: MState): MState => {
    const adv = passUntil(s, 'combat_start', 'player_1');
    return drainStack(adv);
};
const answerMode = (s: MState, mode: 'doubleStrike' | 'trample', target: string) => {
    const pc = s.fields.pending_choices.find(c => c.entityId!.includes('combat_mode'))!;
    return act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { mode, target } });
};

describe('Manifold Mouse', () => {
    it('begin-combat: grants double strike to a target Mouse until end of turn', () => {
        let s = makeState({
            phaseId: 'main1',
            battlefield: { player_1: [mouse('mm'), readyCreature('friend', 'manifold_mouse')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), combatRow('combat_mm', 'mm')] } as MState;
        s = toCombatChoice(s);
        expect(s.fields.pending_choices.some(c => c.entityId!.includes('combat_mode'))).toBe(true);
        s = drainStack(answerMode(s, 'doubleStrike', 'friend').state);
        const friend = s.fields.battlefield.player_1!.find(c => c.id === 'friend')!;
        expect(hasKeyword(s, friend, 'doubleStrike')).toBe(true);
    });

    it('begin-combat: trample mode grants trample', () => {
        let s = makeState({
            phaseId: 'main1',
            battlefield: { player_1: [mouse('mm')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), combatRow('combat_mm', 'mm')] } as MState;
        s = toCombatChoice(s);
        s = drainStack(answerMode(s, 'trample', 'mm').state); // target itself (a Mouse)
        const mm = s.fields.battlefield.player_1!.find(c => c.id === 'mm')!;
        expect(hasKeyword(s, mm, 'trample')).toBe(true);
    });

    it('rejects a non-Mouse target', () => {
        let s = makeState({
            phaseId: 'main1',
            battlefield: { player_1: [mouse('mm'), readyCreature('bear', 'grizzly_bears')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), combatRow('combat_mm', 'mm')] } as MState;
        s = toCombatChoice(s);
        const res = answerMode(s, 'trample', 'bear'); // bear is not a Mouse
        expect(res.error).toBeDefined();
    });

    it('does NOT trigger on the opponent\'s combat', () => {
        let s = makeState({
            activePlayerId: 'player_2',
            phaseId: 'upkeep',
            deck: { player_1: [], player_2: [mtgCard('pd', 'mountain')] }, // draw step needs a card
            battlefield: { player_1: [mouse('mm')], player_2: [readyCreature('foe', 'grizzly_bears')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), combatRow('combat_mm', 'mm')] } as MState;
        s = drainStack(passUntil(s, 'combat_start', 'player_2'));
        expect(s.fields.pending_choices.some(c => c.entityId!.includes('combat_mode'))).toBe(false);
    });

    it('BATCHED: two Manifold Mice fire two combat_mode triggers on one begin-combat event', () => {
        let s = makeState({
            phaseId: 'main1',
            battlefield: { player_1: [mouse('mm1'), mouse('mm2')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), combatRow('combat_mm1', 'mm1'), combatRow('combat_mm2', 'mm2')] } as MState;
        s = passUntil(s, 'combat_start', 'player_1');

        let grants = 0;
        s = drainStack(s, (st, pc) => {
            if (pc.entityId!.includes('combat_mode')) {
                grants++;
                // Each grants double strike to mm1 (a valid Mouse target).
                return act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { mode: 'doubleStrike', target: 'mm1' } }).state;
            }
            return null;
        });
        expect(grants).toBe(2); // both fired independently (no id clobber)
        const mm1 = s.fields.battlefield.player_1!.find(c => c.id === 'mm1')!;
        expect(hasKeyword(s, mm1, 'doubleStrike')).toBe(true);
    });

    it('Offspring: casting with the {2} option mints a 1/1 token copy', () => {
        let s = makeState({
            floating: { player_1: 'CCCR', player_2: '' }, // 1R + {2} offspring = CCCR
            hand: { player_1: [mtgCard('mm', 'manifold_mouse')], player_2: [] },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mm', options: ['offspring'] });
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        const mice = s.fields.battlefield.player_1!.filter(c => c.entityId === 'manifold_mouse');
        expect(mice.length).toBe(2); // the mouse + its 1/1 token copy
        const token = mice.find(c => c.isToken);
        expect(token).toBeDefined();
        expect(token!.power).toBe(1);
        expect(token!.toughness).toBe(1);
    });
});
