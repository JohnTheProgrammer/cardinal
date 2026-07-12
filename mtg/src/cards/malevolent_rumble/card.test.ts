// Per-card oracle test for Malevolent Rumble: reveal top 4, may put a
// PERMANENT card among them into hand (land counts as a permanent type),
// the rest go to the graveyard, then create a 0/1 Eldrazi Spawn token that
// sacrifices for {C}. Reference for the shared dig_bin pattern: six/card.ts,
// town_greeter/card.ts.
import { MState, makeState, mtgCard, act } from '../../tests/harness.js';

describe('Malevolent Rumble — reveal 4, keep a permanent, bin the rest, make a 0/1 Eldrazi Spawn', () => {
    it('taking the permanent puts it in hand; the non-permanents AND any un-taken permanent go to the graveyard', () => {
        let s: MState = makeState({
            floating: { player_1: 'CG', player_2: '' },
            hand: { player_1: [mtgCard('rumble', 'malevolent_rumble')], player_2: [] },
            deck: {
                player_1: [
                    mtgCard('instant1', 'shock'),      // non-permanent
                    mtgCard('creature1', 'llanowar_elves'), // permanent — the one we'll take
                    mtgCard('land1', 'island'),         // permanent, but we decline it
                    mtgCard('sorc1', 'lorien_revealed'), // non-permanent
                ],
                player_2: [],
            },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'rumble' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → reveal + posts dig_bin
        expect(s.fields.pending_choices[0]!.entityId).toBe('dig_bin');
        // A non-permanent is rejected.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'instant1' } }).error).toMatch(/does not match/i);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'creature1' } }).state;

        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['creature1']);
        const gy = s.fields.graveyard.player_1!.map(c => c.id).sort();
        // The sorcery itself joins the graveyard on resolution too.
        expect(gy).toEqual(['instant1', 'land1', 'rumble', 'sorc1']);
        expect(s.fields.deck.player_1!).toHaveLength(0);
        // The Eldrazi Spawn token was created regardless of the pick.
        const spawn = s.fields.battlefield.player_1!.find(c => c.entityId === 'eldrazi_spawn_token');
        expect(spawn).toBeDefined();
    });

    it('declining ("card: null") sends ALL four revealed cards to the graveyard, and the token still appears', () => {
        let s: MState = makeState({
            floating: { player_1: 'CG', player_2: '' },
            hand: { player_1: [mtgCard('rumble', 'malevolent_rumble')], player_2: [] },
            deck: {
                player_1: [
                    mtgCard('c1', 'llanowar_elves'), mtgCard('c2', 'island'),
                    mtgCard('c3', 'shock'), mtgCard('c4', 'lorien_revealed'),
                ],
                player_2: [],
            },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'rumble' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } }).state;
        expect(s.fields.hand.player_1!).toHaveLength(0);
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['c1', 'c2', 'c3', 'c4', 'rumble']);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'eldrazi_spawn_token')).toBe(true);
    });

    it('the Eldrazi Spawn token is a 0/1 that sacrifices itself to add {C}', () => {
        let s: MState = makeState({
            battlefield: {
                player_1: [{ ...mtgCard('spawn', 'eldrazi_spawn_token'), counters: { tapped: false, summoningSickness: false, damage: 0 } }],
                player_2: [],
            },
        });
        expect(s.fields.battlefield.player_1![0]!.types).toContain('creature');
        const tap = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'spawn', abilityKey: 'c' });
        expect(tap.error).toBeUndefined();
        s = tap.state;
        expect(s.counters.floating_mana.player_1).toBe('C');
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'spawn')).toBe(false); // sacrificed
    });
});
