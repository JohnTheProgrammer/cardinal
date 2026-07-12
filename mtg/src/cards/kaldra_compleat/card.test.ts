import { MState, makeState, mtgCard, act, drainStack, hasKeyword, calculatePower, calculateToughness, declareAttackers, declareBlockers } from '../../tests/harness.js';

describe('Kaldra Compleat — Living weapon, indestructible; equipped gets +5/+5, first strike/trample/indestructible/haste + exile-on-combat-damage-to-creature', () => {
    it('living weapon: casting it brings its own 0/0 Germ token, now a 5/5 with the granted keywords', () => {
        let s = makeState({
            floating: { player_1: 'CCCCCCC', player_2: '' },
            hand: { player_1: [mtgCard('kaldra', 'kaldra_compleat')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'kaldra' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s); // the living-weapon ETB trigger resolves off the stack (CR 603.3)
        const germ = s.fields.battlefield.player_1!.find(c => c.entityId === 'germ_token')!;
        expect(germ).toBeDefined();
        const kaldra = s.fields.battlefield.player_1!.find(c => c.id === 'kaldra')!;
        expect(kaldra.counters?.attachedTo).toBe(germ.id);
        expect(calculatePower(s, germ)).toBe(5);
        expect(calculateToughness(s, germ)).toBe(5);
        expect(hasKeyword(s, germ, 'firstStrike')).toBe(true);
        expect(hasKeyword(s, germ, 'trample')).toBe(true);
        expect(hasKeyword(s, germ, 'indestructible')).toBe(true);
        expect(hasKeyword(s, germ, 'haste')).toBe(true);
    });

    it('Kaldra Compleat itself is indestructible and costs {7} (equip {7})', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('kaldra', 'kaldra_compleat'), counters: { tapped: false } }], player_2: [] },
        });
        const kaldra = s.fields.battlefield.player_1!.find(c => c.id === 'kaldra')!;
        expect(hasKeyword(s, kaldra, 'indestructible')).toBe(true); // printed, not granted
        expect(mtgCard('kaldra', 'kaldra_compleat').manaCost).toBe('7');
    });

    it('exiles a creature the equipped creature deals combat damage to (and the equipped creature is a real 5/5 first-striker with haste, so it never gets hit back)', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers', priority: 'player_1',
            battlefield: {
                player_1: [
                    { ...mtgCard('kaldra', 'kaldra_compleat'), counters: { tapped: false, attachedTo: 'wielder' } },
                    { ...mtgCard('wielder', 'llanowar_elves'), counters: { tapped: false, summoningSickness: true, damage: 0 } }, // haste is GRANTED
                ],
                player_2: [{ ...mtgCard('victim', 'llanowar_elves'), counters: { tapped: false, summoningSickness: false, damage: 0 } }],
            },
        });
        // Hand-built boards skip registerPrintedAbilities — seed the
        // equipped-creature static boost and the banisher trigger manually.
        s = { ...s, effects: [
            { instanceId: 'boost_kaldra', sourceInstanceId: 'kaldra', sourceTemplateId: 'kaldra_compleat', kind: 'modifier', key: 'equipped_boost', order: 0 },
            { instanceId: 'banisher_kaldra', sourceInstanceId: 'kaldra', sourceTemplateId: 'kaldra_compleat', kind: 'trigger', key: 'banisher', order: 0 },
        ] } as MState;
        expect(calculatePower(s, s.fields.battlefield.player_1!.find(c => c.id === 'wielder')!)).toBe(6); // 1 base + 5

        s = declareAttackers(s, 'player_1', ['wielder']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        s = declareBlockers(s, 'player_2', [{ blockerId: 'victim', attackerId: 'wielder' }]).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → first strike damage (wielder has first strike + trample from Kaldra)
        // Kaldra also grants trample, so a single blocker still triggers the
        // "divide damage" choice (CR 510.1c) — lethal (1) to the 1-toughness
        // victim, the rest (5) tramples through to the defending player.
        expect(s.fields.pending_choices[0]?.entityId).toBe('assign_combat_damage');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { assignments: { wielder: { victim: 1, player_2: 5 } } } }).state;
        s = drainStack(s); // the banisher exile trigger resolves off the stack
        // The victim is EXILED, not in the graveyard (Kaldra's own ability text).
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'victim')).toBe(false);
        expect(s.fields.exile.player_2!.some(c => c.id === 'victim')).toBe(true);
        // The wielder survives: first strike means it dealt its damage before
        // the (dead) victim could deal any back, and it's indestructible anyway.
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'wielder')).toBe(true);
    });
});
