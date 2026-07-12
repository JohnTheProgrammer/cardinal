// Per-card oracle test. Seachrome Coast: "This land enters tapped unless you
// control two or fewer other lands. {T}: Add {W} or {U}." — i.e. untapped
// with <=2 other lands, tapped at 3+ other lands.
import { MState, makeState, mtgCard, act } from '../../tests/harness.js';

const land = (id: string, entityId: string) => ({ ...mtgCard(id, entityId), counters: { tapped: false } });

describe('Seachrome Coast — fastland (untapped at <=2 other lands, else tapped)', () => {
    it('enters untapped when you control two or fewer other lands', () => {
        let s: MState = makeState({
            hand: { player_1: [mtgCard('sec', 'seachrome_coast')] },
            battlefield: { player_1: [land('l1', 'island'), land('l2', 'plains')] }, // 2 other lands
        });
        const r = act(s, 'PLAY_LAND', 'player_1', { cardId: 'sec' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'sec')!.counters?.tapped).toBe(false);
    });

    it('enters tapped when you control three or more other lands', () => {
        let s: MState = makeState({
            hand: { player_1: [mtgCard('sec', 'seachrome_coast')] },
            battlefield: { player_1: [land('l1', 'island'), land('l2', 'plains'), land('l3', 'swamp')] }, // 3 other lands
        });
        const r = act(s, 'PLAY_LAND', 'player_1', { cardId: 'sec' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'sec')!.counters?.tapped).toBe(true);
    });
});
