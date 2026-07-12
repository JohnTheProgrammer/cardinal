// Per-card oracle test for Emeritus of Truce — co-located with card.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Emeritus of Truce', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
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
    const answerInkling = (player: string) => (st: MState, pc: MtgCardInstance) =>
        pc.entityId === 'emeritus_of_truce_inkling'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { player } }).state : null;

    it('ETB: gives the chosen player an Inkling; becomes prepared when an opponent has more creatures', () => {
        let s = makeState({
            floating: { player_1: 'WWW', player_2: '' }, // {1}{W}{W}
            hand: { player_1: [mtgCard('tru', 'emeritus_of_truce')], player_2: [] },
            battlefield: { player_1: [], player_2: [onField('a', 'llanowar_elves'), onField('b', 'llanowar_elves'), onField('c', 'llanowar_elves')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tru' });
        expect(cast.error).toBeUndefined();
        s = drive(cast.state, answerInkling('player_1'));
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'inkling_token')).toBe(true);
        expect(bf(s, 'tru')!.counters!.prepared).toBe(true); // opp 3 > my 1 (Truce)
    });

    it('ETB: does NOT become prepared when no opponent outnumbers you', () => {
        let s = makeState({
            floating: { player_1: 'WWW', player_2: '' },
            hand: { player_1: [mtgCard('tru', 'emeritus_of_truce')], player_2: [] },
            battlefield: { player_1: [], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tru' });
        expect(cast.error).toBeUndefined();
        s = drive(cast.state, answerInkling('player_1'));
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'inkling_token')).toBe(true);
        expect(bf(s, 'tru')!.counters!.prepared).toBeFalsy(); // opp 0, not > my 1
    });

    it('ETB: the Inkling can be given to the OPPONENT (chosen target player)', () => {
        let s = makeState({
            floating: { player_1: 'WWW', player_2: '' },
            hand: { player_1: [mtgCard('tru', 'emeritus_of_truce')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tru' });
        expect(cast.error).toBeUndefined();
        s = drive(cast.state, answerInkling('player_2'));
        expect(s.fields.battlefield.player_2!.some(c => c.entityId === 'inkling_token')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'inkling_token')).toBe(false);
    });

    it('BATCHED-style: two Truces each post their own Inkling choice and both mint distinct Inklings', () => {
        let s = makeState({
            floating: { player_1: 'WWWWWW', player_2: '' },
            hand: { player_1: [mtgCard('t1', 'emeritus_of_truce'), mtgCard('t2', 'emeritus_of_truce')], player_2: [] },
        });
        const resolveOne = (st: MState, cardId: string): MState => {
            const cast = act(st, 'CAST_SPELL', 'player_1', { cardId });
            expect(cast.error).toBeUndefined();
            return drive(cast.state, answerInkling('player_1'));
        };
        s = resolveOne(s, 't1');
        s = resolveOne(s, 't2');
        const inklings = s.fields.battlefield.player_1!.filter(c => c.entityId === 'inkling_token');
        expect(inklings).toHaveLength(2);
        expect(new Set(inklings.map(c => c.id)).size).toBe(2); // distinct ids — no collision
    });

    it('back face Swords to Plowshares: a prepared copy exiles a creature and its controller gains life = power', () => {
        let s = makeState({
            floating: { player_1: 'W', player_2: '' },
            battlefield: {
                player_1: [onField('tru', 'emeritus_of_truce', { tapped: false, summoningSickness: false, damage: 0, prepared: true })],
                player_2: [onField('gris', 'griselbrand')],
            },
        });
        const before = s.counters.health.player_2!;
        const cast = act(s, 'CAST_PREPARED_SPELL', 'player_1', { sourceId: 'tru', targets: ['gris'] });
        expect(cast.error).toBeUndefined();
        s = drive(cast.state, () => null);
        expect(s.fields.exile.player_2!.some(c => c.id === 'gris')).toBe(true);
        expect(s.counters.health.player_2).toBe(before + 7); // Griselbrand power 7
        expect(bf(s, 'tru')!.counters!.prepared).toBe(false);
    });
});
