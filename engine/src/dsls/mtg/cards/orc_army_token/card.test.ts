// Per-card oracle test for the Orc Army token. Oracle (Scryfall, source:
// token): type_line "Creature — Orc Army", no printed text, base 0/0, black.
// Minted by the shared `amassOrcs` helper (CR 701.47, "amass Orcs N") — its
// sole client is Orcish Bowmasters ("...deals 1 damage to any target. Then
// amass Orcs 1."): create a 0/0 black Orc Army token if you control none,
// then put N +1/+1 counters on the Army you control. Verified here via a
// real Orcish Bowmasters ETB trigger.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, calculatePower, calculateToughness, currentTypes, currentSubtypes, hasKeyword, instanceColors, MtgCardInstance } from '../../tests/harness.js';

describe('Orc Army token — 0/0 black Orc Army, grown by amass', () => {
    it('Amass creates a 0/0 black Orc Army and puts N +1/+1 counters on it (effective 1/1 after Amass 1)', () => {
        let s = makeState({
            floating: { player_1: '1B', player_2: '' },
            hand: { player_1: [mtgCard('bow', 'orcish_bowmasters')], player_2: [] },
        });
        // Orcish Bowmasters has flash; cast it, resolve the ETB trigger through
        // its damage choice, then amass fires as part of the same ability.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bow' }).state;
        s = drainStack(s); // resolves Bowmasters, then its entry trigger halts on the aim choice
        const aim = s.fields.pending_choices.find(c => c.entityId === 'orcish_bowmasters_aim');
        expect(aim).toBeDefined();
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'player_2' } }).state;
        s = drainStack(s); // damage, then amass mints/grows the Orc Army
        const army = s.fields.battlefield.player_1!.find(c => c.entityId === 'orc_army_token') as MtgCardInstance | undefined;
        expect(army).toBeDefined();
        expect(army!.name).toBe('Orc Army');
        expect((army as unknown as { isToken?: boolean }).isToken).toBe(true);
        expect(currentTypes(s, army!)).toEqual(['creature']);
        expect(currentSubtypes(s, army!)).toEqual(expect.arrayContaining(['Orc', 'Army']));
        expect(instanceColors(army!)).toEqual(['B']);
        expect(army!.counters?.plus1).toBe(1); // amass Orcs 1
        expect(calculatePower(s, army!)).toBe(1);   // 0 base + 1 counter
        expect(calculateToughness(s, army!)).toBe(1);
    });

    it('a second amass on the same controller GROWS the existing Army instead of minting a second one', () => {
        // Hand-build a controlled 0/0 Orc Army with one +1/+1 counter already on
        // it (as if from a prior amass), mirroring the shared `amassOrcs` logic:
        // "put N +1/+1 counters on an Army you control" when one already exists.
        let s = makeState({
            floating: { player_1: '1B', player_2: '' },
            hand: { player_1: [mtgCard('bow', 'orcish_bowmasters')], player_2: [] },
            battlefield: {
                player_1: [{ ...readyCreature('army1', 'orc_army_token'), counters: { tapped: false, summoningSickness: false, damage: 0, plus1: 1 } }],
                player_2: [],
            },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bow' }).state;
        s = drainStack(s);
        const aim = s.fields.pending_choices.find(c => c.entityId === 'orcish_bowmasters_aim')!;
        expect(aim).toBeDefined();
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'player_2' } }).state;
        s = drainStack(s);
        const armies = s.fields.battlefield.player_1!.filter(c => c.entityId === 'orc_army_token');
        expect(armies).toHaveLength(1); // no second Army minted — the existing one grows
        expect(armies[0]!.counters?.plus1).toBe(2); // 1 (pre-existing) + 1 (amass 1)
    });

    it('hand-built: no printed keywords on a fresh 0/0 Orc Army', () => {
        const s = makeState({ battlefield: { player_1: [{ ...readyCreature('a1', 'orc_army_token'), counters: { tapped: false, summoningSickness: false, damage: 0 } }], player_2: [] } });
        const a = s.fields.battlefield.player_1!.find(c => c.id === 'a1')! as MtgCardInstance;
        expect(calculatePower(s, a)).toBe(0);
        expect(calculateToughness(s, a)).toBe(0);
        for (const kw of ['flying', 'trample', 'haste', 'menace', 'deathtouch']) {
            expect(hasKeyword(s, a, kw)).toBe(false);
        }
    });
});
