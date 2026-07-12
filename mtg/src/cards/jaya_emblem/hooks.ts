/** Bespoke hooks for jaya_emblem — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { mintSpellCopiesOnStack, postChoice } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                copy_red: {
                    on: 'SPELL_CAST',
                    handle: (state, self, action, index) => {
                        const owner = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!owner || action.playerId !== owner) return [];
                        const castId = action.payload?.cardId as string | undefined;
                        const original = castId ? state.fields.stack.find(c => c.id === castId) : undefined;
                        if (!original) return [];
                        const behavior = getCardBehavior(getMtgDsl(), original);
                        const isRedSpell = (behavior.types.includes('instant') || behavior.types.includes('sorcery'))
                            && (behavior.manaCost ?? '').includes('R');
                        if (!isRedSpell) return [];
                        // "You may choose new targets for the copies": one
                        // retarget choice per copy (decline keeps targets).
                        const { actions, ids } = mintSpellCopiesOnStack(state, original, owner, 2, `f${index}`);
                        for (const [i, id] of ids.entries()) {
                            actions.push(...postChoice(state, 'copy_retarget', owner, { copy: id }, `${index}_${i}`));
                        }
                        return actions;
                    },
                },
            };
