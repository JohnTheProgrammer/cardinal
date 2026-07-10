// Per-card oracle test, co-located with the card def. Complements the wave
// coverage (src/dsls/mtg/tests/wave-10c-archon-of-cruelty.test.ts) with the
// "of their choice", attacks-trigger, and totality/edict-emptying arms.
// Shared driver helpers come from the MTG test harness barrel.
import { MState, mtgCard, makeState, readyCreature, act, declareAttackers, handIds, MtgCardInstance } from '../../tests/harness.js';

const trigRow = (iid: string, src: string, order: number) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'archon_of_cruelty', kind: 'trigger' as const, key: 'cruelty', order });

// Drive the stack, answering Archon's opponent choices with the supplied picks.
function driveArchon(s: MState, sac: (st: MState) => string | null, toss: (st: MState) => string | null): MState {
    for (let i = 0; i < 60; i++) {
        const pc = s.fields.pending_choices[0];
        if (pc) {
            if (pc.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
                continue;
            }
            if (pc.entityId === 'archon_of_cruelty_sac') {
                const victim = sac(s)!;
                const res = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { sacrifice: victim } });
                if (res.error) throw new Error(res.error);
                s = res.state; continue;
            }
            if (pc.entityId === 'archon_of_cruelty_toss') {
                const card = toss(s)!;
                const res = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { card } });
                if (res.error) throw new Error(res.error);
                s = res.state; continue;
            }
            break; // unexpected choice — stop
        }
        if (s.fields.stack.length > 0) { s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state; continue; }
        break;
    }
    return s;
}

describe('Archon of Cruelty — enters-or-attacks toll', () => {
    it('ETB "of their choice": the opponent picks which of two creatures to sacrifice, discards, loses 3; you draw and gain 3', () => {
        let s = makeState({
            floating: { player_1: 'CCCCCCBB', player_2: '' }, // {6}{B}{B}
            hand: { player_1: [mtgCard('arch', 'archon_of_cruelty')], player_2: [mtgCard('h1', 'lightning_bolt')] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_2: [readyCreature('keep', 'tempest_djinn'), readyCreature('give', 'spectral_sailor')], player_1: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'arch' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → ETB toll
        // The opponent chooses — they keep the Djinn and give up the Sailor.
        s = driveArchon(s, () => 'give', () => 'h1');
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'give')).toBe(true);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'keep')).toBe(true); // their choice held
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'h1')).toBe(true);     // discarded
        expect(s.counters.health.player_2).toBe(17);                                  // -3
        expect(handIds(s, 'player_1')).toEqual(['d1']);                               // drew
        expect(s.counters.health.player_1).toBe(23);                                  // +3
    });

    it('the ATTACKS trigger fires the same toll', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            hand: { player_1: [], player_2: [mtgCard('h1', 'lightning_bolt')] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [readyCreature('arch', 'archon_of_cruelty')], player_2: [readyCreature('v', 'tempest_djinn')] },
        });
        s = { ...s, effects: [trigRow('c1', 'arch', 0)] } as MState;
        s = declareAttackers(s, 'player_1', ['arch']).state;
        s = driveArchon(s, () => 'v', () => 'h1');
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'v')).toBe(true);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'h1')).toBe(true);
        expect(s.counters.health.player_2).toBe(17);
        expect(handIds(s, 'player_1')).toEqual(['d1']);
        expect(s.counters.health.player_1).toBe(23);
    });

    it('TOTALITY: an opponent with no creature/planeswalker and an empty hand poses no choices — but still loses 3 while you draw and gain 3', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            hand: { player_1: [], player_2: [] },     // nothing to discard
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [readyCreature('arch', 'archon_of_cruelty')], player_2: [] }, // nothing to sacrifice
        });
        s = { ...s, effects: [trigRow('c1', 'arch', 0)] } as MState;
        s = declareAttackers(s, 'player_1', ['arch']).state;
        s = driveArchon(s, () => null, () => null);
        expect(s.fields.pending_choices).toHaveLength(0); // neither sac nor toss posted
        expect(s.counters.health.player_2).toBe(17);      // life loss still happens
        expect(handIds(s, 'player_1')).toEqual(['d1']);   // you still draw
        expect(s.counters.health.player_1).toBe(23);      // and gain 3
    });

    it('partial: opponent has a creature but an empty hand — sacrifices, no discard, life swing and draw still land', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            hand: { player_1: [], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [readyCreature('arch', 'archon_of_cruelty')], player_2: [readyCreature('v', 'tempest_djinn')] },
        });
        s = { ...s, effects: [trigRow('c1', 'arch', 0)] } as MState;
        s = declareAttackers(s, 'player_1', ['arch']).state;
        s = driveArchon(s, () => 'v', () => null);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'v')).toBe(true);
        expect(s.counters.health.player_2).toBe(17);
        expect(handIds(s, 'player_1')).toEqual(['d1']);
        expect(s.counters.health.player_1).toBe(23);
    });

    it('BATCHED: two Archons attack, opponent has ONE creature — the second edict finds nothing to sac but its discard/life/draw still resolve', () => {
        // Two tolls resolve in separate dispatches. The first empties the board;
        // the second's sac choice is not posted (no legal answer — totality),
        // yet its discard, life loss, draw and lifegain all still happen.
        let s = makeState({
            phaseId: 'combat_attackers',
            hand: { player_1: [], player_2: [mtgCard('h1', 'lightning_bolt'), mtgCard('h2', 'shock')] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('a1', 'archon_of_cruelty'), readyCreature('a2', 'archon_of_cruelty')],
                player_2: [readyCreature('v', 'tempest_djinn')],
            },
        });
        s = { ...s, effects: [trigRow('c1', 'a1', 0), trigRow('c2', 'a2', 1)] } as MState;
        s = declareAttackers(s, 'player_1', ['a1', 'a2']).state;
        // Sacrifice the lone creature whenever a sac choice appears; discard the first card in hand.
        s = driveArchon(s, (st) => st.fields.battlefield.player_2!.find(c => c.id === 'v') ? 'v' : null, (st) => handIds(st, 'player_2')[0] ?? null);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'v')).toBe(false); // sac'd once
        expect(s.fields.graveyard.player_2!.filter(c => c.id === 'h1' || c.id === 'h2')).toHaveLength(2); // BOTH discards
        expect(s.counters.health.player_2).toBe(14); // -3 twice
        expect(handIds(s, 'player_1').sort()).toEqual(['d1', 'd2']); // both draws, no top-card collision
        expect(s.counters.health.player_1).toBe(26); // +3 twice
    });
});
