import { MtgCardDef } from '../../types.js';
import { targetStackSpell } from '../../utils.js';

export const force_of_negation = {
            id: 'force_of_negation', name: 'Force of Negation', types: ['instant'], manaCost: '1UU',
            text: "If it's not your turn, you may exile a blue card from your hand rather than pay this spell's mana cost. Counter target noncreature spell. If that spell is countered this way, exile it instead of putting it into its owner's graveyard.",
            alternateCosts: {
                pitch: {
                    name: 'Exile a blue card from your hand',
                    available: (state, _card, casterId) =>
                        state.turnState.activePlayerId !== casterId
                            ? true : "Force of Negation's pitch cost is only available on an opponent's turn.",
                    cost: { exileFromHand: { colors: ['U'], count: 1 } },
                },
            },
            validateTargets: targetStackSpell({ noncreature: true }),
            // "Countered this way" = countered by Force of Negation at all —
            // both casting methods exile.
            resolveEffect: (_state, _i, _c, targets) => [
                { type: 'SPELL_COUNTERED', payload: { targetId: targets[0]!, toZone: 'exile' } },
            ],
        } satisfies MtgCardDef;
