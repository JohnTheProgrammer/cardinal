// Per-card oracle test for Caustic Bronco. Verifies the attack trigger (reveal
// top → hand; unsaddled: YOU lose that MV in life; saddled: each opponent loses
// it) and Saddle 3. Helpers come from the MTG test harness.
import { MState, makeState, mtgCard, readyCreature, act, declareAttackers, drainStack, handIds, MtgCardInstance } from '../../tests/harness.js';

describe('Caustic Bronco', () => {
    // Hand-built boards don't run registerPrintedAbilities, so register the
    // attack trigger row explicitly (mirrors the wave harness).
    const withCharge = (s: MState, ...ids: string[]): MState =>
        ({ ...s, effects: [...(s.effects ?? []),
            ...ids.map(id => ({ instanceId: `charge_${id}`, sourceInstanceId: id, sourceTemplateId: 'caustic_bronco', kind: 'trigger' as const, key: 'charge', order: 0 }))] }) as MState;

    it('unsaddled attack: reveal the top card into hand; YOU lose life equal to its mana value', () => {
        let s = withCharge(makeState({
            phaseId: 'combat_attackers',
            deck: { player_1: [mtgCard('top', 'griselbrand')], player_2: [] }, // MV 8
            battlefield: { player_1: [readyCreature('bronco', 'caustic_bronco')], player_2: [] },
        }), 'bronco');
        s = declareAttackers(s, 'player_1', ['bronco']).state;
        s = drainStack(s);
        expect(handIds(s, 'player_1')).toContain('top');
        expect(s.counters.health.player_1).toBe(12); // 20 − 8
        expect(s.counters.health.player_2).toBe(20);
    });

    it('saddled attack: each opponent loses that much life instead (you keep yours)', () => {
        const bronco = { ...readyCreature('bronco', 'caustic_bronco'), counters: { tapped: false, summoningSickness: false, damage: 0, saddledTurn: 2 } } as MtgCardInstance;
        let s = withCharge(makeState({
            phaseId: 'combat_attackers',
            deck: { player_1: [mtgCard('top', 'griselbrand')], player_2: [] },
            battlefield: { player_1: [bronco], player_2: [] },
        }), 'bronco');
        s = declareAttackers(s, 'player_1', ['bronco']).state;
        s = drainStack(s);
        expect(handIds(s, 'player_1')).toContain('top');
        expect(s.counters.health.player_1).toBe(20); // saddled → you don't lose
        expect(s.counters.health.player_2).toBe(12); // opponent loses 8
    });

    it('a mana-value-0 top card (a land) is revealed to hand but costs no life', () => {
        let s = withCharge(makeState({
            phaseId: 'combat_attackers',
            deck: { player_1: [mtgCard('top', 'forest')], player_2: [] }, // MV 0
            battlefield: { player_1: [readyCreature('bronco', 'caustic_bronco')], player_2: [] },
        }), 'bronco');
        s = declareAttackers(s, 'player_1', ['bronco']).state;
        s = drainStack(s);
        expect(handIds(s, 'player_1')).toContain('top');
        expect(s.counters.health.player_1).toBe(20); // MV 0 → no life lost
    });

    it('empty library: the attack trigger does nothing (nothing to reveal)', () => {
        let s = withCharge(makeState({
            phaseId: 'combat_attackers',
            deck: { player_1: [], player_2: [] },
            battlefield: { player_1: [readyCreature('bronco', 'caustic_bronco')], player_2: [] },
        }), 'bronco');
        const dec = declareAttackers(s, 'player_1', ['bronco']);
        expect(dec.error).toBeUndefined();
        s = drainStack(dec.state);
        expect(s.counters.health.player_1).toBe(20);
        expect(handIds(s, 'player_1')).toHaveLength(0);
    });

    it('BATCHED: two Broncos attacking together each reveal their own top card and each cost life', () => {
        let s = withCharge(makeState({
            phaseId: 'combat_attackers',
            deck: { player_1: [mtgCard('t1', 'lightning_bolt'), mtgCard('t2', 'shock')], player_2: [] }, // MV1, MV1
            battlefield: { player_1: [readyCreature('b1', 'caustic_bronco'), readyCreature('b2', 'caustic_bronco')], player_2: [] },
        }), 'b1', 'b2');
        s = declareAttackers(s, 'player_1', ['b1', 'b2']).state;
        s = drainStack(s);
        // Each trigger resolves against the then-current library top → two DISTINCT cards.
        expect(handIds(s, 'player_1').sort()).toEqual(['t1', 't2']);
        expect(s.counters.health.player_1).toBe(18); // 20 − 1 − 1
    });

    it('Saddle 3: sorcery-speed; needs total power ≥3 of OTHER creatures; the Mount itself is not tappable', () => {
        const base = () => makeState({
            phaseId: 'main1',
            battlefield: { player_1: [readyCreature('bronco', 'caustic_bronco'), readyCreature('helper', 'griselbrand')], player_2: [] },
        });
        // Can't saddle by tapping the Mount itself.
        expect(act(base(), 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'bronco', abilityKey: 'saddle', payment: { tapCreatures: ['bronco'] } }).error)
            .toBeTruthy();
        // Tap the 7-power helper → saddle resolves, helper tapped, saddledTurn stamped.
        let s = base();
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'bronco', abilityKey: 'saddle', payment: { tapCreatures: ['helper'] } });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'helper')!.counters!.tapped).toBe(true);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'bronco')!.counters!.saddledTurn).toBe(2);
        // Sorcery-speed: can't saddle during combat.
        const combat = { ...base(), turnState: { ...base().turnState, phaseId: 'combat_attackers' } } as MState;
        expect(act(combat, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'bronco', abilityKey: 'saddle', payment: { tapCreatures: ['helper'] } }).error).toBeTruthy();
    });

    it('Saddle 3 fails when the tapped creatures total less than 3 power', () => {
        const s = makeState({
            phaseId: 'main1',
            // A single 2/2 helper is only 2 power — below the Saddle 3 threshold.
            battlefield: { player_1: [readyCreature('bronco', 'caustic_bronco'), readyCreature('weak', 'monastery_swiftspear')], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'bronco', abilityKey: 'saddle', payment: { tapCreatures: ['weak'] } }).error).toBeTruthy();
    });
});
