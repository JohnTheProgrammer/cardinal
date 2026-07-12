// Per-card oracle test for Sevinne's Reclamation (co-located with card.ts).
// Oracle: Return target permanent card MV≤3 from your graveyard to the
// battlefield; if cast from a graveyard, you may copy + retarget the copy;
// Flashback {4}{W}. Driver + toolkit from the harness.
import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

const resolveTop = (s: MState) => {
    let t = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    return act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
};

describe("Sevinne's Reclamation — reanimate MV≤3, flashback copy", () => {
    it('cast from hand: returns the target, and does NOT copy (no graveyard provenance)', () => {
        let s = makeState({
            floating: { player_1: 'CCW', player_2: '' },
            hand: { player_1: [mtgCard('sev', 'sevinnes_reclamation')], player_2: [] },
            graveyard: { player_1: [mtgCard('dead', 'hired_claw')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sev', targets: ['dead'] });
        expect(cast.error).toBeUndefined();
        s = resolveTop(cast.state);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'dead')).toBe(true);
        expect(s.fields.stack.filter(c => c.entityId === 'sevinnes_reclamation' && c.isToken)).toHaveLength(0);
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'sev')).toBe(true); // sorcery to graveyard
    });

    it('flashback from graveyard: returns the target AND mints a retargetable copy that returns a second', () => {
        let s = makeState({
            floating: { player_1: 'CCCCW', player_2: '' },
            graveyard: { player_1: [
                mtgCard('sev', 'sevinnes_reclamation'),
                mtgCard('dead1', 'hired_claw'), mtgCard('dead2', 'spectral_sailor'),
            ], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sev', method: 'flashback', targets: ['dead1'] });
        expect(cast.error).toBeUndefined();
        s = resolveTop(cast.state); // original resolves: dead1 returns, copy minted
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toContain('dead1');
        expect(s.fields.stack.filter(c => c.entityId === 'sevinnes_reclamation' && c.isToken)).toHaveLength(1);
        // Retarget the copy at the other corpse.
        const retarget = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { targets: ['dead2'] } });
        expect(retarget.error).toBeUndefined();
        s = resolveTop(retarget.state);
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toContain('dead2');
        // The copy ceased; the original rode flashback's destination to exile.
        expect(s.fields.exile.player_1!.map(c => c.id)).toContain('sev');
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'sev')).toBe(false);
    });

    it('flashback copy is optional: cancelling it returns only the first target', () => {
        let s = makeState({
            floating: { player_1: 'CCCCW', player_2: '' },
            graveyard: { player_1: [
                mtgCard('sev', 'sevinnes_reclamation'),
                mtgCard('dead1', 'hired_claw'), mtgCard('dead2', 'spectral_sailor'),
            ], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sev', method: 'flashback', targets: ['dead1'] });
        expect(cast.error).toBeUndefined();
        s = resolveTop(cast.state);
        const cancel = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cancel: true } });
        expect(cancel.error).toBeUndefined();
        s = cancel.state;
        expect(s.fields.stack.filter(c => c.entityId === 'sevinnes_reclamation')).toHaveLength(0); // copy removed
        expect(s.fields.battlefield.player_1!.map(c => c.id)).toContain('dead1');
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'dead2')).toBe(false); // never returned
    });

    it('validateTargets: exactly one permanent card of MV≤3 in your own graveyard', () => {
        let s = makeState({
            floating: { player_1: 'CCW', player_2: '' },
            hand: { player_1: [mtgCard('sev', 'sevinnes_reclamation')], player_2: [] },
            graveyard: { player_1: [
                mtgCard('big', 'sheoldred'),         // 2BB = MV4 permanent → too expensive
                mtgCard('spell', 'lightning_bolt'),  // instant → not a permanent
                mtgCard('ok', 'hired_claw'),         // MV1 permanent → legal
            ], player_2: [mtgCard('theirs', 'hired_claw')] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'sev', targets: ['big'] }).error).toMatch(/mana value/i);
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'sev', targets: ['spell'] }).error).toMatch(/permanent/i);
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'sev', targets: ['theirs'] }).error).toMatch(/graveyard/i);
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'sev', targets: ['ok', 'big'] }).error).toMatch(/exactly one/i);
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'sev', targets: ['ok'] }).error).toBeUndefined();
    });
});
