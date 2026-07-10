// Per-card oracle test for Ledger Shredder. Oracle:
//   Flying
//   Whenever a player casts their second spell each turn, this creature
//   connives. (Draw a card, then discard a card. If you discarded a nonland
//   card, put a +1/+1 counter on this creature.)
import { MState, mtgCard, makeState, readyCreature, act, MtgCardInstance } from '../../tests/harness.js';

// A hand-built board never runs registerPrintedAbilities — seed the audit
// trigger row (SPELL_CAST) by hand, one per Shredder present.
const auditRow = (src: string) =>
    ({ instanceId: `audit_${src}`, sourceInstanceId: src, sourceTemplateId: 'ledger_shredder', kind: 'trigger', key: 'audit', order: 0 });

/** Drive the stack: auto-order triggers, answer the connive `shred` choice via
 *  `pick`, pass priority while the stack is live. Bounded + error-checked. */
function drive(s: MState, pick: (chooser: string, s: MState) => string | null): MState {
    for (let i = 0; i < 40; i++) {
        const pc = s.fields.pending_choices[0];
        if (pc) {
            if (pc.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
                if (r.error) throw new Error(r.error);
                s = r.state; continue;
            }
            if (pc.entityId === 'ledger_shredder_shred') {
                const chooser = pc.counters!.chooser as string;
                const r = act(s, 'SUBMIT_CHOICE', chooser, { answer: { card: pick(chooser, s) } });
                if (r.error) throw new Error(r.error);
                s = r.state; continue;
            }
            break;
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

describe('Ledger Shredder', () => {
    it('connives on a controller\'s SECOND spell — discarding a nonland grows it +1/+1', () => {
        let s = makeState({
            floating: { player_1: 'RRRR' },
            hand: { player_1: [mtgCard('s1', 'lightning_bolt'), mtgCard('s2', 'shock')] },
            deck: { player_1: [mtgCard('d1', 'sol_ring')] }, // the connive draw
            battlefield: { player_1: [readyCreature('shr', 'ledger_shredder')], player_2: [] },
        });
        s = { ...s, effects: [auditRow('shr')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 's1', targets: ['player_2'] }).state; // first — no connive
        expect(s.fields.pending_choices).toHaveLength(0);
        s = drive(s, () => null);
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 's2', targets: ['player_2'] }).state; // SECOND — connive
        s = drive(s, () => 'd1'); // discard the drawn nonland
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'shr')!.counters!.plus1).toBe(1);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'd1')).toBe(true);
    });

    it('discarding a LAND to connive gives no +1/+1 counter', () => {
        let s = makeState({
            floating: { player_1: 'RRRR' },
            hand: { player_1: [mtgCard('s1', 'lightning_bolt'), mtgCard('s2', 'shock')] },
            deck: { player_1: [mtgCard('land', 'island')] },
            battlefield: { player_1: [readyCreature('shr', 'ledger_shredder')], player_2: [] },
        });
        s = { ...s, effects: [auditRow('shr')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 's1', targets: ['player_2'] }).state;
        s = drive(s, () => null);
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 's2', targets: ['player_2'] }).state;
        s = drive(s, () => 'land'); // the drawn card is a land → discard it, no counter
        const shr = s.fields.battlefield.player_1!.find(c => c.id === 'shr')!;
        expect(shr.counters!.plus1 ?? 0).toBe(0);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'land')).toBe(true);
    });

    it('does not connive on the first spell, nor on the third', () => {
        let s = makeState({
            floating: { player_1: 'RRRRRR' },
            hand: { player_1: [mtgCard('s1', 'lightning_bolt'), mtgCard('s2', 'shock'), mtgCard('s3', 'lightning_bolt')] },
            deck: { player_1: [mtgCard('d1', 'sol_ring'), mtgCard('d2', 'sol_ring')] },
            battlefield: { player_1: [readyCreature('shr', 'ledger_shredder')], player_2: [] },
        });
        s = { ...s, effects: [auditRow('shr')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 's1', targets: ['player_2'] }).state; // 1st
        expect(s.fields.pending_choices).toHaveLength(0);
        s = drive(s, () => 'd1');
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 's2', targets: ['player_2'] }).state; // 2nd → connive
        s = drive(s, () => 'd1');
        const afterSecond = s.fields.battlefield.player_1!.find(c => c.id === 'shr')!.counters!.plus1;
        expect(afterSecond).toBe(1);
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 's3', targets: ['player_2'] }).state; // 3rd → NO connive
        expect(s.fields.pending_choices).toHaveLength(0);
        s = drive(s, () => 'd1');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'shr')!.counters!.plus1).toBe(1); // still 1
    });

    it("BATCHED: two Shredders on the battlefield both connive off one player's second spell", () => {
        // One SPELL_CAST event, two audit triggers fire in the same settle pass;
        // each mints its connive with the firing index as the uniq id (no
        // collision), so BOTH Shredders grow.
        let s = makeState({
            floating: { player_1: 'RRRR' },
            hand: { player_1: [mtgCard('s1', 'lightning_bolt'), mtgCard('s2', 'shock')] },
            deck: { player_1: [mtgCard('d1', 'sol_ring'), mtgCard('d2', 'sol_ring')] }, // two connive draws
            battlefield: { player_1: [readyCreature('shrA', 'ledger_shredder'), readyCreature('shrB', 'ledger_shredder')], player_2: [] },
        });
        s = { ...s, effects: [auditRow('shrA'), auditRow('shrB')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 's1', targets: ['player_2'] }).state;
        s = drive(s, () => null);
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 's2', targets: ['player_2'] }).state; // 2nd → both connive
        // Each connive: draw a card, discard the drawn nonland.
        const drawn = ['d1', 'd2'];
        s = drive(s, (_chooser, st) => {
            const hand = st.fields.hand.player_1!.map(c => c.id);
            return drawn.find(id => hand.includes(id)) ?? null;
        });
        const a = s.fields.battlefield.player_1!.find(c => c.id === 'shrA')!;
        const b = s.fields.battlefield.player_1!.find(c => c.id === 'shrB')!;
        expect(a.counters!.plus1).toBe(1);
        expect(b.counters!.plus1).toBe(1);
    });

    it("'a player' means ANY player: an OPPONENT's second spell also connives my Shredder", () => {
        // player_2 is the active player here; their second spell connives the
        // Shredder that player_1 controls — the trigger watches every player's
        // per-player spell count, not just the controller's.
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_2',
            floating: { player_2: 'RRRR' },
            hand: { player_2: [mtgCard('b1', 'lightning_bolt'), mtgCard('b2', 'shock')] },
            deck: { player_1: [mtgCard('pd', 'sol_ring')] }, // the Shredder's controller draws
            battlefield: { player_1: [readyCreature('shr', 'ledger_shredder')], player_2: [] },
        });
        s = { ...s, effects: [auditRow('shr')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'b1', targets: ['player_1'] }).state; // opp's 1st — no connive
        expect(s.fields.pending_choices).toHaveLength(0);
        s = drive(s, () => null);
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'b2', targets: ['player_1'] }).state; // opp's 2nd → connive
        s = drive(s, () => 'pd'); // player_1 (controller) draws & discards the nonland
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'shr')!.counters!.plus1).toBe(1);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'pd')).toBe(true);
    });
});
