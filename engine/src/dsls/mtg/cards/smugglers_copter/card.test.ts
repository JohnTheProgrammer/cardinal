// Per-card oracle test for Smuggler's Copter. Shared driver + toolkit come from
// the MTG test harness (src/dsls/mtg/tests/harness.ts).
import { MState, mtgCard, makeState, readyCreature, act, drainStack, declareAttackers, isCreatureNow, MtgCardInstance } from '../../tests/harness.js';

const copter = (id: string) =>
    ({ ...mtgCard(id, 'smugglers_copter'), counters: { tapped: false, summoningSickness: false, damage: 0 } }) as MtgCardInstance;
const looterRow = (id: string) => ({ instanceId: `looter_${id}`, sourceInstanceId: id, sourceTemplateId: 'smugglers_copter',
                                     kind: 'trigger' as const, key: 'looter', order: 0 });
// A crewed modifier row: mirrors registerModifier's output — the `crewed`
// modifier has no matchTarget, so modifierAppliesTo needs an explicit targetId
// (plus grantSeq for the CR 613.7 timestamp) for the type-change to apply.
const crewedRow = (id: string) => ({ instanceId: `crewed_${id}`, sourceInstanceId: id, sourceTemplateId: 'smugglers_copter',
                                     kind: 'modifier' as const, key: 'crewed', order: 0, targetId: id, counters: { grantSeq: 0 } });

describe("Smuggler's Copter", () => {
    it('attacks after crewing, then loots: draw one and discard one', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('h1', 'mountain')], player_2: [] },
            battlefield: { player_1: [copter('cop'), readyCreature('b', 'grizzly_bears')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), looterRow('cop')] } as MState;
        // Crew 1 (instant speed) so the Vehicle can attack.
        const cr = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cop', abilityKey: 'crew', payment: { tapCreatures: ['b'] } });
        expect(cr.error).toBeUndefined();
        s = drainStack(cr.state);
        expect(isCreatureNow(s, s.fields.battlefield.player_1!.find(c => c.id === 'cop')!)).toBe(true);

        const dec = declareAttackers(s, 'player_1', ['cop']);
        expect(dec.error).toBeUndefined();
        s = drainStack(dec.state); // looter resolves → loot choice pends
        const loot = s.fields.pending_choices.find(c => c.entityId === 'smugglers_copter_loot');
        expect(loot).toBeDefined();
        const draw = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { draw: true } });
        expect(draw.error).toBeUndefined();
        s = draw.state;
        expect(s.fields.hand.player_1).toHaveLength(2); // 1 held + 1 drawn (before discard)
        const stash = s.fields.pending_choices.find(c => c.entityId === 'smugglers_copter_stash');
        expect(stash).toBeDefined();
        const disc = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: s.fields.hand.player_1![0]!.id } });
        expect(disc.error).toBeUndefined();
        expect(disc.state.fields.hand.player_1).toHaveLength(1); // drew 1, discarded 1
    });

    it('loot decline arm: choosing not to draw does nothing', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('h1', 'mountain')], player_2: [] },
            battlefield: { player_1: [copter('cop'), readyCreature('b', 'grizzly_bears')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), looterRow('cop')] } as MState;
        s = drainStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cop', abilityKey: 'crew', payment: { tapCreatures: ['b'] } }).state);
        s = drainStack(declareAttackers(s, 'player_1', ['cop']).state);
        expect(s.fields.pending_choices.find(c => c.entityId === 'smugglers_copter_loot')).toBeDefined();
        const dec = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { draw: false } });
        expect(dec.error).toBeUndefined();
        expect(dec.state.fields.hand.player_1).toHaveLength(1); // no draw
        expect(dec.state.fields.pending_choices.some(c => c.entityId === 'smugglers_copter_stash')).toBe(false); // no discard step
    });

    it('empty library: attacking posts no loot choice (guarded)', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            deck: { player_1: [], player_2: [] },
            battlefield: { player_1: [copter('cop'), readyCreature('b', 'grizzly_bears')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), looterRow('cop')] } as MState;
        s = drainStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cop', abilityKey: 'crew', payment: { tapCreatures: ['b'] } }).state);
        s = drainStack(declareAttackers(s, 'player_1', ['cop']).state);
        expect(s.fields.pending_choices.some(c => c.entityId === 'smugglers_copter_loot')).toBe(false);
    });

    it('also loots when it BLOCKS (the trigger fires on DECLARE_BLOCKERS too)', () => {
        // player_2 attacks; player_1 defends with an already-crewed Copter.
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'combat_attackers',
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            hand: { player_1: [], player_2: [] },
            battlefield: { player_1: [copter('cop')], player_2: [readyCreature('atk', 'grizzly_bears')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), looterRow('cop'), crewedRow('cop')] } as MState;
        expect(isCreatureNow(s, s.fields.battlefield.player_1!.find(c => c.id === 'cop')!)).toBe(true);
        s = declareAttackers(s, 'player_2', ['atk']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // advance to declare_blockers
        const block = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { blocks: [{ blockerId: 'cop', attackerId: 'atk' }] } });
        expect(block.error).toBeUndefined();
        s = drainStack(block.state); // looter fires on the block → loot choice
        expect(s.fields.pending_choices.find(c => c.entityId === 'smugglers_copter_loot')).toBeDefined();
    });

    // BATCHED choice-poster: two Copters attack in one DECLARE_ATTACKERS → two
    // looter triggers fire off the single event, each posting its own loot choice
    // with its firing index folded into the id, so the two never collide.
    it('two Copters attacking post two distinct loot choices (no id collision)', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            hand: { player_1: [], player_2: [] },
            battlefield: { player_1: [copter('copA'), copter('copB'), readyCreature('b1', 'grizzly_bears'), readyCreature('b2', 'grizzly_bears')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), looterRow('copA'), looterRow('copB')] } as MState;
        s = drainStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'copA', abilityKey: 'crew', payment: { tapCreatures: ['b1'] } }).state);
        s = drainStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'copB', abilityKey: 'crew', payment: { tapCreatures: ['b2'] } }).state);
        const dec = declareAttackers(s, 'player_1', ['copA', 'copB']);
        expect(dec.error).toBeUndefined();
        s = drainStack(dec.state);
        const seen = new Set<string>();
        for (let i = 0; i < 4; i++) {
            const loot = s.fields.pending_choices.find(c => c.entityId === 'smugglers_copter_loot');
            if (!loot) break;
            seen.add(loot.id);
            const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { draw: false } }); // decline both
            expect(r.error).toBeUndefined();
            s = drainStack(r.state);
        }
        expect(seen.size).toBe(2); // two distinct loot choices — no collision
    });
});
