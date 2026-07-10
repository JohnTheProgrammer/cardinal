import { MState, makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

// Hand-built boards skip registerPrintedAbilities, so Sheoldred is cast in
// through a real CAST_SPELL (mirrors faerie_mastermind/card.test.ts) — the
// only way her `draw_tax` trigger row actually gets registered.
const castSheoldred = (s: MState, pid: string) => {
    let t = act(s, 'CAST_SPELL', pid, { cardId: 'sh' }).state;
    t = act(t, 'EXCHANGE_PRIORITY', pid).state;
    const other = pid === 'player_1' ? 'player_2' : 'player_1';
    t = act(t, 'EXCHANGE_PRIORITY', other).state; // resolves onto battlefield
    return t;
};

describe('Sheoldred, the Apocalypse — draw taxes both players (no once-per-turn limiter)', () => {
    it("controller's own draws each gain 2 life, uncapped per turn", () => {
        let s = makeState({
            floating: { player_1: 'BBBBUU' },
            health: { player_1: 20, player_2: 20 },
            hand: { player_1: [mtgCard('sh', 'sheoldred'), mtgCard('o1', 'opt'), mtgCard('o2', 'opt')] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
        });
        s = castSheoldred(s, 'player_1');
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'sh')).toBe(true);

        const castOptKeep = (state: MState, id: string) => {
            let t = act(state, 'CAST_SPELL', 'player_1', { cardId: id }).state;
            t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
            t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // opt resolves -> scry choice
            t = act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { toBottom: false } }).state; // draw
            return drainStack(t); // sheoldred's draw_tax trigger resolves off the stack
        };
        s = castOptKeep(s, 'o1');
        expect(s.counters.health.player_1).toBe(22); // +2 from the opt's own draw
        s = castOptKeep(s, 'o2');
        expect(s.counters.health.player_1).toBe(24); // fires AGAIN — no once-per-turn cap
    });

    it("an opponent's draw costs them 2 life; the controller's health is untouched", () => {
        let s = makeState({
            floating: { player_1: 'BBBB', player_2: 'U' },
            health: { player_1: 20, player_2: 20 },
            hand: { player_1: [mtgCard('sh', 'sheoldred')], player_2: [mtgCard('o1', 'opt')] },
            deck: { player_2: [mtgCard('d1', 'island')], player_1: [] },
        });
        s = castSheoldred(s, 'player_1');
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'sh')).toBe(true);

        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // pass to p2
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'o1' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // opt resolves -> scry choice
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { toBottom: false } }).state; // p2 draws
        s = drainStack(s);
        expect(s.counters.health.player_2).toBe(18); // opponent lost 2
        expect(s.counters.health.player_1).toBe(20); // controller unaffected by the opponent's draw
    });
});
