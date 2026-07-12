// Per-card oracle test for Formidable Speaker — ETB "you may discard a card. If
// you do, search your library for a creature card, reveal it, put it into your
// hand, then shuffle." + "{1}, {T}: Untap another target permanent."
import { MState, mtgCard, makeState, readyCreature, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

// Cast Formidable Speaker (2G) and resolve → orate trigger onto the stack.
const resolveEnter = (s: MState) => {
    const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fs' });
    expect(cast.error).toBeUndefined();
    let t = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
    return t;
};
const tappedLand = (id: string, entityId: string) => ({ ...mtgCard(id, entityId), counters: { tapped: true } }) as MtgCardInstance;
const handIds = (s: MState, pid: string) => (s.fields.hand[pid] || []).map(c => c.id);

describe('Formidable Speaker', () => {
    it('ETB: discard a card to tutor a creature into your hand', () => {
        let s = makeState({
            floating: { player_1: '11G', player_2: '' },
            hand: { player_1: [mtgCard('fs', 'formidable_speaker'), mtgCard('junk', 'island')], player_2: [] },
            deck: { player_1: [mtgCard('bear', 'grizzly_bears'), mtgCard('d2', 'island'), mtgCard('d3', 'mountain')], player_2: [] },
        });
        s = resolveEnter(s);
        s = drainStack(s, (st, pc) => {
            if (pc.entityId === 'formidable_speaker_offer') return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'junk' } }).state;
            if (pc.entityId === 'formidable_speaker_search') return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'bear' } }).state;
            return null;
        });
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'junk')).toBe(true); // discarded
        expect(handIds(s, 'player_1')).toContain('bear');                           // tutored creature
    });

    it('DECLINE arm ("may"): { card: null } discards nothing and skips the search', () => {
        let s = makeState({
            floating: { player_1: '11G', player_2: '' },
            hand: { player_1: [mtgCard('fs', 'formidable_speaker'), mtgCard('junk', 'island')], player_2: [] },
            deck: { player_1: [mtgCard('bear', 'grizzly_bears')], player_2: [] },
        });
        s = resolveEnter(s);
        s = drainStack(s, (st, pc) => pc.entityId === 'formidable_speaker_offer'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } }).state : null);
        expect(s.fields.graveyard.player_1 ?? []).toHaveLength(0);
        expect(handIds(s, 'player_1')).toEqual(['junk']);            // Bear stays in the deck
        expect(s.fields.pending_choices).toHaveLength(0);            // no search posted
    });

    it('EMPTY UNIVERSE (totality): entering with an empty hand posts no offer', () => {
        let s = makeState({
            floating: { player_1: '11G', player_2: '' },
            hand: { player_1: [mtgCard('fs', 'formidable_speaker')], player_2: [] }, // nothing left after it leaves hand
            deck: { player_1: [mtgCard('bear', 'grizzly_bears')], player_2: [] },
        });
        s = resolveEnter(s);
        s = drainStack(s);
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'fs')).toBe(true);
    });

    it('search totality: discarding then finding no creature is a legal no-op find', () => {
        let s = makeState({
            floating: { player_1: '11G', player_2: '' },
            hand: { player_1: [mtgCard('fs', 'formidable_speaker'), mtgCard('junk', 'island')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain')], player_2: [] }, // no creature
        });
        s = resolveEnter(s);
        s = drainStack(s, (st, pc) => {
            if (pc.entityId === 'formidable_speaker_offer') return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'junk' } }).state;
            if (pc.entityId === 'formidable_speaker_search') return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: null } }).state;
            return null;
        });
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'junk')).toBe(true); // still discarded
        expect(handIds(s, 'player_1')).toHaveLength(0);                             // nothing tutored
    });

    it('{1},{T}: untaps another target permanent (spends {1}, taps the Speaker)', () => {
        let s = makeState({
            floating: { player_1: '1', player_2: '' },
            battlefield: { player_1: [readyCreature('fs', 'formidable_speaker'), tappedLand('l1', 'forest')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'fs', abilityKey: 'rouse', targets: ['l1'] });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'l1')!.counters!.tapped).toBe(false); // untapped
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'fs')!.counters!.tapped).toBe(true);  // {T} paid
        expect(s.counters.floating_mana.player_1).toBe('');
    });

    it('"another target": the Speaker cannot untap itself', () => {
        const s = makeState({
            floating: { player_1: '1', player_2: '' },
            battlefield: { player_1: [readyCreature('fs', 'formidable_speaker')], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'fs', abilityKey: 'rouse', targets: ['fs'] }).error).toMatch(/ANOTHER/i);
    });

    it('BATCHED: two rouse abilities resolving in one drain untap two different permanents (no clobber)', () => {
        let s = makeState({
            floating: { player_1: '11', player_2: '' },
            battlefield: { player_1: [readyCreature('s1', 'formidable_speaker'), readyCreature('s2', 'formidable_speaker'), tappedLand('l1', 'forest'), tappedLand('l2', 'island')], player_2: [] },
        });
        const a = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 's1', abilityKey: 'rouse', targets: ['l1'] });
        expect(a.error).toBeUndefined();
        const b = act(a.state, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 's2', abilityKey: 'rouse', targets: ['l2'] });
        expect(b.error).toBeUndefined();
        s = drainStack(b.state); // both abilities resolve
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'l1')!.counters!.tapped).toBe(false);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'l2')!.counters!.tapped).toBe(false);
    });
});
