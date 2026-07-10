import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, isPermanent } from '../../types.js';
import { enterBattlefield, manaValue, mintSpellCopiesOnStack, postChoice } from '../../utils.js';

export const sevinnes_reclamation = {
            id: 'sevinnes_reclamation', name: "Sevinne's Reclamation", types: ['sorcery'], manaCost: '2W',
            text: 'Return target permanent card with mana value 3 or less from your graveyard to the battlefield. If this spell was cast from a graveyard, you may copy this spell and may choose a new target for the copy. Flashback {4}{W}',
            graveyardCasting: { method: 'flashback', destination: 'exile' },
            alternateCosts: {
                flashback: {
                    name: 'Flashback {4}{W}', cost: { mana: '4W' },
                    available: (state, card) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, card.id);
                        return loc?.fieldName === 'graveyard' ? true : 'Flashback casts from the graveyard.';
                    },
                },
            },
            validateTargets: (state, targets, casterId) => {
                if (targets.length !== 1) return 'Requires exactly one target permanent card in your graveyard.';
                const card = (state.fields.graveyard[casterId] || []).find(c => c.id === targets[0]);
                if (!card) return `'${targets[0]}' is not in your graveyard.`;
                const b = getCardBehavior(getMtgDsl(), card);
                if (!isPermanent(b)) return `'${card.name}' is not a permanent card.`;
                if (manaValue(b) > 3) return `'${card.name}' has mana value greater than 3.`;
                return true;
            },
            resolveEffect: (state, instance, controllerId, targets) => {
                const card = (state.fields.graveyard[controllerId] || []).find(c => c.id === targets[0]);
                const actions: GameAction[] = card ? enterBattlefield(state, card, controllerId) : [];
                // "If this spell was cast from a graveyard, you may copy this
                // spell and you may choose a new target for the copy" — a
                // REAL stack copy (respondable, resolves through the normal
                // spell path, ceases as a token when it leaves the stack).
                // The copy inherits no zone provenance, so it cannot re-copy.
                if (instance.counters?.fromZone === 'graveyard') {
                    const { actions: copyActions, ids } = mintSpellCopiesOnStack(state, instance, controllerId, 1, instance.id);
                    actions.push(...copyActions);
                    actions.push(...postChoice(state, 'copy_retarget', controllerId, { copy: ids[0]!, cancelable: true }, instance.id));
                }
                return actions;
            },
        } satisfies MtgCardDef;
