// Per-card oracle test for Faithless Looting.
// Oracle: "Draw two cards, then discard two cards. Flashback {2}{R}."
import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

const resolveTopSpell = (s: MState): MState => {
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
    return s;
};

describe('Faithless Looting — draw two then discard two, with flashback', () => {
    it('draws two, THEN posts a discard-two choice (order matters — the drawn cards are discardable)', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain'), mtgCard('d3', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('loot', 'faithless_looting')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'loot' });
        expect(cast.error).toBeUndefined();
        s = resolveTopSpell(cast.state);
        // Drew 2 (d1,d2), hand now the two drawn cards (loot left hand on cast).
        expect(s.fields.hand.player_1!.map(c => c.id).sort()).toEqual(['d1', 'd2']);
        const toss = s.fields.pending_choices.find(c => c.entityId === 'faithless_looting_toss');
        expect(toss).toBeDefined();
        const sub = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['d1', 'd2'] } });
        expect(sub.error).toBeUndefined();
        s = sub.state;
        expect(s.fields.hand.player_1!).toHaveLength(0);
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['d1', 'd2', 'loot']);
    });

    it('must discard exactly two distinct cards — wrong count is rejected', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain')], player_2: [] },
            hand: { player_1: [mtgCard('loot', 'faithless_looting')], player_2: [] },
        });
        s = resolveTopSpell(act(s, 'CAST_SPELL', 'player_1', { cardId: 'loot' }).state);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['d1'] } }).error).toBeDefined();
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['d1', 'd1'] } }).error).toBeDefined();
    });

    it('the discarded two may include cards already in hand, not just the drawn ones', () => {
        // A pre-existing card in hand plus two drawn: the player picks any two.
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain'), mtgCard('d3', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('loot', 'faithless_looting'), mtgCard('keep', 'lightning_bolt')], player_2: [] },
        });
        s = resolveTopSpell(act(s, 'CAST_SPELL', 'player_1', { cardId: 'loot' }).state);
        // Hand now: keep, d1, d2 (loot left on cast). Discard the pre-existing 'keep' plus one drawn.
        const sub = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['keep', 'd1'] } });
        expect(sub.error).toBeUndefined();
        s = sub.state;
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['d2']);
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['d1', 'keep', 'loot']);
    });

    it('flashback: castable from the graveyard for {2}{R}, exiled after resolution; never from hand', () => {
        let s = makeState({
            floating: { player_1: 'CCR', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain'), mtgCard('d3', 'island')], player_2: [] },
            graveyard: { player_1: [mtgCard('loot', 'faithless_looting')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'loot', method: 'flashback' });
        expect(cast.error).toBeUndefined();
        s = resolveTopSpell(cast.state);
        const hand = s.fields.hand.player_1!.map(c => c.id);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: hand.slice(0, 2) } }).state;
        expect(s.fields.exile.player_1!.map(c => c.id)).toContain('loot');
        expect(s.fields.graveyard.player_1!.map(c => c.id)).not.toContain('loot');

        // Flashback method is illegal from hand.
        const h = makeState({
            floating: { player_1: 'CCR', player_2: '' },
            hand: { player_1: [mtgCard('loot2', 'faithless_looting')], player_2: [] },
        });
        expect(act(h, 'CAST_SPELL', 'player_1', { cardId: 'loot2', method: 'flashback' }).error).toContain('graveyard');
    });

    it('BATCHED: two sequential resolutions (cast + flashback) mint distinct discard choices — no id collision', () => {
        // One copy cast from hand, resolved; then the SAME card flashed back
        // from the graveyard — two separate toss choices across two firings,
        // each keyed by the resolving instance id (postChoice uniq).
        let s = makeState({
            floating: { player_1: 'RCCR', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain'), mtgCard('d3', 'island'), mtgCard('d4', 'forest'), mtgCard('d5', 'swamp')], player_2: [] },
            hand: { player_1: [mtgCard('loot', 'faithless_looting')], player_2: [] },
        });
        // First cast from hand.
        s = resolveTopSpell(act(s, 'CAST_SPELL', 'player_1', { cardId: 'loot' }).state);
        let toss = s.fields.pending_choices.find(c => c.entityId === 'faithless_looting_toss');
        expect(toss).toBeDefined();
        const firstChoiceId = toss!.id;
        // Discard the two just-drawn cards → they hit graveyard; 'loot' hits graveyard too.
        const h1 = s.fields.hand.player_1!.map(c => c.id);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: h1.slice(0, 2) } }).state;
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('loot');
        // Now flashback the same card from the graveyard.
        s = resolveTopSpell(act(s, 'CAST_SPELL', 'player_1', { cardId: 'loot', method: 'flashback' }).state);
        toss = s.fields.pending_choices.find(c => c.entityId === 'faithless_looting_toss');
        expect(toss).toBeDefined();
        expect(toss!.id).not.toBe(firstChoiceId); // distinct choice id across the two firings
        const h2 = s.fields.hand.player_1!.map(c => c.id);
        const sub = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: h2.slice(0, 2) } });
        expect(sub.error).toBeUndefined();
        s = sub.state;
        expect(s.fields.exile.player_1!.map(c => c.id)).toContain('loot'); // exiled by flashback
    });
});
