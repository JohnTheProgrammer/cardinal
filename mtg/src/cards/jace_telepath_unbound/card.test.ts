// Per-card oracle test for Jace, Telepath Unbound (back face, planeswalker).
//   +1 dampen        — up to one target creature gets -2/-0 until your next turn.
//   −3 flashback_gift — may cast target instant/sorcery from your graveyard this
//                       turn; if it would be regraved, exile it instead.
//   −9 mindstorm      — emblem: "Whenever you cast a spell, target opponent
//                       mills five cards."
import { MState, mtgCard, makeState, readyCreature, act, calculatePower, calculateToughness, MtgCardInstance } from '../../tests/harness.js';

const jace = (loyalty: number) =>
    ({ ...mtgCard('jace', 'jace_telepath_unbound'), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;

const resolveStack = (s: MState): MState => {
    for (let i = 0; i < 40 && (s.fields.stack.length > 0 || s.fields.pending_choices.some(c => c.entityId === 'order_triggers')); i++) {
        const pc = s.fields.pending_choices.find(c => c.entityId === 'order_triggers');
        if (pc) {
            const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
            s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
            continue;
        }
        if (s.fields.pending_choices.length > 0) break;
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
};
const jc = (s: MState) => s.fields.battlefield.player_1!.find(c => c.id === 'jace')!;

describe('Jace, Telepath Unbound — three loyalty abilities', () => {
    it('+1 dampen: a target creature gets -2/-0 (power only) and loyalty rises to 6', () => {
        let s = makeState({ battlefield: { player_1: [jace(5)], player_2: [readyCreature('goyf', 'grief')] } });
        const base = calculatePower(s, s.fields.battlefield.player_2!.find(c => c.id === 'goyf')!);
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'dampen', targets: ['goyf'] });
        expect(r.error).toBeUndefined();
        expect(jc(r.state).counters!.loyalty).toBe(6);
        s = resolveStack(r.state);
        const goyf = s.fields.battlefield.player_2!.find(c => c.id === 'goyf')!;
        expect(calculatePower(s, goyf)).toBe(base - 2);
        expect(calculateToughness(s, goyf)).toBe(2); // toughness untouched
    });

    it('+1 dampen is "up to one" — activating with no target still resolves and raises loyalty', () => {
        let s = makeState({ battlefield: { player_1: [jace(5)], player_2: [] } });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'dampen', targets: [] });
        expect(r.error).toBeUndefined();
        s = resolveStack(r.state);
        expect(jc(s).counters!.loyalty).toBe(6);
        expect((s.effects ?? []).some(e => e.sourceTemplateId === 'jace_telepath_unbound' && (e as { modifierKey?: string }).modifierKey === 'dampen')).toBe(false);
    });

    it('−3 flashback_gift: grants a same-turn cast of a graveyard instant that exiles instead of regraving', () => {
        let s = makeState({ floating: { player_1: 'R', player_2: '' },
            graveyard: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [jace(5)], player_2: [] } });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'flashback_gift', targets: ['bolt'] });
        expect(r.error).toBeUndefined();
        expect(jc(r.state).counters!.loyalty).toBe(2); // 5 − 3
        s = resolveStack(r.state);
        const bolt = s.fields.graveyard.player_1!.find(c => c.id === 'bolt')!;
        expect(bolt.counters!.grantedCastDestination).toBe('exile');
        expect(bolt.counters!.grantedCastTurn).toBe(s.turnState.turnNumber);
        // Actually cast it from the graveyard this turn.
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['player_2'], method: 'granted' });
        expect(cast.error).toBeUndefined();
        s = resolveStack(cast.state);
        expect(s.counters.health.player_2).toBe(17);                        // bolt dealt 3
        expect(s.fields.exile.player_1!.some(c => c.id === 'bolt')).toBe(true); // exiled, not regraved
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'bolt')).toBe(false);
    });

    it('BATCHED −9 mindstorm: the emblem mills the opponent FIVE cards in one batch whenever you cast a spell', () => {
        let s = makeState({ floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('shk', 'shock')], player_2: [] },
            deck: { player_2: [mtgCard('m1', 'island'), mtgCard('m2', 'island'), mtgCard('m3', 'island'), mtgCard('m4', 'island'), mtgCard('m5', 'island'), mtgCard('m6', 'island')], player_1: [] },
            battlefield: { player_1: [jace(9)], player_2: [] } });
        s = resolveStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'mindstorm' }).state);
        // 9 − 9 = 0 loyalty → Jace dies as a state-based action, but the emblem persists.
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'jace')).toBe(false);
        expect(s.fields.command.player_1!.some(c => c.entityId === 'jace_emblem')).toBe(true);
        // Cast a spell → the emblem's SPELL_CAST trigger mills five in a single move batch.
        s = resolveStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['player_2'] }).state);
        expect(s.fields.graveyard.player_2!.filter(c => c.id.startsWith('m')).map(c => c.id).sort())
            .toEqual(['m1', 'm2', 'm3', 'm4', 'm5']);
        expect(s.fields.deck.player_2!.map(c => c.id)).toEqual(['m6']); // exactly five milled — none lost/doubled
    });

    it('loyalty guards: −3 is unpayable at 2, and minus abilities keep sorcery timing (not on the opponent\'s turn)', () => {
        const low = makeState({ graveyard: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [jace(2)], player_2: [] } });
        expect(act(low, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'flashback_gift', targets: ['bolt'] }).error).toMatch(/loyalty/i);
        const offTurn = makeState({ activePlayerId: 'player_2', priority: 'player_1',
            battlefield: { player_1: [jace(5)], player_2: [readyCreature('goyf', 'grief')] } });
        expect(act(offTurn, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'dampen', targets: ['goyf'] }).error).toMatch(/turn/i);
    });
});
