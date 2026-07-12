// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('SUBMIT_CHOICE enumeration — target-player choice offers only players', () => {
    // Regression (Endurance): a "up to one target player" choice with no
    // authored enumerateAnswers inherited the generic-answer soup, and its
    // loose validateAnswer (absent .player ⇒ accept) let every {target:<perm>}
    // / {sacrifice:<id>} soup entry pose as a decline — the client rendered
    // them as illegal battlefield/sacrifice buttons. Now it enumerates exactly
    // the players + one decline, and rejects foreign-shaped answers.
    const withBottomChoice = (): MState => {
        const s = makeState({
            battlefield: {
                player_1: [readyCreature('c1', 'spectral_sailor')],
                player_2: [readyCreature('c2', 'spectral_sailor')],
            },
            graveyard: { player_1: [mtgCard('g1', 'shock')], player_2: [] },
        });
        return { ...s, fields: { ...s.fields, pending_choices: [
            { id: 'choice_endurance_bottom_1', entityId: 'endurance_bottom', name: 'bottom', type: 'choice', counters: { chooser: 'player_1' } } as unknown as MtgCardInstance,
        ] } };
    };

    it('offers only {player} + a decline — no board-permanent / sacrifice junk', () => {
        const answers = availableActions(mtgDsl, withBottomChoice(), 'player_1')
            .filter(a => a.type === 'SUBMIT_CHOICE').map(a => a.payload!.answer as Record<string, unknown>);
        expect(answers).toEqual(expect.arrayContaining([
            { player: 'player_1' }, { player: 'player_2' }, { player: null },
        ]));
        expect(answers).toHaveLength(3); // exactly those — the soup is gone
        expect(answers.every(a => Object.keys(a).length === 1 && 'player' in a)).toBe(true);
    });

    it('rejects a foreign-shaped answer (soup {sacrifice}) that used to pass as a decline', () => {
        const s = withBottomChoice();
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { sacrifice: 'c1' } }).error).toBeTruthy();
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { player: null } }).error).toBeUndefined();
    });
});
