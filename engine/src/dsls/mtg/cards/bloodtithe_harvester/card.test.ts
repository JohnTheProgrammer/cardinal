// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

// Bloodtithe Harvester —
//  • When it enters, create a Blood token.
//  • {T}, Sacrifice this creature: Target creature gets -X/-X until end of
//    turn, X = twice the number of Blood tokens you control. Sorcery speed.
describe('Bloodtithe Harvester — ETB Blood + sorcery-speed sacrifice wither', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

    it('entering creates exactly one Blood token', () => {
        let s = makeState({
            floating: { player_1: 'BR', player_2: '' },
            hand: { player_1: [mtgCard('har', 'bloodtithe_harvester')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'har' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → ETB trigger onto the stack
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'blood_token')).toHaveLength(1);
    });

    it('sacrifice with two Blood tokens gives the target -4/-4 (X = 2 × 2)', () => {
        let s = makeState({
            battlefield: { player_1: [
                onField('har', 'bloodtithe_harvester'),
                onField('b1', 'blood_token', { tapped: false }), onField('b2', 'blood_token', { tapped: false }),
            ], player_2: [readyCreature('vic', 'sheoldred')] },
        });
        const victim = () => s.fields.battlefield.player_2!.find(c => c.id === 'vic')!;
        const baseP = calculatePower(s, victim()), baseT = calculateToughness(s, victim());
        const a = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'har', abilityKey: 'exsanguinate', targets: ['vic'], payment: {} });
        expect(a.error).toBeUndefined();
        s = a.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'har')).toBe(true); // sacrificed as cost
        expect(calculatePower(s, victim())).toBe(baseP - 4);
        expect(calculateToughness(s, victim())).toBe(baseT - 4);
    });

    it('with zero Blood tokens X = 0 — a legal but no-op activation', () => {
        let s = makeState({
            battlefield: { player_1: [onField('har', 'bloodtithe_harvester')], player_2: [readyCreature('vic', 'grizzly_bears')] },
        });
        const victim = () => s.fields.battlefield.player_2!.find(c => c.id === 'vic')!;
        const baseT = calculateToughness(s, victim());
        const a = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'har', abilityKey: 'exsanguinate', targets: ['vic'], payment: {} });
        expect(a.error).toBeUndefined();
        s = a.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'har')).toBe(true); // still sacrificed
        expect(calculateToughness(s, victim())).toBe(baseT); // no -0/-0 modifier registered
    });

    it('"Activate only as a sorcery" — barred on the opponent\'s turn and with a non-empty stack', () => {
        // Opponent's turn: not sorcery-speed.
        let opp = makeState({
            activePlayerId: 'player_2', priority: 'player_1',
            battlefield: { player_1: [onField('har', 'bloodtithe_harvester'), onField('b1', 'blood_token', { tapped: false })],
                          player_2: [readyCreature('vic', 'grizzly_bears')] },
        });
        expect(act(opp, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'har', abilityKey: 'exsanguinate', targets: ['vic'], payment: {} }).error)
            .toMatch(/sorcery/i);
        // Own turn but a spell on the stack: still barred.
        let busy = makeState({
            battlefield: { player_1: [onField('har', 'bloodtithe_harvester'), onField('b1', 'blood_token', { tapped: false })],
                          player_2: [readyCreature('vic', 'grizzly_bears')] },
            stack: [mtgCard('sp', 'shock')],
        });
        expect(act(busy, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'har', abilityKey: 'exsanguinate', targets: ['vic'], payment: {} }).error)
            .toMatch(/sorcery/i);
    });

    it('BATCHED-style: two Harvesters each mint a Blood token with distinct ids (sibling-mint safety)', () => {
        // The Blood-token minter passes its trigger `index` to mintCreatureTokens
        // as the collision disambiguator; the true one-settle-batch sibling
        // collision is locked centrally by token-mint-spine-sibling-collision.
        // Here we drive both Harvesters' ETBs through the real cast path and
        // assert both Blood tokens coexist with DISTINCT ids (no clobber).
        let s = makeState({
            floating: { player_1: 'BRBR', player_2: '' },
            hand: { player_1: [mtgCard('h1', 'bloodtithe_harvester'), mtgCard('h2', 'bloodtithe_harvester')], player_2: [] },
        });
        const resolve = (st: MState, cardId: string): MState => {
            const cast = act(st, 'CAST_SPELL', 'player_1', { cardId });
            expect(cast.error).toBeUndefined();
            st = cast.state;
            st = act(st, 'EXCHANGE_PRIORITY', 'player_1').state;
            st = act(st, 'EXCHANGE_PRIORITY', 'player_2').state;
            return drainStack(st);
        };
        s = resolve(s, 'h1');
        s = resolve(s, 'h2');
        const bloods = s.fields.battlefield.player_1!.filter(c => c.entityId === 'blood_token');
        expect(bloods).toHaveLength(2);
        expect(new Set(bloods.map(c => c.id)).size).toBe(2); // distinct ids — no collision
    });
});
