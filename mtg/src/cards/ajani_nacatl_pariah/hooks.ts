/** Bespoke hooks for ajani_nacatl_pariah — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { exileAndReturnTransformed, expireSourceNotOnBattlefield, mintCreatureTokens, postChoice } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                first_friend: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        return mintCreatureTokens(state, 'cat_warrior_token', controller, 1, { uniq: index });
                    },
                },
                // "Whenever ONE OR MORE other Cats you control die" is one
                // trigger per death BATCH (CR 603.2a): coalesce so a board wipe
                // posts a single transform choice, not one per dead Cat. The
                // "other Cat you control" condition is checked across the batch.
                vengeance: {
                    on: 'CREATURE_DIED',
                    coalesceBatch: true,
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const batch = (action.payload?.coalescedActions as GameAction[] | undefined) ?? [action];
                        // The dead cards are in the graveyard now — last-known
                        // Cat check via printed subtypes.
                        const anyOtherCat = batch.some(a => {
                            const deadId = a.payload?.entityId as string | undefined;
                            if (!deadId || deadId === self.id) return false;
                            const dead = (state.fields.graveyard[controller] || []).find(c => c.id === deadId);
                            return !!dead && (getCardBehavior(getMtgDsl(), dead).subtypes ?? []).includes('Cat');
                        });
                        if (!anyOtherCat) return [];
                        return postChoice(state, choiceTemplateId('ajani_nacatl_pariah', 'avenge'), controller, { ajani: self.id }, index);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                avenge: {
                    name: 'Ajani: transform? (or stay)',
                    validateAnswer: (_state, _choice, answer) =>
                        typeof (answer as { transform?: unknown })?.transform === 'boolean'
                            ? true : 'Answer must be { transform: boolean }.',
                    resolveChoice: (state, choice, answer, chooserId) => {
                        if (!(answer as { transform: boolean }).transform) return [];
                        const ajani = choice.counters!.ajani as string;
                        return exileAndReturnTransformed(state, ajani, 'ajani_nacatl_avenger', chooserId);
                    },
                },
            };
