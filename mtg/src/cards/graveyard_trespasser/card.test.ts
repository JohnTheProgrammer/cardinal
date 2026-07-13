// Per-card oracle test for Graveyard Trespasser // Graveyard Glutton — the
// day/night cycle (CR 726, no divergence): casting it makes it day; a
// spell-less turn brings night (→ Glutton); two spells in a turn bring day
// back (→ Trespasser); a daybound card entering at night enters as its
// night face. Plus the Glutton's two-card plunder with per-creature drain.
import { MState, mtgCard, makeState, act, drainStack, passUntil } from '../../tests/harness.js';

const submit = (s: MState, pid: string, answer: unknown) => {
    const pc = (s.fields.pending_choices ?? [])[0]!;
    expect(pc).toBeDefined();
    const r = act(s, 'SUBMIT_CHOICE', pid, { choiceId: pc.id, answer });
    if (r.error) throw new Error(`submit: ${r.error}`);
    return drainStack(r.state);
};
const decks = () => ({
    player_1: [mtgCard('pd1', 'island'), mtgCard('pd2', 'island'), mtgCard('pd3', 'island'), mtgCard('pd4', 'island')],
    player_2: [mtgCard('qd1', 'island'), mtgCard('qd2', 'island'), mtgCard('qd3', 'island'), mtgCard('qd4', 'island')],
});

describe('Graveyard Trespasser — the day/night cycle', () => {
    it('cast → day; a spell-less turn → night (Glutton); two spells → day again (Trespasser)', () => {
        let s = makeState({
            floating: { player_1: 'CCB', player_2: '' },
            hand: { player_1: [mtgCard('gt', 'graveyard_trespasser')], player_2: [] },
            deck: decks(),
        });
        expect(s.counters.day_night).toBe('');
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'gt' }).state);
        s = drainStack(s);
        expect(s.counters.day_night).toBe('day'); // CR 726.1a
        // Cross to player_2's turn (player_1 cast ONE spell — day holds),
        // then to player_1's turn (player_2 cast NOTHING — night falls).
        s = passUntil(s, 'main1', 'player_2');
        expect(s.counters.day_night).toBe('day');
        s = passUntil(s, 'main1', 'player_1');
        expect(s.counters.day_night).toBe('night');
        const wolf = s.fields.battlefield.player_1!.find(c => c.id === 'gt')!;
        expect(wolf.entityId).toBe('graveyard_glutton'); // transformed
        // Two spells this turn → day breaks next untap; the wolf calms.
        s = { ...s, counters: { ...s.counters, spells_cast_this_turn: { ...s.counters.spells_cast_this_turn, player_1: 2 } } };
        s = passUntil(s, 'main1', 'player_2');
        expect(s.counters.day_night).toBe('day');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'gt')!.entityId).toBe('graveyard_trespasser');
    });

    it('a daybound card entering at NIGHT enters as the Glutton (CR 726.4)', () => {
        let s = makeState({
            floating: { player_1: 'CCB', player_2: '' },
            hand: { player_1: [mtgCard('gt', 'graveyard_trespasser')], player_2: [] },
        });
        s = { ...s, counters: { ...s.counters, day_night: 'night' } };
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'gt' }).state);
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'gt')!.entityId).toBe('graveyard_glutton');
    });
});

describe('Graveyard Glutton — the night face plunder', () => {
    it('exiles up to TWO cards from ANY graveyards; each creature card drains 1', () => {
        let s = makeState({
            floating: { player_1: 'CCB', player_2: '' },
            hand: { player_1: [mtgCard('gt', 'graveyard_trespasser')], player_2: [] },
            graveyard: {
                player_1: [mtgCard('g1', 'grizzly_bears')],
                player_2: [mtgCard('g2', 'doomed_traveler'), mtgCard('g3', 'island')],
            },
        });
        s = { ...s, counters: { ...s.counters, day_night: 'night' } };
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'gt' }).state);
        s = drainStack(s);
        // The GLUTTON's ETB fired (it entered as the night face): two cards,
        // cross-graveyard, both creatures → drain 2.
        s = submit(s, 'player_1', { cards: ['g1', 'g2'] });
        expect(s.fields.exile.player_1!.map(c => c.id)).toContain('g1');
        expect(s.fields.exile.player_2!.map(c => c.id)).toContain('g2');
        expect(s.counters.health.player_1).toBe(22);
        expect(s.counters.health.player_2).toBe(18);
    });
});
