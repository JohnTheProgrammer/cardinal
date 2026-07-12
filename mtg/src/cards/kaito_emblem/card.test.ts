// Per-card oracle test for Kaito's Ninja-anthem emblem. Oracle:
// kaito_emblem's own oracle.json says "Ninjas you control get +1/+1." —
// matching the emblem clause of Kaito, Bane of Nightmares' real +1 ability:
// "+1: You get an emblem with 'Ninjas you control get +1/+1.'"
// (kaito_bane_of_nightmares/oracle.json). Minted via `mintEmblem` into the
// COMMAND zone — not the battlefield, not a creature, untargetable, and
// persists as a controller-scoped anthem for the rest of the game (CR 122.6).
import { MState, mtgCard, makeState, readyCreature, act, calculatePower, calculateToughness, isCreatureNow } from '../../tests/harness.js';

/** Hand-place a Kaito emblem in `owner`'s command zone (mirrors mintEmblem)
 *  plus its own aura-modifier registration row (hand-built boards skip
 *  registerPrintedAbilities — the modifier's matchTarget still runs off the
 *  live effect row regardless of the emblem's zone). */
function withKaitoEmblem(s: MState, owner: string, emblemId = 'emb'): MState {
    const emblem = { id: emblemId, entityId: 'kaito_emblem', name: 'Emblem — Kaito, Bane of Nightmares', types: ['emblem'], owner } as unknown as MState['fields']['command'][string][number];
    return {
        ...s,
        fields: { ...s.fields, command: { ...s.fields.command, [owner]: [...(s.fields.command[owner] || []), emblem] } },
        effects: [...(s.effects ?? []), { instanceId: `ninja_anthem_${emblemId}`, sourceInstanceId: emblemId, sourceTemplateId: 'kaito_emblem', kind: 'modifier', key: 'ninja_anthem', order: 0 }],
    } as MState;
}

describe('Kaito emblem — "Ninjas you control get +1/+1"', () => {
    it('minted via the real +1 ability lands in the COMMAND zone, not the battlefield, and is not a permanent/creature', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'main1',
            battlefield: { player_1: [{ ...mtgCard('kaito', 'kaito_bane_of_nightmares'), counters: { loyalty: 4 } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'kaito', abilityKey: 'emblem' });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // the +1 ability resolves, minting the emblem
        const emblem = s.fields.command.player_1!.find(c => c.entityId === 'kaito_emblem');
        expect(emblem).toBeDefined();
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'kaito_emblem')).toBe(false); // NEVER on the battlefield
        expect(isCreatureNow(s, emblem as any)).toBe(false);
    });

    it('buffs a Ninja you control +1/+1, but not a non-Ninja creature and not an opponent\'s Ninja', () => {
        let s = makeState({
            battlefield: {
                player_1: [readyCreature('shin', 'fallen_shinobi'), readyCreature('bear', 'hired_claw')], // fallen_shinobi: 5/4 Ninja; hired_claw: 1/2 non-Ninja
                player_2: [readyCreature('shin2', 'fallen_shinobi')],
            },
        });
        s = withKaitoEmblem(s, 'player_1');
        const shin = s.fields.battlefield.player_1!.find(c => c.id === 'shin')!;
        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        const shin2 = s.fields.battlefield.player_2!.find(c => c.id === 'shin2')!;
        expect(calculatePower(s, shin)).toBe(6);        // 5 + 1 — own Ninja buffed
        expect(calculateToughness(s, shin)).toBe(5);     // 4 + 1
        expect(calculatePower(s, bear)).toBe(1);         // unbuffed — not a Ninja
        expect(calculateToughness(s, bear)).toBe(2);
        expect(calculatePower(s, shin2)).toBe(5);        // opponent's Ninja — NOT buffed by your emblem
        expect(calculateToughness(s, shin2)).toBe(4);
    });

    it('BATCHED: two Ninjas you control are each independently buffed +1/+1 by the one emblem', () => {
        let s = makeState({
            battlefield: {
                player_1: [readyCreature('shin', 'fallen_shinobi'), readyCreature('shred', 'super_shredder')], // 5/4 and 1/1 Ninjas
                player_2: [],
            },
        });
        s = withKaitoEmblem(s, 'player_1');
        const shin = s.fields.battlefield.player_1!.find(c => c.id === 'shin')!;
        const shred = s.fields.battlefield.player_1!.find(c => c.id === 'shred')!;
        expect(calculatePower(s, shin)).toBe(6);
        expect(calculateToughness(s, shin)).toBe(5);
        expect(calculatePower(s, shred)).toBe(2);
        expect(calculateToughness(s, shred)).toBe(2);
    });
});
