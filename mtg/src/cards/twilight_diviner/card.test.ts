// Per-card oracle test for Twilight Diviner. Shared driver + toolkit come from
// the MTG test harness barrel (src/dsls/mtg/tests/harness.ts).
//   When this creature enters, surveil 2.
//   Whenever one or more OTHER creatures you control enter, if they entered or
//   were cast from a graveyard, create a token copy of one of them. Once/turn.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

// A live Twilight Diviner on the battlefield with only its echo trigger row
// registered (hand-built boards skip registerPrintedAbilities).
const diviner = (id: string, counters: Record<string, unknown> = {}) =>
    ({ ...readyCreature(id, 'twilight_diviner'), counters: { tapped: false, summoningSickness: false, damage: 0, ...counters } }) as MtgCardInstance;
const echoRow = (id: string) =>
    ({ instanceId: `echo_${id}`, sourceInstanceId: id, sourceTemplateId: 'twilight_diviner', kind: 'trigger', key: 'echo', order: 0 });
const inGrave = (id: string): MtgCardInstance => ({ ...mtgCard(id, 'grizzly_bears'), owner: 'player_1' });

// drainStack rider answering the "which entered creature to copy" pick.
const answerPick = (copy: string) => (s: MState, pc: MtgCardInstance): MState | null => {
    if (!pc.entityId!.includes('pick')) return null;
    const res = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { copy } });
    if (res.error) throw new Error(res.error);
    return res.state;
};

const grizzlies = (s: MState) => (s.fields.battlefield.player_1 || []).filter(c => c.entityId === 'grizzly_bears');

describe('Twilight Diviner', () => {
    it('ETB surveil 2: cast for real, then bin one / keep one on top', () => {
        let s = makeState({
            floating: { player_1: 'CCB' }, // {2}{B}
            hand: { player_1: [mtgCard('td', 'twilight_diviner')] },
            deck: { player_1: [mtgCard('t0', 'island'), mtgCard('t1', 'mountain'), mtgCard('t2', 'plains')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'td' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        const surveil = s.fields.pending_choices.find(c => c.entityId === 'surveil_bin');
        expect(surveil).toBeDefined();
        const seen = (s.fields.deck.player_1 || []).slice(0, surveil!.counters!.n as number).map(c => c.id);
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { bin: [seen[0]], top: [seen[1]] } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === seen[0])).toBe(true);
        expect(s.fields.deck.player_1![0]!.id).toBe(seen[1]);
        // The Diviner's OWN entry must not post an echo pick (only OTHER creatures).
        expect(s.fields.pending_choices.some(c => c.entityId!.includes('pick'))).toBe(false);
    });

    it('echo: a creature reanimated from your graveyard makes a token copy of it', () => {
        let s = makeState({
            floating: { player_1: 'B' },
            hand: { player_1: [mtgCard('rean', 'reanimate')] },
            battlefield: { player_1: [diviner('td')] },
            graveyard: { player_1: [inGrave('bear')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), echoRow('td')] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'rean', targets: ['bear'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state, answerPick('bear'));
        // The reanimated bear + its token copy = two grizzlies on the battlefield.
        expect(grizzlies(s).length).toBe(2);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'td')!.counters!.echo_turn).toBe(s.turnState.turnNumber);
    });

    it('echo fires only ONCE each turn: a second graveyard entry the same turn makes no copy (latch)', () => {
        let s = makeState({
            floating: { player_1: 'BB' },
            hand: { player_1: [mtgCard('r1', 'reanimate'), mtgCard('r2', 'reanimate')] },
            battlefield: { player_1: [diviner('td')] },
            graveyard: { player_1: [inGrave('bear1'), inGrave('bear2')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), echoRow('td')] } as MState;
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'r1', targets: ['bear1'] }).state, answerPick('bear1'));
        expect(grizzlies(s).length).toBe(2); // bear1 + copy
        // Second reanimation, same turn → latched, no pick, no third copy.
        const cast2 = act(s, 'CAST_SPELL', 'player_1', { cardId: 'r2', targets: ['bear2'] });
        expect(cast2.error).toBeUndefined();
        s = drainStack(cast2.state, answerPick('bear2'));
        expect(s.fields.pending_choices.some(c => c.entityId!.includes('pick'))).toBe(false);
        expect(grizzlies(s).length).toBe(3); // bear1 + copy + bear2 (NO second copy)
    });

    it('the once-per-turn latch is keyed on the turn number: a stale (prior-turn) latch still fires', () => {
        // echo_turn set to a PRIOR turn (1) while the current turn is 2 → the
        // latch is stale and must NOT suppress this turn's firing.
        let s = makeState({
            floating: { player_1: 'B' },
            hand: { player_1: [mtgCard('rean', 'reanimate')] },
            battlefield: { player_1: [diviner('td', { echo_turn: 1 })] },
            graveyard: { player_1: [inGrave('bear')] },
        });
        expect(s.turnState.turnNumber).toBe(2);
        s = { ...s, effects: [...(s.effects ?? []), echoRow('td')] } as MState;
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'rean', targets: ['bear'] }).state, answerPick('bear'));
        expect(grizzlies(s).length).toBe(2); // fired despite the stale latch
    });

    it('does NOT echo a creature that entered from HAND (not from a graveyard)', () => {
        let s = makeState({
            floating: { player_1: 'CG' }, // {1}{G} Grizzly Bears
            hand: { player_1: [mtgCard('bear', 'grizzly_bears')] },
            battlefield: { player_1: [diviner('td')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), echoRow('td')] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bear' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state, answerPick('bear'));
        expect(s.fields.pending_choices.some(c => c.entityId!.includes('pick'))).toBe(false);
        expect(grizzlies(s).length).toBe(1); // just the cast bear, no copy
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'td')!.counters?.echo_turn).toBeUndefined();
    });
});
