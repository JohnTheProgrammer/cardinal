import { MState, makeState, mtgCard, act, passUntil, MtgCardInstance } from '../../tests/harness.js';

describe('Mana Crypt — {T}: Add {C}{C}, upkeep coin-flip damage', () => {
    it('taps for two colorless mana', () => {
        let s = makeState({
            battlefield: { player_1: [{ ...mtgCard('crypt', 'mana_crypt'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'crypt' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.floating_mana.player_1).toBe('CC');
        expect(s.fields.battlefield.player_1![0]!.counters!.tapped).toBe(true);
    });

    it('the seeded upkeep coin flip either burns for 3 or spares, deterministically (same seed → same outcome)', () => {
        const build = () => {
            let s = makeState({
                seed: 'crypt-card-test',
                deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')],
                        player_2: [mtgCard('q1', 'island'), mtgCard('q2', 'island')] },
                battlefield: { player_1: [{ ...mtgCard('crypt', 'mana_crypt'), counters: { tapped: false, summoningSickness: false } } as MtgCardInstance], player_2: [] },
            });
            // Hand-built boards skip registerPrintedAbilities — seed the trigger row manually.
            s = { ...s, effects: [
                { instanceId: 'mc', sourceInstanceId: 'crypt', sourceTemplateId: 'mana_crypt', kind: 'trigger', key: 'gamble', order: 0 },
            ] } as MState;
            return s;
        };
        let s = passUntil(build(), 'upkeep', 'player_2');
        s = passUntil(s, 'upkeep', 'player_1'); // the flip fires on p1's own upkeep
        const health = s.counters.health.player_1;
        expect([20, 17]).toContain(health);

        let t = passUntil(build(), 'upkeep', 'player_2');
        t = passUntil(t, 'upkeep', 'player_1');
        expect(t.counters.health.player_1).toBe(health); // deterministic under the same seed
    });
});
