// Per-card oracle test, co-located with the card def.
// Oracle: "Kicker {X}. X can't be 0. Flying. When this creature enters, if it
// was kicked, gain control of target artifact with mana value X or less. If
// that artifact is an Equipment, attach it to this creature."
import { MState, mtgCard, makeState, readyCreature, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string) =>
    ({ ...mtgCard(id, entityId), counters: { tapped: false, summoningSickness: false, damage: 0 } }) as MtgCardInstance;

const answerSteal = (target: string) =>
    (st: MState, pc: MtgCardInstance): MState | null =>
        pc.entityId === 'thieving_skydiver_steal'
            ? act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { target } }).state
            : null;

describe('Thieving Skydiver — kicked ETB steal', () => {
    it('kicked X=1 steals an opposing artifact with mana value ≤ X', () => {
        let s = makeState({
            floating: { player_1: 'UUC', player_2: '' },
            hand: { player_1: [mtgCard('sky', 'thieving_skydiver')], player_2: [] },
            battlefield: { player_2: [onField('rock', 'sol_ring')], player_1: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sky', x: 1 });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s, answerSteal('rock'));
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'rock')).toBe(true);
        expect((s.fields.battlefield.player_2 || []).some(c => c.id === 'rock')).toBe(false);
    });

    it('stealing an Equipment attaches it to the Skydiver', () => {
        let s = makeState({
            floating: { player_1: 'UUC', player_2: '' },
            hand: { player_1: [mtgCard('sky', 'thieving_skydiver')], player_2: [] },
            battlefield: { player_2: [onField('boots', 'lavaspur_boots')], player_1: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sky', x: 1 }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s, answerSteal('boots'));
        const boots = s.fields.battlefield.player_1!.find(c => c.id === 'boots');
        expect(boots).toBeDefined();
        const sky = s.fields.battlefield.player_1!.find(c => c.entityId === 'thieving_skydiver')!;
        expect(boots!.counters!.attachedTo).toBe(sky.id);
    });

    it("X can't be 0 in this pool — an UNkicked Skydiver posts no steal choice", () => {
        let s = makeState({
            floating: { player_1: 'UC', player_2: '' },
            hand: { player_1: [mtgCard('sky', 'thieving_skydiver')], player_2: [] },
            battlefield: { player_2: [onField('rock', 'sol_ring')], player_1: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sky' }); // no x → not kicked
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'rock')).toBe(true); // untouched
    });

    it('kicked but no artifact within mana value X posts no choice (totality)', () => {
        // X=1 but the only artifact is Coalition Relic (mv 3) → no legal target.
        let s = makeState({
            floating: { player_1: 'UUC', player_2: '' },
            hand: { player_1: [mtgCard('sky', 'thieving_skydiver')], player_2: [] },
            battlefield: { player_2: [onField('relic', 'coalition_relic')], player_1: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sky', x: 1 });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'relic')).toBe(true);
    });

    it('empty universe: kicked with no artifacts anywhere posts no choice and does not throw', () => {
        let s = makeState({
            floating: { player_1: 'UUCC', player_2: '' },
            hand: { player_1: [mtgCard('sky', 'thieving_skydiver')], player_2: [] },
            battlefield: { player_1: [], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sky', x: 2 });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'thieving_skydiver')).toBe(true);
    });
});
