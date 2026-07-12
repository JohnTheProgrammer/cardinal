// Per-card oracle test for Wistfulness. Oracle:
//   Evoke {G/U}{G/U}
//   When this creature enters, if {G}{G} was spent to cast it, exile target
//     artifact or enchantment an opponent controls.
//   When this creature enters, if {U}{U} was spent to cast it, draw two cards,
//     then discard a card.
// The two ETB modes are gated on the ACTUAL pips spent (tracksColorsSpent →
// pipsSpent), so casts must be real. Evoke sacrifices it on entry — so an
// evoke cast fires the mode's ETB AND the evoke sacrifice off one
// PERMANENT_ENTERED (a batch of triggers sharing the same index-uniq mint).
import { MState, makeState, mtgCard, readyCreature, act, drainStack } from '../../tests/harness.js';

const onBf = (s: MState, pid: string, id: string) => (s.fields.battlefield[pid] || []).find(c => c.id === id);
const inExile = (s: MState, id: string) => s.players.some(p => (s.fields.exile[p] || []).some(c => c.id === id));
type MtgChoice = MState['fields']['pending_choices'][number];
const answerWistful = (st: MState, pc: MtgChoice): MState | null => {
    const chooser = pc.counters!.chooser as string;
    if (pc.entityId === 'wistfulness_uproot') return act(st, 'SUBMIT_CHOICE', chooser, { answer: { target: 'rock' } }).state;
    if (pc.entityId === 'wistfulness_toss') {
        const first = (st.fields.hand[chooser] || [])[0]!.id;
        return act(st, 'SUBMIT_CHOICE', chooser, { answer: { discard: [first] } }).state;
    }
    return null;
};

describe('Wistfulness — pip-gated ETB modes and evoke', () => {
    it('cast with {G}{G} spent: uproot exiles a target artifact an opponent controls (stays on battlefield)', () => {
        let s = makeState({
            floating: { player_1: 'GGGGG', player_2: '' },
            hand: { player_1: [mtgCard('wis', 'wistfulness')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('rock', 'mind_stone')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'wis' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → uproot trigger
        s = drainStack(s, answerWistful);
        expect(inExile(s, 'rock')).toBe(true);          // artifact exiled
        expect(onBf(s, 'player_1', 'wis')).toBeDefined(); // full cost — not sacrificed
    });

    it('cast with {U}{U} spent: muse draws two and discards one (stays on battlefield)', () => {
        let s = makeState({
            floating: { player_1: 'UUUUU', player_2: '' },
            hand: { player_1: [mtgCard('wis', 'wistfulness')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'wis' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s, answerWistful);
        // Drew d1 and d2, discarded one — exactly one of them remains in hand.
        const hand = (s.fields.hand.player_1 || []).map(c => c.id);
        expect(hand.filter(id => id === 'd1' || id === 'd2')).toHaveLength(1);
        expect(onBf(s, 'player_1', 'wis')).toBeDefined();
    });

    // BATCHED: evoke for {G}{G} — uproot ETB AND the evoke sacrifice both trigger
    // off the one PERMANENT_ENTERED. Exile lands, then Wistfulness is sacrificed.
    it('evoked for {G}{G}: uproot exiles the artifact and the evoke sacrifice bins Wistfulness', () => {
        let s = makeState({
            floating: { player_1: 'GG', player_2: '' },
            hand: { player_1: [mtgCard('wis', 'wistfulness')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('rock', 'mind_stone')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'wis', method: 'evoke' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s, answerWistful);
        expect(inExile(s, 'rock')).toBe(true);                                   // uproot fired
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'wis')).toBe(true); // evoke sac fired
    });

    // TOTALITY: {G}{G} spent but the opponent controls no artifact/enchantment.
    // "exile TARGET ..." with no legal target must NOT post a choice (no decline
    // arm — it would deadlock); the trigger fails to find and is silent.
    it('uproot with no legal target posts no choice and leaves Wistfulness in play', () => {
        let s = makeState({
            floating: { player_1: 'GGGGG', player_2: '' },
            hand: { player_1: [mtgCard('wis', 'wistfulness')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears')] }, // no artifact/enchantment
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'wis' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s, answerWistful);
        expect(s.fields.pending_choices.filter(c => c.entityId === 'wistfulness_uproot')).toHaveLength(0);
        expect(onBf(s, 'player_1', 'wis')).toBeDefined();
    });

    it('cast with neither {G}{G} nor {U}{U} spent: neither ETB mode fires', () => {
        // {3} paid colorless, hybrids paid one G + one U → pipsSpent 'GU' (1 each).
        let s = makeState({
            floating: { player_1: 'CCCGU', player_2: '' },
            hand: { player_1: [mtgCard('wis', 'wistfulness')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('rock', 'mind_stone')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'wis' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s, answerWistful);
        expect(inExile(s, 'rock')).toBe(false);                        // uproot did NOT fire
        expect(s.fields.hand.player_1!.some(c => c.id === 'd1' || c.id === 'd2')).toBe(false); // muse did NOT fire
        expect(onBf(s, 'player_1', 'wis')).toBeDefined();
    });
});
