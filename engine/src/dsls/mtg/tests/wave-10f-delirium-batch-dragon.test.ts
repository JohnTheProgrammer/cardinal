// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10f delirium batch (Dragon\'s Rage Channeler, Ursine Monstrosity)', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    // A 4-card-type graveyard: instant, land, creature, artifact.
    const fourTypes = () => [mtgCard('g1', 'shock'), mtgCard('g2', 'island'), mtgCard('g3', 'sheoldred'), mtgCard('g4', 'sol_ring')];
    const modRow = (iid: string, src: string, tpl: string, key: string) =>
        ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: tpl, key, kind: 'modifier', layer: 0, order: 0 });
    const trigRow = (iid: string, src: string, tpl: string, key: string) =>
        ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: tpl, key, kind: 'trigger', order: 0 });
    function drive(s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState {
        for (let i = 0; i < 40; i++) {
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

    it('Dragon\'s Rage Channeler: delirious, it must attack; surveil fires on a noncreature cast', () => {
        // Must-attack: delirious DRC, ready, cannot be left home.
        let combat = makeState({
            phaseId: 'combat_attackers',
            graveyard: { player_1: fourTypes(), player_2: [] },
            battlefield: { player_1: [onField('drc', 'dragons_rage_channeler'), readyCreature('other', 'llanowar_elves')], player_2: [] },
        });
        combat = { ...combat, effects: [modRow('delirium_drc', 'drc', 'dragons_rage_channeler', 'delirium')] } as MState;
        // Declaring only the other creature omits the must-attacker → rejected.
        expect(declareAttackers(combat, 'player_1', ['other']).error).toMatch(/attacks each combat/i);

        // Surveil on a noncreature cast.
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            deck: { player_1: [mtgCard('top', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [onField('drc', 'dragons_rage_channeler')], player_2: [readyCreature('dummy', 'llanowar_elves')] },
        });
        s = { ...s, effects: [trigRow('spellslinger_drc', 'drc', 'dragons_rage_channeler', 'spellslinger')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['dummy'] }).state;
        // The spellslinger trigger now sits on the stack ABOVE the bolt (CR
        // 603.3) — resolve just that one trigger, leaving the bolt unresolved.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const surveil = s.fields.pending_choices.find(c => c.entityId === 'surveil_bin');
        expect(surveil).toBeDefined();
    });

    it('Ursine Monstrosity: combat-start mills, buffs +1/+1 per graveyard card type, and must attack', () => {
        // Drive the real COMBAT_BEGAN from main1 so the maul trigger fires.
        let g = makeState({
            phaseId: 'main1',
            deck: { player_1: [mtgCard('top', 'sol_ring')], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'shock'), mtgCard('g2', 'island'), mtgCard('g3', 'sheoldred')], player_2: [] },
            battlefield: { player_1: [onField('urs', 'ursine_monstrosity'), readyCreature('other', 'llanowar_elves')], player_2: [] },
        });
        g = { ...g, effects: [trigRow('maul_urs', 'urs', 'ursine_monstrosity', 'maul')] } as MState;
        g = passUntil(g, 'combat_attackers');
        g = drive(g, () => null); // resolve the maul trigger
        const urs = () => g.fields.battlefield.player_1!.find(c => c.id === 'urs')!;
        // Graveyard now has 4 types (instant, land, creature, artifact from mill) → +4/+4.
        expect(g.fields.graveyard.player_1!.some(c => c.id === 'top')).toBe(true); // milled
        expect(calculatePower(g, urs() as Parameters<typeof calculatePower>[1])).toBe(7); // 3 + 4
        expect(hasKeyword(g, urs() as Parameters<typeof hasKeyword>[1], 'indestructible')).toBe(true);
        expect(declareAttackers(g, 'player_1', ['other']).error).toMatch(/attacks each combat/i);
    });
});
