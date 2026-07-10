// Per-card oracle test for Mana Vault.
//   "This artifact doesn't untap during your untap step.
//    At the beginning of your upkeep, you may pay {4}. If you do, untap it.
//    At the beginning of your draw step, if this is tapped, it deals 1 damage to you.
//    {T}: Add {C}{C}{C}."
// NOTE: the single-vault upkeep/draw path is also spot-checked in the wave
// suite (cube-wave-10b-ward-the-upkeep-batch-division-exhaust). These add the
// BATCHED draw burn, the {4} pay-to-untap path, and the mana ability.
import { MState, mtgCard, makeState, act, passUntil, drainStack, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string, counters: Record<string, unknown>) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
const trigRow = (iid: string, src: string, key: string, order = 0) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'mana_vault', key, kind: 'trigger' as const, order });
const island = (id: string) => onField(id, 'island', { tapped: false });
const vaultOf = (s: MState, id: string) => s.fields.battlefield.player_1!.find(c => c.id === id)!;

describe('Mana Vault', () => {
    it('{T}: adds {C}{C}{C}', () => {
        const s = makeState({ battlefield: { player_1: [onField('v', 'mana_vault', { tapped: false })], player_2: [] } });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'v' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('CCC');
        expect(vaultOf(res.state, 'v').counters?.tapped).toBe(true);
    });

    it("doesn't untap during the controller's untap step", () => {
        let s = makeState({
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')],
                    player_2: [mtgCard('q1', 'island'), mtgCard('q2', 'island')] },
            battlefield: { player_1: [onField('v', 'mana_vault', { tapped: true })], player_2: [] },
        });
        s = passUntil(s, 'upkeep', 'player_2');
        s = passUntil(s, 'upkeep', 'player_1'); // through player_1's untap step
        expect(vaultOf(s, 'v').counters?.tapped).toBe(true); // still tapped (skipsUntap)
    });

    it('BATCHED: two tapped vaults each burn 1 at the draw step → 2 total damage', () => {
        // Two drain triggers fire off ONE DRAW_STEP_BEGAN; each DAMAGE_TARGET is
        // a relative subtract, so both land (2 damage), not one overwriting the other.
        let s = makeState({
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')],
                    player_2: [mtgCard('q1', 'island'), mtgCard('q2', 'island')] },
            battlefield: { player_1: [onField('v1', 'mana_vault', { tapped: true }), onField('v2', 'mana_vault', { tapped: true })], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []),
            trigRow('d1', 'v1', 'drain'), trigRow('d2', 'v2', 'drain')] } as MState;
        s = passUntil(s, 'draw', 'player_1'); // DRAW_STEP_BEGAN fires both drain triggers
        s = drainStack(s); // order the two triggers, then resolve both DAMAGE_TARGETs
        expect(s.counters.health.player_1).toBe(18); // 20 − 1 − 1, both vaults burned
    });

    it('rewind: paying {4} at upkeep untaps the vault', () => {
        // player_1 has four untapped lands to pay the {4}.
        let s = makeState({
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')],
                    player_2: [mtgCard('q1', 'island'), mtgCard('q2', 'island')] },
            battlefield: { player_1: [
                onField('v', 'mana_vault', { tapped: true }),
                island('l1'), island('l2'), island('l3'), island('l4'),
            ], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('r', 'v', 'rewind')] } as MState;
        s = passUntil(s, 'upkeep', 'player_2');
        s = passUntil(s, 'upkeep', 'player_1');
        s = drainStack(s); // rewind trigger resolves off the stack → posts the pay choice
        const choice = s.fields.pending_choices.find(c => c.entityId === 'mana_vault_rewind');
        expect(choice).toBeDefined();
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { pay: true } });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(vaultOf(s, 'v').counters?.tapped).toBe(false); // paid {4} → untapped
    });

    it('rewind decline (totality): declining keeps it tapped — and BATCHED across two vaults', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')],
                    player_2: [mtgCard('q1', 'island'), mtgCard('q2', 'island')] },
            battlefield: { player_1: [onField('v1', 'mana_vault', { tapped: true }), onField('v2', 'mana_vault', { tapped: true })], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []),
            trigRow('r1', 'v1', 'rewind', 0), trigRow('r2', 'v2', 'rewind', 1)] } as MState;
        s = passUntil(s, 'upkeep', 'player_2');
        s = passUntil(s, 'upkeep', 'player_1');
        // Two rewind choices post; decline both (pay: false is always satisfiable).
        s = drainStack(s, (st, pc) => pc.entityId === 'mana_vault_rewind'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { pay: false } }).state : null);
        expect(vaultOf(s, 'v1').counters?.tapped).toBe(true); // both remain tapped
        expect(vaultOf(s, 'v2').counters?.tapped).toBe(true);
    });
});
