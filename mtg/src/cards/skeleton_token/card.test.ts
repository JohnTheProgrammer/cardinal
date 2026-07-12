import { MState, makeState, mtgCard, act, hasKeyword, calculatePower, calculateToughness, declareAttackers, drainStack } from '../../tests/harness.js';

// Skeleton token stats cross-checked against its ONLY minting source,
// gut_true_soul_zealot: "create a 4/1 black Skeleton creature token with
// menace that's tapped and attacking."
describe('Skeleton token — 4/1 black Skeleton, menace', () => {
    it('has the printed stats and menace', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('sk', 'skeleton_token'), counters: { tapped: false, summoningSickness: false, damage: 0 } }] },
        });
        const sk = s.fields.battlefield.player_1!.find(c => c.id === 'sk')!;
        expect(calculatePower(s, sk)).toBe(4);
        expect(calculateToughness(s, sk)).toBe(1);
        expect(hasKeyword(s, sk, 'menace')).toBe(true);
    });

    it('mints correctly through gut_true_soul_zealot: a real attack-triggered sacrifice creates a matching 4/1 menace Skeleton, tapped and attacking', () => {
        let s = makeState({
            floating: { player_1: 'RRR' },
            hand: { player_1: [mtgCard('gut', 'gut_true_soul_zealot')] },
            battlefield: { player_1: [{ ...mtgCard('fodder', 'soldier_token'), counters: { tapped: false, summoningSickness: false, damage: 0 } }], player_2: [] },
        });
        // Cast Gut for real (registerPrintedAbilities wires the raid trigger).
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gut' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves onto battlefield
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'gut')).toBe(true);
        // Force off summoning sickness for this test's purposes (attacking the
        // turn it was cast isn't what's under test — the token mint is).
        s = {
            ...s,
            fields: {
                ...s.fields,
                battlefield: {
                    ...s.fields.battlefield,
                    player_1: s.fields.battlefield.player_1!.map(c => c.id === 'gut' ? { ...c, counters: { ...c.counters, summoningSickness: false } } : c),
                },
            },
        } as MState;

        s = { ...s, turnState: { ...s.turnState, phaseId: 'combat_attackers' } } as MState;
        const res = declareAttackers(s, 'player_1', ['gut']);
        expect(res.error).toBeUndefined();
        s = drainStack(res.state); // DECLARE_ATTACKERS trigger posts Gut's raid choice
        const pc = s.fields.pending_choices[0];
        expect(pc).toBeDefined();
        expect(pc!.entityId).toMatch(/gut_true_soul_zealot/);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { sacrifice: 'fodder' } }).state;
        s = drainStack(s);

        expect(s.fields.graveyard.player_1!.some(c => c.id === 'fodder')).toBe(true);
        const sk = s.fields.battlefield.player_1!.find(c => c.entityId === 'skeleton_token');
        expect(sk).toBeDefined();
        expect(calculatePower(s, sk!)).toBe(4);
        expect(calculateToughness(s, sk!)).toBe(1);
        expect(hasKeyword(s, sk!, 'menace')).toBe(true);
        expect(sk!.counters?.tapped).toBe(true);
    });
});
