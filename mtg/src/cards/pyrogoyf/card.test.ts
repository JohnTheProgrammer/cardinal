// Per-card oracle test for Pyrogoyf.
//   goyf_cda — "Pyrogoyf's power is equal to the number of card types among
//               cards in all graveyards and its toughness is that number + 1."
//   flare    — "Whenever this creature or another Lhurgoyf creature you control
//               enters, that creature deals damage equal to its power to any target."
import { MState, mtgCard, makeState, act, calculatePower, calculateToughness, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
const flareRow = (iid: string, src: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'pyrogoyf', key: 'flare', kind: 'trigger' as const, order: 0 });
// The self-CDA is a printed static modifier a real entry registers; a hand-built
// board must inject it (mirrors barrowgoyf's cdaRow).
const cdaRow = (src: string) =>
    ({ instanceId: `goyf_cda_${src}`, sourceInstanceId: src, sourceTemplateId: 'pyrogoyf', key: 'goyf_cda', kind: 'modifier' as const, order: 0, targetId: src });

// Pass priority (auto-ordering same-controller triggers) until an 'aim' choice
// posts — the flare trigger resolves off the stack (CR 603.3) before it prompts.
function advanceToAim(s: MState): MState {
    for (let i = 0; i < 30; i++) {
        if (s.fields.pending_choices.some(c => c.entityId === 'pyrogoyf_aim')) return s;
        const pc = s.fields.pending_choices[0];
        if (pc?.entityId === 'order_triggers') {
            const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
            const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
            if (r.error) throw new Error(r.error); s = r.state; continue;
        }
        if (pc) throw new Error(`unexpected choice '${pc.entityId}'`);
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error); s = r.state;
    }
    throw new Error('advanceToAim exceeded its bound');
}

// Answer every Pyrogoyf 'aim' choice at player_2's face, resolving flare_hit off
// the stack. Bounded + error-checked.
function driveAimAtFace(s: MState): MState {
    for (let i = 0; i < 40; i++) {
        const pc = s.fields.pending_choices[0];
        if (pc?.entityId === 'order_triggers') {
            const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
            const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
            if (r.error) throw new Error(r.error); s = r.state; continue;
        }
        if (pc?.entityId === 'pyrogoyf_aim') {
            const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { target: 'player_2' } });
            if (r.error) throw new Error(r.error); s = r.state; continue;
        }
        if (pc) break;
        if (s.fields.stack.length > 0) {
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error); s = r.state; continue;
        }
        break;
    }
    return s;
}

// p1 graveyard: land + instant; p2 graveyard: creature → 3 card types across all
// graveyards → Pyrogoyf is 3/4.
const threeTypeGraves = () => ({
    graveyard: {
        player_1: [mtgCard('gl', 'island'), mtgCard('gi', 'lightning_bolt')],
        player_2: [mtgCard('gc', 'grizzly_bears')],
    },
});

describe('Pyrogoyf', () => {
    it('CDA: power = card types across ALL graveyards, toughness = that + 1', () => {
        let s = makeState({
            ...threeTypeGraves(),
            battlefield: { player_1: [onField('py', 'pyrogoyf')], player_2: [] },
        });
        s = { ...s, effects: [cdaRow('py')] } as MState;
        const py = s.fields.battlefield.player_1!.find(c => c.id === 'py')!;
        expect(calculatePower(s, py)).toBe(3);      // land + instant + creature
        expect(calculateToughness(s, py)).toBe(4);  // 3 + 1
    });

    it('CDA is dynamic: an empty universe of graveyards makes it 0/1', () => {
        let s = makeState({
            graveyard: { player_1: [], player_2: [] },
            battlefield: { player_1: [onField('py', 'pyrogoyf')], player_2: [] },
        });
        s = { ...s, effects: [cdaRow('py')] } as MState;
        const py = s.fields.battlefield.player_1!.find(c => c.id === 'py')!;
        expect(calculatePower(s, py)).toBe(0);
        expect(calculateToughness(s, py)).toBe(1);
    });

    it('flare on its OWN entry: deals damage equal to its power to any target', () => {
        let s = makeState({ floating: { player_1: 'RRRR', player_2: '' }, // {3}{R}
            ...threeTypeGraves(),
            hand: { player_1: [mtgCard('py', 'pyrogoyf')], player_2: [] } });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'py' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Pyrogoyf resolves & enters → flare on the stack
        s = driveAimAtFace(s);
        expect(s.counters.health.player_2).toBe(17);       // 3 power → 3 damage
    });

    it('flare BATCHED: two watching Lhurgoyfs fire off ONE entry (distinct choices, no window collision) — opponent\'s Lhurgoyf stays silent', () => {
        // p1 owns pyro1; p2 owns pyro_opp (a Lhurgoyf they control). p1 casts pyro2.
        // pyro1 (another Lhurgoyf p1 controls) + pyro2 (self) both fire, shooter = pyro2;
        // pyro_opp must NOT fire (pyro2 is not a Lhurgoyf THEY control).
        let s = makeState({ floating: { player_1: 'RRRR', player_2: '' },
            ...threeTypeGraves(),
            hand: { player_1: [mtgCard('pyro2', 'pyrogoyf')], player_2: [] },
            battlefield: { player_1: [onField('pyro1', 'pyrogoyf')], player_2: [onField('pyro_opp', 'pyrogoyf')] } });
        s = { ...s, effects: [flareRow('f1', 'pyro1'), flareRow('fo', 'pyro_opp'), cdaRow('pyro1'), cdaRow('pyro_opp')] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'pyro2' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // pyro2 enters → two flares
        s = driveAimAtFace(s);
        // No 'aim' choice ever belonged to player_2 — proven by the damage total.
        expect(s.fields.pending_choices.some(c => c.entityId === 'pyrogoyf_aim')).toBe(false); // both answered
        expect(s.counters.health.player_2).toBe(14);       // 3 + 3 (two distinct firings; opp silent)
    });

    it('flare TOTALITY: zero power still posts a satisfiable choice; resolving deals no damage', () => {
        let s = makeState({ floating: { player_1: 'RRRR', player_2: '' },
            graveyard: { player_1: [], player_2: [] }, // no card types → power 0
            hand: { player_1: [mtgCard('py', 'pyrogoyf')], player_2: [] } });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'py' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // enters → flare on the stack
        s = advanceToAim(s);                                // fires regardless of power
        expect(s.fields.pending_choices.some(c => c.entityId === 'pyrogoyf_aim')).toBe(true); // has a legal (player) answer
        s = driveAimAtFace(s);
        expect(s.counters.health.player_2).toBe(20);       // 0 power → 0 damage dealt
    });

    it('aim rejects an illegal target (a card that is neither creature, planeswalker nor player)', () => {
        let s = makeState({ floating: { player_1: 'RRRR', player_2: '' },
            ...threeTypeGraves(),
            hand: { player_1: [mtgCard('py', 'pyrogoyf')], player_2: [] } });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'py' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = advanceToAim(s);
        const aim = s.fields.pending_choices.find(c => c.entityId === 'pyrogoyf_aim')!;
        expect(aim).toBeDefined();
        expect(act(s, 'SUBMIT_CHOICE', aim.counters!.chooser as string, { answer: { target: 'nonexistent_id' } }).error)
            .toMatch(/not a legal target/i);
    });
});
