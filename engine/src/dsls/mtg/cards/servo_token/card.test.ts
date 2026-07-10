// Per-card oracle test. Servo is a plain token (blank oracle.json) minted by
// TWO cards in the pool: Retrofitter Foundry's make_servo ability and Saheeli,
// Sublime Artificer's artistry ability, both as "a 1/1 colorless Servo
// artifact creature token" — cross-checked below against Retrofitter Foundry
// (co-located in this same batch) via its real minting path, rather than
// trusting the token's own def in isolation.
import { MState, makeState, act, drainStack, currentTypes, currentSubtypes, instanceColors, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Servo token — a 1/1 colorless Servo artifact creature token', () => {
    it('Retrofitter Foundry mints a Servo with the exact printed characteristics', () => {
        let s: MState = makeState({
            floating: { player_1: 'CC', player_2: '' },
            battlefield: {
                player_1: [{ id: 'rf', entityId: 'retrofitter_foundry', name: 'Retrofitter Foundry', types: ['artifact'], manaCost: '1', counters: { tapped: false } }],
                player_2: [],
            },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'rf', abilityKey: 'make_servo' });
        expect(r.error).toBeUndefined();
        s = r.state;
        s = drainStack(s);
        const servo = s.fields.battlefield.player_1!.find(c => c.entityId === 'servo_token');
        expect(servo).toBeDefined();
        expect(currentTypes(s, servo!)).toEqual(['artifact', 'creature']);
        expect(currentSubtypes(s, servo!)).toEqual(['Servo']);
        expect(instanceColors(servo!)).toEqual([]); // colorless
        expect(calculatePower(s, servo!)).toBe(1);
        expect(calculateToughness(s, servo!)).toBe(1);
    });
});
