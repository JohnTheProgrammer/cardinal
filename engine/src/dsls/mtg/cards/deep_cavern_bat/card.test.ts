// Per-card oracle test, co-located with the card def.
import { MState, makeState, mtgCard, act } from '../../tests/harness.js';

describe('Deep-Cavern Bat — flying, lifelink; ETB may exile a nonland from target opponent\'s hand until it leaves', () => {
    function drive(s: MState, onChoice: (s: MState, pc: MState['fields']['pending_choices'][number]) => MState | null): MState {
        let t = s;
        for (let i = 0; i < 40; i++) {
            const pc = t.fields.pending_choices[0];
            if (pc) {
                if (pc.entityId === 'order_triggers') {
                    const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                    t = act(t, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
                    continue;
                }
                const next = onChoice(t, pc);
                if (next) { t = next; continue; }
                break;
            }
            if (t.fields.stack.length > 0) { t = act(t, 'EXCHANGE_PRIORITY', t.counters.priority!).state; continue; }
            break;
        }
        return t;
    }

    it('exiles a chosen nonland card from the opponent hand until it leaves the battlefield', () => {
        let s = makeState({
            floating: { player_1: 'BB', player_2: '' },
            hand: { player_1: [mtgCard('bat', 'deep_cavern_bat')], player_2: [mtgCard('bolt', 'lightning_bolt'), mtgCard('land', 'forest')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bat' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Bat resolves → ETB trigger
        s = drive(s, (t, pc) => pc.entityId === 'deep_cavern_bat_exile'
            ? act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'bolt' } }).state : null);
        expect((s.fields.exile.player_2 || []).map(c => c.id)).toEqual(['bolt']);
        expect((s.fields.hand.player_2 || []).map(c => c.id)).toEqual(['land']);
    });

    it('declining is legal even with a nonland present (optional, not mandatory)', () => {
        let s = makeState({
            floating: { player_1: 'BB', player_2: '' },
            hand: { player_1: [mtgCard('bat', 'deep_cavern_bat')], player_2: [mtgCard('bolt', 'lightning_bolt')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bat' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drive(s, (t, pc) => pc.entityId === 'deep_cavern_bat_exile'
            ? act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } }).state : null);
        expect(s.fields.exile.player_2 ?? []).toHaveLength(0);
        expect((s.fields.hand.player_2 || []).map(c => c.id)).toEqual(['bolt']);
    });

    it('returns the exiled card when the Bat leaves the battlefield', () => {
        let s = makeState({
            floating: { player_1: 'BBR', player_2: '' },
            hand: { player_1: [mtgCard('bat', 'deep_cavern_bat'), mtgCard('shock', 'shock')], player_2: [mtgCard('bolt', 'lightning_bolt')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bat' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drive(s, (t, pc) => pc.entityId === 'deep_cavern_bat_exile'
            ? act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'bolt' } }).state : null);
        expect(s.fields.exile.player_2!.some(c => c.id === 'bolt')).toBe(true);
        // Kill the 1/1 Bat: shock deals 2.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shock', targets: ['bat'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drive(s, () => null); // the release trigger resolves off the stack
        expect(s.fields.hand.player_2!.some(c => c.id === 'bolt')).toBe(true); // returned
        expect(s.fields.exile.player_2 ?? []).toHaveLength(0);
    });
});
