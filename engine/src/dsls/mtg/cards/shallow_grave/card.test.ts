import { MState, makeState, mtgCard, act, drainStack, passUntil } from '../../tests/harness.js';

describe('Shallow Grave — reanimate the TOP creature card of your graveyard, haste, exile at next end step', () => {
    it('reanimates the sole creature in the graveyard with haste, then exiles it at the next end step', () => {
        let s = makeState({
            floating: { player_1: '1B' },
            hand: { player_1: [mtgCard('sg', 'shallow_grave')] },
            graveyard: { player_1: [mtgCard('bear', 'soldier_token')] },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sg', targets: [] });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves: reanimates 'bear'

        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'bear');
        expect(bear).toBeDefined();

        // Cross into the end step: the delayed exile-doom trigger posts there.
        s = passUntil(s, 'end', 'player_1');
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'bear')).toBe(false);
        expect(s.fields.exile.player_1!.some(c => c.id === 'bear')).toBe(true);
    });

    // Oracle: "the TOP creature card of your graveyard" — the most RECENTLY
    // put-there card. The graveyard array is append-only (moveEntity pushes to
    // the END; a later CREATURE_DIED sits at the HIGHER index), so
    // shallowGraveActions (cards/shared/builders.ts) now scans from the top of
    // the pile (highest index) for the newest creature. Serves shallow_grave,
    // carnage_crimson_chaos, and corpse_dance alike.
    it('reanimates the newest (topmost) creature when two are in the graveyard', () => {
        let s = makeState({
            floating: { player_1: '1B' },
            hand: { player_1: [mtgCard('sg', 'shallow_grave')] },
            // 'older' was put into the graveyard first (lower array index);
            // 'newer' arrived later (higher array index) — i.e. it is the
            // TRUE top of the pile per CR "top card of your graveyard".
            graveyard: { player_1: [mtgCard('older', 'soldier_token'), mtgCard('newer', 'soldier_artifact_token')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sg', targets: [] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves

        expect(s.fields.battlefield.player_1!.some(c => c.id === 'newer')).toBe(true); // ORACLE: top = most recent
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'older')).toBe(false);
    });
});
