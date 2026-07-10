// Per-card oracle test: Nettlecyst — Living weapon (mints a 0/0 Germ and
// attaches on ETB) + "equipped creature gets +1/+1 for each artifact and/or
// enchantment you control" (Nettlecyst counts ITSELF). Also verifies
// re-equipping moves the boost and the abandoned 0/0 Germ dies to an SBA.
import { MState, makeState, mtgCard, readyCreature, act, drainStack, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Nettlecyst', () => {
    it('living weapon: mints a Germ and attaches immediately, boosted by Nettlecyst counting itself', () => {
        let s = makeState({
            floating: { player_1: 'CCC' },
            hand: { player_1: [mtgCard('nc', 'nettlecyst')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'nc' });
        expect(cast.error).toBeUndefined();
        // The living-weapon trigger is a DIRECT-effect firing wrapped into a
        // deferred_trigger stack object (CR 603.3) — resolving Nettlecyst's
        // own spell isn't enough; the trigger itself needs another pass.
        s = drainStack(cast.state);

        const germ = s.fields.battlefield.player_1!.find(c => c.entityId === 'germ_token');
        expect(germ).toBeDefined();
        const nc = s.fields.battlefield.player_1!.find(c => c.entityId === 'nettlecyst')!;
        // The EQUIPMENT carries the attachedTo pointer (matchTarget reads it
        // off the source), not the creature it's attached to.
        expect(nc.counters?.attachedTo).toBe(germ!.id);
        // Nettlecyst counts itself: +1/+1 for one artifact you control.
        expect(calculatePower(s, germ!)).toBe(1);
        expect(calculateToughness(s, germ!)).toBe(1);
    });

    it('re-equipping moves the boost, and the abandoned 0/0 Germ dies', () => {
        let s = makeState({
            floating: { player_1: 'CCCCC' }, // {3} to cast + {2} to equip
            hand: { player_1: [mtgCard('nc', 'nettlecyst')] },
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'nc' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state); // spell resolution + the living-weapon deferred trigger
        const nc = s.fields.battlefield.player_1!.find(c => c.entityId === 'nettlecyst')!;
        const germId = s.fields.battlefield.player_1!.find(c => c.entityId === 'germ_token')!.id;

        const equip = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: nc.id, abilityKey: 'equip', targets: ['bear'] });
        expect(equip.error).toBeUndefined();
        s = drainStack(equip.state); // equip resolves

        expect(s.fields.battlefield.player_1!.some(c => c.id === germId)).toBe(false); // 0/0 Germ died (SBA)
        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        expect(calculatePower(s, bear)).toBe(3); // 2 base + 1 (Nettlecyst counts itself)
        expect(calculateToughness(s, bear)).toBe(3);
    });

    // Pins down the EXACT printed equip cost ({2}) rather than just proving
    // some cost is payable — one mana short must fail.
    it('equip costs exactly {2} — one mana short is not enough to re-equip', () => {
        let s = makeState({
            floating: { player_1: 'CCCC' }, // {3} to cast, only {1} left for equip
            hand: { player_1: [mtgCard('nc', 'nettlecyst')] },
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears')] },
        });
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'nc' }).state);
        const nc = s.fields.battlefield.player_1!.find(c => c.entityId === 'nettlecyst')!;
        const equip = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: nc.id, abilityKey: 'equip', targets: ['bear'] });
        expect(equip.error).toBeTruthy(); // {1} floating can't pay a {2} equip cost
    });
});
