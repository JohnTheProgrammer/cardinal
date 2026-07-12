// Per-card oracle test: Natural Order — sacrifice a green creature as an
// ADDITIONAL COST (paid at cast, before the stack), then search for a green
// creature and put it directly onto the battlefield (not hand — no "play").
import { MState, makeState, mtgCard, readyCreature, act } from '../../tests/harness.js';

describe('Natural Order', () => {
    it('cannot be cast without a green creature to sacrifice', () => {
        const s = makeState({
            floating: { player_1: 'GGGG' },
            hand: { player_1: [mtgCard('no', 'natural_order')] },
            battlefield: { player_1: [readyCreature('mom', 'mother_of_runes')] }, // white — doesn't qualify
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'no', payment: { sacrifice: ['mom'] } });
        expect(cast.error).toBeTruthy();
    });

    it('sacrifices the chosen green creature and puts the found green creature directly onto the battlefield', () => {
        let s = makeState({
            floating: { player_1: 'GGGG' },
            hand: { player_1: [mtgCard('no', 'natural_order')] },
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears')] },
            deck: {
                player_1: [
                    mtgCard('mom2', 'mother_of_runes'), // white — should not match
                    mtgCard('elf', 'elvish_mystic'), // green — the target
                ],
            },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'no', payment: { sacrifice: ['bear'] } });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        // The sacrifice is paid AS PART OF THE COST — immediately on cast,
        // BEFORE the spell has even resolved (still sitting on the stack,
        // no priority pass yet). CR 601.2h: costs are paid when a spell is cast.
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'bear')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'bear')).toBe(true);
        expect(s.fields.stack.some(c => c.id === 'no')).toBe(true); // spell is still on the stack, unresolved

        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves -> posts the search choice
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'bear')).toBe(true); // still sacrificed

        const bad = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'mom2' } });
        expect(bad.error).toBeTruthy(); // white creature doesn't match "a green creature card"

        const good = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'elf' } });
        expect(good.error).toBeUndefined();
        s = good.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'elf')).toBe(true); // onto the battlefield
        expect(s.fields.hand.player_1!.some(c => c.id === 'elf')).toBe(false); // NOT into hand
    });
});
