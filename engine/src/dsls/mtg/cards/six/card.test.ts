// Per-card oracle test for Six ({2}{G} 2/4 Legendary Treefolk, Reach):
//   - Whenever Six attacks, mill three; you may put a land from among them into
//     your hand (implemented as the dig_bin reveal-top-3 / take-a-land pattern);
//   - During YOUR turn, nonland permanent cards in your graveyard have retrace.
// Hand-built boards skip registerPrintedAbilities, so the attack-trigger row is
// seeded manually (the static retrace grant is read straight off the battlefield).
import { MState, makeState, mtgCard, readyCreature, act, declareAttackers, drainStack } from '../../tests/harness.js';

const sixRow = (key: string, src = 'six') =>
    ({ instanceId: `forage_${src}`, sourceInstanceId: src, sourceTemplateId: 'six', kind: 'trigger' as const, key, order: 0 });

// drainStack, answering each dig_bin by taking whichever of the given land ids
// appears among its revealed cards (or declining when none is asked for).
const answerForage = (s: MState, landIds: string[]) =>
    drainStack(s, (st, pc) => {
        if (pc.entityId !== 'dig_bin') return null;
        const ids = ((pc.counters!.ids as string) || '').split(',').filter(Boolean);
        const pick = landIds.find(l => ids.includes(l)) ?? null;
        const r = act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { card: pick } });
        if (r.error) throw new Error(r.error);
        return r.state;
    });

describe('Six — attack trigger (mill three, take a land)', () => {
    it('mills three and pulls a land from among them into hand', () => {
        let s = makeState({ phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('six', 'six')], player_2: [] },
            deck: { player_1: [mtgCard('a', 'shock'), mtgCard('b', 'forest'), mtgCard('c', 'shock'), mtgCard('d', 'island')], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), sixRow('forage')] } as MState;
        s = declareAttackers(s, 'player_1', ['six']).state;
        s = answerForage(s, ['b']);
        expect(s.fields.hand.player_1!.some(c => c.id === 'b')).toBe(true);
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['a', 'c']);
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['d']); // untouched below the top three
    });

    it('declining the land mills all three', () => {
        let s = makeState({ phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('six', 'six')], player_2: [] },
            deck: { player_1: [mtgCard('a', 'shock'), mtgCard('b', 'forest'), mtgCard('c', 'island')], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), sixRow('forage')] } as MState;
        s = declareAttackers(s, 'player_1', ['six']).state;
        s = answerForage(s, []); // no land taken
        expect(s.fields.hand.player_1 ?? []).toHaveLength(0);
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['a', 'b', 'c']);
    });

    // BATCHED event: Six is Legendary, so a genuine second Six can never coexist
    // (the legend rule removes it) — forage cannot literally co-fire with itself.
    // The reachable simultaneity concern is a MULTI-attacker DECLARE_ATTACKERS
    // batch: the handle must fire exactly once (filtering to self.id among many
    // attackerIds), not once per attacker. (NB: seeding two forage rows on one
    // Six exposes a fire-time deck snapshot shared across the two firings, but
    // that board is unreachable in real play, so it is not a Six divergence.)
    it('fires exactly once inside a multi-attacker declaration', () => {
        let s = makeState({ phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('six', 'six'), readyCreature('bear', 'hired_claw')], player_2: [] },
            deck: { player_1: [mtgCard('a', 'shock'), mtgCard('b', 'forest'), mtgCard('c', 'shock'), mtgCard('d', 'island')], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), sixRow('forage')] } as MState;
        s = declareAttackers(s, 'player_1', ['six', 'bear']).state;
        let digChoicesSeen = 0;
        s = drainStack(s, (st, pc) => {
            if (pc.entityId !== 'dig_bin') return null;
            digChoicesSeen++;
            const ids = ((pc.counters!.ids as string) || '').split(',').filter(Boolean);
            const r = act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { card: ids.includes('b') ? 'b' : null } });
            if (r.error) throw new Error(r.error);
            return r.state;
        });
        expect(digChoicesSeen).toBe(1); // one forage firing for the lone Six, not one per attacker
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['b']);
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['a', 'c']);
    });
});

describe('Six — retrace grant for nonland permanents on your turn', () => {
    const withRing = (extra: Parameters<typeof makeState>[0] = {}) => makeState({
        floating: { player_1: 'C', player_2: '' }, // {1} for Sol Ring
        hand: { player_1: [mtgCard('land', 'forest')], player_2: [] },
        graveyard: { player_1: [mtgCard('ring', 'sol_ring')], player_2: [] },
        ...extra,
    });

    it('grants retrace only while Six is on the battlefield during your turn', () => {
        // Without Six: not castable from the graveyard.
        expect(act(withRing(), 'CAST_SPELL', 'player_1', { cardId: 'ring', method: 'retrace', payment: { discard: ['land'] } }).error)
            .toBeTruthy();
        // With Six: retraces (pay cost + discard a land).
        let s = withRing({ battlefield: { player_1: [readyCreature('six', 'six')], player_2: [] } });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ring', method: 'retrace', payment: { discard: ['land'] } });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'land')).toBe(true); // the discarded land
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ring')).toBe(true);
    });

    it('does NOT grant retrace on the opponent\'s turn', () => {
        const s = withRing({ activePlayerId: 'player_2', priority: 'player_1',
            battlefield: { player_1: [readyCreature('six', 'six')], player_2: [] } });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ring', method: 'retrace', payment: { discard: ['land'] } }).error)
            .toBeTruthy();
    });

    it('does NOT extend retrace to instants/sorceries (nonland PERMANENTS only)', () => {
        const s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('land', 'forest')], player_2: [] },
            graveyard: { player_1: [mtgCard('sh', 'shock')], player_2: [] },
            battlefield: { player_1: [readyCreature('six', 'six')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh', method: 'retrace', payment: { discard: ['land'] } }).error)
            .toBeTruthy();
    });
});
