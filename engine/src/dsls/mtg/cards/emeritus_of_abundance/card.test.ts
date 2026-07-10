// Per-card oracle test for Emeritus of Abundance — co-located with card.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Emeritus of Abundance', () => {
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
    const mkLands = (n: number) => Array.from({ length: n }, (_, i) => onField(`L${i}`, 'forest'));

    it('has vigilance and enters prepared through the real cast path', () => {
        let s = makeState({
            floating: { player_1: 'GGG', player_2: '' }, // {2}{G}
            hand: { player_1: [mtgCard('abu', 'emeritus_of_abundance')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'abu' });
        expect(cast.error).toBeUndefined();
        s = drive(cast.state, () => null);
        expect(bf(s, 'abu')!.counters!.prepared).toBe(true);
        expect(hasKeyword(s, bf(s, 'abu')!, 'vigilance')).toBe(true);
    });

    it('cultivate: attacking with eight lands re-prepares; seven lands does NOT', () => {
        const run = (n: number) => {
            let s = makeState({
                phaseId: 'combat_attackers',
                battlefield: { player_1: [onField('abu', 'emeritus_of_abundance', { tapped: false, summoningSickness: false, damage: 0, prepared: false }), ...mkLands(n)], player_2: [] },
            });
            s = { ...s, effects: [trigRow('cultivate_abu', 'abu', 'emeritus_of_abundance', 'cultivate')] } as MState;
            const d = declareAttackers(s, 'player_1', ['abu']);
            expect(d.error).toBeUndefined();
            return drive(d.state, () => null);
        };
        expect(bf(run(8), 'abu')!.counters!.prepared).toBe(true);
        expect(bf(run(7), 'abu')!.counters!.prepared).toBeFalsy();
    });

    it('BATCHED cultivate: two Emeritus attacking on one DECLARE_ATTACKERS both re-prepare (8 lands)', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [
                onField('a1', 'emeritus_of_abundance', { tapped: false, summoningSickness: false, damage: 0, prepared: false }),
                onField('a2', 'emeritus_of_abundance', { tapped: false, summoningSickness: false, damage: 0, prepared: false }),
                ...mkLands(8),
            ], player_2: [] },
        });
        s = { ...s, effects: [
            trigRow('cultivate_a1', 'a1', 'emeritus_of_abundance', 'cultivate'),
            trigRow('cultivate_a2', 'a2', 'emeritus_of_abundance', 'cultivate'),
        ] } as MState;
        const d = declareAttackers(s, 'player_1', ['a1', 'a2']);
        expect(d.error).toBeUndefined();
        s = drive(d.state, () => null);
        expect(bf(s, 'a1')!.counters!.prepared).toBe(true);
        expect(bf(s, 'a2')!.counters!.prepared).toBe(true);
    });

    it('back face Regrowth: a prepared copy returns a target card from your graveyard and unprepares', () => {
        let s = makeState({
            floating: { player_1: 'GG', player_2: '' }, // {1}{G}
            graveyard: { player_1: [mtgCard('gone', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [onField('abu', 'emeritus_of_abundance', { tapped: false, summoningSickness: false, damage: 0, prepared: true })], player_2: [] },
        });
        const cast = act(s, 'CAST_PREPARED_SPELL', 'player_1', { sourceId: 'abu', targets: ['gone'] });
        expect(cast.error).toBeUndefined();
        s = drive(cast.state, () => null);
        expect(handIds(s, 'player_1')).toContain('gone');
        expect(s.fields.graveyard.player_1 ?? []).toHaveLength(0);
        expect(bf(s, 'abu')!.counters!.prepared).toBe(false);
    });

    it('back face Regrowth: a foreign-graveyard target is illegal', () => {
        const s = makeState({
            floating: { player_1: 'GG', player_2: '' },
            graveyard: { player_1: [], player_2: [mtgCard('foreign', 'lightning_bolt')] },
            battlefield: { player_1: [onField('abu', 'emeritus_of_abundance', { tapped: false, summoningSickness: false, damage: 0, prepared: true })], player_2: [] },
        });
        expect(act(s, 'CAST_PREPARED_SPELL', 'player_1', { sourceId: 'abu', targets: ['foreign'] }).error)
            .toMatch(/your graveyard/i);
    });
});
