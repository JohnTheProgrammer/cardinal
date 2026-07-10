// Per-card oracle test for Soul-Guide Lantern.
// "When this artifact enters, exile target card from a graveyard.
//  {T}, Sacrifice this artifact: Exile each opponent's graveyard.
//  {1}, {T}, Sacrifice this artifact: Draw a card."
import { MState, mtgCard, makeState, act, MtgCardInstance } from '../../tests/harness.js';

describe('Soul-Guide Lantern — graveyard hate + sac outlets', () => {
    // A ready artifact on the battlefield (controller counter set for the
    // draw ability, which reads instance.counters.controller).
    const lantern = (id: string) =>
        ({ ...mtgCard(id, 'soul_guide_lantern'), counters: { tapped: false, controller: 'player_1' } }) as MtgCardInstance;
    const castResolve = (s: MState, cardId: string) => {
        let t = act(s, 'CAST_SPELL', 'player_1', { cardId }).state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves, ETB trigger onto the stack
        return t;
    };
    // Resolve the on-stack ETB trigger(s) until the exile choice(s) are posted.
    const toExileChoice = (s: MState): MState => {
        for (let i = 0; i < 20; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc?.entityId === 'soul_guide_lantern_exile') return s;
            if (pc?.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
                continue;
            }
            if (s.fields.stack.length > 0) { s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state; continue; }
            break;
        }
        return s;
    };

    it('ETB exiles one chosen card from any graveyard (own or opponent)', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            hand: { player_1: [mtgCard('sgl', 'soul_guide_lantern')], player_2: [] },
            graveyard: { player_1: [mtgCard('mine', 'shock')], player_2: [mtgCard('g1', 'lightning_bolt'), mtgCard('g2', 'shock')] },
        });
        s = toExileChoice(castResolve(s, 'sgl'));
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'nope' } }).error).toMatch(/not in a graveyard/i);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'g1' } }).state;
        expect(s.fields.exile.player_2!.map(c => c.id)).toContain('g1');
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toEqual(['g2']);
    });

    it('totality: ETB with every graveyard empty posts NO choice (no deadlock)', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            hand: { player_1: [mtgCard('sgl', 'soul_guide_lantern')], player_2: [] },
            graveyard: { player_1: [], player_2: [] },
        });
        s = castResolve(s, 'sgl');
        expect(s.fields.pending_choices.some(c => c.entityId === 'soul_guide_lantern_exile')).toBe(false);
        expect(s.fields.stack.some(c => c.entityId === 'soul_guide_lantern_exile')).toBe(false);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'sgl')).toBe(true); // sits harmlessly
    });

    it('purge ({T}, Sacrifice): exiles each OPPONENT\'s graveyard, leaves your own', () => {
        let s = makeState({
            battlefield: { player_1: [lantern('sgl')], player_2: [] },
            graveyard: { player_1: [mtgCard('mine', 'shock')], player_2: [mtgCard('o1', 'lightning_bolt'), mtgCard('o2', 'shock')] },
        });
        let r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sgl', abilityKey: 'purge' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'sgl')).toBe(true); // self-sac cost paid immediately
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves
        expect(s.fields.graveyard.player_2 ?? []).toHaveLength(0);       // opponent's graveyard exiled
        expect(s.fields.exile.player_2!.map(c => c.id).sort()).toEqual(['o1', 'o2']);
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['mine', 'sgl']); // own graveyard untouched ('mine' stays; sgl there from the sac)
    });

    it('cantrip ({1}, {T}, Sacrifice): draws a card, lantern sacrificed', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            battlefield: { player_1: [lantern('sgl')], player_2: [] },
            deck: { player_1: [mtgCard('top', 'island')], player_2: [] },
        });
        let r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sgl', abilityKey: 'cantrip' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'sgl')).toBe(true); // sac cost paid
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1!.some(c => c.id === 'top')).toBe(true); // drew
    });
});
