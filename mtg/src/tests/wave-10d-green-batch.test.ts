// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10d green batch', () => {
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

    it('Scythecat Cub: first landfall resolution +1 counter, second DOUBLES instead', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('ld', 'forest')], player_2: [] },
            deck: { player_1: [mtgCard('f2', 'forest')], player_2: [] },
            battlefield: { player_1: [
                onField('cat', 'scythecat_cub', { tapped: false, summoningSickness: false, damage: 0, plus1: 2 }),
                onField('pv', 'prismatic_vista'),
            ], player_2: [] },
        });
        s = { ...s, effects: [row('lf', 'cat', 'scythecat_cub', 'landfall', 0)] } as MState;
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'ld' }).state; // landfall #1
        const answer = (st: MState, pc: MtgCardInstance): MState | null => {
            if (pc.entityId === 'scythecat_cub_aim') return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'cat' } }).state;
            if (pc.entityId === 'fetch_land_search') return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'f2' } }).state;
            return null;
        };
        s = drive(s, answer);
        const cat = () => s.fields.battlefield.player_1!.find(c => c.id === 'cat')!;
        expect(cat().counters!.plus1).toBe(3); // 2 + 1
        // Second land via the fetch → second resolution this turn → double.
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'pv', abilityKey: 'fetch', targets: [], payment: {} });
        expect(res.error).toBeUndefined();
        s = drive(res.state, answer);
        expect(cat().counters!.plus1).toBe(6); // 3 doubled — NOT 4
    });

    it('Malevolent Rumble: dig 4 for a permanent, rest binned, Spawn created', () => {
        let s = makeState({
            floating: { player_1: 'GG', player_2: '' },
            hand: { player_1: [mtgCard('mr', 'malevolent_rumble')], player_2: [] },
            deck: { player_1: [mtgCard('i1', 'lightning_bolt'), mtgCard('c1', 'basking_rootwalla'), mtgCard('i2', 'lightning_bolt'), mtgCard('i3', 'lightning_bolt'), mtgCard('deep', 'forest')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mr' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drive(s, (st, pc) => pc.entityId === 'dig_bin'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'c1' } }).state : null);
        expect(handIds(s, 'player_1')).toEqual(['c1']);
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['i1', 'i2', 'i3', 'mr']); // binned + the spell itself
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['deep']); // untouched fifth
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'eldrazi_spawn_token')).toBe(true);
    });
});
