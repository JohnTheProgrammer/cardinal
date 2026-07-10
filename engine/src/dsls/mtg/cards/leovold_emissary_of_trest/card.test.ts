// Per-card oracle test for Leovold, Emissary of Trest. Oracle:
//   Each opponent can't draw more than one card each turn.
//   Whenever you or a permanent you control becomes the target of a spell or
//   ability an opponent controls, you may draw a card.
//
// Coverage note: cube-wave-9 already has a single happy-path targeted-draw
// test; this file adds the decline arm, the own-permanent no-fire case, the
// batched draw-chain replacement, and the controller-exemption.
import { MState, mtgCard, makeState, readyCreature, act } from '../../tests/harness.js';

const row = (kind: 'trigger' | 'replacement', key: string, sourceId: string) =>
    ({ instanceId: `${key}_${sourceId}`, sourceInstanceId: sourceId, sourceTemplateId: 'leovold_emissary_of_trest',
       kind, key, order: 0 });

describe('Leovold, Emissary of Trest', () => {
    // ── The targeted "you may draw" trigger ──────────────────────────────────
    it('draw arm: an opponent spell targeting your permanent lets you draw a card', () => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: '', player_2: 'R' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            hand: { player_1: [], player_2: [mtgCard('shk', 'shock')] },
            battlefield: { player_1: [readyCreature('leo', 'leovold_emissary_of_trest')], player_2: [] },
        });
        s = { ...s, effects: [row('trigger', 'trest_taxes', 'leo')] } as MState;

        const res = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: ['leo'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        // The taxes trigger sits on the stack; resolve it (both pass).
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const drew = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { draw: true } });
        expect(drew.error).toBeUndefined();
        s = drew.state;
        expect(s.fields.hand.player_1).toHaveLength(1); // "you may draw" → drew
    });

    it('decline arm: the may-draw is optional — declining draws nothing', () => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: '', player_2: 'R' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            hand: { player_1: [], player_2: [mtgCard('shk', 'shock')] },
            battlefield: { player_1: [readyCreature('leo', 'leovold_emissary_of_trest')], player_2: [] },
        });
        s = { ...s, effects: [row('trigger', 'trest_taxes', 'leo')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: ['leo'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const declined = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { draw: false } });
        expect(declined.error).toBeUndefined();
        s = declined.state;
        expect(s.fields.hand.player_1).toHaveLength(0); // declined → no draw
        expect(s.fields.deck.player_1).toHaveLength(1);
    });

    it('does not fire when the opponent targets their OWN permanent (not you or yours)', () => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: '', player_2: 'R' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            hand: { player_1: [], player_2: [mtgCard('shk', 'shock')] },
            battlefield: {
                player_1: [readyCreature('leo', 'leovold_emissary_of_trest')],
                player_2: [readyCreature('own', 'grizzly_bears')],
            },
        });
        s = { ...s, effects: [row('trigger', 'trest_taxes', 'leo')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: ['own'] }).state;
        // No pending may_draw choice was posted at all.
        expect(s.fields.pending_choices.some(c => c.entityId?.includes('may_draw'))).toBe(false);
    });

    // ── The draw-limit replacement ───────────────────────────────────────────
    it("draw_limit: an opponent's batched draw-two keeps only the first (the 2nd is replaced with nothing)", () => {
        // p2 (leovold's opponent) casts Night's Whisper — DRAW_CARD count:2, a
        // single batched chain. First draw is free, second is stopped.
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: '', player_2: '1B' },
            hand: { player_1: [], player_2: [mtgCard('nw', 'nights_whisper')] },
            deck: { player_1: [], player_2: [mtgCard('a', 'island'), mtgCard('b', 'island'), mtgCard('c', 'island')] },
            battlefield: { player_1: [readyCreature('leo', 'leovold_emissary_of_trest')], player_2: [] },
        });
        s = { ...s, effects: [row('replacement', 'draw_limit', 'leo')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'nw' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect(s.fields.hand.player_2).toHaveLength(1);        // only the first draw stuck
        expect(s.fields.deck.player_2).toHaveLength(2);        // one card gone, not two
        expect(s.counters.cards_drawn_this_turn.player_2).toBe(1);
        expect(s.counters.health.player_2).toBe(18);          // still paid the 2 life
    });

    it("draw_limit exempts leovold's OWN controller — you draw two freely", () => {
        let s = makeState({
            activePlayerId: 'player_1',
            floating: { player_1: '1B', player_2: '' },
            hand: { player_1: [mtgCard('nw', 'nights_whisper')], player_2: [] },
            deck: { player_1: [mtgCard('a', 'island'), mtgCard('b', 'island'), mtgCard('c', 'island')], player_2: [] },
            battlefield: { player_1: [readyCreature('leo', 'leovold_emissary_of_trest')], player_2: [] },
        });
        s = { ...s, effects: [row('replacement', 'draw_limit', 'leo')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'nw' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1).toHaveLength(2);        // controller unrestricted
        expect(s.counters.cards_drawn_this_turn.player_1).toBe(2);
    });
});
