// Per-card oracle test for Lightning Greaves: equip {0}, and "equipped
// creature has haste and shroud" — BOTH keywords, not just haste. Also
// verifies equip re-targets (moves the equipment between your creatures)
// rather than only ever attaching once. Reference pattern for real
// cast+equip flow: kaldra_compleat/card.test.ts.
import { MState, makeState, mtgCard, act, hasKeyword, declareAttackers } from '../../tests/harness.js';

const sick = (id: string, entityId: string) =>
    ({ ...mtgCard(id, entityId), counters: { tapped: false, summoningSickness: true, damage: 0 } });

describe('Lightning Greaves — equip {0}, grants haste AND shroud, re-equips between creatures', () => {
    it('equipping grants BOTH haste (attacks despite summoning sickness) and shroud (unable to be targeted)', () => {
        let s: MState = makeState({
            floating: { player_1: 'CC', player_2: 'R' },
            hand: { player_1: [mtgCard('greaves', 'lightning_greaves')], player_2: [mtgCard('shk', 'shock')] },
            battlefield: {
                player_1: [sick('a', 'llanowar_elves'), sick('b', 'llanowar_elves')],
                player_2: [],
            },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'greaves' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Greaves resolves onto the battlefield
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'greaves')).toBe(true);

        const equip = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'greaves', abilityKey: 'equip', targets: ['a'] });
        expect(equip.error).toBeUndefined();
        s = equip.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // equip ability resolves (attach)
        const a = s.fields.battlefield.player_1!.find(c => c.id === 'a')!;
        expect(a.counters?.attachedTo).toBeUndefined(); // attachedTo lives on the EQUIPMENT, not the creature
        const greavesAfter = s.fields.battlefield.player_1!.find(c => c.id === 'greaves')!;
        expect(greavesAfter.counters?.attachedTo).toBe('a');
        expect(hasKeyword(s, a, 'haste')).toBe(true);
        expect(hasKeyword(s, a, 'shroud')).toBe(true);

        // Haste actually lets 'a' attack despite summoning sickness.
        const attack = declareAttackers({ ...s, turnState: { ...s.turnState, phaseId: 'combat_attackers' } }, 'player_1', ['a']);
        expect(attack.error).toBeUndefined();

        // Shroud actually blocks targeting: p2's Shock at 'a' must be rejected.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // priority to p2
        const shockA = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: ['a'] });
        expect(shockA.error).toMatch(/shroud/i);
        // 'b' (unequipped) has neither — Shock legally targets it.
        const shockB = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: ['b'] });
        expect(shockB.error).toBeUndefined();
    });

    it('re-equipping MOVES the Greaves: the old creature loses haste/shroud, the new one gains them', () => {
        let s: MState = makeState({
            floating: { player_1: '0' },
            battlefield: {
                player_1: [
                    { ...mtgCard('greaves', 'lightning_greaves'), counters: { tapped: false, attachedTo: 'a' } },
                    sick('a', 'llanowar_elves'), sick('b', 'llanowar_elves'),
                ],
                player_2: [],
            },
        });
        s = { ...s, effects: [
            ...(s.effects ?? []),
            { instanceId: 'boost_greaves', sourceInstanceId: 'greaves', sourceTemplateId: 'lightning_greaves', kind: 'modifier', key: 'equipped_boost', order: 0 },
        ] } as MState;
        const a0 = s.fields.battlefield.player_1!.find(c => c.id === 'a')!;
        const b0 = s.fields.battlefield.player_1!.find(c => c.id === 'b')!;
        expect(hasKeyword(s, a0, 'haste')).toBe(true);
        expect(hasKeyword(s, b0, 'haste')).toBe(false);

        const reequip = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'greaves', abilityKey: 'equip', targets: ['b'] });
        expect(reequip.error).toBeUndefined();
        s = reequip.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // equip resolves
        const greavesAfter = s.fields.battlefield.player_1!.find(c => c.id === 'greaves')!;
        expect(greavesAfter.counters?.attachedTo).toBe('b'); // moved, not duplicated
        const a1 = s.fields.battlefield.player_1!.find(c => c.id === 'a')!;
        const b1 = s.fields.battlefield.player_1!.find(c => c.id === 'b')!;
        expect(hasKeyword(s, a1, 'haste')).toBe(false);
        expect(hasKeyword(s, a1, 'shroud')).toBe(false);
        expect(hasKeyword(s, b1, 'haste')).toBe(true);
        expect(hasKeyword(s, b1, 'shroud')).toBe(true);
    });
});
