// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Abhorrent Oculus — additional-cost cast + manifest dread on opponent upkeeps', () => {
    const trigRow = (src: string, order: number) =>
        ({ instanceId: `dread_${src}`, sourceInstanceId: src, sourceTemplateId: 'abhorrent_oculus', kind: 'trigger', key: 'dread', order });

    // Cross into player_2's upkeep, auto-answering the routine crossing choices,
    // until the manifest_dread choice is pending (bound loop).
    const advanceToDread = (s: MState): MState => {
        for (let i = 0; i < 400; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc?.entityId === 'abhorrent_oculus_manifest_dread') return s;
            if (pc?.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
                if (r.error) throw new Error(r.error); s = r.state; continue;
            }
            if (pc?.entityId === 'cleanup_discard') {
                const chooser = pc.counters!.chooser as string;
                const excess = pc.counters!.excess as number;
                const discard = (s.fields.hand[chooser] || []).slice(0, excess).map(c => c.id);
                const r = act(s, 'SUBMIT_CHOICE', chooser, { answer: { discard } });
                if (r.error) throw new Error(r.error); s = r.state; continue;
            }
            if (pc?.entityId === 'declare_attackers') {
                const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { attackerIds: [] } });
                if (r.error) throw new Error(r.error); s = r.state; continue;
            }
            if (pc?.entityId === 'declare_blockers') {
                const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { blocks: [] } });
                if (r.error) throw new Error(r.error); s = r.state; continue;
            }
            if (pc) throw new Error(`unexpected pending choice '${pc.entityId}'`);
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error); s = r.state;
        }
        throw new Error('advanceToDread exceeded its bound');
    };

    it('additional cost: exiling exactly six graveyard cards is required to cast', () => {
        const base = () => makeState({
            floating: { player_1: 'UUU' }, // {2}{U}
            hand: { player_1: [mtgCard('oc', 'abhorrent_oculus')] },
            graveyard: { player_1: Array.from({ length: 6 }, (_, i) => mtgCard(`g${i}`, 'island')) },
        });
        // No exile payment offered → rejected.
        expect(act(base(), 'CAST_SPELL', 'player_1', { cardId: 'oc' }).error).toMatch(/exileFromGraveyard/i);
        // Six exiled → announced; the six leave the graveyard.
        const cast = act(base(), 'CAST_SPELL', 'player_1', { cardId: 'oc', payment: { exileFromGraveyard: ['g0', 'g1', 'g2', 'g3', 'g4', 'g5'] } });
        expect(cast.error).toBeUndefined();
        let s = cast.state;
        expect(s.fields.graveyard.player_1 ?? []).toHaveLength(0);
        expect(s.fields.exile.player_1 ?? []).toHaveLength(6);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const oc = s.fields.battlefield.player_1!.find(c => c.id === 'oc')!;
        expect(oc).toBeDefined();
        expect(calculatePower(s, oc)).toBe(5);
        expect(calculateToughness(s, oc)).toBe(5);
        expect(hasKeyword(s, oc, 'flying')).toBe(true);
    });

    it("fires on the OPPONENT's upkeep, not the controller's own", () => {
        // Oculus controlled by player_1. On p1's own upkeep it must stay silent.
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'main1',
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')] },
            battlefield: { player_1: [readyCreature('oc', 'abhorrent_oculus')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('oc', 0)] } as MState;
        // Cross p1's own end → p2 upkeep. Along the way, p1's upkeep never came
        // (we started in p1 main1) — advance to p2 upkeep where dread fires.
        s = advanceToDread(s);
        expect(s.turnState.activePlayerId).toBe('player_2'); // it's the opponent's upkeep
        expect(s.fields.pending_choices[0]!.entityId).toBe('abhorrent_oculus_manifest_dread');
    });

    it('manifest dread: one of the top two goes face down (2/2), the other to the graveyard', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'main1',
            deck: { player_1: [mtgCard('top0', 'llanowar_elves'), mtgCard('top1', 'island'), mtgCard('rest', 'mountain')] },
            battlefield: { player_1: [readyCreature('oc', 'abhorrent_oculus')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('oc', 0)] } as MState;
        s = advanceToDread(s);
        const choice = s.fields.pending_choices[0]!;
        const a = choice.counters!.topA as string, b = choice.counters!.topB as string;
        expect([a, b].sort()).toEqual(['top0', 'top1']); // the top two
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toBattlefield: a } });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        const fd = s.fields.battlefield.player_1!.find(c => c.id === a)!;
        expect(fd.counters!.faceDown).toBe(true);
        expect(calculatePower(s, fd)).toBe(2);
        expect(calculateToughness(s, fd)).toBe(2);
        expect(s.fields.graveyard.player_1!.some(c => c.id === b)).toBe(true); // the other is binned
    });

    it('rejects an illegal manifest answer (a card not among the revealed two)', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'main1',
            deck: { player_1: [mtgCard('top0', 'llanowar_elves'), mtgCard('top1', 'island'), mtgCard('rest', 'mountain')] },
            battlefield: { player_1: [readyCreature('oc', 'abhorrent_oculus')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('oc', 0)] } as MState;
        s = advanceToDread(s);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toBattlefield: 'rest' } }).error)
            .toMatch(/one of the two/i);
    });

    it('BATCHED: two Oculi on one opponent upkeep each manifest a distinct pair (no window collision)', () => {
        // The dread trigger reads a 2-card library window offset by 2·index so
        // the two triggers, firing off the SAME UPKEEP_BEGAN event, never read
        // the same cards. Six distinct library cards → four consumed, all distinct.
        const lib = ['llanowar_elves', 'island', 'lightning_bolt', 'forest', 'shock', 'mountain'].map((t, i) => mtgCard(`lib${i}`, t));
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'main1',
            deck: { player_1: lib, player_2: [] },
            battlefield: { player_1: [readyCreature('oc1', 'abhorrent_oculus'), readyCreature('oc2', 'abhorrent_oculus')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('oc1', 0), trigRow('oc2', 1)] } as MState;
        s = advanceToDread(s);
        // Answer both manifest choices; between them the second dread trigger
        // resolves off the stack and posts its own choice (bound loop).
        for (let guard = 0; guard < 6; guard++) {
            const head = s.fields.pending_choices[0];
            if (head?.entityId === 'abhorrent_oculus_manifest_dread') {
                const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toBattlefield: head.counters!.topA } });
                expect(r.error).toBeUndefined(); s = r.state; continue;
            }
            if (s.fields.stack.length > 0) {
                const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
                expect(r.error).toBeUndefined(); s = r.state; continue;
            }
            break;
        }
        const faceDowns = s.fields.battlefield.player_1!.filter(c => c.counters?.faceDown === true);
        expect(faceDowns).toHaveLength(2); // two 2/2s
        expect(s.fields.graveyard.player_1 ?? []).toHaveLength(2); // two binned
        expect(s.fields.deck.player_1!).toHaveLength(2); // 6 − 4 consumed
        const consumed = [...faceDowns.map(c => c.id), ...(s.fields.graveyard.player_1 ?? []).map(c => c.id)];
        expect(new Set(consumed).size).toBe(4); // all distinct — no window collision
    });
});
