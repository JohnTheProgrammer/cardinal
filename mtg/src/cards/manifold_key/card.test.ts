// Per-card oracle test for Manifold Key:
//   {1}, {T}: Untap another target artifact.
//   {3}, {T}: Target creature can't be blocked this turn.
import { mtgCard, makeState, readyCreature, act, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

const artifact = (id: string, tapped: boolean): MtgCardInstance =>
    ({ ...mtgCard(id, 'sol_ring'), counters: { source: id, tapped, summoningSickness: false } });
const key = (id: string): MtgCardInstance =>
    ({ ...mtgCard(id, 'manifold_key'), counters: { source: id, tapped: false, summoningSickness: false } });

describe('Manifold Key', () => {
    it('{1}, {T}: untaps another target artifact and taps itself', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            battlefield: { player_1: [key('mk'), artifact('ring', true)], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'mk', abilityKey: 'untap_artifact', targets: ['ring'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves
        const ring = s.fields.battlefield.player_1!.find(c => c.id === 'ring')!;
        const mk = s.fields.battlefield.player_1!.find(c => c.id === 'mk')!;
        expect(ring.counters!.tapped).toBe(false); // untapped
        expect(mk.counters!.tapped).toBe(true);    // Manifold Key tapped for {T}
    });

    it("rejects targeting itself (must untap ANOTHER artifact)", () => {
        const s = makeState({
            floating: { player_1: 'C', player_2: '' },
            battlefield: { player_1: [key('mk')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'mk', abilityKey: 'untap_artifact', targets: ['mk'] });
        expect(res.error).toBeDefined();
    });

    it('rejects a non-artifact target', () => {
        const s = makeState({
            floating: { player_1: 'C', player_2: '' },
            battlefield: { player_1: [key('mk')], player_2: [readyCreature('bear', 'grizzly_bears')] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'mk', abilityKey: 'untap_artifact', targets: ['bear'] });
        expect(res.error).toBeDefined();
    });

    it("{3}, {T}: grants can't-be-blocked to a target creature until end of turn", () => {
        let s = makeState({
            floating: { player_1: 'CCC', player_2: '' },
            battlefield: { player_1: [key('mk'), readyCreature('atk', 'grizzly_bears')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'mk', abilityKey: 'unblockable', targets: ['atk'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves
        const atk = s.fields.battlefield.player_1!.find(c => c.id === 'atk')!;
        expect(hasKeyword(s, atk, 'cantBeBlocked')).toBe(true);
    });

    it('BATCHED: two Keys each untap a distinct artifact without id collision', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            battlefield: { player_1: [key('mk1'), key('mk2'), artifact('r1', true), artifact('r2', true)], player_2: [] },
        });
        // Activate both untaps; each pays {1}. They stack, then both resolve.
        let res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'mk1', abilityKey: 'untap_artifact', targets: ['r1'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'mk2', abilityKey: 'untap_artifact', targets: ['r2'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        for (let i = 0; i < 6 && s.fields.stack.length > 0; i++) {
            s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state;
        }
        const r1 = s.fields.battlefield.player_1!.find(c => c.id === 'r1')!;
        const r2 = s.fields.battlefield.player_1!.find(c => c.id === 'r2')!;
        expect(r1.counters!.tapped).toBe(false);
        expect(r2.counters!.tapped).toBe(false);
    });
});
