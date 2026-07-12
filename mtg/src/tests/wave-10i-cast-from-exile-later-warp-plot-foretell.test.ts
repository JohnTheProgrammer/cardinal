// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10i cast-from-exile-later (warp / plot / foretell)', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    const trigRow = (iid: string, src: string, tpl: string, key: string) =>
        ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: tpl, key, kind: 'trigger', order: 0 });
    function drive(s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState {
        for (let i = 0; i < 60; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc && pc.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
                continue;
            }
            if (pc) { const n = onChoice(s, pc); if (n) { s = n; continue; } }
            if (s.fields.stack.length > 0) { s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state; continue; }
            break;
        }
        return s;
    }
    // Stamp a card already sitting in exile with the persistent deferred-cast
    // grant, as a plot/foretell/warp would have on a previous turn.
    const deferred = (id: string, entityId: string, cost: string, fromTurn: number) =>
        ({ ...mtgCard(id, entityId), counters: { grantedCastCost: cost, grantedCastMethod: 'granted', grantedCastPersistent: true, grantedCastTurn: fromTurn } }) as MtgCardInstance;
    const atTurn = (s: MState, n: number) => ({ ...s, turnState: { ...s.turnState, turnNumber: n } }) as MState;

    // ── Plot ──────────────────────────────────────────────────────────────
    it('PLOT_CARD exiles from hand with a FREE later-turn grant, and it cannot be cast this turn', () => {
        let s = makeState({
            floating: { player_1: 'BGG', player_2: '' }, // plot cost {1}{B}{G}
            hand: { player_1: [mtgCard('bog', 'pillage_the_bog')], player_2: [] },
        });
        const plot = act(s, 'PLOT_CARD', 'player_1', { cardId: 'bog' });
        expect(plot.error).toBeUndefined();
        s = plot.state;
        const ex = s.fields.exile.player_1!.find(c => c.id === 'bog')!;
        expect(ex).toBeDefined();
        expect(ex.counters!.grantedCastCost).toBe('');               // free recast
        expect(ex.counters!.grantedCastPersistent).toBe(true);
        expect(ex.counters!.grantedCastTurn).toBe(s.turnState.turnNumber + 1); // a LATER turn
        expect(handIds(s, 'player_1')).not.toContain('bog');
        // Same turn: the grant isn't live yet.
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bog', method: 'granted' }).error).toMatch(/castable from exile|hand/i);
    });

    it('a plotted card is cast FREE on a later turn and resolves its effect (dig 2×lands, one to hand)', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'swamp'), mtgCard('d3', 'forest'), mtgCard('d4', 'mountain')], player_2: [] },
            battlefield: { player_1: [onField('L1', 'forest'), onField('L2', 'swamp')], player_2: [] }, // 2 lands → X=4
        });
        s = atTurn(s, 3);
        s = { ...s, fields: { ...s.fields, exile: { player_1: [deferred('bog', 'pillage_the_bog', '', 3)], player_2: [] } } } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bog', method: 'granted' }); // free
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = drive(s, (st, pc) => pc.entityId === 'pillage_the_bog_delve'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { toHand: 'd2' } }).state : null);
        expect(handIds(s, 'player_1')).toContain('d2');               // took one of the top 4
        expect((s.fields.exile.player_1 ?? []).some(c => c.id === 'bog')).toBe(false); // left exile (cast)
        expect(s.fields.deck.player_1!.some(c => c.id === 'd1')).toBe(true); // rest bottomed
    });

    // ── Foretell ──────────────────────────────────────────────────────────
    it('FORETELL_CARD pays {2} and exiles FACE DOWN with the foretell-cost grant for a later turn', () => {
        let s = makeState({
            floating: { player_1: 'RR', player_2: '' }, // foretell exile cost {2}
            hand: { player_1: [mtgCard('dbf', 'delayed_blast_fireball')], player_2: [] },
        });
        const f = act(s, 'FORETELL_CARD', 'player_1', { cardId: 'dbf' });
        expect(f.error).toBeUndefined();
        s = f.state;
        // The card sits in ordinary exile, but face down (visibility:'owner').
        const ex = s.fields.exile.player_1!.find(c => c.id === 'dbf')!;
        expect(ex).toBeDefined();
        expect(ex.visibility).toEqual(['player_1']);                  // face down (visible only to owner)
        expect(ex.counters!.grantedCastCost).toBe('4RR');
        expect(ex.counters!.grantedCastTurn).toBe(s.turnState.turnNumber + 1);
        expect(s.counters.floating_mana.player_1).toBe('');           // {2} spent
        // Redaction: the owner sees the foretold card; the opponent sees only a
        // count-preserving stub (they know a card is foretold, not which one) —
        // even though exile is otherwise a PUBLIC zone.
        const ownerView = playerView(mtgDsl, s, 'player_1');
        expect(ownerView.fields.exile.player_1!.some(c => c.id === 'dbf')).toBe(true);
        const oppView = playerView(mtgDsl, s, 'player_2');
        expect(oppView.fields.exile.player_1!.length).toBe(1);        // count preserved
        expect((oppView.fields.exile.player_1![0] as unknown as { hidden?: boolean }).hidden).toBe(true);
        expect(oppView.fields.exile.player_1!.some(c => c.id === 'dbf')).toBe(false); // identity hidden
    });

    it('FORETELL_CARD leaks nothing in the DELTA either — the opponent never sees which card was foretold', () => {
        const pre = makeState({
            floating: { player_1: 'RR', player_2: '' },
            hand: { player_1: [mtgCard('dbf', 'delayed_blast_fireball')], player_2: [] },
        });
        const res = dispatch(mtgDsl, pre, { type: 'FORETELL_CARD', playerId: 'player_1', payload: { cardId: 'dbf' } });
        expect(res.error).toBeUndefined();
        // The opponent's projected delta must not name the foretold card anywhere
        // (the SET_ENTITY_VISIBILITY and the hand→exile MOVE are both scrubbed).
        const oppDelta = playerDelta(mtgDsl, pre, res.delta, 'player_2');
        const mentionsDbf = oppDelta.some(a => JSON.stringify(a.payload ?? {}).includes('dbf'));
        expect(mentionsDbf).toBe(false);
        // The owner's delta DOES name it (it's their card).
        const ownDelta = playerDelta(mtgDsl, pre, res.delta, 'player_1');
        expect(ownDelta.some(a => JSON.stringify(a.payload ?? {}).includes('dbf'))).toBe(true);
    });

    // ── Warp ──────────────────────────────────────────────────────────────
    it('Warp: cast cheap from hand, enters, is exiled at end step with a later-turn recast grant', () => {
        let s = makeState({
            floating: { player_1: 'UU', player_2: '' }, // warp cost {1}{U}
            hand: { player_1: [mtgCard('qr', 'quantum_riddler')], player_2: [] },
            // Two cards: after Quantum enters with an empty hand its ETB "draw a
            // card" is DOUBLED (its own static — hand ≤ 1), so it draws both.
            deck: { player_1: [mtgCard('draw1', 'island'), mtgCard('draw2', 'island')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'qr', method: 'warp' }).state;
        s = drive(s, () => null); // resolves onto battlefield; ETB draw + warped register
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'qr')).toBe(true);
        expect(handIds(s, 'player_1')).toContain('draw1');           // ETB draw (doubled)
        expect(handIds(s, 'player_1')).toContain('draw2');
        // Cross to the end step: warp_exile fires.
        s = passUntil(s, 'end');
        s = drive(s, () => null);
        const ex = s.fields.exile.player_1!.find(c => c.id === 'qr')!;
        expect(ex).toBeDefined();                                    // exiled at end step
        expect(ex.counters!.grantedCastCost).toBe('3UU');            // recast at printed cost
        expect(ex.counters!.grantedCastPersistent).toBe(true);
        expect(ex.counters!.grantedCastTurn).toBe(s.turnState.turnNumber + 1);
    });

    it('a warp-exiled creature is recast from exile on a later turn at its printed cost', () => {
        let s = makeState({
            floating: { player_1: 'UUUUU', player_2: '' }, // printed {3}{U}{U}
            deck: { player_1: [mtgCard('dd', 'island')], player_2: [] },
        });
        s = atTurn(s, 4);
        s = { ...s, fields: { ...s.fields, exile: { player_1: [deferred('qr', 'quantum_riddler', '3UU', 3)], player_2: [] } } } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'qr', method: 'granted' }).state;
        s = drive(s, () => null);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'qr')).toBe(true); // back on the battlefield
        expect((s.fields.exile.player_1 ?? []).some(c => c.id === 'qr')).toBe(false);
    });
});
