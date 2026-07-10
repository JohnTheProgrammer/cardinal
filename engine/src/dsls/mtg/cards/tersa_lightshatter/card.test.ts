// Per-card oracle test for Tersa Lightshatter — Haste, an ETB "discard up to
// two, draw that many" loot, and an attack trigger that (with 7+ cards in the
// graveyard) exiles a random card you may play this turn.
import { MState, mtgCard, makeState, act, passUntil, declareAttackers, drainStack, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
const trigRow = (iid: string, src: string, tpl: string, key: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: tpl, key, kind: 'trigger', order: 0 });

// Cast Tersa (2R) and resolve it onto the battlefield through the REAL entry
// path, so registerPrintedAbilities wires the ETB `rummage` trigger.
function castTersa(hand: MtgCardInstance[], deck: MtgCardInstance[]): MState {
    let s = makeState({
        floating: { player_1: 'RRR', player_2: '' },
        hand: { player_1: [mtgCard('tersa', 'tersa_lightshatter'), ...hand], player_2: [] },
        deck: { player_1: deck, player_2: [] },
    });
    s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tersa' }).state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → ETB rummage on the stack
    return s;
}

describe('Tersa Lightshatter — ETB loot + graveyard raze on attack', () => {
    it('BATCHED — ETB discards TWO cards and draws two in one loot resolution', () => {
        let s = castTersa(
            [mtgCard('c1', 'island'), mtgCard('c2', 'mountain')],
            [mtgCard('d1', 'island'), mtgCard('d2', 'mountain'), mtgCard('d3', 'island')],
        );
        s = drainStack(s, (st, pc) => pc.entityId === 'tersa_lightshatter_loot'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['c1', 'c2'] } }).state : null);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'tersa')).toBe(true);
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['c1', 'c2']); // both discarded
        expect(s.fields.deck.player_1!).toHaveLength(1);   // 3 − 2 drawn
        expect(s.fields.hand.player_1!).toHaveLength(2);   // the two drawn cards
    });

    it('ETB loot may discard NOTHING — then no card is drawn (decline arm)', () => {
        let s = castTersa(
            [mtgCard('c1', 'island')],
            [mtgCard('d1', 'island'), mtgCard('d2', 'mountain')],
        );
        s = drainStack(s, (st, pc) => pc.entityId === 'tersa_lightshatter_loot'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: [] } }).state : null);
        expect(s.fields.graveyard.player_1 ?? []).toHaveLength(0);
        expect(s.fields.deck.player_1!).toHaveLength(2);   // no draw
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['c1']); // untouched
    });

    it('Haste: a Tersa cast this turn may attack the same turn', () => {
        let s = castTersa([], [mtgCard('d1', 'island'), mtgCard('d2', 'island')]);
        s = drainStack(s, (st, pc) => pc.entityId === 'tersa_lightshatter_loot'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: [] } }).state : null);
        s = passUntil(s, 'combat_attackers');
        const dec = declareAttackers(s, 'player_1', ['tersa']);
        expect(dec.error).toBeUndefined();              // haste beats summoning sickness
        expect(dec.state.fields.battlefield.player_1!.find(c => c.id === 'tersa')!.counters!.attacking).toBe(true);
    });

    it('attack raze with 7+ cards in the graveyard exiles one at random with same-turn play permission', () => {
        const gy = Array.from({ length: 7 }, (_, i) => mtgCard(`g${i}`, 'island'));
        let s = makeState({
            phaseId: 'combat_attackers',
            graveyard: { player_1: gy, player_2: [] },
            battlefield: { player_1: [onField('tersa', 'tersa_lightshatter')], player_2: [] },
        });
        s = { ...s, effects: [trigRow('raze_t', 'tersa', 'tersa_lightshatter', 'raze')] } as MState;
        s = declareAttackers(s, 'player_1', ['tersa']).state;
        s = drainStack(s);
        expect(s.fields.graveyard.player_1!).toHaveLength(6);   // one card left the yard
        expect(s.fields.exile.player_1!).toHaveLength(1);
        const exiled = s.fields.exile.player_1![0]!;
        expect(exiled.counters!.impulsePlayableBy).toBe('player_1'); // may play it this turn
        expect(exiled.counters!.impulseTurn).toBe(s.turnState.turnNumber);
    });

    it('attack raze with only 6 cards in the graveyard does nothing (threshold totality)', () => {
        const gy = Array.from({ length: 6 }, (_, i) => mtgCard(`g${i}`, 'island'));
        let s = makeState({
            phaseId: 'combat_attackers',
            graveyard: { player_1: gy, player_2: [] },
            battlefield: { player_1: [onField('tersa', 'tersa_lightshatter')], player_2: [] },
        });
        s = { ...s, effects: [trigRow('raze_t', 'tersa', 'tersa_lightshatter', 'raze')] } as MState;
        s = declareAttackers(s, 'player_1', ['tersa']).state;
        s = drainStack(s);
        expect(s.fields.graveyard.player_1!).toHaveLength(6); // untouched below 7
        expect(s.fields.exile.player_1 ?? []).toHaveLength(0);
    });
});
