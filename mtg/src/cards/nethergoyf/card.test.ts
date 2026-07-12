// Per-card oracle test, co-located with the card def. Shared driver helpers
// come from the MTG test harness barrel.
//   Nethergoyf — {B} Creature — Lhurgoyf.
//   Power = number of card types among cards in YOUR graveyard; toughness = +1.
//   Escape—{2}{B}, Exile any number of OTHER cards from your graveyard with four
//   or more card types among them.
import { MState, mtgCard, makeState, act, calculatePower, calculateToughness, MtgCardInstance } from '../../tests/harness.js';

// The self-CDA (power/toughness from graveyard card types) is a printed static
// modifier; a real entry registers it — a hand-built board must inject it.
const cdaRow = (src: string) =>
    ({ instanceId: `goyf_cda_${src}`, sourceInstanceId: src, sourceTemplateId: 'nethergoyf', key: 'goyf_cda', kind: 'modifier' as const, order: 0, targetId: src });
const onField = (id: string, entityId: string) =>
    ({ ...mtgCard(id, entityId), counters: { tapped: false, summoningSickness: false, damage: 0 } }) as MtgCardInstance;

describe('Nethergoyf — graveyard-typecount CDA + Escape', () => {
    it("power = card types in YOUR graveyard, toughness that + 1 (opponent's graveyard does NOT count)", () => {
        // p1 graveyard: creature + instant + land = 3 distinct types.
        // p2 graveyard has a sorcery — it must NOT raise Nethergoyf (controller-only).
        let s = makeState({
            graveyard: {
                player_1: [mtgCard('gc', 'grizzly_bears'), mtgCard('gi', 'lightning_bolt'), mtgCard('gl', 'island')],
                player_2: [mtgCard('gs', 'demonic_tutor')], // sorcery — a 4th type IF it wrongly counted
            },
            battlefield: { player_1: [onField('goyf', 'nethergoyf')], player_2: [] },
        });
        s = { ...s, effects: [cdaRow('goyf')] } as MState;
        const goyf = s.fields.battlefield.player_1!.find(c => c.id === 'goyf')!;
        expect(calculatePower(s, goyf)).toBe(3);      // NOT 4 — opponent's sorcery excluded
        expect(calculateToughness(s, goyf)).toBe(4);
    });

    it('empty graveyard → 0 power, 1 toughness', () => {
        let s = makeState({ battlefield: { player_1: [onField('goyf', 'nethergoyf')], player_2: [] } });
        s = { ...s, effects: [cdaRow('goyf')] } as MState;
        const goyf = s.fields.battlefield.player_1!.find(c => c.id === 'goyf')!;
        expect(calculatePower(s, goyf)).toBe(0);
        expect(calculateToughness(s, goyf)).toBe(1);
    });

    it('Escape is unavailable from hand — only from the graveyard', () => {
        const s = makeState({
            floating: { player_1: 'CCB', player_2: '' },
            hand: { player_1: [mtgCard('ng', 'nethergoyf')], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'grizzly_bears'), mtgCard('g2', 'lightning_bolt'), mtgCard('g3', 'demonic_tutor'), mtgCard('g4', 'island')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ng', method: 'escape' }).error).toMatch(/graveyard/i);
    });

    it('escapes from the graveyard for {2}{B} + exiling four OTHER cards spanning four card types', () => {
        // Graveyard: Nethergoyf + four cards covering creature/instant/sorcery/land.
        let s = makeState({
            floating: { player_1: 'CCB', player_2: '' },
            graveyard: { player_1: [
                mtgCard('ng', 'nethergoyf'),
                mtgCard('g1', 'grizzly_bears'),  // creature
                mtgCard('g2', 'lightning_bolt'), // instant
                mtgCard('g3', 'demonic_tutor'),  // sorcery
                mtgCard('g4', 'island'),         // land
            ], player_2: [] },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ng', method: 'escape', payment: { exileFromGraveyard: ['g1', 'g2', 'g3', 'g4'] } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.exile.player_1!.map(c => c.id).sort()).toEqual(['g1', 'g2', 'g3', 'g4']);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'ng')).toBe(false); // left the graveyard onto the stack
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves onto the battlefield
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ng')).toBe(true);
    });

    it('Escape rejects a payment that spans fewer than four card types', () => {
        // Four cards but only THREE types among them (two creatures) → illegal escape.
        const s = makeState({
            floating: { player_1: 'CCB', player_2: '' },
            graveyard: { player_1: [
                mtgCard('ng', 'nethergoyf'),
                mtgCard('g1', 'grizzly_bears'),  // creature
                mtgCard('g2', 'hullbreacher'),   // creature (duplicate type)
                mtgCard('g3', 'lightning_bolt'), // instant
                mtgCard('g4', 'island'),         // land  → only 3 distinct types
            ], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ng', method: 'escape', payment: { exileFromGraveyard: ['g1', 'g2', 'g3', 'g4'] } }).error).toBeDefined();
    });
});
