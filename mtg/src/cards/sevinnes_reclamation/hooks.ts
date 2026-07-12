/** Bespoke hooks for sevinnes_reclamation — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, isPermanent } from '../../types.js';
import { enterBattlefield, manaValue, mintSpellCopiesOnStack, postChoice } from '../../utils.js';

export const alternateCosts: NonNullable<MtgCardDef['alternateCosts']> = {
                flashback: {
                    name: 'Flashback {4}{W}', cost: { mana: '4W' },
                    available: (state, card) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, card.id);
                        return loc?.fieldName === 'graveyard' ? true : 'Flashback casts from the graveyard.';
                    },
                },
            };

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets, casterId) => {
                if (targets.length !== 1) return 'Requires exactly one target permanent card in your graveyard.';
                const card = (state.fields.graveyard[casterId] || []).find(c => c.id === targets[0]);
                if (!card) return `'${targets[0]}' is not in your graveyard.`;
                const b = getCardBehavior(getMtgDsl(), card);
                if (!isPermanent(b)) return `'${card.name}' is not a permanent card.`;
                if (manaValue(b) > 3) return `'${card.name}' has mana value greater than 3.`;
                return true;
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, targets) => {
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
            };
