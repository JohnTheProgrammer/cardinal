// Per-card oracle test for Cloak and Dagger, Entwined. Oracle:
//   Deathtouch, lifelink
//   When Cloak and Dagger enter, choose target opponent and up to one target
//   creature they control. They reveal their hand. You may exile a nonland card
//   from their hand or the chosen creature until Cloak and Dagger leave the
//   battlefield.
import { MState, mtgCard, makeState, readyCreature, act, handIds, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

/** Drive the stack: auto-order triggers, delegate other choices to onChoice,
 *  pass priority while the stack is non-empty. Bounded + error-checked. */
function drive(s: MState, onChoice: (s: MState, pc: MtgCardInstance) => MState | null): MState {
    for (let i = 0; i < 40; i++) {
        const pc = s.fields.pending_choices[0];
        if (pc) {
            if (pc.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
                if (r.error) throw new Error(r.error);
                s = r.state; continue;
            }
            const next = onChoice(s, pc);
            if (next) { s = next; continue; }
        }
        if (s.fields.stack.length > 0) {
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error);
            s = r.state; continue;
        }
        break;
    }
    return s;
}

describe('Cloak and Dagger, Entwined', () => {
    it('has deathtouch and lifelink', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('cd', 'cloak_and_dagger_entwined')], player_2: [] } });
        const cd = s.fields.battlefield.player_1!.find(c => c.id === 'cd')!;
        expect(hasKeyword(s, cd, 'deathtouch')).toBe(true);
        expect(hasKeyword(s, cd, 'lifelink')).toBe(true);
    });

    it('ETB exiles a nonland card from the opponent hand until it leaves; release returns it to hand', () => {
        let s = makeState({
            floating: { player_1: 'WBR', player_2: '' },
            hand: {
                player_1: [mtgCard('cd', 'cloak_and_dagger_entwined'), mtgCard('kill', 'lightning_bolt')],
                player_2: [mtgCard('bolt', 'lightning_bolt'), mtgCard('land', 'forest')],
            },
            battlefield: { player_1: [], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cd' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drive(s, (st, pc) => pc.entityId === 'cloak_and_dagger_entwined_exile'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'bolt' } }).state : null);
        // The nonland card is jailed; the land is untouched.
        expect((s.fields.exile.player_2 || []).map(c => c.id)).toEqual(['bolt']);
        expect((s.fields.exile.player_2 || [])[0]!.counters!.jailedBy).toBeTruthy();
        expect(handIds(s, 'player_2')).toEqual(['land']);

        // Kill Cloak and Dagger (2 toughness) with a bolt → the card returns to hand.
        const cd = s.fields.battlefield.player_1!.find(c => c.entityId === 'cloak_and_dagger_entwined')!;
        s = { ...s, counters: { ...s.counters, floating_mana: { player_1: 'R', player_2: '' } } } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'kill', targets: [cd.id] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drive(s, () => null);
        expect(s.fields.battlefield.player_1!.some(c => c.id === cd.id)).toBe(false); // Cloak dead
        expect(handIds(s, 'player_2').sort()).toEqual(['bolt', 'land']); // bolt returned to hand
        expect((s.fields.exile.player_2 || [])).toHaveLength(0);
    });

    it('the exile is a "may" — declining leaves the opponent hand intact', () => {
        let s = makeState({
            floating: { player_1: 'WBR', player_2: '' },
            hand: {
                player_1: [mtgCard('cd', 'cloak_and_dagger_entwined')],
                player_2: [mtgCard('bolt', 'lightning_bolt')],
            },
            battlefield: { player_1: [], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cd' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        let saw = false;
        s = drive(s, (st, pc) => {
            if (pc.entityId !== 'cloak_and_dagger_entwined_exile') return null;
            saw = true;
            return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } }).state;
        });
        expect(saw).toBe(true);
        expect((s.fields.exile.player_2 || [])).toHaveLength(0);
        expect(handIds(s, 'player_2')).toEqual(['bolt']); // nothing exiled
    });

    it('an opponent with an empty hand and no creatures still resolves — decline is the only legal answer (totality)', () => {
        let s = makeState({
            floating: { player_1: 'WBR', player_2: '' },
            hand: { player_1: [mtgCard('cd', 'cloak_and_dagger_entwined')], player_2: [] },
            battlefield: { player_1: [], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cd' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        let saw = false;
        s = drive(s, (st, pc) => {
            if (pc.entityId !== 'cloak_and_dagger_entwined_exile') return null;
            saw = true;
            // Nothing to seize — the decline arm must be accepted.
            const bad = act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'ghost' } });
            expect(bad.error).toBeTruthy();
            return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } }).state;
        });
        expect(saw).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'cloak_and_dagger_entwined')).toBe(true);
    });

    // BATCHED: two Cloak-and-Daggers (different controllers, so the legend rule
    // stays out of it) each jail a hand card; a single Day of Judgment kills BOTH
    // in one batch → both `release` triggers fire and each returns ITS card.
    it('BATCHED: two Cloaks wiped at once — each release returns its own jailed card', () => {
        let s = makeState({
            floating: { player_1: 'WWWW', player_2: '' }, // Day of Judgment 2WW
            hand: { player_1: [mtgCard('doj', 'day_of_judgment')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('c1', 'cloak_and_dagger_entwined')],
                player_2: [readyCreature('c2', 'cloak_and_dagger_entwined')],
            },
        });
        s = { ...s,
            effects: [
                { instanceId: 'r1', sourceInstanceId: 'c1', sourceTemplateId: 'cloak_and_dagger_entwined', kind: 'trigger', key: 'release', order: 0 },
                { instanceId: 'r2', sourceInstanceId: 'c2', sourceTemplateId: 'cloak_and_dagger_entwined', kind: 'trigger', key: 'release', order: 1 },
            ],
            fields: { ...s.fields, exile: {
                player_2: [{ ...mtgCard('n1', 'lightning_bolt'), owner: 'player_2', counters: { jailedBy: 'c1', jailedFrom: 'hand' } } as MtgCardInstance],
                player_1: [{ ...mtgCard('n2', 'lightning_bolt'), owner: 'player_1', counters: { jailedBy: 'c2', jailedFrom: 'hand' } } as MtgCardInstance],
            } },
        } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'doj' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // both Cloaks die in one batch
        s = drive(s, () => null); // order + resolve both release triggers
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'cloak_and_dagger_entwined')).toBe(false);
        expect(s.fields.battlefield.player_2!.some(c => c.entityId === 'cloak_and_dagger_entwined')).toBe(false);
        expect(handIds(s, 'player_2')).toEqual(['n1']); // c1 released its jailed card
        expect(handIds(s, 'player_1')).toEqual(['n2']); // c2 released its jailed card
        expect((s.fields.exile.player_1 || [])).toHaveLength(0);
        expect((s.fields.exile.player_2 || [])).toHaveLength(0);
    });
});
