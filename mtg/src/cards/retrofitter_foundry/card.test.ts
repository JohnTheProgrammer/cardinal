// Per-card oracle test, co-located with the card def. Retrofitter Foundry:
// "{3}: Untap this artifact. / {2}, {T}: Create a 1/1 colorless Servo
// artifact creature token. / {1}, {T}, Sacrifice a Servo: Create a 1/1
// colorless Thopter artifact creature token with flying. / {T}, Sacrifice a
// Thopter: Create a 4/4 colorless Construct artifact creature token." — {1}
// artifact. Exercises the full servo→thopter→construct upgrade chain plus
// the untap-for-{3} ability, through real ACTIVATE_ABILITY dispatches.
import {
    MState, makeState, mtgCard, act, calculatePower, calculateToughness, hasKeyword,
} from '../../tests/harness.js';
import { MtgCardInstance } from '../../types.js';

describe('Retrofitter Foundry', () => {
    const resolve = (s: MState) => act(act(s, 'EXCHANGE_PRIORITY', 'player_1').state, 'EXCHANGE_PRIORITY', 'player_2').state;
    const artifact = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    const bf = (s: MState, entityId: string) => (s.fields.battlefield.player_1 || []).filter(c => c.entityId === entityId);

    it('chains Servo → Thopter → Construct, and {3} untaps the Foundry for repeat use', () => {
        let s = makeState({
            floating: { player_1: 'CCCCCCCCC', player_2: '' }, // 2 (servo) + 3 (unwind) + 1 (thopter) + 3 (unwind) = 9
            battlefield: { player_1: [artifact('foundry', 'retrofitter_foundry', { tapped: false })], player_2: [] },
        });

        // {2}, {T}: make a Servo.
        const r1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'foundry', abilityKey: 'make_servo' });
        expect(r1.error).toBeUndefined();
        s = resolve(r1.state);
        const servo = bf(s, 'servo_token')[0]!;
        expect(servo).toBeDefined();
        expect(calculatePower(s, servo)).toBe(1);
        expect(calculateToughness(s, servo)).toBe(1);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'foundry')!.counters?.tapped).toBe(true);

        // {3}: untap the Foundry (no {T} needed for this ability itself).
        const r2 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'foundry', abilityKey: 'unwind' });
        expect(r2.error).toBeUndefined();
        s = resolve(r2.state);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'foundry')!.counters?.tapped).toBe(false);

        // {1}, {T}, Sacrifice a Servo: make a flying Thopter.
        const r3 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'foundry', abilityKey: 'make_thopter', payment: { sacrifice: [servo.id] } });
        expect(r3.error).toBeUndefined();
        s = resolve(r3.state);
        expect(bf(s, 'servo_token')).toHaveLength(0); // Servo sacrificed
        const thopter = bf(s, 'thopter_colorless_token')[0]!;
        expect(thopter).toBeDefined();
        expect(calculatePower(s, thopter)).toBe(1);
        expect(calculateToughness(s, thopter)).toBe(1);
        expect(hasKeyword(s, thopter, 'flying')).toBe(true);

        // {3}: untap again, then {T}, Sacrifice a Thopter: make a 4/4 Construct.
        const r4 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'foundry', abilityKey: 'unwind' });
        expect(r4.error).toBeUndefined();
        s = resolve(r4.state);
        const r5 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'foundry', abilityKey: 'make_construct', payment: { sacrifice: [thopter.id] } });
        expect(r5.error).toBeUndefined();
        s = resolve(r5.state);
        expect(bf(s, 'thopter_colorless_token')).toHaveLength(0); // Thopter sacrificed
        const construct = bf(s, 'construct_4_4_token')[0]!;
        expect(construct).toBeDefined();
        expect(calculatePower(s, construct)).toBe(4);
        expect(calculateToughness(s, construct)).toBe(4);
    });

    it('cannot sacrifice a Thopter to make a Servo, or a Servo to make a Construct (wrong subtype)', () => {
        const s = makeState({
            floating: { player_1: 'CCC', player_2: '' },
            battlefield: {
                player_1: [
                    artifact('foundry', 'retrofitter_foundry', { tapped: false }),
                    artifact('servo', 'servo_token'),
                ],
                player_2: [],
            },
        });
        const wrong = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'foundry', abilityKey: 'make_construct', payment: { sacrifice: ['servo'] } });
        expect(wrong.error).toBeDefined();
    });
});
