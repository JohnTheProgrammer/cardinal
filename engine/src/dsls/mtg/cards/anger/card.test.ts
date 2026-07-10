// Per-card oracle test, co-located with the card def. Shared driver helpers
// come from the MTG test harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, act, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

// A summoning-sick creature (can't normally attack without haste).
const sick = (id: string, entityId: string) =>
    ({ ...mtgCard(id, entityId), counters: { tapped: false, summoningSickness: true, damage: 0 } }) as MtgCardInstance;

// A no-op dispatch runs onStateSettled, which registers the graveyard-resident
// `anger_grant` static for any Anger sitting in a graveyard (add-if-missing).
const settle = (s: MState) => act(s, 'EXCHANGE_PRIORITY', 'player_1').state;

describe('Anger — graveyard-resident haste grant', () => {
    it('in your graveyard + you control a Mountain: your creatures have haste', () => {
        let s = makeState({
            graveyard: { player_1: [mtgCard('anger', 'anger')], player_2: [] },
            battlefield: { player_1: [readyCreature('m', 'mountain'), sick('c1', 'tempest_djinn'), sick('c2', 'spectral_sailor')], player_2: [] },
        });
        s = settle(s);
        // Breadth: EVERY creature you control gets the keyword, not just one.
        expect(hasKeyword(s, s.fields.battlefield.player_1!.find(c => c.id === 'c1')!, 'haste')).toBe(true);
        expect(hasKeyword(s, s.fields.battlefield.player_1!.find(c => c.id === 'c2')!, 'haste')).toBe(true);
    });

    it('no Mountain → no haste grant (the condition gates the whole static)', () => {
        let s = makeState({
            graveyard: { player_1: [mtgCard('anger', 'anger')], player_2: [] },
            battlefield: { player_1: [readyCreature('isl', 'island'), sick('c1', 'tempest_djinn')], player_2: [] },
        });
        s = settle(s);
        expect(hasKeyword(s, s.fields.battlefield.player_1!.find(c => c.id === 'c1')!, 'haste')).toBe(false);
    });

    it('only YOUR creatures — an opponent\'s creature is not granted haste', () => {
        let s = makeState({
            graveyard: { player_1: [mtgCard('anger', 'anger')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('m', 'mountain'), sick('mine', 'tempest_djinn')],
                player_2: [sick('theirs', 'spectral_sailor')],
            },
        });
        s = settle(s);
        expect(hasKeyword(s, s.fields.battlefield.player_1!.find(c => c.id === 'mine')!, 'haste')).toBe(true);
        expect(hasKeyword(s, s.fields.battlefield.player_2!.find(c => c.id === 'theirs')!, 'haste')).toBe(false);
    });

    it('Anger on the BATTLEFIELD (not the graveyard) does not grant haste to your other creatures', () => {
        // The static is graveyard-resident: while Anger is on the battlefield the
        // matchTarget gate is false, so other creatures stay hasteless.
        let s = makeState({
            battlefield: { player_1: [readyCreature('anger', 'anger'), readyCreature('m', 'mountain'), sick('c1', 'tempest_djinn')], player_2: [] },
        });
        s = settle(s);
        expect(hasKeyword(s, s.fields.battlefield.player_1!.find(c => c.id === 'c1')!, 'haste')).toBe(false);
        expect(hasKeyword(s, s.fields.battlefield.player_1!.find(c => c.id === 'anger')!, 'haste')).toBe(true); // its own printed haste
    });

    it('FUNCTIONAL: the granted haste lets a summoning-sick creature attack this turn', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers', priority: 'player_1',
            graveyard: { player_1: [mtgCard('anger', 'anger')], player_2: [] },
            battlefield: { player_1: [readyCreature('m', 'mountain'), sick('beater', 'tempest_djinn')], player_2: [] },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // registers the static (and stays in combat)
        expect(hasKeyword(s, s.fields.battlefield.player_1!.find(c => c.id === 'beater')!, 'haste')).toBe(true);
    });
});
