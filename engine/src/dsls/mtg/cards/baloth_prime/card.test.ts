// Per-card oracle test, co-located with the card def.
// Oracle: "This creature enters tapped with six stun counters on it. (If a
// permanent with a stun counter would become untapped, remove one from it
// instead.) Whenever you sacrifice a land, create a tapped 4/4 green Beast
// creature token and untap this creature. {4}, Sacrifice a land: You gain 2 life."
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

const withCounters = (c: MtgCardInstance, extra: Record<string, unknown>) =>
    ({ ...c, counters: { tapped: false, summoningSickness: false, damage: 0, ...extra } }) as MtgCardInstance;
const stampede = (id: string, order: number) =>
    ({ instanceId: `st_${id}`, sourceInstanceId: id, sourceTemplateId: 'baloth_prime', kind: 'trigger', key: 'stampede', order });

describe('Baloth Prime', () => {
    it('enters tapped with six stun counters', () => {
        let s = makeState({ floating: { player_1: 'CCCG', player_2: '' }, // {3}{G}
            hand: { player_1: [mtgCard('bal', 'baloth_prime')], player_2: [] } });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bal' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const bal = s.fields.battlefield.player_1!.find(c => c.id === 'bal')!;
        expect(bal.counters!.tapped).toBe(true);
        expect(bal.counters!.stun).toBe(6);
    });

    it('the untap step is replaced while stunned: it stays tapped and peels a stun, then untaps once stun is gone', () => {
        const deck = () => Array.from({ length: 8 }, (_, i) => mtgCard(`d${i}`, 'island'));
        let s = makeState({ phaseId: 'main1', activePlayerId: 'player_1',
            battlefield: { player_1: [withCounters(mtgCard('bal', 'baloth_prime'), { tapped: true, stun: 1 })], player_2: [] },
            deck: { player_1: deck(), player_2: deck() } });
        s = passUntil(s, 'main1', 'player_2');
        s = passUntil(s, 'main1', 'player_1'); // p1's untap: stun 1 → 0, still tapped
        let bal = s.fields.battlefield.player_1!.find(c => c.id === 'bal')!;
        expect(bal.counters!.stun).toBe(0);
        expect(bal.counters!.tapped).toBe(true);
        s = passUntil(s, 'main1', 'player_2');
        s = passUntil(s, 'main1', 'player_1'); // next untap: no stun left → really untaps
        bal = s.fields.battlefield.player_1!.find(c => c.id === 'bal')!;
        expect(bal.counters!.tapped).toBe(false);
    });

    it('{4}, Sacrifice a land: gain 2 life (and the land is gone)', () => {
        let s = makeState({ floating: { player_1: 'CCCC', player_2: '' }, // {4}
            battlefield: { player_1: [
                withCounters(mtgCard('bal', 'baloth_prime'), { tapped: true, stun: 3 }),
                withCounters(mtgCard('ld', 'forest'), {}),
            ], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), stampede('bal', 0)] } as MState;
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'bal', abilityKey: 'forage', targets: [], payment: { sacrifice: ['ld'] } });
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        expect(s.counters.health.player_1).toBe(22);                                  // gained 2
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ld')).toBe(false);   // land sacrificed
    });

    it('sacrificing a land triggers a tapped 4/4 Beast token and untaps Baloth (peeling a stun)', () => {
        let s = makeState({ floating: { player_1: 'CCCC', player_2: '' },
            battlefield: { player_1: [
                withCounters(mtgCard('bal', 'baloth_prime'), { tapped: true, stun: 3 }),
                withCounters(mtgCard('ld', 'forest'), {}),
            ], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), stampede('bal', 0)] } as MState;
        s = drainStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'bal', abilityKey: 'forage', targets: [], payment: { sacrifice: ['ld'] } }).state);
        const beast = s.fields.battlefield.player_1!.find(c => c.entityId === 'beast_token_44');
        expect(beast).toBeDefined();
        expect(beast!.counters!.tapped).toBe(true);                 // tapped token
        expect(calculatePower(s, beast!)).toBe(4);
        expect(calculateToughness(s, beast!)).toBe(4);
        const bal = s.fields.battlefield.player_1!.find(c => c.id === 'bal')!;
        expect(bal.counters!.stun).toBe(2);                         // untap peeled a stun (3 → 2)
        expect(bal.counters!.tapped).toBe(true);                    // still tapped (stun remained)
    });

    it('BATCHED: two Baloths both see one land sacrifice → two tapped Beasts, each Baloth peels a stun', () => {
        // Two stampede triggers on the SAME sacrifice event (two sources, one
        // event). The token ids must not collide (index-disambiguated) and each
        // Baloth untaps independently.
        let s = makeState({ floating: { player_1: 'CCCC', player_2: '' },
            battlefield: { player_1: [
                withCounters(mtgCard('bal1', 'baloth_prime'), { tapped: true, stun: 3 }),
                withCounters(mtgCard('bal2', 'baloth_prime'), { tapped: true, stun: 5 }),
                withCounters(mtgCard('ld', 'forest'), {}),
            ], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), stampede('bal1', 0), stampede('bal2', 1)] } as MState;
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'bal1', abilityKey: 'forage', targets: [], payment: { sacrifice: ['ld'] } });
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        const beasts = s.fields.battlefield.player_1!.filter(c => c.entityId === 'beast_token_44');
        expect(beasts).toHaveLength(2);                                              // one token per Baloth, no collision
        expect(beasts.every(b => b.counters!.tapped === true)).toBe(true);
        expect(new Set(beasts.map(b => b.id)).size).toBe(2);                         // distinct ids
        const bal1 = s.fields.battlefield.player_1!.find(c => c.id === 'bal1')!;
        const bal2 = s.fields.battlefield.player_1!.find(c => c.id === 'bal2')!;
        expect(bal1.counters!.stun).toBe(2); // 3 → 2
        expect(bal2.counters!.stun).toBe(4); // 5 → 4
    });
});
