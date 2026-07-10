// Per-card oracle test for Sheoldred's Edict (co-located with card.ts).
// Oracle: Choose one — each opponent sacrifices a nontoken creature / a
// creature token / a planeswalker OF THEIR CHOICE. Driver from the harness.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const token = (id: string, entityId: string) =>
    ({ ...readyCreature(id, entityId), isToken: true }) as MtgCardInstance;
const land = (id: string) =>
    ({ ...mtgCard(id, 'island'), counters: { tapped: false } }) as MtgCardInstance;
const pw = (id: string, entityId: string) =>
    ({ ...mtgCard(id, entityId), counters: { loyalty: 3 } }) as MtgCardInstance;

const castEdict = (s: MState, mode: string) => {
    const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'edict', targets: [], options: [mode] });
    expect(cast.error).toBeUndefined();
    const t = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
    return act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // resolve → opponent's pick posts
};

describe("Sheoldred's Edict — mode-gated forced sacrifice, opponent's choice", () => {
    it('nontoken mode: opponent picks a nontoken creature; token and land are rejected', () => {
        let s = makeState({
            floating: { player_1: 'CB', player_2: '' },
            hand: { player_1: [mtgCard('edict', 'sheoldreds_edict')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('real', 'psychic_frog'), token('tok', 'spectral_sailor'), land('ld')] },
        });
        s = castEdict(s, 'nontoken');
        expect(s.fields.pending_choices[0]!.counters!.chooser).toBe('player_2');
        // Fail-closed guard (bug class d): a token, a land, or a bogus id are all rejected.
        expect(act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { sacrifice: 'tok' } }).error).toMatch(/nontoken creature/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { sacrifice: 'ld' } }).error).toBeTruthy();
        expect(act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { sacrifice: 'nope' } }).error).toMatch(/not a permanent you control/i);
        const done = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { sacrifice: 'real' } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('real');
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'real')).toBe(false);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'ld')).toBe(true); // land untouched
    });

    it('token mode: only a creature token qualifies (a real creature is rejected)', () => {
        let s = makeState({
            floating: { player_1: 'CB', player_2: '' },
            hand: { player_1: [mtgCard('edict', 'sheoldreds_edict')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('real', 'psychic_frog'), token('tok', 'spectral_sailor')] },
        });
        s = castEdict(s, 'token');
        expect(act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { sacrifice: 'real' } }).error).toMatch(/creature token/i);
        const done = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { sacrifice: 'tok' } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'tok')).toBe(false);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'real')).toBe(true);
    });

    it('planeswalker mode: sacrifices a planeswalker, emitting a planeswalker death (not a creature death)', () => {
        // A Blood Artist (creature-death watcher) must stay silent on the PW death.
        let s = makeState({
            floating: { player_1: 'CB', player_2: '' },
            hand: { player_1: [mtgCard('edict', 'sheoldreds_edict')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('ba', 'blood_artist')],
                player_2: [pw('pw', 'jaya_fiery_negotiator'), readyCreature('real', 'psychic_frog')],
            },
        });
        s = castEdict(s, 'planeswalker');
        // The creature is not a legal pick under planeswalker mode.
        expect(act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { sacrifice: 'real' } }).error).toMatch(/planeswalker/i);
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { sacrifice: 'pw' } }).state;
        s = drainStack(s);
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('pw');
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'real')).toBe(true);
        // Blood Artist did not fire: no drain choice, no life moved.
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.counters.health.player_1).toBe(20);
        expect(s.counters.health.player_2).toBe(20);
    });

    it('totality: an opponent with no qualifying permanent gets NO pending choice (spell resolves clean)', () => {
        // nontoken mode, opponent controls only a token creature and a land →
        // forceSacrifice must post nothing rather than an unsatisfiable choice.
        let s = makeState({
            floating: { player_1: 'CB', player_2: '' },
            hand: { player_1: [mtgCard('edict', 'sheoldreds_edict')], player_2: [] },
            battlefield: { player_1: [], player_2: [token('tok', 'spectral_sailor'), land('ld')] },
        });
        s = castEdict(s, 'nontoken');
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.stack).toHaveLength(0);
        expect(s.fields.battlefield.player_2!.map(c => c.id).sort()).toEqual(['ld', 'tok']);
    });
});
