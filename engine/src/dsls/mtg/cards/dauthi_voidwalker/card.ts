import { modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef } from '../../types.js';

export const dauthi_voidwalker = {
            id: 'dauthi_voidwalker', name: 'Dauthi Voidwalker', types: ['creature'], manaCost: 'BB',
            text: "Shadow. If a card would be put into an opponent's graveyard from anywhere, instead exile it with a void counter on it. {T}, Sacrifice this creature: Choose an exiled card an opponent owns with a void counter on it. You may play it this turn without paying its mana cost.",
            subtypes: ['Dauthi', 'Rogue'], power: 3, toughness: 2,
            // Real shadow (CR 702.28): can block or be blocked by only
            // creatures with shadow — the mutual check in DECLARE_BLOCKERS.
            shadow: true,
            replacements: ['dauthi_void'],
            abilities: {
                heist: {
                    name: 'Dauthi Voidwalker: play a voided card for free this turn',
                    tapCost: true, sacrificeSourceCost: true,
                    validateTargets: (state, targets, casterId) => {
                        if (targets.length !== 1) return 'Choose one exiled card with a void counter an opponent owns.';
                        for (const p of state.players) {
                            if (p === casterId) continue;
                            const card = (state.fields.exile[p] || []).find(c => c.id === targets[0]);
                            if (card) return card.counters?.voidCounter === true ? true : `'${card.name}' has no void counter.`;
                        }
                        return `'${targets[0]}' is not an exiled card an opponent owns.`;
                    },
                    resolveEffect: (state, _instance, controllerId, targets) => [
                        // Free play this turn: the granted-cast stamp (cost '')
                        // + impulse-style permission for lands.
                        modifyEntityCounter({ entityId: targets[0]!, counterKey: 'grantedCastCost', operation: 'set', value: '0' }),
                        modifyEntityCounter({ entityId: targets[0]!, counterKey: 'grantedCastTurn', operation: 'set', value: state.turnState.turnNumber }),
                        modifyEntityCounter({ entityId: targets[0]!, counterKey: 'impulsePlayableBy', operation: 'set', value: controllerId }),
                        modifyEntityCounter({ entityId: targets[0]!, counterKey: 'impulseTurn', operation: 'set', value: state.turnState.turnNumber }),
                    ],
                },
            },
        } satisfies MtgCardDef;
