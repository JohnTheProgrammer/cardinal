// Per-card oracle test for Emeritus of Ideation — co-located with card.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Emeritus of Ideation', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    const trigRow = (iid: string, src: string, tpl: string, key: string) =>
        ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: tpl, key, kind: 'trigger', order: 0 });
    function drive(s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState {
        for (let i = 0; i < 40; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc && pc.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
                if (r.error) throw new Error(r.error); s = r.state; continue;
            }
            if (pc) { const n = onChoice(s, pc); if (n) { s = n; continue; } }
            if (s.fields.stack.length > 0) {
                const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
                if (r.error) throw new Error(r.error); s = r.state; continue;
            }
            break;
        }
        return s;
    }
    const bf = (s: MState, id: string) => s.fields.battlefield.player_1!.find(c => c.id === id);
    const gy = (n: number, from = 0) => Array.from({ length: n }, (_, i) => mtgCard(`g${from + i}`, 'island'));

    it('enters prepared with flying (ward {2} printed)', () => {
        let s = makeState({
            floating: { player_1: 'UUUUU', player_2: '' }, // {3}{U}{U}
            hand: { player_1: [mtgCard('ide', 'emeritus_of_ideation')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ide' });
        expect(cast.error).toBeUndefined();
        s = drive(cast.state, () => null);
        expect(bf(s, 'ide')!.counters!.prepared).toBe(true);
        expect(hasKeyword(s, bf(s, 'ide')!, 'flying')).toBe(true);
        expect(mtgDsl.cards!['emeritus_of_ideation']!.ward).toBe(2);
    });

    it('study: attacking MAY exile eight from the graveyard to re-prepare (accept arm)', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            graveyard: { player_1: gy(8), player_2: [] },
            battlefield: { player_1: [onField('ide', 'emeritus_of_ideation', { tapped: false, summoningSickness: false, damage: 0, prepared: false })], player_2: [] },
        });
        s = { ...s, effects: [trigRow('study_ide', 'ide', 'emeritus_of_ideation', 'study')] } as MState;
        const d = declareAttackers(s, 'player_1', ['ide']);
        expect(d.error).toBeUndefined();
        s = drive(d.state, (st, pc) => pc.entityId === 'emeritus_of_ideation_reprepare'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { exile: true } }).state : null);
        expect(s.fields.graveyard.player_1 ?? []).toHaveLength(0);
        expect(s.fields.exile.player_1!).toHaveLength(8);
        expect(bf(s, 'ide')!.counters!.prepared).toBe(true);
    });

    it('study: DECLINING leaves the graveyard intact and does not prepare', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            graveyard: { player_1: gy(8), player_2: [] },
            battlefield: { player_1: [onField('ide', 'emeritus_of_ideation', { tapped: false, summoningSickness: false, damage: 0, prepared: false })], player_2: [] },
        });
        s = { ...s, effects: [trigRow('study_ide', 'ide', 'emeritus_of_ideation', 'study')] } as MState;
        const d = declareAttackers(s, 'player_1', ['ide']);
        expect(d.error).toBeUndefined();
        s = drive(d.state, (st, pc) => pc.entityId === 'emeritus_of_ideation_reprepare'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { exile: false } }).state : null);
        expect(s.fields.graveyard.player_1!).toHaveLength(8);
        expect(bf(s, 'ide')!.counters!.prepared).toBeFalsy();
    });

    it('study: with fewer than eight cards in the graveyard, no choice is posted', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            graveyard: { player_1: gy(7), player_2: [] },
            battlefield: { player_1: [onField('ide', 'emeritus_of_ideation', { tapped: false, summoningSickness: false, damage: 0, prepared: false })], player_2: [] },
        });
        s = { ...s, effects: [trigRow('study_ide', 'ide', 'emeritus_of_ideation', 'study')] } as MState;
        const d = declareAttackers(s, 'player_1', ['ide']);
        expect(d.error).toBeUndefined();
        s = drive(d.state, () => { throw new Error('reprepare choice posted with only 7 in graveyard'); });
        expect(s.fields.pending_choices.some(c => c.entityId === 'emeritus_of_ideation_reprepare')).toBe(false);
    });

    it('BATCHED study: two Ideations attacking each exile eight and re-prepare (16 exiled)', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            graveyard: { player_1: gy(16), player_2: [] },
            battlefield: { player_1: [
                onField('i1', 'emeritus_of_ideation', { tapped: false, summoningSickness: false, damage: 0, prepared: false }),
                onField('i2', 'emeritus_of_ideation', { tapped: false, summoningSickness: false, damage: 0, prepared: false }),
            ], player_2: [] },
        });
        s = { ...s, effects: [
            trigRow('study_i1', 'i1', 'emeritus_of_ideation', 'study'),
            trigRow('study_i2', 'i2', 'emeritus_of_ideation', 'study'),
        ] } as MState;
        const d = declareAttackers(s, 'player_1', ['i1', 'i2']);
        expect(d.error).toBeUndefined();
        s = drive(d.state, (st, pc) => pc.entityId === 'emeritus_of_ideation_reprepare'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { exile: true } }).state : null);
        expect(s.fields.exile.player_1!).toHaveLength(16);
        expect(bf(s, 'i1')!.counters!.prepared).toBe(true);
        expect(bf(s, 'i2')!.counters!.prepared).toBe(true);
    });

    it('back face Ancestral Recall: a prepared copy draws the target player three cards and unprepares', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')], player_2: [] },
            battlefield: { player_1: [onField('ide', 'emeritus_of_ideation', { tapped: false, summoningSickness: false, damage: 0, prepared: true })], player_2: [] },
        });
        const cast = act(s, 'CAST_PREPARED_SPELL', 'player_1', { sourceId: 'ide', targets: ['player_1'] });
        expect(cast.error).toBeUndefined();
        s = drive(cast.state, () => null);
        expect(handIds(s, 'player_1')).toEqual(expect.arrayContaining(['d1', 'd2', 'd3']));
        expect(bf(s, 'ide')!.counters!.prepared).toBe(false);
    });
});
