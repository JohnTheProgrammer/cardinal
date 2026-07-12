// Per-card oracle test for the Inkling token. Minted by Emeritus of Truce's
// ETB: "target player creates a 1/1 white and black Inkling creature token
// with flying."
import { MState, mtgCard, makeState, act, drainStack, calculatePower, calculateToughness, hasKeyword, instanceColors, currentTypes, MtgCardInstance } from '../../tests/harness.js';

describe('Inkling token (minted by Emeritus of Truce)', () => {
    function drive(s: MState, player: string): MState {
        for (let i = 0; i < 40; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc && pc.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
                if (r.error) throw new Error(r.error);
                s = r.state; continue;
            }
            if (pc && pc.entityId === 'emeritus_of_truce_inkling') {
                const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { player } });
                if (r.error) throw new Error(r.error);
                s = r.state; continue;
            }
            if (pc) break;
            if (s.fields.stack.length > 0) {
                const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
                if (r.error) throw new Error(r.error);
                s = r.state; continue;
            }
            break;
        }
        return s;
    }

    it('creates a 1/1 white-and-black flying Inkling for the chosen player', () => {
        let s = makeState({
            floating: { player_1: 'CWW', player_2: '' }, // {1}{W}{W}
            hand: { player_1: [mtgCard('tru', 'emeritus_of_truce')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tru' });
        expect(cast.error).toBeUndefined();
        s = drive(cast.state, 'player_1');

        const ink = s.fields.battlefield.player_1!.find(c => c.entityId === 'inkling_token')! as MtgCardInstance;
        expect(ink).toBeDefined();
        expect(currentTypes(s, ink)).toEqual(['creature']);
        expect(calculatePower(s, ink)).toBe(1);
        expect(calculateToughness(s, ink)).toBe(1);
        expect(hasKeyword(s, ink, 'flying')).toBe(true);
        expect(instanceColors(ink).sort()).toEqual(['B', 'W']);
    });

    it('the chosen player can be the OPPONENT — the token lands on their battlefield, not the caster\'s', () => {
        let s = makeState({
            floating: { player_1: 'CWW', player_2: '' },
            hand: { player_1: [mtgCard('tru', 'emeritus_of_truce')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tru' });
        expect(cast.error).toBeUndefined();
        s = drive(cast.state, 'player_2');

        expect(s.fields.battlefield.player_2!.some(c => c.entityId === 'inkling_token')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'inkling_token')).toBe(false);
    });
});
