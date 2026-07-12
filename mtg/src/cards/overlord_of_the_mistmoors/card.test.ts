// Per-card oracle test for Overlord of the Mistmoors. Shared driver + toolkit
// come from the MTG test harness barrel.
import { MState, mtgCard, makeState, readyCreature, act, declareAttackers, drainStack, currentTypes, hasKeyword, calculatePower, calculateToughness } from '../../tests/harness.js';

const swarmRow = (src: string, order = 0) =>
    ({ instanceId: `swarm_${src}_${order}`, sourceInstanceId: src, sourceTemplateId: 'overlord_of_the_mistmoors', kind: 'trigger', key: 'swarm', order });

describe('Overlord of the Mistmoors — enter/attack Insect swarm, impending', () => {
    it('ETB (hard cast): creates two 2/1 white flying Insect tokens', () => {
        let s = makeState({
            floating: { player_1: 'WWWWWWW' }, // {5}{W}{W}
            hand: { player_1: [mtgCard('mm', 'overlord_of_the_mistmoors')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mm' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → ETB swarm on stack
        s = drainStack(s);
        const bugs = s.fields.battlefield.player_1!.filter(c => c.entityId === 'insect_flying_token');
        expect(bugs).toHaveLength(2);
        expect(new Set(bugs.map(b => b.id)).size).toBe(2); // distinct ids
        bugs.forEach(b => {
            expect(calculatePower(s, b)).toBe(2);
            expect(calculateToughness(s, b)).toBe(1);
            expect(hasKeyword(s, b, 'flying')).toBe(true);
        });
    });

    it('attack trigger: attacking makes two more Insects', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('mm', 'overlord_of_the_mistmoors')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), swarmRow('mm')] } as MState;
        s = declareAttackers(s, 'player_1', ['mm']).state;
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'insect_flying_token')).toHaveLength(2);
    });

    it('the swarm trigger fires only when Mistmoors itself attacks', () => {
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'combat_attackers', priority: 'player_2',
            battlefield: { player_1: [readyCreature('mm', 'overlord_of_the_mistmoors')], player_2: [readyCreature('att', 'hired_claw')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), swarmRow('mm')] } as MState;
        s = drainStack(declareAttackers(s, 'player_2', ['att']).state);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'insect_flying_token')).toBe(false);
    });

    it('BATCHED: two Mistmoors attacking mint FOUR distinct Insects off one event (mint-uniq)', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('m1', 'overlord_of_the_mistmoors'), readyCreature('m2', 'overlord_of_the_mistmoors')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), swarmRow('m1', 0), swarmRow('m2', 1)] } as MState;
        s = declareAttackers(s, 'player_1', ['m1', 'm2']).state;
        s = drainStack(s);
        const bugs = s.fields.battlefield.player_1!.filter(c => c.entityId === 'insect_flying_token');
        expect(bugs).toHaveLength(4); // 2 + 2
        expect(new Set(bugs.map(b => b.id)).size).toBe(4); // all distinct — no id collision
    });

    it('impending: cast for {2}{W}{W} enters with four time counters and is NOT a creature; tick removes one', () => {
        let s = makeState({
            floating: { player_1: 'WWWW' }, // {2}{W}{W}
            hand: { player_1: [mtgCard('mm', 'overlord_of_the_mistmoors')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mm', method: 'impending' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → enters + impend sets time=4, swarm fires
        s = drainStack(s);
        const mm = s.fields.battlefield.player_1!.find(c => c.id === 'mm')!;
        expect(mm.counters!.time).toBe(4);
        expect(currentTypes(s, mm)).not.toContain('creature'); // not a creature while impending
        expect(currentTypes(s, mm)).toContain('enchantment');
        // Even entering as a non-creature (impending), the ETB swarm still fires.
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'insect_flying_token')).toHaveLength(2);
    });

    it('tick on the controller\'s end step: last counter removed makes it a creature', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'main1',
            battlefield: { player_1: [{ ...readyCreature('mm', 'overlord_of_the_mistmoors'), counters: { tapped: false, summoningSickness: false, damage: 0, time: 1, method: 'impending' } }], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []),
            { instanceId: 'tick_mm', sourceInstanceId: 'mm', sourceTemplateId: 'overlord_of_the_mistmoors', kind: 'trigger', key: 'tick', order: 0 },
            { instanceId: 'impending_shell_mm', sourceInstanceId: 'mm', sourceTemplateId: 'overlord_of_the_mistmoors', kind: 'modifier', key: 'impending_shell', order: 0, targetId: 'mm' },
        ] } as MState;
        expect(currentTypes(s, s.fields.battlefield.player_1!.find(c => c.id === 'mm')!)).not.toContain('creature');
        for (let i = 0; i < 40; i++) {
            if (s.turnState.phaseId === 'end' && s.turnState.activePlayerId === 'player_1') break;
            const pc = s.fields.pending_choices[0];
            if (pc?.entityId === 'declare_attackers') { s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { attackerIds: [] } }).state; continue; }
            if (pc?.entityId === 'declare_blockers') { s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { blocks: [] } }).state; continue; }
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error);
            s = r.state;
        }
        s = drainStack(s);
        const mm = s.fields.battlefield.player_1!.find(c => c.id === 'mm')!;
        expect(mm.counters!.time).toBe(0);
        expect(currentTypes(s, mm)).toContain('creature');
    });
});
