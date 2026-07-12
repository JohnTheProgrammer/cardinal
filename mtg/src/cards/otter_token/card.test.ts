// Per-card oracle test for the Otter token. Oracle (Scryfall, source: token):
//   type_line "Creature — Otter", oracle_text "Prowess", 1/1, blue and red.
// Minted by Stormchaser's Talent's ETB ("create a 1/1 blue and red Otter
// creature token with prowess") — verified here via a real cast. Its prowess
// package is the shared `prowessKit('otter_token')` (cards/shared/builders.ts),
// the same factory Monastery Swiftspear/Emberheart Challenger use.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, calculatePower, calculateToughness, currentTypes, currentSubtypes, instanceColors, MtgCardInstance } from '../../tests/harness.js';

describe('Otter token — 1/1 blue-red Otter with prowess', () => {
    it('is minted 1/1, blue and red, creature — Otter, by Stormchaser\'s Talent\'s ETB', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('cls', 'stormchasers_talent')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cls' }).state;
        s = drainStack(s); // the Class resolves, then its enroll trigger mints the Otter
        const otter = s.fields.battlefield.player_1!.find(c => c.entityId === 'otter_token') as MtgCardInstance | undefined;
        expect(otter).toBeDefined();
        expect(otter!.name).toBe('Otter');
        expect((otter as unknown as { isToken?: boolean }).isToken).toBe(true);
        expect(currentTypes(s, otter!)).toEqual(['creature']);
        expect(currentSubtypes(s, otter!)).toEqual(['Otter']);
        expect(instanceColors(otter!)).toEqual(expect.arrayContaining(['U', 'R']));
        expect(instanceColors(otter!)).toHaveLength(2);
        expect(calculatePower(s, otter!)).toBe(1);
        expect(calculateToughness(s, otter!)).toBe(1);
    });

    it('prowess: gets +1/+1 until end of turn when its controller casts a noncreature spell, not a creature spell', () => {
        let s = makeState({
            floating: { player_1: 'UR', player_2: '' },
            hand: { player_1: [mtgCard('opt1', 'opt'), mtgCard('claw', 'hired_claw')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [readyCreature('ot', 'otter_token')], player_2: [] },
        });
        // A hand-built board skips registerPrintedAbilities — seed the otter's
        // own prowess trigger row (mirrors what a real mint would register).
        s = { ...s, effects: [...(s.effects ?? []), { instanceId: 'prowess_ot', sourceInstanceId: 'ot', sourceTemplateId: 'otter_token', kind: 'trigger', key: 'prowess', order: 0 }] } as MState;
        // A creature spell must NOT trigger prowess.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'claw' }).state;
        s = drainStack(s);
        let ot = s.fields.battlefield.player_1!.find(c => c.id === 'ot')! as MtgCardInstance;
        expect(calculatePower(s, ot)).toBe(1);
        expect(calculateToughness(s, ot)).toBe(1);

        // A noncreature spell (Opt) DOES trigger prowess. Casting queues BOTH
        // Opt and its own SPELL_CAST prowess trigger onto the stack; drain
        // resolves the prowess ability first (top of stack), then Opt itself,
        // answering its scry (toBottom: false) choice along the way.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'opt1' }).state;
        s = drainStack(s, (st, pc) =>
            pc.entityId === 'opt_scry'
                ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { toBottom: false } }).state
                : null);
        ot = s.fields.battlefield.player_1!.find(c => c.id === 'ot')! as MtgCardInstance;
        expect(calculatePower(s, ot)).toBe(2);      // 1 + 1 from prowess
        expect(calculateToughness(s, ot)).toBe(2);
    });

    it('BATCHED: two noncreature casts in one turn stack two separate prowess buffs (2 → 3/3)', () => {
        let s = makeState({
            floating: { player_1: 'UU', player_2: '' },
            hand: { player_1: [mtgCard('o1', 'opt'), mtgCard('o2', 'opt')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            battlefield: { player_1: [readyCreature('ot', 'otter_token')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), { instanceId: 'prowess_ot', sourceInstanceId: 'ot', sourceTemplateId: 'otter_token', kind: 'trigger', key: 'prowess', order: 0 }] } as MState;
        const castOptAndScryKeep = (state: MState, optId: string) => {
            const t = act(state, 'CAST_SPELL', 'player_1', { cardId: optId }).state;
            return drainStack(t, (st, pc) =>
                pc.entityId === 'opt_scry'
                    ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { toBottom: false } }).state
                    : null);
        };
        s = castOptAndScryKeep(s, 'o1');
        let ot = s.fields.battlefield.player_1!.find(c => c.id === 'ot')! as MtgCardInstance;
        expect(calculatePower(s, ot)).toBe(2);
        s = castOptAndScryKeep(s, 'o2');
        ot = s.fields.battlefield.player_1!.find(c => c.id === 'ot')! as MtgCardInstance;
        expect(calculatePower(s, ot)).toBe(3);       // two independent +1/+1 buffs stacked
        expect(calculateToughness(s, ot)).toBe(3);
    });
});
