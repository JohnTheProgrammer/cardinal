// Per-card oracle test, co-located with the card def. Shared driver helpers
// come from the MTG test harness.
import { MState, mtgCard, makeState, readyCreature, act, declareAttackers } from '../../tests/harness.js';

describe('Elvish Mystic — {T}: Add {G}', () => {
    it('taps for green mana', () => {
        let s = makeState({
            battlefield: { player_1: [readyCreature('elf', 'elvish_mystic')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'elf' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.floating_mana.player_1).toBe('G');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'elf')!.counters!.tapped).toBe(true);
    });

    it('a summoning-sick Mystic cannot tap for mana yet', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('elf', 'elvish_mystic'), counters: { tapped: false, summoningSickness: true } }], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'elf' }).error).toMatch(/summoning sickness/i);
    });

    it('is a 1/1 Elf Druid that can attack once it loses summoning sickness', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('elf', 'elvish_mystic')], player_2: [] },
        });
        const res = declareAttackers(s, 'player_1', ['elf']);
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'elf')!.counters!.attacking).toBe(true);
    });
});
