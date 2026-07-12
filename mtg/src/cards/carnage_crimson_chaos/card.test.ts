// Per-card oracle test for Carnage, Crimson Chaos. Verifies Trample, the ETB
// reanimation (target creature MV≤3 from YOUR graveyard) and the two granted
// abilities, plus the Mayhem graveyard-cast gate. Helpers come from the MTG
// test harness.
import { MState, makeState, mtgCard, readyCreature, act, drainStack, declareAttackers, declareBlockers, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

describe('Carnage, Crimson Chaos', () => {
    const symbioteRow = (cid: string) =>
        ({ instanceId: `carnage_sac_${cid}`, sourceInstanceId: cid, sourceTemplateId: 'carnage_crimson_chaos', kind: 'trigger' as const, key: 'symbiote_sac', order: 0 });
    // Answer the incarnate_target choice with `target`.
    const pick = (target: string) => (s: MState, pc: MtgCardInstance): MState | null =>
        pc.entityId === 'carnage_crimson_chaos_incarnate_target'
            ? act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { target } }).state
            : null;

    it('ETB reanimates a creature MV≤3 from YOUR graveyard and grants mustAttack + the sac trigger', () => {
        let s = makeState({ floating: { player_1: 'CCBR', player_2: '' },
            hand: { player_1: [mtgCard('carn', 'carnage_crimson_chaos')], player_2: [] },
            graveyard: { player_1: [mtgCard('corpse', 'monastery_swiftspear')], player_2: [] } }); // MV1
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'carn' }).state;
        s = drainStack(s, pick('corpse'));
        const corpse = s.fields.battlefield.player_1!.find(c => c.id === 'corpse')!;
        expect(corpse).toBeDefined();                                    // back on the battlefield
        expect(corpse.counters!.mustAttackCounter).toBe(true);          // "attacks each combat if able"
        expect(hasKeyword(s, corpse, 'mustAttack')).toBe(true);
        expect((s.effects ?? []).some(e => e.instanceId.startsWith('carnage_sac_corpse'))).toBe(true); // sac trigger registered
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'corpse')).toBe(false); // left the yard
    });

    it('Trample: Carnage enters with trample (empty graveyard → no ETB target, just enters)', () => {
        let s = makeState({ floating: { player_1: 'CCBR', player_2: '' },
            hand: { player_1: [mtgCard('carn', 'carnage_crimson_chaos')], player_2: [] },
            graveyard: { player_1: [], player_2: [] } });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'carn' }).state;
        s = drainStack(s);
        const carn = s.fields.battlefield.player_1!.find(c => c.id === 'carn')!;
        expect(carn).toBeDefined();
        expect(hasKeyword(s, carn, 'trample')).toBe(true);
        expect(s.fields.pending_choices).toHaveLength(0);
    });

    it('the ETB may only return a creature from YOUR graveyard (opponent\'s is rejected)', () => {
        let s = makeState({ floating: { player_1: 'CCBR', player_2: '' },
            hand: { player_1: [mtgCard('carn', 'carnage_crimson_chaos')], player_2: [] },
            graveyard: { player_1: [mtgCard('mine', 'monastery_swiftspear')], player_2: [mtgCard('theirs', 'monastery_swiftspear')] } });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'carn' }).state;
        // Drive until the incarnate_target choice is posted.
        for (let i = 0; i < 10 && s.fields.pending_choices[0]?.entityId !== 'carnage_crimson_chaos_incarnate_target'; i++) {
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            expect(r.error).toBeUndefined();
            s = r.state;
        }
        expect(s.fields.pending_choices[0]?.entityId).toBe('carnage_crimson_chaos_incarnate_target');
        // Opponent's graveyard creature is not a legal answer.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'theirs' } }).error)
            .toMatch(/not a creature card with mana value 3 or less in your graveyard/i);
        // Your own is fine.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'mine' } }).error).toBeUndefined();
    });

    it('a MV>3 creature is not a legal ETB target (a noncreature MV≤3 doesn\'t count either) → no choice', () => {
        let s = makeState({ floating: { player_1: 'CCBR', player_2: '' },
            hand: { player_1: [mtgCard('carn', 'carnage_crimson_chaos')], player_2: [] },
            graveyard: { player_1: [mtgCard('big', 'griselbrand'), mtgCard('spell', 'lightning_bolt')], player_2: [] } }); // MV8 creature, MV1 noncreature
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'carn' }).state;
        s = drainStack(s);
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'carn')).toBe(true);
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['big', 'spell']); // both stayed dead
    });

    it('the granted "attacks each combat if able" forces the reanimated creature into the attack', () => {
        const s = makeState({ phaseId: 'combat_attackers', battlefield: { player_1: [
            { ...readyCreature('sym', 'monastery_swiftspear'), counters: { tapped: false, summoningSickness: false, damage: 0, mustAttackCounter: true } } as MtgCardInstance,
            readyCreature('other', 'monastery_swiftspear'),
        ], player_2: [] } });
        expect(declareAttackers(s, 'player_1', ['other']).error).toMatch(/attacks each combat if able/i);
        expect(declareAttackers(s, 'player_1', ['other', 'sym']).error).toBeUndefined();
    });

    it('BATCHED symbiote_sac: two granted creatures both deal combat damage to the face → both are sacrificed', () => {
        let s = makeState({ phaseId: 'combat_attackers', battlefield: { player_1: [
            readyCreature('r1', 'monastery_swiftspear'), readyCreature('r2', 'monastery_swiftspear'),
        ], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), symbioteRow('r1'), symbioteRow('r2')] } as MState;
        s = declareAttackers(s, 'player_1', ['r1', 'r2']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        s = declareBlockers(s, 'player_2', []).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → combat damage dealt, both sac triggers fire
        // Drive the two sac triggers to completion (bounded).
        for (let i = 0; i < 20 && (s.fields.stack.length > 0 || s.fields.pending_choices.length > 0); i++) {
            const pending = s.fields.pending_choices[0];
            if (pending?.entityId === 'order_triggers') {
                const groups = JSON.parse(pending.counters!.groups as string) as unknown[];
                const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { order: groups.map((_, gi) => gi) } });
                expect(r.error).toBeUndefined();
                s = r.state;
            } else if (pending) {
                break;
            } else {
                const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
                expect(r.error).toBeUndefined();
                s = r.state;
            }
        }
        expect(s.counters.health.player_2).toBe(18); // 1 + 1 to the face
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'r1')).toBe(false);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'r2')).toBe(false);
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['r1', 'r2']); // both sacrificed
    });

    it('Mayhem is unavailable if you did not discard Carnage this turn', () => {
        const s = makeState({ floating: { player_1: 'BR', player_2: '' },
            graveyard: { player_1: [mtgCard('carn', 'carnage_crimson_chaos')], player_2: [] } });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'carn', method: 'mayhem' }).error)
            .toMatch(/discarded this card this turn/i);
    });
});
