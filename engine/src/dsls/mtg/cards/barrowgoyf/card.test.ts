// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

// Barrowgoyf — Deathtouch, lifelink; P = card types among all graveyards,
// T = that + 1; "Whenever it deals combat damage to a player, you MAY mill
// that many; if you do, you MAY put a creature card from among them into hand."
describe('Barrowgoyf — graveyard CDA + combat-damage mill/salvage', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    const trigRow = (iid: string, src: string) =>
        ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'barrowgoyf', key: 'plunder', kind: 'trigger', order: 0 });
    // The self-CDA (power/toughness = graveyard card types) is a printed static
    // modifier; a real entry registers it — hand-built boards must inject it.
    const cdaRow = (src: string) =>
        ({ instanceId: `goyf_cda_${src}`, sourceInstanceId: src, sourceTemplateId: 'barrowgoyf', key: 'goyf_cda', kind: 'modifier', order: 0, targetId: src });
    // Drive combat from the attackers step through the damage step; auto-answer
    // any order_triggers, delegate the rest. Bounded.
    const toDamage = (s: MState, attackerIds: string[]): MState => {
        s = declareAttackers(s, 'player_1', attackerIds).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        s = declareBlockers(s, 'player_2', []).state;      // no blocks
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → damage dealt
        return s;
    };

    it('power equals the number of card types across all graveyards; toughness is that plus one', () => {
        // Graveyards hold a creature, an instant, and a land → 3 distinct types.
        let s = makeState({
            graveyard: {
                player_1: [mtgCard('gc', 'grizzly_bears'), mtgCard('gi', 'shock')],
                player_2: [mtgCard('gl', 'island')],
            },
            battlefield: { player_1: [onField('goyf', 'barrowgoyf')], player_2: [] },
        });
        s = { ...s, effects: [cdaRow('goyf')] } as MState;
        const goyf = s.fields.battlefield.player_1!.find(c => c.id === 'goyf')!;
        expect(calculatePower(s, goyf)).toBe(3);
        expect(calculateToughness(s, goyf)).toBe(4);
        expect(hasKeyword(s, goyf, 'deathtouch')).toBe(true);
        expect(hasKeyword(s, goyf, 'lifelink')).toBe(true);
    });

    it('empty graveyards → 0 power, 1 toughness', () => {
        let s = makeState({ battlefield: { player_1: [onField('goyf', 'barrowgoyf')], player_2: [] } });
        s = { ...s, effects: [cdaRow('goyf')] } as MState;
        const goyf = s.fields.battlefield.player_1!.find(c => c.id === 'goyf')!;
        expect(calculatePower(s, goyf)).toBe(0);
        expect(calculateToughness(s, goyf)).toBe(1);
    });

    it('combat damage → lifelink gains its power, then mill N and salvage a creature to hand', () => {
        // 2 graveyard types → power 2. It deals 2 to the face (lifelink +2),
        // then mills 2; the milled creature may go to hand.
        let s = makeState({
            phaseId: 'combat_attackers',
            graveyard: { player_1: [mtgCard('gc', 'grizzly_bears')], player_2: [mtgCard('gi', 'shock')] }, // creature + instant = 2 types
            deck: { player_1: [mtgCard('top1', 'sheoldred'), mtgCard('top2', 'island'), mtgCard('top3', 'forest')], player_2: [] },
            battlefield: { player_1: [onField('goyf', 'barrowgoyf')], player_2: [] },
        });
        s = { ...s, effects: [cdaRow('goyf'), trigRow('plunder_goyf', 'goyf')] } as MState;
        const life0 = s.counters.health.player_1!;
        s = toDamage(s, ['goyf']);
        expect(s.counters.health.player_2).toBe(18);        // took 2
        expect(s.counters.health.player_1).toBe(life0 + 2); // lifelink gained 2
        // plunder → mill 2; salvage → take the creature (sheoldred) to hand.
        s = drainStack(s, (st, pc) => {
            if (pc.entityId === 'barrowgoyf_plunder') return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { mill: true } }).state;
            if (pc.entityId === 'barrowgoyf_salvage') return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'top1' } }).state;
            return null;
        });
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'top2')).toBe(true); // milled land stays binned
        expect(handIds(s, 'player_1')).toContain('top1');                          // salvaged the creature
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'top1')).toBe(false); // pulled from graveyard
    });

    it('decline arm: declining the mill leaves the library untouched', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            graveyard: { player_1: [mtgCard('gc', 'grizzly_bears')], player_2: [mtgCard('gi', 'shock')] },
            deck: { player_1: [mtgCard('top1', 'sheoldred'), mtgCard('top2', 'island')], player_2: [] },
            battlefield: { player_1: [onField('goyf', 'barrowgoyf')], player_2: [] },
        });
        s = { ...s, effects: [cdaRow('goyf'), trigRow('plunder_goyf', 'goyf')] } as MState;
        s = toDamage(s, ['goyf']);
        s = drainStack(s, (st, pc) => pc.entityId === 'barrowgoyf_plunder'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { mill: false } }).state : null);
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['top1', 'top2']); // nothing milled
        expect(s.fields.pending_choices).toHaveLength(0);                          // no salvage posed
    });

    it('salvage decline: milling but keeping the creature in the graveyard', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            graveyard: { player_1: [mtgCard('gc', 'grizzly_bears')], player_2: [mtgCard('gi', 'shock')] },
            deck: { player_1: [mtgCard('top1', 'sheoldred'), mtgCard('top2', 'island')], player_2: [] },
            battlefield: { player_1: [onField('goyf', 'barrowgoyf')], player_2: [] },
        });
        s = { ...s, effects: [cdaRow('goyf'), trigRow('plunder_goyf', 'goyf')] } as MState;
        s = toDamage(s, ['goyf']);
        s = drainStack(s, (st, pc) => {
            if (pc.entityId === 'barrowgoyf_plunder') return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { mill: true } }).state;
            if (pc.entityId === 'barrowgoyf_salvage') return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } }).state; // decline
            return null;
        });
        expect(handIds(s, 'player_1')).not.toContain('top1');
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'top1')).toBe(true); // stayed binned
    });

    it('empty library: the trigger finds nothing to mill and poses no choice (totality)', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            graveyard: { player_1: [mtgCard('gc', 'grizzly_bears')], player_2: [mtgCard('gi', 'shock')] },
            deck: { player_1: [], player_2: [] }, // controller's library empty
            battlefield: { player_1: [onField('goyf', 'barrowgoyf')], player_2: [] },
        });
        s = { ...s, effects: [cdaRow('goyf'), trigRow('plunder_goyf', 'goyf')] } as MState;
        s = toDamage(s, ['goyf']);
        s = drainStack(s);
        expect(s.fields.pending_choices).toHaveLength(0); // no plunder posed on an empty library
        expect(s.counters.health.player_2).toBe(18);      // damage still happened
    });

    it('BATCHED: two Barrowgoyfs dealing combat damage in one batch each pose their own plunder', () => {
        // Two Goyfs attack unblocked; the damage step deals both in ONE batch,
        // so two plunder triggers gather — a distinct choice per source.
        let s = makeState({
            phaseId: 'combat_attackers',
            graveyard: { player_1: [mtgCard('gc', 'grizzly_bears')], player_2: [mtgCard('gi', 'shock')] }, // power 2 each
            deck: { player_1: [mtgCard('a1', 'sheoldred'), mtgCard('a2', 'island'), mtgCard('a3', 'forest'), mtgCard('a4', 'mountain')], player_2: [] },
            battlefield: { player_1: [onField('g1', 'barrowgoyf'), onField('g2', 'barrowgoyf')], player_2: [] },
        });
        s = { ...s, effects: [cdaRow('g1'), cdaRow('g2'), trigRow('plunder_g1', 'g1'), trigRow('plunder_g2', 'g2')] } as MState;
        s = toDamage(s, ['g1', 'g2']);
        expect(s.counters.health.player_2).toBe(16); // 2 + 2 to the face in one batch
        let plunders = 0;
        s = drainStack(s, (st, pc) => {
            if (pc.entityId === 'barrowgoyf_plunder') { plunders++; return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { mill: true } }).state; }
            if (pc.entityId === 'barrowgoyf_salvage') return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } }).state;
            return null;
        });
        expect(plunders).toBe(2);                       // one plunder per source
        expect(s.fields.deck.player_1 ?? []).toHaveLength(0); // both mills of 2 emptied the 4-card library
        expect(s.fields.graveyard.player_1!.length).toBeGreaterThanOrEqual(4);
    });
});
