// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Emrakul, the Aeons Torn', () => {
    const EMK = 'emrakul_the_aeons_torn';
    const SHUFFLE = 'emrakul_the_aeons_torn_shuffle_home';
    const ANNIHILATE = 'emrakul_the_aeons_torn_annihilate';
    /** The protection-from-colored-spells permission row, as grant_protection mints it. */
    const protRow = (id: string) => ({
        instanceId: `emrakul_prot_${id}`, sourceInstanceId: id, sourceTemplateId: EMK,
        kind: 'permission' as const, key: 'protection_from_colored_spells', order: 0, targetId: id,
    });
    /** Emrakul's DECLARE_ATTACKERS annihilator trigger row (registered on ETB in play). */
    const annRow = (id: string) => ({
        instanceId: `${id}_ann`, sourceInstanceId: id, sourceTemplateId: EMK,
        kind: 'trigger' as const, key: 'annihilator', order: 0,
    });
    const emrakulOn = (id: string, extra: Record<string, unknown> = {}) =>
        ({ ...mtgCard(id, EMK), counters: { tapped: false, summoningSickness: false, damage: 0, ...extra } }) as MtgCardInstance;
    /** Resolve the top of the stack by passing priority (whoever holds it) until
     *  the stack empties or a choice pends (bounded). */
    function drainStack(state: MState, bound = 24): MState {
        let s = state;
        for (let i = 0; i < bound && s.fields.stack.length > 0 && s.fields.pending_choices.length === 0; i++) {
            const holder = s.counters.priority as string;
            const r = act(s, 'EXCHANGE_PRIORITY', holder); expect(r.error).toBeUndefined();
            s = r.state;
        }
        return s;
    }

    // ── Shared capability A: shuffle-home graveyard self-trigger ──────────────

    it('dies from the battlefield → shuffle_home is a respondable stack object that shuffles the owner\'s whole graveyard home on resolution', () => {
        let s = makeState({
            battlefield: { player_1: [emrakulOn('emk', { damage: 15 })], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'shock'), mtgCard('g2', 'island')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'mountain')], player_2: [] },
        });
        // A settle detects lethal marked damage → CREATURE_DIED → CARD_PUT_INTO_GRAVEYARD.
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_1');
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'emk')).toBe(true);
        // The trigger went ON THE STACK as a real object (→ respondable).
        expect(s.fields.stack.filter(c => c.entityId === SHUFFLE)).toHaveLength(1);
        // Resolving it shuffles the WHOLE graveyard (g1, g2, and Emrakul) into the library.
        s = drainStack(s);
        expect(s.fields.graveyard.player_1).toHaveLength(0);
        expect(s.fields.deck.player_1!.map(c => c.id).sort()).toEqual(['d1', 'emk', 'g1', 'g2']);
    });

    it('BATCHED: Emrakul + another creature die in one batch → shuffle_home fires exactly once (self-scoped)', () => {
        let s = makeState({
            battlefield: { player_1: [emrakulOn('emk', { damage: 15 }),
                { ...readyCreature('bear', 'spectral_sailor'), counters: { tapped: false, summoningSickness: false, damage: 99 } }], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'shock')], player_2: [] },
            deck: { player_1: [], player_2: [] },
        });
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_1');
        expect(res.error).toBeUndefined();
        s = res.state;
        // Both creatures in the graveyard; only Emrakul's own graveyard-entry trigger fired.
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['bear', 'emk', 'g1']);
        expect(s.fields.stack.filter(c => c.entityId === SHUFFLE)).toHaveLength(1);
    });

    it('put into the graveyard from ANOTHER zone (self-mill) → shuffle_home still fires (not a death-only trigger)', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('emk', EMK), mtgCard('extra', 'island')], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'shock'), mtgCard('g2', 'mountain')], player_2: [] },
        });
        // Seed a surveil choice and bin the top card (Emrakul) — deck → graveyard.
        s = { ...s, fields: { ...s.fields, pending_choices: [
            { id: 'ls', entityId: 'surveil', name: 'surveil', type: 'choice', counters: { chooser: 'player_1' } } as unknown as MtgCardInstance,
        ] } };
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: 'ls', answer: { toGraveyard: true } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'emk')).toBe(true);
        expect(s.fields.stack.filter(c => c.entityId === SHUFFLE)).toHaveLength(1);
        // Resolve: g1, g2, emk all shuffle home; deck keeps the untouched card too.
        s = drainStack(s);
        expect(s.fields.graveyard.player_1).toHaveLength(0);
        expect(s.fields.deck.player_1!.map(c => c.id).sort()).toEqual(['emk', 'extra', 'g1', 'g2']);
    });

    it('reanimated in response → Emrakul is out of the graveyard, so it is NOT shuffled (the rest of the graveyard still is)', () => {
        let s = makeState({
            battlefield: { player_1: [emrakulOn('emk', { damage: 15 })], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'shock')], player_2: [] },
            deck: { player_1: [], player_2: [] },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // Emrakul dies; shuffle_home on the stack
        expect(s.fields.stack.filter(c => c.entityId === SHUFFLE)).toHaveLength(1);
        // Reanimate Emrakul in response: move it out of the graveyard onto the battlefield.
        const emk = s.fields.graveyard.player_1!.find(c => c.id === 'emk')!;
        s = { ...s, fields: { ...s.fields,
            graveyard: { ...s.fields.graveyard, player_1: s.fields.graveyard.player_1!.filter(c => c.id !== 'emk') },
            battlefield: { ...s.fields.battlefield, player_1: [...s.fields.battlefield.player_1!, { ...emk, counters: { tapped: false, summoningSickness: true, damage: 0 } }] },
        } };
        s = drainStack(s); // shuffle_home resolves against the CURRENT graveyard
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'emk')).toBe(true); // survived on the battlefield
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['g1']);              // only g1 was shuffled home
        expect(s.fields.deck.player_1!.some(c => c.id === 'emk')).toBe(false);       // Emrakul was NOT shuffled
    });

    // ── This spell can't be countered (uncounterable) ─────────────────────────

    it("can't be countered — a counterspell targeting Emrakul on the stack is rejected", () => {
        const s = makeState({
            activePlayerId: 'player_1', priority: 'player_2',
            floating: { player_1: '', player_2: 'UU' },
            hand: { player_1: [], player_2: [mtgCard('ml', 'mana_leak')] },
            stack: [{ ...mtgCard('emk', EMK), counters: { controller: 'player_1', targets: '' } } as MtgCardInstance],
        });
        expect(act(s, 'CAST_SPELL', 'player_2', { cardId: 'ml', targets: ['emk'] }).error).toMatch(/can't be countered/i);
    });

    // ── When you cast this spell, take an extra turn (+ enters → protection) ───

    it('casting Emrakul bumps extra_turns by 1 (the cast-rider), and on entering registers the protection-from-colored-spells row', () => {
        let s = makeState({
            floating: { player_1: 'RRRRRRRRRRRRRRR', player_2: '' }, // 15 for {15}
            hand: { player_1: [mtgCard('emk', EMK)], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'emk' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.counters.extra_turns.player_1).toBe(1);
        expect(s.fields.stack.some(c => c.id === 'emk')).toBe(true);
        // Resolve → enters the battlefield → grant_protection registers the row.
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'emk')).toBe(true);
        expect((s.effects ?? []).some(e => e.key === 'protection_from_colored_spells' && e.targetId === 'emk')).toBe(true);
    });

    // ── Protection from spells that are one or more colors ────────────────────

    it('protection: a COLORED spell can\'t target Emrakul, but the qualifier is NOT over-broad', () => {
        // Real cast: a red sorcery (Obliterating Bolt) can't target it.
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: '', player_2: 'RR' },
            hand: { player_1: [], player_2: [mtgCard('bolt', 'obliterating_bolt')] },
            battlefield: { player_1: [emrakulOn('emk')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), protRow('emk')] } as MState;
        expect(act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['emk'] }).error).toMatch(/protection/i);

        // Scoping proof (targetingRestrictionError): a colored SPELL is blocked;
        // a COLORLESS spell can target; a colored ABILITY (no sourceTypes) is NOT blocked.
        expect(targetingRestrictionError(s, ['emk'], 'player_2', ['R'], ['sorcery'])).toMatch(/protection/i);
        expect(targetingRestrictionError(s, ['emk'], 'player_2', [], ['sorcery'])).toBeNull();
        expect(targetingRestrictionError(s, ['emk'], 'player_2', ['R'])).toBeNull();
        // And without the row, even a colored spell may target it (it's the row, not blanket).
        const noRow = makeState({ battlefield: { player_1: [emrakulOn('emk')], player_2: [] } });
        expect(targetingRestrictionError(noRow, ['emk'], 'player_2', ['R'], ['sorcery'])).toBeNull();
    });

    it('protection: colored-SPELL damage is prevented, but colored CREATURE combat damage still lands', () => {
        const base = makeState({
            battlefield: { player_1: [emrakulOn('emk')], player_2: [readyCreature('goblin', 'monastery_swiftspear')] },
            stack: [{ ...mtgCard('shk', 'shock'), counters: { controller: 'player_2', targets: '' } } as MtgCardInstance],
        });
        const s = { ...base, effects: [...(base.effects ?? []), protRow('emk')] } as MState;
        const DD = mtgDsl.gameActions!.DAMAGE_DEALT!;
        // Colored SPELL source (Shock — a red instant on the stack): damage prevented.
        expect(DD.execute!(s, { type: 'DAMAGE_DEALT', payload: { targetId: 'emk', amount: 3, sourceId: 'shk' } })).toEqual([]);
        // Colored CREATURE source (a red Swiftspear): combat damage lands (NOT a spell).
        const hit = DD.execute!(s, { type: 'DAMAGE_DEALT', payload: { targetId: 'emk', amount: 2, sourceId: 'goblin', combat: true } });
        expect(hit.some(a => a.type === 'MODIFY_ENTITY_COUNTER' && a.payload?.counterKey === 'damage' && a.payload?.value === 2)).toBe(true);
    });

    // ── Annihilator 6 ─────────────────────────────────────────────────────────

    it('annihilator 6: attacking posts a sacrifice choice; the defender sacrifices exactly six permanents', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: {
                player_1: [emrakulOn('emk')],
                player_2: Array.from({ length: 8 }, (_, i) => ({ ...mtgCard(`p${i}`, 'island'), counters: { tapped: false } }) as MtgCardInstance),
            },
        });
        s = { ...s, effects: [mtgCrownStealRow('player_1'), annRow('emk')] } as MState;
        const dec = declareAttackers(s, 'player_1', ['emk']);
        expect(dec.error).toBeUndefined();
        s = dec.state;
        s = drainStack(s); // the annihilator trigger now resolves off the stack (CR 603.3) before posting its choice
        const choice = s.fields.pending_choices.find(c => c.entityId === ANNIHILATE);
        expect(choice).toBeDefined();
        expect(choice!.counters!.chooser).toBe('player_2');
        // Sacrifice six of the eight.
        const sac = (s.fields.battlefield.player_2 || []).slice(0, 6).map(c => c.id);
        const res = act(s, 'SUBMIT_CHOICE', 'player_2', { choiceId: choice!.id, answer: { sacrifice: sac } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.battlefield.player_2).toHaveLength(2);          // 8 − 6
        expect(s.fields.graveyard.player_2).toHaveLength(6);
    });

    it('annihilator 6: sacrifices ALL if the defender controls fewer than six', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: {
                player_1: [emrakulOn('emk')],
                player_2: Array.from({ length: 3 }, (_, i) => ({ ...mtgCard(`p${i}`, 'island'), counters: { tapped: false } }) as MtgCardInstance),
            },
        });
        s = { ...s, effects: [mtgCrownStealRow('player_1'), annRow('emk')] } as MState;
        s = declareAttackers(s, 'player_1', ['emk']).state;
        s = drainStack(s); // the annihilator trigger now resolves off the stack (CR 603.3) before posting its choice
        const choice = s.fields.pending_choices.find(c => c.entityId === ANNIHILATE)!;
        // Must sacrifice exactly all three (min(6, 3)); fewer is rejected.
        expect(act(s, 'SUBMIT_CHOICE', 'player_2', { choiceId: choice.id, answer: { sacrifice: ['p0', 'p1'] } }).error).toMatch(/exactly 3/);
        const res = act(s, 'SUBMIT_CHOICE', 'player_2', { choiceId: choice.id, answer: { sacrifice: ['p0', 'p1', 'p2'] } });
        expect(res.error).toBeUndefined();
        expect(res.state.fields.battlefield.player_2).toHaveLength(0);
    });

    it('BATCHED annihilator: Emrakul attacks in a group; its single choice resolves SIX sacrifices as one simultaneous batch', () => {
        // Emrakul is Legendary and unique (two of them would just trip the legend
        // rule), so annihilator can only have ONE source per attack — the batch
        // that matters is its resolution: six CREATURE_DIED land simultaneously.
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: {
                player_1: [emrakulOn('emk'), readyCreature('bear', 'spectral_sailor')],
                player_2: Array.from({ length: 8 }, (_, i) => ({ ...mtgCard(`p${i}`, 'island'), counters: { tapped: false } }) as MtgCardInstance),
            },
        });
        s = { ...s, effects: [mtgCrownStealRow('player_1'), annRow('emk')] } as MState;
        // Emrakul attacks alongside a non-annihilator creature — the trigger fires
        // exactly once (keyed to Emrakul being among the attackers).
        s = declareAttackers(s, 'player_1', ['emk', 'bear']).state;
        s = drainStack(s); // the annihilator trigger now resolves off the stack (CR 603.3) before posting its choice
        const choices = s.fields.pending_choices.filter(c => c.entityId === ANNIHILATE);
        expect(choices).toHaveLength(1);
        const sac = (s.fields.battlefield.player_2 || []).slice(0, 6).map(c => c.id);
        const res = act(s, 'SUBMIT_CHOICE', 'player_2', { choiceId: choices[0]!.id, answer: { sacrifice: sac } });
        expect(res.error).toBeUndefined();
        // All six sacrifices are one batch: six CREATURE_DIED in the single dispatch.
        expect(res.delta.filter(a => a.type === 'CREATURE_DIED')).toHaveLength(6);
        expect(res.state.fields.battlefield.player_2).toHaveLength(2);
        expect(res.state.fields.graveyard.player_2).toHaveLength(6);
    });
});
