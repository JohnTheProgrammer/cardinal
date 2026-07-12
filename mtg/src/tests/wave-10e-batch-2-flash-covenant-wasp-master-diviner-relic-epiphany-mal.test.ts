// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10e batch 2 (Flash / Covenant / Wasp / Master / Diviner / Relic / Epiphany / Malcolm)', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    function drive(s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState {
        for (let i = 0; i < 60; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc) {
                if (pc.entityId === 'order_triggers') {
                    const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                    s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
                    continue;
                }
                const next = onChoice(s, pc);
                if (next) { s = next; continue; }
            }
            if (s.fields.stack.length > 0) { s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state; continue; }
            break;
        }
        return s;
    }
    const row = (iid: string, src: string, tpl: string, key: string, order: number) =>
        ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: tpl, kind: 'trigger', key, order });

    it('Twilight Diviner (batched): simultaneous graveyard entrants → ONE copy choice, and it copies the CHOSEN entrant, not the first', () => {
        // No pool card reanimates two creatures under one controller in a
        // single batch, so we inject the coalesced state the echo trigger
        // produces: the targetsPending copy ability on the stack plus ONE pick
        // choice offering BOTH entrants (dead1 first). The old per-event
        // trigger could only ever copy the FIRST entrant; choosing the second
        // must now copy the second.
        let s = makeState({
            battlefield: { player_1: [
                readyCreature('div', 'twilight_diviner'),
                readyCreature('dead1', 'psychic_frog'),
                readyCreature('dead2', 'tempest_djinn'),
            ], player_2: [] },
        });
        s = { ...s, fields: { ...s.fields,
            stack: [{ id: 'ability_twilight_diviner_echo_1_x', entityId: 'twilight_diviner_echo', name: 'echo', types: ['ability'],
                counters: { controller: 'player_1', targets: '', source: 'div', targetsPending: true } } as unknown as MtgCardInstance],
            pending_choices: [{ id: 'choice_twilight_diviner_pick_1_x', entityId: 'twilight_diviner_pick', name: 'pick',
                counters: { chooser: 'player_1', candidates: 'dead1,dead2' } } as unknown as MtgCardInstance],
        } } as MState;
        // Exactly ONE copy choice pends (coalesced — not one per entrant).
        expect(s.fields.pending_choices.filter(c => c.entityId === 'twilight_diviner_pick')).toHaveLength(1);
        // Choosing a non-candidate is rejected; choosing the SECOND entrant works.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { copy: 'div' } }).error).toMatch(/not one of/i);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { copy: 'dead2' } }).state;
        s = drainStack(s);
        // The token copies tempest_djinn (dead2), NOT psychic_frog (dead1).
        const tokens = s.fields.battlefield.player_1!.filter(c => c.isToken);
        expect(tokens).toHaveLength(1);
        expect(tokens[0]!.entityId).toBe('tempest_djinn');
    });

    it('Malcolm: combat damage loots with a chorus counter; at four, the discard casts free from the graveyard', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            hand: { player_1: [mtgCard('gift', 'sol_ring')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [onField('mal', 'malcolm_alluring_scoundrel', { tapped: false, summoningSickness: false, damage: 0, chorus: 3 })], player_2: [] },
        });
        s = { ...s, effects: [row('sr', 'mal', 'malcolm_alluring_scoundrel', 'serenade', 0)] } as MState;
        s = declareAttackers(s, 'player_1', ['mal']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        s = declareBlockers(s, 'player_2', []).state; // no blocks
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // damage → serenade
        s = drive(s, (st, pc) => pc.entityId === 'malcolm_alluring_scoundrel_toss'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'gift' } }).state : null);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'mal')!.counters!.chorus).toBe(4);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'gift')).toBe(true);
        // Free cast from the graveyard (chorus hit 4) — at sorcery speed.
        s = passUntil(s, 'main2');
        const free = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gift', method: 'granted' });
        expect(free.error).toBeUndefined();
        s = free.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'gift')).toBe(true);
    });
});
