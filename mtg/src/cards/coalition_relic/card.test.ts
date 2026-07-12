// Per-card oracle test for Coalition Relic. Oracle:
//   {T}: Add one mana of any color.
//   {T}: Put a charge counter on this artifact.
//   At the beginning of your first main phase, remove all charge counters from
//   this artifact. Add one mana of any color for each charge counter removed.
import { MState, mtgCard, makeState, act, passUntil, drainStack, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string, extra: Record<string, unknown> = {}) =>
    ({ ...mtgCard(id, entityId), counters: { tapped: false, summoningSickness: false, damage: 0, ...extra } }) as MtgCardInstance;
const row = (iid: string, src: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'coalition_relic', kind: 'trigger', key: 'release', order: 0 });

/** Resolve the stack (charge ability sits on the stack), bounded + error-checked. */
function resolve(s: MState): MState {
    for (let i = 0; i < 20 && s.fields.stack.length > 0 && s.fields.pending_choices.length === 0; i++) {
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
}

describe('Coalition Relic', () => {
    it('{T}: adds one mana of any color (each of the five choices legal)', () => {
        for (const [key, sym] of [['w', 'W'], ['u', 'U'], ['b', 'B'], ['r', 'R'], ['g', 'G']] as const) {
            const s = makeState({ battlefield: { player_1: [onField('rel', 'coalition_relic')], player_2: [] } });
            const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'rel', abilityKey: key });
            expect(r.error).toBeUndefined();
            expect(r.state.counters.floating_mana.player_1).toBe(sym);
            expect(r.state.fields.battlefield.player_1!.find(c => c.id === 'rel')!.counters!.tapped).toBe(true);
        }
    });

    it('{T}: puts a charge counter on the artifact and taps it', () => {
        let s = makeState({ battlefield: { player_1: [onField('rel', 'coalition_relic')], player_2: [] } });
        const act1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'rel', abilityKey: 'charge' });
        expect(act1.error).toBeUndefined();
        s = act1.state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'rel')!.counters!.tapped).toBe(true);
        s = resolve(s);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'rel')!.counters!.charge).toBe(1);
        // Tapped now — the ability cannot be re-activated.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'rel', abilityKey: 'charge' }).error).toBeTruthy();
    });

    it('first main phase: removes all charge counters and adds that many mana of chosen colors', () => {
        let s = makeState({
            phaseId: 'untap',
            deck: { player_1: [mtgCard('dk', 'island')], player_2: [] },
            battlefield: { player_1: [onField('rel', 'coalition_relic', { charge: 2 })], player_2: [] },
        });
        s = { ...s, effects: [row('rl', 'rel')] } as MState;
        s = passUntil(s, 'main1'); s = drainStack(s);
        const hues = s.fields.pending_choices.find(c => c.entityId === 'coalition_relic_hues');
        expect(hues).toBeDefined();
        expect(hues!.counters!.n).toBe(2);
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { colors: 'WU' } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.counters.floating_mana.player_1).toContain('W');
        expect(s.counters.floating_mana.player_1).toContain('U');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'rel')!.counters!.charge).toBe(0);
    });

    it('with zero charge counters, the first-main trigger posts no choice (totality)', () => {
        let s = makeState({
            phaseId: 'untap',
            deck: { player_1: [mtgCard('dk', 'island')], player_2: [] },
            battlefield: { player_1: [onField('rel', 'coalition_relic', { charge: 0 })], player_2: [] },
        });
        s = { ...s, effects: [row('rl', 'rel')] } as MState;
        s = passUntil(s, 'main1'); s = drainStack(s);
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.counters.floating_mana.player_1).toBe('');
    });

    // BATCHED: two Relics both fire their first-main release in ONE MAIN1_BEGAN
    // batch. Each must pose its own hues choice and add its own mana without one
    // firing clobbering the other's charge reset (relative math / distinct ids).
    it('BATCHED: two Relics both release at first main — each converts its own charges', () => {
        let s = makeState({
            phaseId: 'untap',
            deck: { player_1: [mtgCard('dk', 'island')], player_2: [] },
            battlefield: { player_1: [
                onField('relA', 'coalition_relic', { charge: 2 }),
                onField('relB', 'coalition_relic', { charge: 1 }),
            ], player_2: [] },
        });
        s = { ...s, effects: [row('rlA', 'relA'), row('rlB', 'relB')] } as MState;
        s = passUntil(s, 'main1'); s = drainStack(s);
        // Answer every hues choice that appears (bounded).
        for (let i = 0; i < 6; i++) {
            const hues = s.fields.pending_choices.find(c => c.entityId === 'coalition_relic_hues');
            if (!hues) break;
            const n = hues.counters!.n as number;
            const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { colors: 'R'.repeat(n) } });
            expect(r.error).toBeUndefined();
            s = drainStack(r.state); // surface the sibling Relic's release choice
        }
        // 2 + 1 = 3 red mana total; both relics reset to 0.
        expect(s.counters.floating_mana.player_1).toBe('RRR');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'relA')!.counters!.charge).toBe(0);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'relB')!.counters!.charge).toBe(0);
    });
});
