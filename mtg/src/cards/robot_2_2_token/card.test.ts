// Per-card oracle test, co-located with the card def. Robot is a vanilla 2/2
// colorless Robot ARTIFACT creature token that specifically enters TAPPED —
// no printed rules text of its own (oracle.json is deliberately empty for
// tokens: source: 'token'). Cross-checked against its minting card, Melded
// Moxite ("{3}, Sacrifice this artifact: Create a tapped 2/2 colorless Robot
// artifact creature token") — src/dsls/mtg/cards/melded_moxite/card.ts. The
// `entersTapped: true` on robot_2_2_token/card.ts is the one distinguishing,
// easy-to-drop property, so this test mints the token through the REAL
// minting chokepoint (Melded Moxite's own activated ability) rather than
// hand-placing it, so entersTapped is actually exercised end-to-end.
import {
    MState, makeState, mtgCard, act, calculatePower, calculateToughness,
    currentTypes, currentSubtypes, instanceColors,
} from '../../tests/harness.js';
import { MtgCardInstance } from '../../types.js';

describe('Robot token (2/2)', () => {
    const resolve = (s: MState) => act(act(s, 'EXCHANGE_PRIORITY', 'player_1').state, 'EXCHANGE_PRIORITY', 'player_2').state;

    it('mints as a TAPPED 2/2 colorless artifact-creature Robot via Melded Moxite\'s sacrifice ability', () => {
        const moxite = { ...mtgCard('mm', 'melded_moxite'), counters: { tapped: false, summoningSickness: false, damage: 0 } } as MtgCardInstance;
        let s = makeState({ floating: { player_1: 'CCC', player_2: '' }, battlefield: { player_1: [moxite], player_2: [] } });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'mm', abilityKey: 'assemble' });
        expect(r.error).toBeUndefined();
        s = resolve(r.state);

        // Melded Moxite itself was sacrificed as the ability's cost.
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mm')).toBe(false);

        const robot = s.fields.battlefield.player_1!.find(c => c.entityId === 'robot_2_2_token')!;
        expect(robot).toBeDefined();
        expect(calculatePower(s, robot)).toBe(2);
        expect(calculateToughness(s, robot)).toBe(2);
        expect([...currentTypes(s, robot)].sort()).toEqual(['artifact', 'creature']);
        expect(currentSubtypes(s, robot)).toEqual(['Robot']);
        expect(instanceColors(robot)).toEqual([]); // colorless
        expect(robot.counters?.tapped).toBe(true); // "Create a TAPPED 2/2..."
    });
});
