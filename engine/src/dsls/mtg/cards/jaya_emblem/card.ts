import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { mintSpellCopiesOnStack, postChoice } from '../../utils.js';

/**
         * Jaya's emblem — modeled as a emblem in the command zone. Its trigger copies the owner's red instants/sorceries TWICE:
         * token copies minted ABOVE the original on the stack (they resolve
         * first, CR 707.10a-ish), inheriting persisted targets and options;
         * being tokens, they cease when they leave the stack.
         */
export const jaya_emblem = {
            id: 'jaya_emblem', name: 'Emblem — Jaya, Fiery Negotiator', types: ['emblem'],
            text: 'Whenever you cast a red instant or sorcery spell, copy it twice. You may choose new targets for the copies.',
            triggers: {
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
            },
        } satisfies MtgCardDef;
