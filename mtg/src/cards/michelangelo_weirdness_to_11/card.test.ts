// Per-card oracle test, co-located with the card def.
import { MState, mtgCard, makeState, act, drainStack, calculatePower } from '../../tests/harness.js';

describe('Michelangelo, Weirdness to 11 — ETB Mutagen token + own-creature +1/+1 replacement', () => {
    it('enters making a Mutagen; a +1/+1 counter placed on YOUR creature becomes two (that many plus one)', () => {
        let s = makeState({
            floating: { player_1: 'CGC', player_2: '' }, // {1}{G} to cast + {1} to activate the Mutagen
            hand: { player_1: [mtgCard('mike', 'michelangelo_weirdness_to_11')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mike' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves onto the battlefield
        s = drainStack(s); // the ETB trigger resolves off the stack (CR 603.3)

        const mike = s.fields.battlefield.player_1!.find(c => c.id === 'mike')!;
        expect(mike).toBeDefined();
        expect(mike.counters?.plus1 ?? 0).toBe(0); // no self-buff on entry
        const mutagen = s.fields.battlefield.player_1!.find(c => c.entityId === 'mutagen_token');
        expect(mutagen).toBeDefined();
        expect((s.effects ?? []).some(e => e.key === 'mutant_might')).toBe(true); // replacement registered

        const activate = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: mutagen!.id, abilityKey: 'infuse', targets: ['mike'], payment: {} });
        expect(activate.error).toBeUndefined();
        s = drainStack(activate.state);
        const mikeAfter = s.fields.battlefield.player_1!.find(c => c.id === 'mike')!;
        expect(mikeAfter.counters!.plus1).toBe(2);              // the lone +1/+1 became two ("that many plus one")
        expect(calculatePower(s, mikeAfter)).toBe(3);            // 1/1 base -> 3/3
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'mutagen_token')).toBe(false); // sacrificed as its own cost
    });

    it("the replacement does not touch an opponent's creature", () => {
        let s = makeState({
            floating: { player_1: 'CGC', player_2: '' },
            hand: { player_1: [mtgCard('mike', 'michelangelo_weirdness_to_11')], player_2: [] },
            battlefield: { player_1: [], player_2: [{ ...mtgCard('foe', 'hired_claw'), counters: { tapped: false, summoningSickness: false, damage: 0 } }] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mike' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);
        const mutagen = s.fields.battlefield.player_1!.find(c => c.entityId === 'mutagen_token')!;
        const activate = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: mutagen.id, abilityKey: 'infuse', targets: ['foe'], payment: {} });
        expect(activate.error).toBeUndefined();
        s = drainStack(activate.state);
        const foe = s.fields.battlefield.player_2!.find(c => c.id === 'foe')!;
        expect(foe.counters!.plus1).toBe(1); // just the plain one — Michelangelo's controller doesn't control this creature
    });

    // BATCHED (simultaneity law, spec §4.1a): a single source putting a +1/+1
    // counter on EACH of Michelangelo's controller's creatures in ONE
    // resolveEffect must bump every one of them independently — not just the
    // first, not double-applied, not cross-contaminated with the opponent's.
    it('batched: a "counter on each creature you control" effect bumps every one of them independently', () => {
        let s = makeState({
            floating: { player_1: 'CCCW', player_2: '' },
            battlefield: {
                player_1: [
                    { ...mtgCard('mike', 'michelangelo_weirdness_to_11'), counters: { tapped: false, summoningSickness: false, damage: 0 } },
                    { ...mtgCard('temple', 'abandoned_air_temple'), counters: { tapped: false } },
                    { ...mtgCard('c1', 'hired_claw'), counters: { tapped: false, summoningSickness: false, damage: 0 } },
                    { ...mtgCard('c2', 'hired_claw'), counters: { tapped: false, summoningSickness: false, damage: 0 } },
                ],
                player_2: [{ ...mtgCard('opp', 'hired_claw'), counters: { tapped: false, summoningSickness: false, damage: 0 } }],
            },
        });
        s = { ...s, effects: [...(s.effects ?? []), {
            instanceId: 'mutant_might_mike', sourceInstanceId: 'mike', sourceTemplateId: 'michelangelo_weirdness_to_11',
            kind: 'replacement' as const, key: 'mutant_might', order: 0,
        }] };
        const activate = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'temple', abilityKey: 'inspire' });
        expect(activate.error).toBeUndefined();
        s = activate.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // inspire resolves
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'c1')!.counters?.plus1).toBe(2);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'c2')!.counters?.plus1).toBe(2);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'mike')!.counters?.plus1).toBe(2);
        // Inspire only targets the temple's controller's creatures — the
        // opponent's creature was never in the batch and gets nothing at all.
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'opp')!.counters?.plus1 ?? 0).toBe(0);
    });
});
