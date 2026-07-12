// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe("Astrologian's Planisphere — Job-select Equipment", () => {
    const artifact = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    const trigRow = (inst: string, key: string) => ({
        instanceId: `${inst}_${key}`, sourceInstanceId: inst, sourceTemplateId: 'astrologians_planisphere',
        kind: 'trigger' as const, key, order: 0,
    });
    // Resolve the stack, answering any APNAP order-triggers prompt.
    const settle = (s: MState): MState => {
        for (let i = 0; i < 24 && (s.fields.stack.length > 0 || s.fields.pending_choices.length > 0); i++) {
            const c = s.fields.pending_choices[0];
            if (c?.entityId === 'order_triggers') { const g = JSON.parse(c.counters!.groups as string) as unknown[]; s = act(s, 'SUBMIT_CHOICE', c.counters!.chooser as string, { answer: { order: g.map((_, gi) => gi) } }).state; continue; }
            if (c) break;
            s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state;
        }
        return s;
    };
    const bf = (s: MState, id: string) => s.fields.battlefield.player_1!.find(c => c.id === id)!;

    it('job select: entry mints a 1/1 Hero, auto-attaches, and makes it a Wizard', () => {
        let s = makeState({ floating: { player_1: 'UU', player_2: '' },
            hand: { player_1: [mtgCard('plan', 'astrologians_planisphere')], player_2: [] } });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'plan' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → enters → job_select
        s = settle(s); // the ETB trigger now resolves off the stack (CR 603.3)
        const hero = s.fields.battlefield.player_1!.find(c => c.entityId === 'hero_token')!;
        expect(hero).toBeDefined();
        const plan = s.fields.battlefield.player_1!.find(c => c.entityId === 'astrologians_planisphere')!;
        expect(plan.counters!.attachedTo).toBe(hero.id);
        expect(calculatePower(s, hero)).toBe(1);
        expect(calculateToughness(s, hero)).toBe(1);
        expect(currentSubtypes(s, hero)).toEqual(expect.arrayContaining(['Hero', 'Wizard'])); // "a Wizard in addition"
    });

    it('grants +1/+1 on a NONCREATURE cast, but not a creature cast', () => {
        let s = makeState({ floating: { player_1: 'UUGG', player_2: '' },
            hand: { player_1: [mtgCard('tw', 'time_walk'), mtgCard('bear', 'grizzly_bears')], player_2: [] },
            battlefield: { player_1: [artifact('plan', 'astrologians_planisphere', { attachedTo: 'hero' }), readyCreature('hero', 'hero_token')], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('plan', 'study')] } as MState;
        s = settle(act(s, 'CAST_SPELL', 'player_1', { cardId: 'tw' }).state); // Time Walk = noncreature
        expect(bf(s, 'hero').counters!.plus1).toBe(1);
        s = settle(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bear' }).state); // Grizzly Bears = creature
        expect(bf(s, 'hero').counters!.plus1).toBe(1); // unchanged — a creature cast does not feed it
    });

    it('grants +1/+1 on the THIRD card drawn each turn — once for a three-card batch, not per card', () => {
        let s = makeState({ floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('anc', 'ancestral_recall')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')], player_2: [] },
            battlefield: { player_1: [artifact('plan', 'astrologians_planisphere', { attachedTo: 'hero' }), readyCreature('hero', 'hero_token')], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('plan', 'third_draw')] } as MState; // only third_draw, to isolate it
        s = settle(act(s, 'CAST_SPELL', 'player_1', { cardId: 'anc', targets: ['player_1'] }).state); // draw 3 in one batch
        expect(bf(s, 'hero').counters!.plus1).toBe(1); // fires ONCE, on reaching the third draw
    });

    it('BATCHED: two Planispheres each counter their own equipped creature off one noncreature cast', () => {
        let s = makeState({ floating: { player_1: 'UU', player_2: '' },
            hand: { player_1: [mtgCard('tw', 'time_walk')], player_2: [] },
            battlefield: { player_1: [
                artifact('p1', 'astrologians_planisphere', { attachedTo: 'h1' }), readyCreature('h1', 'hero_token'),
                artifact('p2', 'astrologians_planisphere', { attachedTo: 'h2' }), readyCreature('h2', 'hero_token'),
            ], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('p1', 'study'), trigRow('p2', 'study')] } as MState;
        s = settle(act(s, 'CAST_SPELL', 'player_1', { cardId: 'tw' }).state);
        expect(bf(s, 'h1').counters!.plus1).toBe(1);
        expect(bf(s, 'h2').counters!.plus1).toBe(1);
    });

    it('Diana — Equip {2}: re-points the Wizard-granting buff to a newly chosen creature', () => {
        let s = makeState({ floating: { player_1: 'UU', player_2: '' },
            battlefield: { player_1: [
                artifact('plan', 'astrologians_planisphere', { attachedTo: 'h1' }),
                readyCreature('h1', 'hero_token'), readyCreature('h2', 'grizzly_bears'),
            ], player_2: [] } });
        // Hand-built boards skip registerPrintedAbilities, so add the Wizard-
        // granting aura row by hand — it selects whatever attachedTo names.
        s = { ...s, effects: [...(s.effects ?? []), {
            instanceId: 'plan_astrologian_wizard', sourceInstanceId: 'plan', sourceTemplateId: 'astrologians_planisphere',
            kind: 'modifier' as const, key: 'astrologian_wizard', order: 0,
        }] } as MState;
        expect(currentSubtypes(s, bf(s, 'h1'))).toContain('Wizard'); // buff starts on h1
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'plan', abilityKey: 'equip', targets: ['h2'] });
        expect(res.error).toBeUndefined();
        s = settle(res.state); // the equip ability resolves off the stack
        expect(bf(s, 'plan').counters!.attachedTo).toBe('h2');                 // re-pointed off h1 onto h2
        expect(currentSubtypes(s, bf(s, 'h2'))).toContain('Wizard');           // the new bearer is a Wizard
        expect(currentSubtypes(s, bf(s, 'h1'))).not.toContain('Wizard');       // the old bearer no longer is
    });
});
