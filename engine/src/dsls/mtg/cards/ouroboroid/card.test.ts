// Per-card oracle test: Ouroboroid.
//   "At the beginning of combat on your turn, put X +1/+1 counters on each
//    creature you control, where X is this creature's power."
import { MState, mtgCard, makeState, readyCreature, act, passUntil, drainStack, calculatePower, calculateToughness } from '../../tests/harness.js';

const trigRow = (iid: string, src: string, order = 0) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'ouroboroid', key: 'surge', kind: 'trigger' as const, order });
const bf = (s: MState, pid: string, id: string) => s.fields.battlefield[pid]!.find(c => c.id === id)!;

describe('Ouroboroid — beginning-of-combat X counters', () => {
    it('at the beginning of YOUR combat, puts X (its power) +1/+1 counters on every creature you control (not the opponent\'s)', () => {
        let s = makeState({
            phaseId: 'main1',
            battlefield: {
                player_1: [readyCreature('ouro', 'ouroboroid'), readyCreature('bear', 'grizzly_bears')],
                player_2: [readyCreature('obear', 'grizzly_bears')],
            },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('ouro_t', 'ouro')] } as MState;
        s = passUntil(s, 'combat_start', 'player_1'); // COMBAT_BEGAN fires
        s = drainStack(s);
        // Ouroboroid is 1/3 base — X = 1, so every creature you control gets ONE counter.
        expect(bf(s, 'player_1', 'ouro').counters!.plus1).toBe(1);
        expect(calculatePower(s, bf(s, 'player_1', 'ouro'))).toBe(2); // 1 base + 1
        expect(calculateToughness(s, bf(s, 'player_1', 'ouro'))).toBe(4); // 3 base + 1
        expect(bf(s, 'player_1', 'bear').counters!.plus1).toBe(1);
        expect(calculatePower(s, bf(s, 'player_1', 'bear'))).toBe(3); // 2/2 -> 3/3
        // The opponent's creature is untouched — "each creature you control" only.
        expect(bf(s, 'player_2', 'obear').counters?.plus1 ?? 0).toBe(0);
    });

    it('does NOT fire at the beginning of the OPPONENT\'s combat ("on your turn" gate)', () => {
        // Start already on player_2's turn/main1 so the walk to player_2's
        // combat never crosses player_1's own combat_start this turn.
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_2', phaseId: 'main1',
            battlefield: { player_1: [readyCreature('ouro', 'ouroboroid')], player_2: [] },
            deck: {
                player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')],
                player_2: [mtgCard('e1', 'island'), mtgCard('e2', 'island'), mtgCard('e3', 'island')],
            },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('ouro_t', 'ouro')] } as MState;
        s = passUntil(s, 'combat_start', 'player_2'); // opponent's combat begins
        s = drainStack(s);
        expect(bf(s, 'player_1', 'ouro').counters?.plus1 ?? 0).toBe(0); // never fired
    });

    // CR 611.2c: "where X is this creature's power" is determined AS THE ABILITY
    // RESOLVES, not when it triggers. Ouroboroid's surge now mints a stack
    // ability whose resolveEffect reads the source's LIVE power — so with TWO
    // simultaneous Ouroboroids the second ability, resolving after the first's
    // counters have landed, counts its grown power (2) and both end at power 4
    // (1 base + 1 from the first resolution + 2 from the second).
    it('BATCHED: two Ouroboroids simultaneously — the SECOND to resolve should count its post-first-resolution power', () => {
        let s = makeState({
            phaseId: 'main1',
            battlefield: { player_1: [readyCreature('o1', 'ouroboroid'), readyCreature('o2', 'ouroboroid')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('o1_t', 'o1', 0), trigRow('o2_t', 'o2', 1)] } as MState;
        s = passUntil(s, 'combat_start', 'player_1');
        s = drainStack(s);
        expect(calculatePower(s, bf(s, 'player_1', 'o1'))).toBe(4); // 1 base + 3 (oracle-correct)
        expect(calculatePower(s, bf(s, 'player_1', 'o2'))).toBe(4);
    });
});
